import type { Database } from '../db.ts';

/**
 * Reprise de lecture : position de chaque utilisateur dans ses vidéos et ses sons, enregistrée
 * au fil de la lecture. Un fichier lu presque jusqu'au bout est marqué « vu » et repart du début.
 */

export interface PlaybackProgress {
  /** Position de reprise, en secondes (0 : depuis le début). */
  position: number;
  duration: number;
  watched: boolean;
}

export interface PlaybackEntry extends PlaybackProgress {
  /** Chemin relatif au dossier des téléchargements. */
  path: string;
  updatedAt: number;
}

interface PlaybackRow {
  path: string;
  position: number;
  duration: number;
  watched: number;
  updated_at: number;
}

/** En deçà, la lecture n'a pas vraiment commencé : rien à reprendre. */
const MIN_POSITION_S = 15;
/** Au-delà, il ne reste que le générique : le fichier est considéré comme vu. */
const WATCHED_RATIO = 0.95;

const toEntry = (row: PlaybackRow): PlaybackEntry => ({
  path: row.path,
  position: row.position,
  duration: row.duration,
  watched: row.watched === 1,
  updatedAt: row.updated_at,
});

export class PlaybackService {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  get(userId: number, path: string): PlaybackProgress | null {
    const row = this.#db.prepare('SELECT * FROM playback WHERE user_id = ? AND path = ?').get(userId, path) as
      PlaybackRow | undefined;
    return row ? toEntry(row) : null;
  }

  /** Enregistre la position atteinte. */
  save(userId: number, path: string, position: number, duration: number): PlaybackProgress {
    const watched = duration > 0 && position / duration >= WATCHED_RATIO;
    const resume = watched || position < MIN_POSITION_S ? 0 : position;
    // Déjà vu puis relancé : la marque « vu » reste, la nouvelle position aussi.
    this.#db
      .prepare(
        `INSERT INTO playback (user_id, path, position, duration, watched, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, path) DO UPDATE SET position = excluded.position, duration = excluded.duration,
           watched = MAX(watched, excluded.watched), updated_at = excluded.updated_at`,
      )
      .run(userId, path, resume, duration, watched ? 1 : 0, Date.now());
    return this.get(userId, path)!;
  }

  /** Marque un fichier comme vu, ou oublie tout à son sujet. */
  setWatched(userId: number, path: string, watched: boolean): void {
    if (!watched) {
      this.#db.prepare('DELETE FROM playback WHERE user_id = ? AND path = ?').run(userId, path);
      return;
    }
    this.#db
      .prepare(
        `INSERT INTO playback (user_id, path, watched, updated_at) VALUES (?, ?, 1, ?)
         ON CONFLICT(user_id, path) DO UPDATE SET position = 0, watched = 1, updated_at = excluded.updated_at`,
      )
      .run(userId, path, Date.now());
  }

  /** Lectures commencées et non terminées, la plus récente d'abord. */
  unfinished(userId: number, limit: number): PlaybackEntry[] {
    const rows = this.#db
      .prepare('SELECT * FROM playback WHERE user_id = ? AND position > 0 ORDER BY updated_at DESC LIMIT ?')
      .all(userId, limit) as unknown as PlaybackRow[];
    return rows.map(toEntry);
  }

  /** Progression des fichiers d'un dossier, par chemin. */
  inFolder(userId: number, folder: string): Map<string, PlaybackProgress> {
    const prefix = folder ? `${folder}/` : '';
    const rows = this.#db
      .prepare('SELECT * FROM playback WHERE user_id = ? AND substr(path, 1, ?) = ?')
      .all(userId, prefix.length, prefix) as unknown as PlaybackRow[];
    return new Map(rows.map((row) => [row.path, toEntry(row)]));
  }

  /** Oublie les lectures qui n'ont pas bougé depuis `days` jours. */
  purgeOlderThan(days: number): number {
    const result = this.#db.prepare('DELETE FROM playback WHERE updated_at < ?').run(Date.now() - days * 86_400_000);
    return Number(result.changes);
  }
}
