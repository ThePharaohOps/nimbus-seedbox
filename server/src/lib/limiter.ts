interface Entry {
  failures: number;
  windowStart: number;
  blockedUntil: number;
}

/**
 * Limiteur d'échecs en mémoire (connexion, 2FA). Après `max` échecs dans la fenêtre,
 * la clé est bloquée pendant `blockMs`.
 */
export class AttemptLimiter {
  readonly #entries = new Map<string, Entry>();
  readonly #max: number;
  readonly #windowMs: number;
  readonly #blockMs: number;

  constructor(options: { max: number; windowMs: number; blockMs: number }) {
    this.#max = options.max;
    this.#windowMs = options.windowMs;
    this.#blockMs = options.blockMs;
  }

  /** Millisecondes avant de pouvoir réessayer (0 = autorisé). */
  retryAfter(key: string, now = Date.now()): number {
    const entry = this.#entries.get(key);
    return entry && entry.blockedUntil > now ? entry.blockedUntil - now : 0;
  }

  /** Enregistre un échec ; renvoie `true` si cet échec vient de déclencher un blocage. */
  fail(key: string, now = Date.now()): boolean {
    let entry = this.#entries.get(key);
    if (!entry || now - entry.windowStart > this.#windowMs) {
      entry = { failures: 0, windowStart: now, blockedUntil: entry?.blockedUntil ?? 0 };
      this.#entries.set(key, entry);
    }
    entry.failures += 1;
    let blocked = false;
    if (entry.failures >= this.#max) {
      entry.blockedUntil = now + this.#blockMs;
      entry.failures = 0;
      entry.windowStart = now;
      blocked = true;
    }
    if (this.#entries.size > 10_000) this.#prune(now);
    return blocked;
  }

  reset(key: string): void {
    this.#entries.delete(key);
  }

  #prune(now: number): void {
    for (const [key, entry] of this.#entries) {
      if (entry.blockedUntil <= now && now - entry.windowStart > this.#windowMs) this.#entries.delete(key);
    }
  }
}
