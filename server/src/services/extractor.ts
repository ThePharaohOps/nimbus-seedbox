import fs from 'node:fs';
import path from 'node:path';
import type { FastifyBaseLogger } from 'fastify';
import type { Database } from '../db.ts';
import { HttpError, badRequest, conflict } from '../errors.ts';
import { ArchiveError, archiveBaseName, archiveSize, extractArchive } from '../lib/archives.ts';
import { toolAvailable } from '../lib/process.ts';
import type { FileService } from './files.ts';
import { ownerOf } from './ownership.ts';
import type { QbtTorrent } from './qbittorrent.ts';
import { readSetting, writeSetting } from './settings.ts';
import type { UserService } from './users.ts';

/**
 * Extraction d'archives, à la demande ou à la fin d'un téléchargement. L'archive reste en place :
 * le torrent continue d'être partagé. Une seule extraction à la fois ; la file est en base, elle
 * survit à un redémarrage du panneau.
 *
 * L'archive est d'abord extraite dans un dossier caché, puis le résultat est mis en place d'un
 * coup : une extraction interrompue ne laisse jamais de fichiers incomplets visibles.
 */

export type ExtractionState = 'queued' | 'running' | 'done' | 'failed';
export type ExtractionOrigin = 'auto' | 'manual';

export interface Extraction {
  id: number;
  /** Chemins relatifs au dossier des téléchargements. */
  source: string;
  destination: string | null;
  origin: ExtractionOrigin;
  state: ExtractionState;
  /** De 0 à 100. */
  progress: number;
  bytes: number;
  error: string | null;
  createdAt: number;
  finishedAt: number | null;
}

interface ExtractionRow {
  id: number;
  user_id: number;
  source: string;
  destination: string | null;
  origin: ExtractionOrigin;
  state: ExtractionState;
  bytes: number;
  error: string | null;
  created_at: number;
  finished_at: number | null;
}

export interface ExtractionSettings {
  /** Extraire les archives des téléchargements terminés. */
  auto: boolean;
}

export interface ExtractorOptions {
  db: Database;
  files: FileService;
  users: UserService;
  sevenZip: string;
  /** Espace restant du quota d'un compte (null : illimité). */
  quotaLeft: (userId: number) => number | null;
}

const SETTINGS_KEY = 'extraction';
const LIST_LIMIT = 50;
/** Espace disque toujours laissé libre. */
const DISK_MARGIN = 1024 ** 3;
/** Garde-fou de la recherche d'archives dans un torrent. */
const MAX_SCANNED = 20_000;

export class ExtractorService {
  readonly #options: ExtractorOptions;
  readonly #db: Database;
  readonly #progress = new Map<number, number>();
  readonly #doneListeners = new Set<() => void>();
  #log: FastifyBaseLogger | null = null;
  #abort: AbortController | null = null;
  #running = false;
  #available: Promise<boolean> | null = null;

  constructor(options: ExtractorOptions) {
    this.#options = options;
    this.#db = options.db;
  }

