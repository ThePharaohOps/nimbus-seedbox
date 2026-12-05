import type { FastifyBaseLogger } from 'fastify';
import type { AppContext } from '../context.ts';
import { HttpError } from '../errors.ts';
import type { AuthUser } from '../plugins/auth.ts';
import { addTorrentFromUrl, quotaReached } from './torrent-add.ts';
import type { UserRow } from './users.ts';

const INTERVAL_MS = 2 * 60_000;
const TRIGGER_DELAY_MS = 5_000;
/** Échecs passagers tolérés avant d'abandonner un article (marqué lu). */
const MAX_ATTEMPTS = 5;
/** Erreurs définitives : l'article est marqué lu, inutile de réessayer. */
const PERMANENT = new Set(['INVALID_URL', 'INVALID_MAGNET', 'ADD_FAILED', 'INVALID_TORRENT', 'FETCH_REJECTED']);

const toAuthUser = (row: UserRow): AuthUser => ({
  id: row.id,
  username: row.username,
  role: row.role,
  mustChangePassword: row.must_change_password === 1,
  quotaBytes: row.quota_bytes,
});

/**
 * Téléchargement automatique des flux RSS, fait par le panneau plutôt que par qBittorrent :
 * chaque lien est vérifié (adresses publiques, quota, cloisonnement) avant d'être ajouté,
 * avec les mêmes contrôles qu'un ajout manuel.
 *
 * Toutes les 2 minutes (et peu après l'enregistrement d'une règle), pour chaque compte actif :
 * - quota atteint : ses règles sont désactivées (bannière dans l'interface) ;
 * - sinon : les articles non lus retenus par ses règles actives sont ajoutés, puis marqués lus.
 */
export class RssAutoDownloader {
  #ctx: AppContext | null = null;
  #log: FastifyBaseLogger | null = null;
  #timer: NodeJS.Timeout | null = null;
  #soon: NodeJS.Timeout | null = null;
  #running: Promise<void> | null = null;
  /** Demande de passage arrivée pendant un passage : un autre suivra. */
  #again = false;
  /** Échecs passagers par article (« utilisateur:flux:article »). */
  readonly #attempts = new Map<string, number>();

  start(ctx: AppContext, log: FastifyBaseLogger): void {
    this.#ctx = ctx;
    this.#log = log;
    this.#timer = setInterval(() => void this.run(), INTERVAL_MS);
    this.#timer.unref();
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
    if (this.#soon) clearTimeout(this.#soon);
    this.#timer = this.#soon = null;
  }

  /** Lance un passage dans quelques secondes (après l'enregistrement d'une règle, par exemple). */
  trigger(): void {
    if (!this.#ctx || this.#soon) return;
    this.#soon = setTimeout(() => {
      this.#soon = null;
      void this.run();
    }, TRIGGER_DELAY_MS);
    this.#soon.unref();
  }

  /** Un passage complet ; jamais deux en parallèle (une demande en cours de route en relance un). */
  run(): Promise<void> {
    if (this.#running) {
      this.#again = true;
      return this.#running;
    }
    this.#running = this.#runOnce()
      .catch((error: unknown) => this.#log?.warn({ err: error }, 'Téléchargement automatique RSS'))
      .finally(() => {
        this.#running = null;
        if (this.#again) {
          this.#again = false;
          void this.run();
        }
      });
    return this.#running;
  }

  async #runOnce(): Promise<void> {
    const ctx = this.#ctx;
    if (!ctx || !ctx.sync.connected) return;
    const smart = await ctx.rss.smartSettings();
    for (const row of ctx.users.list()) {
      if (row.disabled) continue;
      const user = toAuthUser(row);
      try {
        await this.#runForUser(ctx, user, smart);
      } catch (error) {
        this.#log?.warn({ err: error, user: user.username }, 'Téléchargement automatique RSS');
      }
    }
  }

  async #runForUser(
    ctx: AppContext,
    user: AuthUser,
    smart: Awaited<ReturnType<AppContext['rss']['smartSettings']>>,
  ): Promise<void> {
    if (quotaReached(ctx, user)) {
      const disabled = await ctx.rss.disableRules(user.username);
      if (disabled) this.#log?.info({ user: user.username, rules: disabled }, 'Règles RSS désactivées : quota atteint');
      return;
    }
    for (const download of await ctx.rss.pending(user.username, smart)) {
      // Un passage peut durer : la règle ou le compte ont pu être désactivés entre-temps.
      if (ctx.users.findById(user.id)?.disabled || !(await ctx.rss.ruleEnabled(user.username, download.rule))) continue;
      const key = `${user.username}:${download.feed}:${download.article.id}`;
      try {
        await addTorrentFromUrl(
          ctx,
          user,
          download.article.url,
          { stopped: download.addPaused },
          {
            ip: null,
            source: 'rss',
          },
        );
        await ctx.rss.recordDownload(user.username, download);
        this.#attempts.delete(key);
        this.#log?.info(
          { user: user.username, rule: download.rule, title: download.article.title },
          'Ajout RSS automatique',
        );
      } catch (error) {
        const code = error instanceof HttpError ? error.code : null;
        if (code === 'QUOTA_EXCEEDED') {
          // Quota atteint en cours de route : règles désactivées, le reste attendra.
          await ctx.rss.disableRules(user.username);
          return;
        }
        // Échec définitif, ou passager mais répété : l'article est abandonné (marqué lu).
        const attempts = (this.#attempts.get(key) ?? 0) + 1;
        if ((code !== null && PERMANENT.has(code)) || attempts >= MAX_ATTEMPTS) {
          this.#attempts.delete(key);
          await ctx.rss.markRead(user.username, download.feed, download.article.id);
        } else {
          this.#attempts.set(key, attempts);
        }
        this.#log?.warn(
          { user: user.username, rule: download.rule, title: download.article.title, reason: (error as Error).message },
          'Article RSS non ajouté',
        );
      }
    }
  }
}
