import crypto from 'node:crypto';
import type { Database } from '../db.ts';
import type { RegisteredPasskey } from '../lib/webauthn.ts';

export interface PasskeyRow {
  id: string;
  user_id: number;
  name: string;
  public_key: string;
  alg: number;
  sign_count: number;
  transports: string;
  aaguid: string | null;
  backed_up: number;
  created_at: number;
  last_used_at: number | null;
}

export interface PublicPasskey {
  id: string;
  name: string;
  backedUp: boolean;
  createdAt: number;
  lastUsedAt: number | null;
}

export const MAX_PASSKEYS_PER_USER = 20;

export const toPublicPasskey = (row: PasskeyRow): PublicPasskey => ({
  id: row.id,
  name: row.name,
  backedUp: row.backed_up === 1,
  createdAt: row.created_at,
  lastUsedAt: row.last_used_at,
});

/** Passkeys enregistrées (clés publiques uniquement : la clé privée ne quitte jamais l'appareil). */
export class PasskeyService {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  list(userId: number): PasskeyRow[] {
    return this.#db
      .prepare('SELECT * FROM passkeys WHERE user_id = ? ORDER BY created_at')
      .all(userId) as unknown as PasskeyRow[];
  }

  find(id: string): PasskeyRow | undefined {
    return this.#db.prepare('SELECT * FROM passkeys WHERE id = ?').get(id) as PasskeyRow | undefined;
  }

  count(userId: number): number {
    return (this.#db.prepare('SELECT COUNT(*) AS n FROM passkeys WHERE user_id = ?').get(userId) as { n: number }).n;
  }

  create(userId: number, name: string, passkey: RegisteredPasskey): PasskeyRow {
    this.#db
      .prepare(
        `INSERT INTO passkeys (id, user_id, name, public_key, alg, sign_count, transports, aaguid, backed_up, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        passkey.id,
        userId,
        name,
        passkey.publicKey,
        passkey.alg,
        passkey.signCount,
        JSON.stringify(passkey.transports),
        passkey.aaguid,
        passkey.backedUp ? 1 : 0,
        Date.now(),
      );
    return this.find(passkey.id)!;
  }

  markUsed(id: string, signCount: number, backedUp: boolean): void {
    this.#db
      .prepare('UPDATE passkeys SET sign_count = ?, backed_up = ?, last_used_at = ? WHERE id = ?')
      .run(signCount, backedUp ? 1 : 0, Date.now(), id);
  }

  delete(userId: number, id: string): boolean {
    return this.#db.prepare('DELETE FROM passkeys WHERE id = ? AND user_id = ?').run(id, userId).changes > 0;
  }

  deleteAll(userId: number): number {
    return Number(this.#db.prepare('DELETE FROM passkeys WHERE user_id = ?').run(userId).changes);
  }

  /** Identifiant opaque de l'utilisateur pour les authentificateurs, créé au premier besoin. */
  userHandle(userId: number): string {
    const row = this.#db.prepare('SELECT webauthn_id FROM users WHERE id = ?').get(userId) as
      { webauthn_id: string | null } | undefined;
    if (row?.webauthn_id) return row.webauthn_id;
    const handle = crypto.randomBytes(32).toString('base64url');
    this.#db.prepare('UPDATE users SET webauthn_id = ? WHERE id = ?').run(handle, userId);
    return handle;
  }
}

interface PendingChallenge {
  kind: 'register' | 'login';
  userId: number | null;
  expiresAt: number;
}

const REGISTER_TTL_MS = 5 * 60_000;
// Connexion : plus long, car la demande peut rester en attente dans le champ identifiant
// (saisie automatique des passkeys) pendant que l'utilisateur hésite.
const LOGIN_TTL_MS = 10 * 60_000;
const MAX_PENDING = 10_000;

/** Défis WebAuthn en attente : aléatoires, à usage unique, à durée limitée. */
export class WebAuthnChallenges {
  readonly #pending = new Map<string, PendingChallenge>();

  create(kind: 'register' | 'login', userId: number | null): string {
    this.#prune();
    const challenge = crypto.randomBytes(32).toString('base64url');
    const ttl = kind === 'login' ? LOGIN_TTL_MS : REGISTER_TTL_MS;
    this.#pending.set(challenge, { kind, userId, expiresAt: Date.now() + ttl });
    return challenge;
  }

  /** Consomme un défi (une seule utilisation, réussie ou non). */
  take(challenge: string, kind: 'register' | 'login', userId: number | null): boolean {
    const pending = this.#pending.get(challenge);
    this.#pending.delete(challenge);
    return Boolean(pending && pending.kind === kind && pending.userId === userId && pending.expiresAt > Date.now());
  }

  #prune(): void {
    const now = Date.now();
    for (const [key, pending] of this.#pending) if (pending.expiresAt <= now) this.#pending.delete(key);
    // Garde-fou mémoire : les plus anciens défis disparaissent d'abord.
    while (this.#pending.size >= MAX_PENDING) this.#pending.delete(this.#pending.keys().next().value!);
  }
}