  /** 7-Zip est-il installé ? (vérifié une fois) */
  available(): Promise<boolean> {
    return (this.#available ??= toolAvailable(this.#options.sevenZip, ['i']));
  }

  /** Reprend les extractions en attente, et celles qu'un arrêt a interrompues. */
  start(log: FastifyBaseLogger): void {
    this.#log = log;
    this.#abort = new AbortController();
    this.#db.prepare("UPDATE extractions SET state = 'queued' WHERE state = 'running'").run();
    void this.#run();
  }

  stop(): void {
    this.#abort?.abort();
    this.#abort = null;
  }

  onDone(listener: () => void): void {
    this.#doneListeners.add(listener);
  }

  settings(): ExtractionSettings {
    return readSetting(this.#db, SETTINGS_KEY, { auto: false });
  }

  saveSettings(settings: ExtractionSettings): void {
    writeSetting(this.#db, SETTINGS_KEY, settings);
  }

  /** Extractions récentes d'un compte (null : toutes). */
  list(userId: number | null): Extraction[] {
    const rows = this.#db
      .prepare(`SELECT * FROM extractions WHERE ?1 IS NULL OR user_id = ?1 ORDER BY id DESC LIMIT ${LIST_LIMIT}`)
      .all(userId) as unknown as ExtractionRow[];
    return rows.map((row) => this.#view(row));
  }

  /** Met une archive en file (chemin absolu, déjà vérifié). */
  async enqueue(userId: number, archive: string, origin: ExtractionOrigin): Promise<Extraction> {
    if (!(await this.available())) {
      throw new HttpError(503, "L'extraction d'archives n'est pas disponible sur ce serveur", 'EXTRACTION_DISABLED');
    }
    if (archiveBaseName(path.basename(archive)) === null) {
      throw badRequest('Ce fichier n’est pas une archive prise en charge (RAR, ZIP, 7z ou TAR)', 'NOT_AN_ARCHIVE');
    }
    const source = this.#options.files.toRootPath(archive);
    const busy = this.#db
      .prepare(`SELECT 1 FROM extractions WHERE source = ? AND state IN ('queued', 'running')`)
      .get(source);
    if (busy) throw conflict("Cette archive est déjà en cours d'extraction");
    const { lastInsertRowid } = this.#db
      .prepare(`INSERT INTO extractions (user_id, source, origin, state, created_at) VALUES (?, ?, ?, 'queued', ?)`)
      .run(userId, source, origin, Date.now());
    void this.#run();
    return this.#view(this.#row(Number(lastInsertRowid))!);
  }

  /** Extrait les archives d'un torrent qui vient de se terminer, si l'option est activée. */
  onTorrentCompleted(torrent: QbtTorrent, log: FastifyBaseLogger): void {
    const owner = this.#options.users.findByUsername(ownerOf(torrent.category) ?? '');
    const content = this.#options.files.fromQbtPath(torrent.root_path || torrent.content_path);
    if (!this.settings().auto || !owner || !content) return;
    // Un torrent sans dossier est posé parmi d'autres fichiers : on n'extrait que les siens.
    if (content === this.#options.files.fromQbtPath(torrent.save_path)) return;
    void (async () => {
      for (const archive of await this.#findArchives(content)) await this.enqueue(owner.id, archive, 'auto');
    })().catch((error: unknown) =>
      log.warn({ err: error, torrent: torrent.name }, 'Extraction automatique impossible'),
    );
  }

  /** Espace occupé par les archives extraites d'un compte, tant que le résultat est là. */
  extractedBytes(userId: number): number {
    const rows = this.#db
      .prepare(`SELECT destination, bytes FROM extractions WHERE user_id = ? AND state = 'done'`)
      .all(userId) as { destination: string; bytes: number }[];
    return rows.reduce((sum, row) => sum + (this.#exists(row.destination) ? row.bytes : 0), 0);
  }

  /** Archives extraites et leur résultat, en chemins absolus. */
  outputs(): { source: string; destination: string }[] {
    const rows = this.#db.prepare(`SELECT source, destination FROM extractions WHERE state = 'done'`).all() as {
      source: string;
      destination: string;
    }[];
    return rows.map((row) => ({
      source: this.#absolute(row.source),
      destination: this.#absolute(row.destination),
    }));
  }

  /** Oublie les extractions dont il ne reste rien sur le disque, et les échecs de plus de 30 jours. */
  purge(): number {
    const rows = this.#db
      .prepare(`SELECT * FROM extractions WHERE state IN ('done', 'failed')`)
      .all() as unknown as ExtractionRow[];
    const limit = Date.now() - 30 * 86_400_000;
    const stale = rows.filter((row) =>
      row.state === 'done' ? !this.#exists(row.destination!) : (row.finished_at ?? 0) < limit,
    );
    for (const row of stale) this.#db.prepare('DELETE FROM extractions WHERE id = ?').run(row.id);
    return stale.length;
  }

  /** Traite la file jusqu'au bout, une archive après l'autre. */
  async #run(): Promise<void> {
    if (this.#running) return;
    this.#running = true;
    try {
      while (this.#abort) {
        const row = this.#db.prepare(`SELECT * FROM extractions WHERE state = 'queued' ORDER BY id LIMIT 1`).get() as
          ExtractionRow | undefined;
        if (!row) return;
        await this.#process(row, this.#abort.signal);
      }
    } catch (error) {
      this.#log?.error({ err: error }, "File d'extraction interrompue");
    } finally {
      this.#running = false;
    }
  }

  async #process(row: ExtractionRow, signal: AbortSignal): Promise<void> {
    this.#db.prepare(`UPDATE extractions SET state = 'running' WHERE id = ?`).run(row.id);
    try {
      const { destination, bytes } = await this.#extract(row, signal);
      this.#db
        .prepare(`UPDATE extractions SET state = 'done', destination = ?, bytes = ?, finished_at = ? WHERE id = ?`)
        .run(this.#options.files.toRootPath(destination), bytes, Date.now(), row.id);
      for (const listener of this.#doneListeners) listener();
    } catch (error) {
      // Arrêt du panneau : l'extraction reprendra du début au prochain démarrage.
      if (signal.aborted) return;
      if (!(error instanceof ArchiveError)) this.#log?.warn({ err: error, archive: row.source }, 'Extraction en échec');
      this.#db
        .prepare(`UPDATE extractions SET state = 'failed', error = ?, finished_at = ? WHERE id = ?`)
        .run(error instanceof ArchiveError ? error.message : 'Extraction impossible', Date.now(), row.id);
    } finally {
      this.#progress.delete(row.id);
    }
  }

  /** Extrait dans un dossier caché, effacé dans tous les cas avant d'annoncer le résultat. */
  async #extract(row: ExtractionRow, signal: AbortSignal): Promise<{ destination: string; bytes: number }> {
    const archive = this.#absolute(row.source);
    const parent = path.dirname(archive);
    const temporary = path.join(parent, `.extraction-${row.id}`);
    try {
      await fs.promises.rm(temporary, { recursive: true, force: true });
      if (!fs.existsSync(archive)) throw new ArchiveError('Archive introuvable');
      const bytes = await archiveSize(this.#options.sevenZip, archive);
      await this.#assertRoom(row.user_id, bytes);
      await extractArchive(this.#options.sevenZip, archive, temporary, {
        signal,
        onProgress: (percent) => this.#progress.set(row.id, percent),
      });
      const destination = await this.#install(temporary, parent, archiveBaseName(path.basename(archive))!);
      return { destination, bytes };
    } finally {
      await fs.promises.rm(temporary, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  async #assertRoom(userId: number, bytes: number): Promise<void> {
    const { free } = await this.#options.files.disk();
    if (bytes + DISK_MARGIN > free) throw new ArchiveError('Espace disque insuffisant pour extraire cette archive');
    const left = this.#options.quotaLeft(userId);
    if (left !== null && bytes > left)
      throw new ArchiveError('Quota de stockage insuffisant pour extraire cette archive');
  }

  /**
   * Met le résultat à sa place, à côté de l'archive : tel quel s'il tient en un seul fichier ou
   * dossier, sinon dans un dossier au nom de l'archive. Rien d'existant n'est écrasé.
   */
  async #install(temporary: string, parent: string, name: string): Promise<string> {
    const entries = await fs.promises.readdir(temporary);
    if (entries.length === 0) throw new ArchiveError('Archive vide');
    const [only] = entries;
    const single = entries.length === 1 && !only!.startsWith('.');
    const { name: stem, ext } = single ? path.parse(only!) : { name, ext: '' };
    for (let copy = 1; ; copy++) {
      const target = path.join(parent, `${stem}${copy > 1 ? ` (${copy})` : ''}${ext}`);
      if (fs.existsSync(target)) continue;
      await fs.promises.rename(single ? path.join(temporary, only!) : temporary, target);
      return target;
    }
  }

  async #findArchives(content: string): Promise<string[]> {
    const stat = await fs.promises.stat(content);
    const isArchive = (file: string) => archiveBaseName(path.basename(file)) !== null;
    if (stat.isFile()) return isArchive(content) ? [content] : [];
    const found: string[] = [];
    let scanned = 0;
    for await (const entry of await fs.promises.opendir(content, { recursive: true })) {
      if (++scanned > MAX_SCANNED) break;
      const file = path.join(entry.parentPath, entry.name);
      if (entry.isFile() && isArchive(file)) found.push(file);
    }
    return found.sort();
  }

  #absolute(relative: string): string {
    return path.join(this.#options.files.root, ...relative.split('/'));
  }

  #exists(relative: string): boolean {
    return fs.existsSync(this.#absolute(relative));
  }

  #row(id: number): ExtractionRow | undefined {
    return this.#db.prepare('SELECT * FROM extractions WHERE id = ?').get(id) as ExtractionRow | undefined;
  }

  #view(row: ExtractionRow): Extraction {
    return {
      id: row.id,
      source: row.source,
      destination: row.destination,
      origin: row.origin,
      state: row.state,
      progress: row.state === 'done' ? 100 : (this.#progress.get(row.id) ?? 0),
      bytes: row.bytes,
      error: row.error,
      createdAt: row.created_at,
      finishedAt: row.finished_at,
    };
  }
}
