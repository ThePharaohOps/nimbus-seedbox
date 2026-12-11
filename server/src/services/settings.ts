import type { Database } from '../db.ts';

/**
 * Réglages du panneau stockés en JSON dans la table `settings` (une clé par fonctionnalité).
 * Les valeurs secrètes sont chiffrées par l'appelant (SecretBox) avant d'arriver ici.
 */

/** Réglage enregistré, complété par les valeurs par défaut (illisible : valeurs par défaut). */
export function readSetting<T extends object>(db: Database, key: string, defaults: T): T {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  if (!row) return { ...defaults };
  try {
    return { ...defaults, ...(JSON.parse(row.value) as Partial<T>) };
  } catch {
    return { ...defaults };
  }
}

export function writeSetting(db: Database, key: string, value: object): void {
  db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).run(key, JSON.stringify(value), Date.now());
}
