import crypto, { type JsonWebKeyInput } from 'node:crypto';
import { CborError, decodeCbor, type CborKey, type CborValue } from './cbor.ts';

/**
 * Vérification WebAuthn (passkeys) côté serveur, sans dépendance : W3C WebAuthn niveau 3,
 * algorithmes ES256 (-7), EdDSA/Ed25519 (-8) et RS256 (-257).
 *
 * Politique : attestation « none » (on ne cherche pas à identifier le modèle
 * d'authentificateur), passkey découvrable, vérification de l'utilisateur (biométrie ou
 * code) exigée à l'enregistrement comme à chaque connexion : une passkey vaut donc à elle
 * seule une double authentification, résistante au phishing (liée à l'origine du panneau).
 */

export const ALGORITHMS = [-7, -8, -257] as const;

const FLAG_UP = 0x01; // présence de l'utilisateur
const FLAG_UV = 0x04; // vérification de l'utilisateur (biométrie, code)
const FLAG_BS = 0x10; // passkey sauvegardée (synchronisée entre appareils)
const FLAG_AT = 0x40; // données d'identifiant attestées

export class WebAuthnError extends Error {}

export interface RegistrationCredential {
  id: string;
  rawId: string;
  type: string;
  response: { clientDataJSON: string; attestationObject: string; transports?: string[] };
}

export interface AuthenticationCredential {
  id: string;
  rawId: string;
  type: string;
  response: { clientDataJSON: string; authenticatorData: string; signature: string; userHandle?: string | null };
}

export interface Expected {
  challenge: string;
  origin: string;
  rpId: string;
}

const fail = (message: string): never => {
  throw new WebAuthnError(message);
};

const bytes = (b64url: string): Buffer => Buffer.from(b64url, 'base64url');

/** Vérifie clientDataJSON ; renvoie ses octets (signés lors d'une connexion). */
function checkClientData(encoded: string, type: 'webauthn.create' | 'webauthn.get', expected: Expected): Buffer {
  const raw = bytes(encoded);
  let data: { type?: unknown; challenge?: unknown; origin?: unknown; crossOrigin?: unknown };
  try {
    data = JSON.parse(raw.toString('utf8')) as typeof data;
  } catch {
    return fail('Réponse de la passkey illisible');
  }
  if (data.type !== type) fail('Réponse de la passkey inattendue');
  if (data.challenge !== expected.challenge) fail('La vérification a expiré. Réessayez.');
  // L'origine lie la passkey au panneau : un site d'hameçonnage ne peut pas s'en servir.
  if (data.origin !== expected.origin) fail('Passkey utilisée depuis une autre adresse que le panneau');
  if (data.crossOrigin === true) fail('Passkey utilisée depuis un cadre d’un autre site');
  return raw;
}

interface AuthData {
  flags: number;
  signCount: number;
  credential?: { aaguid: string; id: Buffer; publicKey: Map<CborKey, CborValue> };
}

function parseAuthData(raw: Buffer, rpId: string): AuthData {
  if (raw.length < 37) fail('Données d’authentificateur invalides');
  const rpIdHash = raw.subarray(0, 32);
  if (!crypto.timingSafeEqual(rpIdHash, crypto.createHash('sha256').update(rpId).digest())) {
    fail('Passkey créée pour un autre site');
  }
  const flags = raw[32]!;
  if (!(flags & FLAG_UP)) fail('Présence de l’utilisateur non confirmée');
  if (!(flags & FLAG_UV)) fail('Vérification de l’utilisateur (biométrie ou code) exigée');
  const signCount = raw.readUInt32BE(33);
  if (!(flags & FLAG_AT)) return { flags, signCount };
  if (raw.length < 55) fail('Données d’authentificateur invalides');
  const aaguid = raw.subarray(37, 53).toString('hex');
  const idLength = raw.readUInt16BE(53);
  if (idLength === 0 || idLength > 1023 || raw.length < 55 + idLength) fail('Identifiant de passkey invalide');
  const id = raw.subarray(55, 55 + idLength);
  let publicKey: CborValue;
  try {
    publicKey = decodeCbor(raw, 55 + idLength).value;
  } catch (error) {
    if (error instanceof CborError) return fail('Clé publique de la passkey illisible');
    throw error;
  }
  if (!(publicKey instanceof Map)) return fail('Clé publique de la passkey illisible');
  return { flags, signCount, credential: { aaguid, id: Buffer.from(id), publicKey } };
}

const b64 = (value: CborValue | undefined, length?: number): string => {
  if (!(value instanceof Uint8Array) || (length !== undefined && value.length !== length)) {
    return fail('Clé publique de la passkey invalide');
  }
  return Buffer.from(value).toString('base64url');
};

