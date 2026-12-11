import type { Database } from '../db.ts';
import { randomToken, sha256 } from '../lib/crypto.ts';
import type { UserRow } from './users.ts';

export interface SessionRow {
  id: string;
  public_id: string;
  user_id: number;
  created_at: number;
  last_seen_at: number;
  expires_at: number;
  ip: string | null;
  user_agent: string | null;
}

const TOUCH_INTERVAL_MS = 60_000;

/**
 * Sessions côté serveur. Le cookie ne contient qu'un jeton aléatoire de 256 bits ; la base
 * n'en stocke que l'empreinte SHA-256. Double expiration : inactivité et durée absolue.
 */
export class SessionService {
  readonly #db: Database;
  readonly #idleMs: number;
  readonly #maxMs: number;

  constructor(db: Database, options: { idleMs: number; maxMs: number }) {
    this.#db = db;
    this.#idleMs = options.idleMs;
    this.#maxMs = options.maxMs;
  }

  get maxAgeSeconds(): number {
    return Math.floor(this.#maxMs / 1000);
  }

  create(userId: number, meta: { ip: string; userAgent: string | undefined }): { token: string; session: SessionRow } {
    const token = randomToken(32);
    const now = Date.now();
    const session: SessionRow = {
      id: sha256(token),
      public_id: randomToken(9),
      user_id: userId,
      created_at: now,
      last_seen_at: now,
      expires_at: now + this.#maxMs,
      ip: meta.ip,
      user_agent: meta.userAgent?.slice(0, 300) ?? null,
    };
    this.#db
      .prepare(
        `INSERT INTO sessions (id, public_id, user_id, created_at, last_seen_at, expires_at, ip, user_agent)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(session.id, session.public_id, userId, now, now, session.expires_at, session.ip, session.user_agent);
    return { token, session };
  }

  /** Valide un jeton ; retourne la session et l'utilisateur, ou null. */
  validate(token: string, meta: { ip: string }): { session: SessionRow; user: UserRow } | null {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const id = sha256(token);
    const session = this.#db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as SessionRow | undefined;
    if (!session) return null;
    const now = Date.now();
    if (session.expires_at <= now || session.last_seen_at + this.#idleMs <= now) {
      this.#db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
      return null;
    }
    const user = this.#db.prepare('SELECT * FROM users WHERE id = ?').get(session.user_id) as UserRow | undefined;
    if (!user || user.disabled) {
      this.#db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
      return null;
    }
    if (now - session.last_seen_at > TOUCH_INTERVAL_MS) {
      this.#db.prepare('UPDATE sessions SET last_seen_at = ?, ip = ? WHERE id = ?').run(now, meta.ip, id);
      session.last_seen_at = now;
      session.ip = meta.ip;
    }
    return { session, user };
  }

  revoke(id: string): void {
    this.#db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
  }

  revokeByPublicId(userId: number, publicId: string): boolean {
    const result = this.#db.prepare('DELETE FROM sessions WHERE user_id = ? AND public_id = ?').run(userId, publicId);
    return Number(result.changes) > 0;
  }

  revokeAllForUser(userId: number, exceptId?: string): void {
    this.#db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(userId, exceptId ?? '');
  }

  listForUser(userId: number): SessionRow[] {
    return this.#db
      .prepare('SELECT * FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY last_seen_at DESC')
      .all(userId, Date.now()) as unknown as SessionRow[];
  }

  /** Sessions en cours : ni expirées, ni inactives depuis trop longtemps. */
  countActive(): number {
    const now = Date.now();
    const row = this.#db
      .prepare('SELECT COUNT(*) AS n FROM sessions WHERE expires_at > ? AND last_seen_at > ?')
      .get(now, now - this.#idleMs) as { n: number };
    return row.n;
  }

  purgeExpired(): number {
    const now = Date.now();
    const result = this.#db
      .prepare('DELETE FROM sessions WHERE expires_at <= ? OR last_seen_at <= ?')
      .run(now, now - this.#idleMs);
    return Number(result.changes);
  }
}
