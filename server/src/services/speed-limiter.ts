import type { FastifyBaseLogger } from 'fastify';
import type { AppContext } from '../context.ts';
import { PeriodicTask } from '../lib/periodic.ts';
import { categoryFor } from './ownership.ts';
import type { QbtTorrent } from './qbittorrent.ts';
import { isStopped } from './torrent-view.ts';

/**
 * Débit maximal par utilisateur. qBittorrent ne connaît que des limites globales ou par
 * torrent : toutes les 10 secondes, le débit permis à chaque compte est réparti entre ses
 * torrents actifs, au plus près de ce dont chacun a besoin.
 *
 * Nimbus gère seul les limites par torrent : celles des comptes sans limite sont remises à
 * zéro (illimité). Les limites globales du serveur s'appliquent toujours en plus.
 */

const INTERVAL_MS = 10_000;
/** Part minimale d'un torrent actif, pour qu'il puisse démarrer. */
const MIN_RATE = 8 * 1024;
/** Marge accordée au-delà du débit actuel, pour laisser un torrent accélérer. */
const HEADROOM = 1.25;
/** Écart relatif en dessous duquel une limite n'est pas réécrite (moins d'appels à qBittorrent). */
const TOLERANCE = 0.1;
/** 0 signifie « illimité » pour qBittorrent : une limite appliquée vaut au moins 1 Kio/s. */
const FLOOR = 1024;

export type Direction = 'download' | 'upload';

const FIELDS = {
  download: { limit: 'dl_limit', speed: 'dlspeed' },
  upload: { limit: 'up_limit', speed: 'upspeed' },
} as const satisfies Record<Direction, { limit: keyof QbtTorrent; speed: keyof QbtTorrent }>;

/**
 * Partage équitable (max-min) d'un débit : chacun reçoit au plus sa demande, les plus
 * petites demandes d'abord ; le reliquat est ensuite réparti à parts égales. La somme ne
 * dépasse pas `budget` (sauf plancher de 1 Kio/s par torrent quand il y en a beaucoup).
 */
export function allocate(budget: number, demands: number[]): number[] {
  const shares = new Array<number>(demands.length).fill(0);
  const order = demands.map((_, index) => index).sort((a, b) => demands[a]! - demands[b]!);
  let remaining = budget;
  order.forEach((index, rank) => {
    shares[index] = Math.min(demands[index]!, remaining / (order.length - rank));
    remaining -= shares[index]!;
  });
  const bonus = remaining / Math.max(1, demands.length);
  return shares.map((share) => Math.max(FLOOR, Math.floor(share + bonus)));
}

/** Limites à écrire pour un compte : [torrent, nouvelle limite] (0 : illimité). */
export function planLimits(direction: Direction, limit: number | null, torrents: QbtTorrent[]): [string, number][] {
  const { limit: field, speed } = FIELDS[direction];
  if (limit === null) return torrents.filter((t) => t[field] > 0).map((t) => [t.hash, 0]);
  const active = torrents.filter((t) => !isStopped(t.state ?? '') && (direction === 'upload' || t.progress < 1));
  const shares = allocate(
    limit,
    active.map((t) => Math.max(MIN_RATE, (t[speed] ?? 0) * HEADROOM)),
  );
  return active
    .map((t, i) => [t, shares[i]!] as const)
    .filter(([t, share]) => t[field] <= 0 || Math.abs(share - t[field]) / t[field] > TOLERANCE)
    .map(([t, share]) => [t.hash, share]);
}

export class SpeedLimiter {
  readonly #task: PeriodicTask;
  #ctx: AppContext | null = null;

  constructor() {
    this.#task = new PeriodicTask('Limites de débit', INTERVAL_MS, (log) =>
      this.#ctx ? this.apply(this.#ctx, log) : Promise.resolve(),
    );
  }

  start(ctx: AppContext, log: FastifyBaseLogger): void {
    this.#ctx = ctx;
    this.#task.start(log, 5_000);
  }

  stop(): void {
    this.#task.stop();
  }

  /** Applique aussitôt une limite modifiée par un administrateur. */
  trigger(): void {
    void this.#task.run();
  }

  async apply(ctx: AppContext, log: FastifyBaseLogger): Promise<void> {
    if (!ctx.sync.connected) return;
    for (const user of ctx.users.list()) {
      const torrents = ctx.sync.list(categoryFor(user.username));
      for (const [direction, limit] of [
        ['download', user.download_limit],
        ['upload', user.upload_limit],
      ] as const) {
        const plan = planLimits(direction, limit, torrents);
        // Regroupées par valeur : un appel par limite distincte.
        const byValue = Map.groupBy(plan, ([, value]) => value);
        for (const [value, entries] of byValue) {
          const hashes = entries.map(([hash]) => hash);
          await ctx.qbt.setSpeedLimit(direction, hashes, value).catch((error: unknown) => {
            log.warn({ err: error, user: user.username, direction }, 'Limite de débit non appliquée');
          });
        }
      }
    }
  }
}