/** Clé publique COSE (RFC 9053) → clé Node, pour les algorithmes acceptés. */
function coseKey(cose: Map<CborKey, CborValue>): { key: crypto.KeyObject; alg: number } {
  const kty = cose.get(1);
  const alg = cose.get(3);
  let jwk: JsonWebKeyInput['key'];
  if (alg === -7 && kty === 2 && cose.get(-1) === 1) {
    jwk = { kty: 'EC', crv: 'P-256', x: b64(cose.get(-2), 32), y: b64(cose.get(-3), 32) };
  } else if (alg === -8 && kty === 1 && cose.get(-1) === 6) {
    jwk = { kty: 'OKP', crv: 'Ed25519', x: b64(cose.get(-2), 32) };
  } else if (alg === -257 && kty === 3) {
    jwk = { kty: 'RSA', n: b64(cose.get(-1)), e: b64(cose.get(-2)) };
  } else {
    return fail('Type de passkey non pris en charge');
  }
  let key: crypto.KeyObject;
  try {
    key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  } catch {
    return fail('Clé publique de la passkey invalide');
  }
  if (alg === -257 && (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) fail('Clé RSA trop courte');
  return { key, alg };
}

function verifySignature(alg: number, key: crypto.KeyObject, data: Buffer, signature: Buffer): boolean {
  try {
    if (alg === -7) return crypto.verify('sha256', data, { key, dsaEncoding: 'der' }, signature);
    if (alg === -8) return crypto.verify(null, data, key, signature);
    if (alg === -257) return crypto.verify('sha256', data, key, signature);
  } catch {
    return false;
  }
  return false;
}

export interface RegisteredPasskey {
  id: string;
  publicKey: string;
  alg: number;
  signCount: number;
  aaguid: string;
  backedUp: boolean;
  transports: string[];
}

/** Vérifie la création d'une passkey ; renvoie ce qu'il faut enregistrer. */
export function verifyRegistration(credential: RegistrationCredential, expected: Expected): RegisteredPasskey {
  if (credential.type !== 'public-key') fail('Type d’identifiant inattendu');
  checkClientData(credential.response.clientDataJSON, 'webauthn.create', expected);
  let attestation: CborValue;
  try {
    attestation = decodeCbor(bytes(credential.response.attestationObject)).value;
  } catch {
    return fail('Réponse de la passkey illisible');
  }
  const authData = attestation instanceof Map ? attestation.get('authData') : undefined;
  if (!(authData instanceof Uint8Array)) return fail('Réponse de la passkey illisible');
  const parsed = parseAuthData(Buffer.from(authData), expected.rpId);
  if (!parsed.credential) return fail('Réponse de la passkey incomplète');
  const id = parsed.credential.id.toString('base64url');
  if (credential.id !== id || credential.rawId !== id) fail('Identifiant de passkey incohérent');
  const { key, alg } = coseKey(parsed.credential.publicKey);
  return {
    id,
    publicKey: key.export({ type: 'spki', format: 'der' }).toString('base64'),
    alg,
    signCount: parsed.signCount,
    aaguid: parsed.credential.aaguid,
    backedUp: Boolean(parsed.flags & FLAG_BS),
    transports: (credential.response.transports ?? []).filter((t) => /^[a-z-]{1,20}$/.test(t)).slice(0, 8),
  };
}

/** Vérifie une connexion par passkey ; renvoie le nouveau compteur de signatures. */
export function verifyAuthentication(
  credential: AuthenticationCredential,
  expected: Expected,
  stored: { publicKey: string; alg: number; signCount: number },
): { signCount: number; backedUp: boolean } {
  if (credential.type !== 'public-key') fail('Type d’identifiant inattendu');
  const clientData = checkClientData(credential.response.clientDataJSON, 'webauthn.get', expected);
  const authData = bytes(credential.response.authenticatorData);
  const parsed = parseAuthData(authData, expected.rpId);
  const key = crypto.createPublicKey({ key: Buffer.from(stored.publicKey, 'base64'), format: 'der', type: 'spki' });
  const signed = Buffer.concat([authData, crypto.createHash('sha256').update(clientData).digest()]);
  if (!verifySignature(stored.alg, key, signed, bytes(credential.response.signature))) {
    fail('Signature de la passkey invalide');
  }
  // Compteur : s'il est utilisé et ne progresse pas, la passkey a peut-être été copiée.
  if ((parsed.signCount > 0 || stored.signCount > 0) && parsed.signCount <= stored.signCount) {
    fail('Compteur de la passkey incohérent : elle a peut-être été copiée');
  }
  return { signCount: parsed.signCount, backedUp: Boolean(parsed.flags & FLAG_BS) };
}
