import type { Database } from '../db.ts';

export type AuditAction =
  | 'auth.login'
  | 'auth.login_failed'
  | 'auth.logout'
  | 'auth.password_changed'
  | 'auth.2fa_enabled'
  | 'auth.2fa_disabled'
  | 'auth.recovery_codes_regenerated'
  | 'auth.recovery_code_used'
  | 'auth.session_revoked'
  | 'auth.passkey_added'
  | 'auth.passkey_removed'
  | 'auth.token_created'
  | 'auth.token_revoked'
  | 'user.created'
  | 'user.updated'
  | 'user.deleted'
  | 'invitation.created'
  | 'invitation.revoked'
  | 'invitation.accepted'
  | 'torrent.added'
  | 'torrent.deleted'
  | 'torrent.trackers_updated'
  | 'torrent.trackers_replaced'
  | 'file.deleted'
  | 'file.renamed'
  | 'file.moved'
  | 'file.extracted'
  | 'share.created'
  | 'share.revoked'
  | 'share.downloaded'
  | 'settings.updated'
  | 'settings.notifications_updated'
  | 'rss.feed_added'
  | 'rss.feed_removed'
  | 'rss.rule_saved'
  | 'rss.rule_removed'
  | 'settings.updates_updated'
  | 'settings.seeding_updated'
  | 'settings.backups_updated'
  | 'settings.cloud_updated'
  | 'settings.extraction_updated'
  | 'settings.library_updated'
  | 'backup.created'
  | 'backup.deleted'
  | 'backup.downloaded'
  | 'backup.restored'
  | 'update.requested'
  | 'update.installed'
  | 'update.failed';

export interface AuditEntry {
  id: number;
  ts: number;
  userId: number | null;
  username: string | null;
  action: AuditAction;
  target: string | null;
  ip: string | null;
  details: Record<string, unknown> | null;
}

interface AuditRow {
  id: number;
  ts: number;
  user_id: number | null;
  username: string | null;
  action: AuditAction;
  target: string | null;
  ip: string | null;
  details: string | null;
}

export interface AuditInput {
  action: AuditAction;
  userId?: number | null;
  username?: string | null;
  target?: string | null;
  ip?: string | null;
  details?: Record<string, unknown>;
}

/** Journal d'audit : qui a fait quoi, quand et d'où. Conservé AUDIT_RETENTION_DAYS jours. */
export class AuditService {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  record(input: AuditInput): void {
    this.#db
      .prepare(
        'INSERT INTO audit_log (ts, user_id, username, action, target, ip, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        Date.now(),
        input.userId ?? null,
        input.username ?? null,
        input.action,
        input.target?.slice(0, 500) ?? null,
        input.ip ?? null,
        input.details ? JSON.stringify(input.details) : null,
      );
  }

  list(options: { limit: number; before?: number; action?: string; userId?: number }): AuditEntry[] {
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (options.before) {
      where.push('id < ?');
      params.push(options.before);
    }
    if (options.action) {
      where.push('action LIKE ?');
      params.push(`${options.action}%`);
    }
    if (options.userId) {
      where.push('user_id = ?');
      params.push(options.userId);
    }
    const sql = `SELECT * FROM audit_log ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`;
    const rows = this.#db.prepare(sql).all(...params, options.limit) as unknown as AuditRow[];
    return rows.map((row) => ({
      id: row.id,
      ts: row.ts,
      userId: row.user_id,
      username: row.username,
      action: row.action,
      target: row.target,
      ip: row.ip,
      details: row.details ? (JSON.parse(row.details) as Record<string, unknown>) : null,
    }));
  }

  purgeOlderThan(days: number): number {
    const result = this.#db.prepare('DELETE FROM audit_log WHERE ts < ?').run(Date.now() - days * 86_400_000);
    return Number(result.changes);
  }
}
