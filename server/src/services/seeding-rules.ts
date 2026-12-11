import type { FastifyBaseLogger } from 'fastify';
import type { AppContext } from '../context.ts';
import type { Database } from '../db.ts';
import { PeriodicTask } from '../lib/periodic.ts';
import { categoryFor } from './ownership.ts';
import type { QbtTorrent } from './qbittorrent.ts';
import { statusOf } from './torrent-view.ts';

/**
 * Règles de partage de chaque utilisateur : une fois terminés, ses torrents sont arrêtés ou
 * supprimés dès qu'ils atteignent un ratio ou une durée de partage. Elles s'ajoutent aux
 * limites globales de qBittorrent (réglages du serveur) : la première atteinte s'applique.
 *
 * Comme pour les limites de qBittorrent, un torrent relancé à la main alors qu'il a déjà
 * atteint l'objectif est de nouveau arrêté au passage suivant.
 */

export const SEEDING_ACTIONS = ['stop', 'delete', 'delete_files'] as const;
export type SeedingAction = (typeof SEEDING_ACTIONS)[number];

export interface SeedingRule {
  enabled: boolean;
  /** Ratio (envoyé / reçu) à atteindre ; null : pas de critère de ratio. */
  ratio: number | null;
  /** Jours de partage à atteindre ; null : pas de critère de durée. */
  days: number | null;
  action: SeedingAction;
}

export const DEFAULT_RULE: SeedingRule = { enabled: false, ratio: 2, days: null, action: 'stop' };

const INTERVAL_MS = 60_000;

interface RuleRow {
  user_id: number;
  enabled: number;
  ratio: number | null;
  days: number | null;
  action: SeedingAction;
}

const toRule = (row: RuleRow): SeedingRule => ({
  enabled: row.enabled === 1,
  ratio: row.ratio,
  days: row.days,
  action: row.action,
});

/**
 * Torrents qui ont atteint l'objectif de la règle. Seuls les torrents terminés et en partage
 * sont concernés ; pour une suppression, les torrents terminés déjà arrêtés aussi.
 */
export function ruleTargets(rule: Omit<SeedingRule, 'enabled'>, torrents: QbtTorrent[]): QbtTorrent[] {
  const eligible = new Set(rule.action === 'stop' ? ['seeding', 'queued'] : ['seeding', 'queued', 'completed']);
  return torrents.filter(
    (t) =>
      t.progress >= 1 &&
      eligible.has(statusOf(t.state ?? '')) &&
      ((rule.ratio !== null && t.ratio >= rule.ratio) || (rule.days !== null && t.seeding_time >= rule.days * 86_400)),
  );
}

export class SeedingRuleService {
  readonly #db: Database;
  readonly #task: PeriodicTask;
  #ctx: AppContext | null = null;

  constructor(db: Database) {
    this.#db = db;
    this.#task = new PeriodicTask('Règles de partage', INTERVAL_MS, (log) =>
      this.#ctx ? this.apply(this.#ctx, log) : Promise.resolve(),
    );
  }

  get(userId: number): SeedingRule {
    const row = this.#db.prepare('SELECT * FROM seeding_rules WHERE user_id = ?').get(userId) as RuleRow | undefined;
    return row ? toRule(row) : DEFAULT_RULE;
  }

  save(userId: number, rule: SeedingRule): void {
    this.#db
      .prepare(
        `INSERT INTO seeding_rules (user_id, enabled, ratio, days, action, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET enabled = excluded.enabled, ratio = excluded.ratio,
           days = excluded.days, action = excluded.action, updated_at = excluded.updated_at`,
      )
      .run(userId, rule.enabled ? 1 : 0, rule.ratio, rule.days, rule.action, Date.now());
    if (rule.enabled) void this.#task.run();
  }

  start(ctx: AppContext, log: FastifyBaseLogger): void {
    this.#ctx = ctx;
    this.#task.start(log);
  }

  stop(): void {
    this.#task.stop();
  }

  /** Applique les règles actives (un passage). Un compte en erreur n'empêche pas les autres. */
  async apply(ctx: AppContext, log: FastifyBaseLogger): Promise<void> {
    if (!ctx.sync.connected) return;
    const rows = this.#db
      .prepare(
        `SELECT r.*, u.username FROM seeding_rules r JOIN users u ON u.id = r.user_id
         WHERE r.enabled = 1 AND (r.ratio IS NOT NULL OR r.days IS NOT NULL)`,
      )
      .all() as unknown as (RuleRow & { username: string })[];
    let changed = false;
    for (const row of rows) {
      const rule = toRule(row);
      const targets = ruleTargets(rule, ctx.sync.list(categoryFor(row.username)));
      if (targets.length === 0) continue;
      const hashes = targets.map((t) => t.hash);
      try {
        if (rule.action === 'stop') {
          await ctx.qbt.control('stop', hashes);
        } else {
          const deleteFiles = rule.action === 'delete_files';
          await ctx.qbt.deleteTorrents(hashes, deleteFiles);
          ctx.audit.record({
            action: 'torrent.deleted',
            userId: row.user_id,
            username: row.username,
            ip: null,
            target: targets
              .slice(0, 5)
              .map((t) => t.name)
              .join(', '),
            details: { count: targets.length, deleteFiles, source: 'rule' },
          });
        }
        changed = true;
        log.info({ user: row.username, action: rule.action, count: targets.length }, 'Règle de partage appliquée');
      } catch (error) {
        log.warn({ err: error, user: row.username }, 'Règle de partage non appliquée');
      }
    }
    if (changed) await ctx.sync.refresh();
  }
}
