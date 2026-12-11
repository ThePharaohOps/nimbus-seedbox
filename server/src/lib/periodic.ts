import type { FastifyBaseLogger } from 'fastify';

/**
 * Tâche de fond périodique : jamais deux passages en parallèle (une demande pendant un
 * passage en relance un seul juste après), erreurs consignées sans arrêter la boucle.
 */
export class PeriodicTask {
  readonly #name: string;
  readonly #intervalMs: number;
  readonly #task: (log: FastifyBaseLogger) => Promise<void>;
  #log: FastifyBaseLogger | null = null;
  #timer: NodeJS.Timeout | null = null;
  #running: Promise<void> | null = null;
  #next: Promise<void> | null = null;

  constructor(name: string, intervalMs: number, task: (log: FastifyBaseLogger) => Promise<void>) {
    this.#name = name;
    this.#intervalMs = intervalMs;
    this.#task = task;
  }

  start(log: FastifyBaseLogger, firstRunMs = this.#intervalMs): void {
    this.#log = log;
    this.#schedule(firstRunMs);
  }

  stop(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    this.#log = null;
  }

  /**
   * Lance un passage tout de suite (après un changement de réglage, par exemple). La promesse
   * se résout à la fin d'un passage commencé après l'appel : pendant un passage, les demandes
   * sont regroupées en un seul passage suivant.
   */
  run(): Promise<void> {
    if (!this.#running) return this.#pass();
    this.#next ??= this.#running.then(() => {
      this.#next = null;
      return this.#running ?? this.#pass();
    });
    return this.#next;
  }

  #pass(): Promise<void> {
    const log = this.#log;
    if (!log) return Promise.resolve();
    this.#running = this.#task(log)
      .catch((error: unknown) => {
        log.warn({ err: error }, `${this.#name} : passage en échec`);
      })
      .finally(() => {
        this.#running = null;
      });
    return this.#running;
  }

  #schedule(delayMs: number): void {
    this.#timer = setTimeout(() => {
      void this.run().finally(() => {
        if (this.#log) this.#schedule(this.#intervalMs);
      });
    }, delayMs);
    this.#timer.unref();
  }
}
