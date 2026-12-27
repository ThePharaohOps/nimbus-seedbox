import type { Database } from '../db.ts';
import { randomToken, sha256, type SecretBox } from '../lib/crypto.ts';

/**
 * Invitations : lien à usage unique avec lequel une personne crée elle-même son compte, au
 * quota et aux débits choisis par l'administrateur. Comme pour les partages, le jeton (256 bits)
 * n'est stocké que haché, et chiffré pour pouvoir recopier le lien.
 */

export interface InvitationRow {
  id: string;
  token_enc: string;
  created_by: number;
  note: string;
  quota_bytes: number | null;
  download_limit: number | null;
  upload_limit: number | null;
  created_at: number;
  expires_at: number;
  accepted_at: number | null;
  accepted_by: string | null;
}

export interface InvitationInput {
  createdBy: number;
  note: string;
  quotaBytes: number | null;
  downloadLimit: number | null;
  uploadLimit: number | null;
  expiresAt: number;
}

export const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export class InvitationService {
  readonly #db: Database;
  readonly #box: SecretBox;

  constructor(db: Database, box: SecretBox) {
    this.#db = db;
    this.#box = box;
  }

  create(input: InvitationInput): InvitationRow {
    const token = randomToken(32);
    const id = randomToken(9);
    this.#db
      .prepare(
        `INSERT INTO invitations (id, token_hash, token_enc, created_by, note, quota_bytes, download_limit,
           upload_limit, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        sha256(token),
        this.#box.seal(token),
        input.createdBy,
        input.note,
        input.quotaBytes,
        input.downloadLimit,
        input.uploadLimit,
        Date.now(),
        input.expiresAt,
      );
    return this.findById(id)!;
  }

  token(row: InvitationRow): string {
    return this.#box.open(row.token_enc);
  }

  list(): InvitationRow[] {
    return this.#db.prepare('SELECT * FROM invitations ORDER BY created_at DESC').all() as unknown as InvitationRow[];
  }

  findById(id: string): InvitationRow | undefined {
    return this.#db.prepare('SELECT * FROM invitations WHERE id = ?').get(id) as InvitationRow | undefined;
  }

  /**
   * Invitation encore utilisable : ni expirée, ni déjà acceptée, et créée par quelqu'un qui est
   * toujours administrateur (un compte désactivé ou rétrogradé n'invite plus personne).
   */
  findUsable(token: string): InvitationRow | undefined {
    return this.#db
      .prepare(
        `SELECT i.* FROM invitations i JOIN users u ON u.id = i.created_by
         WHERE i.token_hash = ? AND i.accepted_at IS NULL AND i.expires_at > ? AND u.role = 'admin' AND u.disabled = 0`,
      )
      .get(sha256(token), Date.now()) as InvitationRow | undefined;
  }

  /** Consomme l'invitation ; faux si elle vient de l'être (deux envois simultanés). */
  accept(id: string, username: string): boolean {
    const result = this.#db
      .prepare('UPDATE invitations SET accepted_at = ?, accepted_by = ? WHERE id = ? AND accepted_at IS NULL')
      .run(Date.now(), username, id);
    return Number(result.changes) === 1;
  }

  revoke(id: string): boolean {
    return Number(this.#db.prepare('DELETE FROM invitations WHERE id = ?').run(id).changes) === 1;
  }

  /** Les invitations acceptées ou expirées restent visibles 30 jours. */
  purge(): number {
    const limit = Date.now() - 30 * 86_400_000;
    const result = this.#db
      .prepare('DELETE FROM invitations WHERE expires_at < ? OR accepted_at < ?')
      .run(limit, limit);
    return Number(result.changes);
  }
}
