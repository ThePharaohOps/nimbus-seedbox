import type { FastifyBaseLogger } from 'fastify';
import type { QBittorrentClient, QbtCategory, QbtMainData, QbtServerState, QbtTorrent } from './qbittorrent.ts';

export interface SpeedSample {
  t: number;
  dl: number;
  ul: number;
}

const HISTORY_WINDOW_MS = 15 * 60_000;
export const GLOBAL_SCOPE = '*';

/**
 * Miroir en mémoire de l'état de qBittorrent, alimenté par l'API de synchronisation
 * incrémentale (`sync/maindata`) : une seule requête légère toutes les deux secondes, quel
 * que soit le nombre d'utilisateurs connectés. Conserve aussi l'historique des débits
 * (global et par utilisateur) pour les graphiques.
 */
export class TorrentSync {
  readonly torrents = new Map<string, QbtTorrent>();
  readonly categories = new Map<string, QbtCategory>();
  server: Partial<QbtServerState> = {};
  connected = false;
  lastError: string | null = null;
  lastSyncAt = 0;
  appVersion: string | null = null;
  apiVersion: string | null = null;

  readonly #client: QBittorrentClient;
  readonly #intervalMs: number;
  readonly #history = new Map<string, SpeedSample[]>();
  #rid = 0;
  #timer: NodeJS.Timeout | null = null;
  #running = false;
  #inFlight: Promise<void> | null = null;
  #failures = 0;
  #log: FastifyBaseLogger | null = null;
  #onConnect: (() => Promise<void>) | null = null;

  constructor(client: QBittorrentClient, options: { intervalMs: number }) {
    this.#client = client;
    this.#intervalMs = options.intervalMs;
  }

  /** Démarre la boucle. `onConnect` est appelé à chaque (re)connexion à qBittorrent. */
  start(log: FastifyBaseLogger, onConnect?: () => Promise<void>): void {
    this.#log = log;
    this.#onConnect = onConnect ?? null;
    this.#running = true;
    this.#schedule(0);
  }

  stop(): void {
    this.#running = false;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }

  /** Synchronise immédiatement (utile juste après une action utilisateur). */
  refresh(): Promise<void> {
    this.#inFlight ??= this.#tick().finally(() => {
      this.#inFlight = null;
    });
    return this.#inFlight;
  }

  #schedule(delayMs: number): void {
    if (!this.#running) return;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      void this.refresh().finally(() => {
        // Recul exponentiel quand qBittorrent est indisponible (max. 30 s).
        const backoff =
          this.#failures === 0 ? this.#intervalMs : Math.min(30_000, this.#intervalMs * 2 ** this.#failures);
        this.#schedule(backoff);
      });
    }, delayMs);
    this.#timer.unref();
  }

  async #tick(): Promise<void> {
    try {
      const data = await this.#client.mainData(this.#rid);
      this.#apply(data);
      if (!this.connected) {
        this.connected = true;
        this.lastError = null;
        [this.appVersion, this.apiVersion] = await Promise.all([this.#client.appVersion(), this.#client.apiVersion()]);
        this.#log?.info({ qbittorrent: this.appVersion, webapi: this.apiVersion }, 'Connecté à qBittorrent');
        await this.#onConnect?.().catch((error: unknown) => {
          this.#log?.error({ err: error }, 'Initialisation de qBittorrent incomplète');
        });
      }
      this.#failures = 0;
      this.lastSyncAt = Date.now();
      this.#recordHistory(this.lastSyncAt);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (this.connected || this.lastError !== message) {
        this.#log?.warn({ reason: message }, 'Synchronisation avec qBittorrent impossible');
      }
      this.#failures += 1;
      this.connected = false;
      this.lastError = message;
      this.#rid = 0; // état complet à la reconnexion
    }
  }

  #apply(data: QbtMainData): void {
    if (data.full_update) {
      this.torrents.clear();
      this.categories.clear();
      this.server = {};
    }
    for (const [hash, partial] of Object.entries(data.torrents ?? {})) {
      const previous = this.torrents.get(hash);
      this.torrents.set(hash, { ...previous, ...partial, hash } as QbtTorrent);
    }
    for (const hash of data.torrents_removed ?? []) this.torrents.delete(hash);
    for (const [name, partial] of Object.entries(data.categories ?? {})) {
      const previous = this.categories.get(name);
      this.categories.set(name, { savePath: '', ...previous, ...partial, name });
    }
    for (const name of data.categories_removed ?? []) this.categories.delete(name);
    if (data.server_state) this.server = { ...this.server, ...data.server_state };
    this.#rid = data.rid;
  }

  #recordHistory(now: number): void {
    const perCategory = new Map<string, { dl: number; ul: number }>();
    for (const name of this.categories.keys()) perCategory.set(name, { dl: 0, ul: 0 });
    for (const torrent of this.torrents.values()) {
      const total = perCategory.get(torrent.category) ?? { dl: 0, ul: 0 };
      total.dl += torrent.dlspeed ?? 0;
      total.ul += torrent.upspeed ?? 0;
      perCategory.set(torrent.category, total);
    }
    this.#push(GLOBAL_SCOPE, { t: now, dl: this.server.dl_info_speed ?? 0, ul: this.server.up_info_speed ?? 0 });
    for (const [category, total] of perCategory) this.#push(category, { t: now, ...total });
  }

  #push(key: string, sample: SpeedSample): void {
    let samples = this.#history.get(key);
    if (!samples) {
      samples = [];
      this.#history.set(key, samples);
    }
    samples.push(sample);
    const cutoff = sample.t - HISTORY_WINDOW_MS;
    let drop = 0;
    while (drop < samples.length && samples[drop]!.t < cutoff) drop++;
    if (drop) samples.splice(0, drop);
  }

  history(scope: string, since = 0): SpeedSample[] {
    const samples = this.#history.get(scope) ?? [];
    return since > 0 ? samples.filter((s) => s.t > since) : samples;
  }

  /** Torrents d'une catégorie (null = tous). */
  list(category: string | null): QbtTorrent[] {
    const all = [...this.torrents.values()];
    return category === null ? all : all.filter((t) => t.category === category);
  }
}
