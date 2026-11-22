import { randomToken, sha256 } from '../lib/crypto.ts';

interface Challenge {
  userId: number;
  expiresAt: number;
  attempts: number;
}

const TTL_MS = 5 * 60_000;
const MAX_ATTEMPTS = 5;

/**
 * Défis de connexion en attente de second facteur. Le mot de passe a été vérifié ; il reste
 * à fournir un code TOTP (ou de secours) dans les 5 minutes, en 5 essais au plus.
 */
export class ChallengeStore {
  readonly #challenges = new Map<string, Challenge>();

  create(userId: number): string {
    this.#prune();
    const token = randomToken(32);
    this.#challenges.set(sha256(token), { userId, expiresAt: Date.now() + TTL_MS, attempts: 0 });
    return token;
  }

  get(token: string): Challenge | undefined {
    const key = sha256(token);
    const challenge = this.#challenges.get(key);
    if (!challenge) return undefined;
    if (challenge.expiresAt <= Date.now()) {
      this.#challenges.delete(key);
      return undefined;
    }
    return challenge;
  }

  /** Enregistre un échec ; retourne le nombre d'essais restants. */
  fail(token: string): number {
    const key = sha256(token);
    const challenge = this.#challenges.get(key);
    if (!challenge) return 0;
    challenge.attempts += 1;
    const remaining = MAX_ATTEMPTS - challenge.attempts;
    if (remaining <= 0) this.#challenges.delete(key);
    return Math.max(0, remaining);
  }

  delete(token: string): void {
    this.#challenges.delete(sha256(token));
  }

  #prune(): void {
    const now = Date.now();
    for (const [key, challenge] of this.#challenges) {
      if (challenge.expiresAt <= now) this.#challenges.delete(key);
    }
  }
}
