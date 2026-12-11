import type { Database } from '../db.ts';
import { randomToken, sha256 } from '../lib/crypto.ts';
import type { UserRow } from './users.ts';

/**
 * Jetons d'accès personnels, pour les programmes qui ne peuvent pas ouvrir de session :
 * applications compatibles qBittorrent (Sonarr, Radarr, Prowlarr…) et collecte de métriques.
 *
 * Un jeton ne donne que les droits de ses portées, sur l'espace de son propriétaire. Il est
 * affiché une seule fois ; la base n'en garde que l'empreinte SHA-256. Il cesse de
 * fonctionner dès que le compte est désactivé ou doit changer son mot de passe.
 */

export const TOKEN_SCOPES = ['torrents', 'metrics'] as const;
export type TokenScope = (typeof TOKEN_SCOPES)[number];

/** Portées réservées aux administrateurs. */
export const ADMIN_SCOPES: readonly TokenScope[] = ['metrics'];

export const MAX_TOKENS_PER_USER = 20;

const PREFIX = 'nimbus_';
const TOKEN_RE = /^nimbus_[A-Za-z0-9_-]{43}$/;
const TOUCH_INTERVAL_MS = 60_000;

export interface ApiTokenRow {
  id: string;
  user_id: number;
  name: string;
  token_hash: string;
  scopes: string;
  created_at: number;
  expires_at: number | null;
  last_used_at: number | null;
  last_used_ip: string | null;
}

export interface PublicApiToken {
  id: string;
  name: string;
  scopes: TokenScope[];
  createdAt: number;
  expiresAt: number | null;
  lastUsedAt: number | null;
  lastUsedIp: string | null;
}

const scopesOf = (row: ApiTokenRow) => row.scopes.split(',') as TokenScope[];

export function toPublicToken(row: ApiTokenRow): PublicApiToken {
  return {
    id: row.id,
    name: row.name,
    scopes: scopesOf(row),
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    lastUsedAt: row.last_used_at,
    lastUsedIp: row.last_used_ip,
  };
}

/** Un compte peut-il se servir de cette portée ? (les droits sont revérifiés à chaque usage) */
export const scopeAllowed = (user: Pick<UserRow, 'role'>, scope: TokenScope): boolean =>
  user.role === 'admin' || !ADMIN_SCOPES.includes(scope);

export class ApiTokenService {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  create(userId: number, input: { name: string; scopes: TokenScope[]; expiresAt: number | null }) {
    const token = `${PREFIX}${randomToken(32)}`;
    const row: ApiTokenRow = {
      id: randomToken(9),
      user_id: userId,
      name: input.name,
      token_hash: sha256(token),
      scopes: [...new Set(input.scopes)].join(','),
      created_at: Date.now(),
      expires_at: input.expiresAt,
      last_used_at: null,
      last_used_ip: null,
    };
    this.#db
      .prepare(
        `INSERT INTO api_tokens (id, user_id, name, token_hash, scopes, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(row.id, userId, row.name, row.token_hash, row.scopes, row.created_at, row.expires_at);
    return { token, row };
  }

  list(userId: number): ApiTokenRow[] {
    return this.#db
      .prepare('SELECT * FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC')
      .all(userId) as unknown as ApiTokenRow[];
  }

  count(userId: number): number {
    return (this.#db.prepare('SELECT COUNT(*) AS n FROM api_tokens WHERE user_id = ?').get(userId) as { n: number }).n;
  }

  revoke(userId: number, id: string): ApiTokenRow | null {
    const row = this.#db.prepare('SELECT * FROM api_tokens WHERE id = ? AND user_id = ?').get(id, userId) as
      ApiTokenRow | undefined;
    if (!row) return null;
    this.#db.prepare('DELETE FROM api_tokens WHERE id = ?').run(id);
    return row;
  }

  revokeAll(userId: number): number {
    return Number(this.#db.prepare('DELETE FROM api_tokens WHERE user_id = ?').run(userId).changes);
  }

  /**
   * Jeton présenté par un programme : renvoie le jeton et son propriétaire s'il est valide
   * pour cette portée, null sinon. Note la dernière utilisation (au plus une fois par minute).
   */
  authenticate(token: string, scope: TokenScope, ip: string): { token: ApiTokenRow; user: UserRow } | null {
    if (!TOKEN_RE.test(token)) return null;
    const row = this.#db.prepare('SELECT * FROM api_tokens WHERE token_hash = ?').get(sha256(token)) as
      ApiTokenRow | undefined;
    const result = row ? this.#check(row, scope) : null;
    if (result && Date.now() - (row!.last_used_at ?? 0) > TOUCH_INTERVAL_MS) {
      this.#db
        .prepare('UPDATE api_tokens SET last_used_at = ?, last_used_ip = ? WHERE id = ?')
        .run(Date.now(), ip, row!.id);
    }
    return result;
  }

  /** Revalide un jeton déjà présenté (session d'une application) : il a pu être révoqué entre-temps. */
  recheck(id: string, scope: TokenScope): { token: ApiTokenRow; user: UserRow } | null {
    const row = this.#db.prepare('SELECT * FROM api_tokens WHERE id = ?').get(id) as ApiTokenRow | undefined;
    return row ? this.#check(row, scope) : null;
  }

  #check(row: ApiTokenRow, scope: TokenScope): { token: ApiTokenRow; user: UserRow } | null {
    if (row.expires_at !== null && row.expires_at <= Date.now()) return null;
    if (!scopesOf(row).includes(scope)) return null;
    const user = this.#db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id) as UserRow | undefined;
    if (!user || user.disabled || user.must_change_password || !scopeAllowed(user, scope)) return null;
    return { token: row, user };
  }

  purgeExpired(): number {
    return Number(
      this.#db.prepare('DELETE FROM api_tokens WHERE expires_at IS NOT NULL AND expires_at <= ?').run(Date.now())
        .changes,
    );
  }
}
