import crypto from 'node:crypto';

/**
 * Protocole Web Push, sans dépendance : identification du serveur (VAPID, RFC 8292) et
 * chiffrement de bout en bout du contenu pour le navigateur abonné (RFC 8291, codage
 * aes128gcm de la RFC 8188). Le service push du navigateur (Google, Mozilla, Apple…) ne
 * voit passer qu'un message chiffré.
 */

/** Clés VAPID : paire ECDSA P-256, en base64url (point public non compressé, scalaire privé). */
export interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

/** Clés fournies par le navigateur à l'abonnement (`PushSubscription.toJSON().keys`). */
export interface SubscriptionKeys {
  p256dh: string;
  auth: string;
}

const RECORD_SIZE = 4096;
/** Durée de validité de la signature VAPID (24 h au plus selon la RFC 8292). */
const VAPID_TTL_S = 12 * 3600;

export function generateVapidKeys(): VapidKeys {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return { publicKey: ecdh.getPublicKey('base64url'), privateKey: ecdh.getPrivateKey('base64url') };
}

/**
 * En-tête `Authorization` VAPID pour un service push : jeton ES256 limité à l'origine du
 * service (`aud`) et à quelques heures, accompagné de la clé publique.
 */
export function vapidAuthorization(endpoint: string, keys: VapidKeys, subject: string, now = Date.now()): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = `${encode({ typ: 'JWT', alg: 'ES256' })}.${encode({
    aud: new URL(endpoint).origin,
    exp: Math.floor(now / 1000) + VAPID_TTL_S,
    sub: subject,
  })}`;
  const signature = crypto.sign('sha256', Buffer.from(unsigned), {
    key: signingKey(keys),
    dsaEncoding: 'ieee-p1363',
  });
  return `vapid t=${unsigned}.${signature.toString('base64url')}, k=${keys.publicKey}`;
}

function signingKey(keys: VapidKeys): crypto.KeyObject {
  const point = Buffer.from(keys.publicKey, 'base64url');
  return crypto.createPrivateKey({
    format: 'jwk',
    key: {
      kty: 'EC',
      crv: 'P-256',
      d: keys.privateKey,
      x: point.subarray(1, 33).toString('base64url'),
      y: point.subarray(33, 65).toString('base64url'),
    },
  });
}

/** Vérifie les clés d'un abonnement : point P-256 non compressé valide, secret de 16 octets. */
export function validSubscriptionKeys(keys: SubscriptionKeys): boolean {
  const point = Buffer.from(keys.p256dh, 'base64url');
  if (point.length !== 65 || point[0] !== 4 || Buffer.from(keys.auth, 'base64url').length !== 16) return false;
  try {
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.generateKeys();
    ecdh.computeSecret(point); // lève si le point n'est pas sur la courbe
    return true;
  } catch {
    return false;
  }
}

/**
 * Chiffre un message pour un abonnement (un seul enregistrement aes128gcm). `salt` et
 * `serverKey` ne servent qu'aux vecteurs de test : ils sont tirés au hasard à chaque envoi.
 */
export function encryptPayload(
  payload: Buffer,
  keys: SubscriptionKeys,
  options: { salt?: Buffer; serverKey?: crypto.ECDH } = {},
): Buffer {
  if (payload.length > RECORD_SIZE - 17) throw new RangeError('Message push trop long');
  const uaPublic = Buffer.from(keys.p256dh, 'base64url');
  const authSecret = Buffer.from(keys.auth, 'base64url');
  const server = options.serverKey ?? crypto.createECDH('prime256v1');
  if (!options.serverKey) server.generateKeys();
  const asPublic = server.getPublicKey();
  const salt = options.salt ?? crypto.randomBytes(16);

  const ikm = hkdf(
    server.computeSecret(uaPublic),
    authSecret,
    Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]),
    32,
  );
  const cek = hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);

  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  // Délimiteur 0x02 : dernier (et unique) enregistrement, sans remplissage.
  const sealed = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final()]);
  const header = Buffer.alloc(21);
  salt.copy(header);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header[20] = asPublic.length;
  return Buffer.concat([header, asPublic, sealed, cipher.getAuthTag()]);
}

const hkdf = (ikm: Buffer, salt: Buffer, info: Buffer, length: number): Buffer =>
  Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, length));
