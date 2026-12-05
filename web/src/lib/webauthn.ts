import { ApiError } from './api.ts';
import { defineMessages, messagesFor } from './i18n.tsx';

/**
 * Passkeys (WebAuthn) côté navigateur : conversion entre le JSON échangé avec le serveur
 * (base64url) et les ArrayBuffer de l'API `navigator.credentials`.
 */

export interface PasskeyCreationOptions {
  challenge: string;
  rp: { id: string; name: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: { type: 'public-key'; alg: number }[];
  timeout: number;
  attestation: AttestationConveyancePreference;
  authenticatorSelection: AuthenticatorSelectionCriteria;
  excludeCredentials: { type: 'public-key'; id: string; transports: string[] }[];
}

export interface PasskeyRequestOptions {
  challenge: string;
  rpId: string;
  timeout: number;
  userVerification: UserVerificationRequirement;
}

export interface RegistrationJSON {
  id: string;
  rawId: string;
  type: 'public-key';
  response: { clientDataJSON: string; attestationObject: string; transports?: string[] };
}

export interface AuthenticationJSON {
  id: string;
  rawId: string;
  type: 'public-key';
  response: { clientDataJSON: string; authenticatorData: string; signature: string; userHandle: string | null };
}

const messages = defineMessages({
  fr: {
    cancelled: 'Opération annulée ou délai dépassé.',
    wrongAddress: 'Les passkeys ne fonctionnent que depuis l’adresse officielle du panneau (PUBLIC_URL).',
    alreadyRegistered: 'Cet appareil possède déjà une passkey pour ce compte.',
    failed: 'La passkey n’a pas pu être utilisée.',
  },
  en: {
    cancelled: 'Cancelled or timed out.',
    wrongAddress: 'Passkeys only work from the panel’s official address (PUBLIC_URL).',
    alreadyRegistered: 'This device already has a passkey for this account.',
    failed: 'The passkey could not be used.',
  },
});

export function toBase64Url(buffer: ArrayBuffer): string {
  let binary = '';
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(value: string): ArrayBuffer {
  const base64 = value
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(value.length / 4) * 4, '=');
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/** Navigateur compatible et contexte sécurisé (HTTPS ou localhost). */
export function passkeysSupported(): boolean {
  return window.isSecureContext && typeof window.PublicKeyCredential === 'function';
}

/** Saisie automatique des passkeys dans le champ identifiant (« conditional UI »). */
export async function autofillSupported(): Promise<boolean> {
  if (!passkeysSupported()) return false;
  try {
    return (await PublicKeyCredential.isConditionalMediationAvailable?.()) ?? false;
  } catch {
    return false;
  }
}

export async function createPasskey(options: PasskeyCreationOptions): Promise<RegistrationJSON> {
  const credential = (await navigator.credentials.create({
    publicKey: {
      ...options,
      challenge: fromBase64Url(options.challenge),
      user: { ...options.user, id: fromBase64Url(options.user.id) },
      excludeCredentials: options.excludeCredentials.map((c) => ({
        type: c.type,
        id: fromBase64Url(c.id),
        transports: c.transports as AuthenticatorTransport[],
      })),
    },
  })) as PublicKeyCredential | null;
  if (!credential) throw new DOMException('', 'NotAllowedError');
  const response = credential.response as AuthenticatorAttestationResponse;
  return {
    id: credential.id,
    rawId: toBase64Url(credential.rawId),
    type: 'public-key',
    response: {
      clientDataJSON: toBase64Url(response.clientDataJSON),
      attestationObject: toBase64Url(response.attestationObject),
      transports: response.getTransports?.() ?? [],
    },
  };
}

/**
 * Demande une passkey. `autofill` : la demande reste en attente et l'appareil propose ses
 * passkeys dans le champ identifiant ; elle s'annule avec `signal`.
 */
export async function getPasskey(
  options: PasskeyRequestOptions,
  { autofill = false, signal }: { autofill?: boolean; signal?: AbortSignal } = {},
): Promise<AuthenticationJSON> {
  const credential = (await navigator.credentials.get({
    publicKey: { ...options, challenge: fromBase64Url(options.challenge), allowCredentials: [] },
    ...(autofill ? { mediation: 'conditional' as CredentialMediationRequirement } : {}),
    signal,
  })) as PublicKeyCredential | null;
  if (!credential) throw new DOMException('', 'NotAllowedError');
  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    id: credential.id,
    rawId: toBase64Url(credential.rawId),
    type: 'public-key',
    response: {
      clientDataJSON: toBase64Url(response.clientDataJSON),
      authenticatorData: toBase64Url(response.authenticatorData),
      signature: toBase64Url(response.signature),
      userHandle: response.userHandle ? toBase64Url(response.userHandle) : null,
    },
  };
}

/** L'utilisateur a fermé la fenêtre du navigateur, ou la demande a été annulée. */
export const isPasskeyAbort = (error: unknown): boolean =>
  error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'AbortError');

/** Message lisible pour une erreur du navigateur ou du serveur. */
export function passkeyErrorMessage(error: unknown): string {
  const t = messagesFor(messages);
  if (error instanceof ApiError) return error.message;
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'AbortError') return t.cancelled;
    if (error.name === 'SecurityError') return t.wrongAddress;
    if (error.name === 'InvalidStateError') return t.alreadyRegistered;
  }
  return t.failed;
}
