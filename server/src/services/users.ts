import type { Database } from '../db.ts';

export type Role = 'admin' | 'user';

export interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  role: Role;
  disabled: number;
  must_change_password: number;
  totp_secret: string | null;
  totp_pending_secret: string | null;
  totp_last_step: number;
  quota_bytes: number | null;
  created_at: number;
  updated_at: number;
  password_changed_at: number;
  last_login_at: number | null;
  last_login_ip: string | null;
  /** Débit maximal en octets/s (NULL : illimité). */
  download_limit: number | null;
  upload_limit: number | null;
}

export interface PublicUser {
  id: number;
  username: string;
  role: Role;
  disabled: boolean;
  mustChangePassword: boolean;
  twoFactorEnabled: boolean;
  quotaBytes: number | null;
  downloadLimit: number | null;
  uploadLimit: number | null;
  createdAt: number;
  lastLoginAt: number | null;
}

/** 3 à 32 caractères : minuscules, chiffres, « . », « _ », « - ». Sert aussi de nom de dossier. */
export const USERNAME_RE = /^[a-z0-9](?:[a-z0-9._-]{1,30})[a-z0-9]$/;

export function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    disabled: row.disabled === 1,
    mustChangePassword: row.must_change_password === 1,
    twoFactorEnabled: row.totp_secret !== null,
    quotaBytes: row.quota_bytes,
    downloadLimit: row.download_limit,
    uploadLimit: row.upload_limit,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
  };
}

type UserUpdate = Partial<
  Pick<
    UserRow,
    | 'password_hash'
    | 'role'
    | 'disabled'
    | 'must_change_password'
    | 'totp_secret'
    | 'totp_pending_secret'
    | 'totp_last_step'
    | 'quota_bytes'
    | 'download_limit'
    | 'upload_limit'
    | 'password_changed_at'
    | 'last_login_at'
    | 'last_login_ip'
  >
>;

const UPDATABLE = new Set<string>([
  'password_hash',
  'role',
  'disabled',
  'must_change_password',
  'totp_secret',
  'totp_pending_secret',
  'totp_last_step',
  'quota_bytes',
  'download_limit',
  'upload_limit',
  'password_changed_at',
  'last_login_at',
  'last_login_ip',
]);

export class UserService {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  count(): number {
    return (this.#db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
  }

  countActiveAdmins(): number {
    return (
      this.#db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled = 0").get() as { n: number }
    ).n;
  }

  findById(id: number): UserRow | undefined {
    return this.#db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
  }

  findByUsername(username: string): UserRow | undefined {
    return this.#db.prepare('SELECT * FROM users WHERE username = ?').get(username.toLowerCase()) as
      UserRow | undefined;
  }

  list(): UserRow[] {
    return this.#db.prepare('SELECT * FROM users ORDER BY role, username').all() as unknown as UserRow[];
  }

  create(input: {
    username: string;
    passwordHash: string;
    role: Role;
    quotaBytes: number | null;
    mustChangePassword: boolean;
    downloadLimit?: number | null;
    uploadLimit?: number | null;
  }): UserRow {
    const now = Date.now();
    const result = this.#db
      .prepare(
        `INSERT INTO users (username, password_hash, role, quota_bytes, must_change_password,
           download_limit, upload_limit, created_at, updated_at, password_changed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.username.toLowerCase(),
        input.passwordHash,
        input.role,
        input.quotaBytes,
        input.mustChangePassword ? 1 : 0,
        input.downloadLimit ?? null,
        input.uploadLimit ?? null,
        now,
        now,
        now,
      );
    return this.findById(Number(result.lastInsertRowid))!;
  }

  update(id: number, fields: UserUpdate): void {
    const entries = Object.entries(fields).filter(([key, value]) => UPDATABLE.has(key) && value !== undefined);
    if (entries.length === 0) return;
    const assignments = entries.map(([key]) => `${key} = ?`).join(', ');
    const values = entries.map(([, value]) => value as string | number | null);
    this.#db.prepare(`UPDATE users SET ${assignments}, updated_at = ? WHERE id = ?`).run(...values, Date.now(), id);
  }

  delete(id: number): void {
    this.#db.prepare('DELETE FROM users WHERE id = ?').run(id);
  }

  replaceRecoveryCodes(userId: number, hashes: string[]): void {
    this.#db.prepare('DELETE FROM recovery_codes WHERE user_id = ?').run(userId);
    const insert = this.#db.prepare('INSERT INTO recovery_codes (user_id, code_hash) VALUES (?, ?)');
    for (const hash of hashes) insert.run(userId, hash);
  }

  /** Consomme un code de secours ; retourne vrai s'il était valide et inutilisé. */
  consumeRecoveryCode(userId: number, hash: string): boolean {
    const result = this.#db
      .prepare('UPDATE recovery_codes SET used_at = ? WHERE user_id = ? AND code_hash = ? AND used_at IS NULL')
      .run(Date.now(), userId, hash);
    return Number(result.changes) === 1;
  }

  remainingRecoveryCodes(userId: number): number {
    return (
      this.#db
        .prepare('SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ? AND used_at IS NULL')
        .get(userId) as {
        n: number;
      }
    ).n;
  }
}
