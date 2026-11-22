import type { Database } from '../db.ts';
import { randomToken, sha256, type SecretBox } from '../lib/crypto.ts';

export interface ShareRow {
  id: string;
  token_hash: string;
  token_enc: string;
  user_id: number;
  path: string;
  name: string;
  is_dir: number;
  created_at: number;
  expires_at: number | null;
  max_downloads: number | null;
  download_count: number;
  last_download_at: number | null;
}

export interface PublicShare {
  id: string;
  url: string;
  path: string;
  name: string;
  isDir: boolean;
  createdAt: number;
  expiresAt: number | null;
  maxDownloads: number | null;
  downloadCount: number;
  lastDownloadAt: number | null;
  active: boolean;
  owner?: string;
}

export function shareIsActive(row: ShareRow, now = Date.now()): boolean {
  if (row.expires_at !== null && row.expires_at <= now) return false;
  if (row.max_downloads !== null && row.download_count >= row.max_downloads) return false;
  return true;
}

/**
 * Liens de partage publics, révocables, avec expiration et nombre de téléchargements
 * maximal. Le jeton (256 bits) n'est stocké que haché pour la recherche, et chiffré pour
 * permettre de recopier le lien depuis l'interface.
 */
export class ShareService {
  readonly #db: Database;
  readonly #box: SecretBox;

  constructor(db: Database, box: SecretBox) {
    this.#db = db;
    this.#box = box;
  }

  create(input: {
    userId: number;
    path: string;
    name: string;
    isDir: boolean;
    expiresAt: number | null;
    maxDownloads: number | null;
  }): ShareRow {
    const token = randomToken(32);
    const id = randomToken(9);
    this.#db
      .prepare(
        `INSERT INTO shares (id, token_hash, token_enc, user_id, path, name, is_dir, created_at, expires_at, max_downloads)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        sha256(token),
        this.#box.seal(token),
        input.userId,
        input.path,
        input.name,
        input.isDir ? 1 : 0,
        Date.now(),
        input.expiresAt,
        input.maxDownloads,
      );
    return this.#db.prepare('SELECT * FROM shares WHERE id = ?').get(id) as unknown as ShareRow;
  }

  token(row: ShareRow): string {
    return this.#box.open(row.token_enc);
  }

  list(userId: number | null): (ShareRow & { owner: string })[] {
    const sql = `SELECT shares.*, users.username AS owner FROM shares JOIN users ON users.id = shares.user_id
                 ${userId === null ? '' : 'WHERE shares.user_id = ?'} ORDER BY shares.created_at DESC`;
    const statement = this.#db.prepare(sql);
    return (userId === null ? statement.all() : statement.all(userId)) as unknown as (ShareRow & { owner: string })[];
  }

  findByToken(token: string): ShareRow | undefined {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return undefined;
    return this.#db.prepare('SELECT * FROM shares WHERE token_hash = ?').get(sha256(token)) as ShareRow | undefined;
  }

  findById(id: string): ShareRow | undefined {
    return this.#db.prepare('SELECT * FROM shares WHERE id = ?').get(id) as ShareRow | undefined;
  }

  revoke(id: string): void {
    this.#db.prepare('DELETE FROM shares WHERE id = ?').run(id);
  }

  /** Incrémente le compteur de façon atomique ; faux si la limite est déjà atteinte. */
  registerDownload(id: string): boolean {
    const result = this.#db
      .prepare(
        `UPDATE shares SET download_count = download_count + 1, last_download_at = ?
         WHERE id = ? AND (max_downloads IS NULL OR download_count < max_downloads)`,
      )
      .run(Date.now(), id);
    return Number(result.changes) === 1;
  }

  purgeExpired(): number {
    // Les liens expirés sont conservés 30 jours pour l'historique, puis supprimés.
    const result = this.#db
      .prepare('DELETE FROM shares WHERE expires_at IS NOT NULL AND expires_at < ?')
      .run(Date.now() - 30 * 86_400_000);
    return Number(result.changes);
  }
}
