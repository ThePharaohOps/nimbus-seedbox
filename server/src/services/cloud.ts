import fs from 'node:fs';
import path from 'node:path';
import type { FastifyBaseLogger } from 'fastify';
import type { Database } from '../db.ts';
import { HttpError, badRequest, conflict, notFound } from '../errors.ts';
import { PeriodicTask } from '../lib/periodic.ts';
import type { FileService } from './files.ts';
import { ownerOf } from './ownership.ts';
import type { QbtTorrent } from './qbittorrent.ts';
import { type RcloneClient, RcloneError } from './rclone.ts';
import { readSetting, writeSetting } from './settings.ts';
import type { UserService } from './users.ts';

/**
 * Envoi des téléchargements vers un stockage cloud (Google Drive, S3, SFTP…) par rclone.
 * Chaque envoi copie le contenu d'un torrent terminé vers `<remote>:<dossier>/<utilisateur>/…`,
 * à la demande ou automatiquement à la fin du téléchargement. Les fichiers locaux restent en
 * place (les règles de partage décident de leur suppression).
 *
 * Les envois sont enregistrés en base : la file d'attente survit aux redémarrages du panneau.
 * Deux copies au plus tournent en même temps ; rclone ignore les fichiers déjà présents et
 * identiques, une relance ne recopie donc que ce qui manque.
 */

export const UPLOAD_STATES = ['queued', 'running', 'done', 'failed', 'cancelled'] as const;
export type UploadState = (typeof UPLOAD_STATES)[number];
export type UploadOrigin = 'auto' | 'manual';

export interface CloudSettings {
  /** Remote rclone de destination (null : pas encore choisi). */
  remote: string | null;
  /** Dossier du remote ; chaque utilisateur y a son sous-dossier. Vide : racine du remote. */
  folder: string;
  /** Envoi automatique des téléchargements terminés. */
  auto: boolean;
}

export const DEFAULT_CLOUD_SETTINGS: CloudSettings = { remote: null, folder: 'nimbus', auto: false };

export interface CloudStatus {
  /** Option activée sur le serveur (docker-compose.rclone.yml). */
  enabled: boolean;
  connected: boolean;
  version: string | null;
  remotes: string[];
  error: string | null;
}

export interface CloudUpload {
  id: number;
  userId: number;
  username: string;
  hash: string;
  name: string;
  destination: string;
  origin: UploadOrigin;
  state: UploadState;
  bytes: number;
  totalBytes: number;
  /** Octets/s pendant la copie, 0 sinon. */
  speed: number;
  error: string | null;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
}

interface UploadRow {
  id: number;
  user_id: number;
  username: string;
  hash: string;
  name: string;
  source: string;
  is_dir: number;
  destination: string;
  origin: UploadOrigin;
  state: UploadState;
  job_id: number | null;
  bytes: number;
  total_bytes: number;
  error: string | null;
  created_at: number;
  started_at: number | null;
  finished_at: number | null;
}

/** Nom de remote rclone : lettres, chiffres, « _ - . + @ » et espaces (pas au début ni à la fin). */
export const REMOTE_NAME_RE = /^[\p{L}\p{N}_.+@](?:[\p{L}\p{N}_.+@ -]{0,62}[\p{L}\p{N}_.+@-])?$/u;

const SETTINGS_KEY = 'cloud';
const INTERVAL_MS = 5_000;
const MAX_RUNNING = 2;
const HISTORY_MS = 30 * 86_400_000;
const LIST_LIMIT = 200;
const INTERRUPTED = "Suivi interrompu (rclone a redémarré) : relancez l'envoi";

const SELECT = `SELECT c.*, u.username FROM cloud_uploads c JOIN users u ON u.id = c.user_id`;
const groupOf = (id: number) => `nimbus-upload-${id}`;

export interface CloudServiceOptions {
  db: Database;
  files: FileService;
  users: UserService;
  /** null : option non activée. */
  rclone: RcloneClient | null;
  /** Dossier des téléchargements tel que rclone le voit (dans son conteneur). */
  rcloneRoot: string;
  /** Intervalle de suivi des copies. */
  intervalMs?: number;
}

export class CloudService {
  readonly #db: Database;
  readonly #files: FileService;
  readonly #users: UserService;
  readonly #rclone: RcloneClient | null;
  readonly #rcloneRoot: string;
  readonly #task: PeriodicTask;
  /** Débit des copies en cours, relevé à chaque passage. */
  readonly #speeds = new Map<number, number>();
  #unreachable: string | null = null;

  constructor(options: CloudServiceOptions) {
    this.#db = options.db;
    this.#files = options.files;
    this.#users = options.users;
    this.#rclone = options.rclone;
    this.#rcloneRoot = options.rcloneRoot;
    this.#task = new PeriodicTask('Envoi vers le cloud', options.intervalMs ?? INTERVAL_MS, (log) =>
      this.#process(log),
    );
  }

  get enabled(): boolean {
    return this.#rclone !== null;
  }

  start(log: FastifyBaseLogger): void {
    if (this.#rclone) this.#task.start(log);
  }

  stop(): void {
    this.#task.stop();
  }

  /** Suit les copies en cours et lance les suivantes, tout de suite. */
  run(): Promise<void> {
    return this.#task.run();
  }

  settings(): CloudSettings {
    return readSetting(this.#db, SETTINGS_KEY, DEFAULT_CLOUD_SETTINGS);
  }

  /** Enregistre les réglages ; le remote choisi doit exister dans la configuration de rclone. */
  async saveSettings(settings: CloudSettings): Promise<void> {
    const rclone = this.#require();
    if (settings.remote !== null && !(await this.#remotes(rclone)).includes(settings.remote)) {
      throw badRequest(`Remote rclone inconnu : ${settings.remote}`);
    }
    writeSetting(this.#db, SETTINGS_KEY, settings);
  }

  async status(): Promise<CloudStatus> {
    if (!this.#rclone) return { enabled: false, connected: false, version: null, remotes: [], error: null };
    try {
      const [version, remotes] = await Promise.all([this.#rclone.version(), this.#rclone.listRemotes()]);
      return { enabled: true, connected: true, version, remotes, error: null };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { enabled: true, connected: false, version: null, remotes: [], error: message };
    }
  }

  /** Vérifie que les envois sont possibles (option activée, destination choisie). */
  assertReady(): CloudSettings & { remote: string } {
    this.#require();
    const settings = this.settings();
    if (!settings.remote) throw conflict("Aucun stockage cloud n'est configuré", 'CLOUD_NOT_CONFIGURED');
    return { ...settings, remote: settings.remote };
  }

  /** Met en file l'envoi d'un torrent terminé, appartenant à un utilisateur du panneau. */
  async enqueue(torrent: QbtTorrent, origin: UploadOrigin): Promise<CloudUpload> {
    const { remote, folder } = this.assertReady();
    if (torrent.progress < 1) throw conflict("Le téléchargement n'est pas terminé");
    const owner = this.#users.findByUsername(ownerOf(torrent.category) ?? '');
    if (!owner) throw notFound('Torrent introuvable');

    const local = this.#files.fromQbtPath(torrent.content_path);
    const relative = local === null ? null : this.#files.relative(this.#files.userDir(owner.username), local);
    if (!local || !relative) throw conflict("Les fichiers de ce torrent sont hors de l'espace de l'utilisateur");
    const stat = await fs.promises.stat(local).catch(() => null);
    if (!stat) throw notFound('Fichiers introuvables');
    if (
      this.#db
        .prepare(`SELECT 1 FROM cloud_uploads WHERE hash = ? AND state IN ('queued', 'running')`)
        .get(torrent.hash)
    ) {
      throw conflict("Ce torrent est déjà en cours d'envoi");
    }

    const { lastInsertRowid } = this.#db
      .prepare(
        `INSERT INTO cloud_uploads (user_id, hash, name, source, is_dir, destination, origin, state, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?)`,
      )
      .run(
        owner.id,
        torrent.hash,
        torrent.name,
        this.#files.relative(this.#files.root, local)!,
        stat.isDirectory() ? 1 : 0,
        `${remote}:${[folder, owner.username, relative].filter(Boolean).join('/')}`,
        origin,
        Date.now(),
      );
    void this.run();
    return this.get(Number(lastInsertRowid))!;
  }

  /** Envoi automatique à la fin d'un téléchargement, s'il est activé. */
  onTorrentCompleted(torrent: QbtTorrent, log: FastifyBaseLogger): void {
    if (!this.#rclone || !ownerOf(torrent.category)) return;
    const { auto, remote } = this.settings();
    if (!auto || !remote) return;
    this.enqueue(torrent, 'auto').catch((error: unknown) => {
      log.warn({ err: error, torrent: torrent.name }, 'Envoi automatique vers le cloud impossible');
    });
  }

  get(id: number): CloudUpload | null {
    const row = this.#row(id);
    return row ? this.#toUpload(row) : null;
  }

  /** Envois les plus récents (d'un utilisateur, ou de tous). */
  list(userId: number | null): CloudUpload[] {
    const rows = this.#db
      .prepare(`${SELECT} WHERE ?1 IS NULL OR c.user_id = ?1 ORDER BY c.id DESC LIMIT ${LIST_LIMIT}`)
      .all(userId) as unknown as UploadRow[];
    return rows.map((row) => this.#toUpload(row));
  }

  /** Nombre d'envois par état (métriques). */
  counts(): Record<UploadState, number> {
    const counts = Object.fromEntries(UPLOAD_STATES.map((state) => [state, 0])) as Record<UploadState, number>;
    const rows = this.#db.prepare('SELECT state, COUNT(*) AS n FROM cloud_uploads GROUP BY state').all() as {
      state: UploadState;
      n: number;
    }[];
    for (const { state, n } of rows) counts[state] = n;
    return counts;
  }

  /** Annule un envoi en attente ou en cours. `userId` null : sans contrôle du propriétaire. */
  async cancel(id: number, userId: number | null): Promise<CloudUpload> {
    const row = this.#row(id);
    if (!row || (userId !== null && row.user_id !== userId)) throw notFound('Envoi introuvable');
    if (row.state !== 'queued' && row.state !== 'running') throw conflict('Cet envoi est déjà terminé');
    if (row.job_id !== null) {
      const rclone = this.#require();
      // Tâche déjà terminée ou oubliée par rclone : rien à arrêter.
      await rclone.stopJob(row.job_id).catch((error: unknown) => {
        if (!(error instanceof RcloneError) || error.status === undefined) throw error;
      });
    }
    this.#finish(row, 'cancelled', null);
    return this.get(id)!;
  }

  async #process(log: FastifyBaseLogger): Promise<void> {
    this.#db
      .prepare(`DELETE FROM cloud_uploads WHERE state NOT IN ('queued', 'running') AND finished_at < ?`)
      .run(Date.now() - HISTORY_MS);
    const active = this.#db
      .prepare(`${SELECT} WHERE c.state IN ('queued', 'running') ORDER BY c.id`)
      .all() as unknown as UploadRow[];
    if (active.length === 0) return;
    const rclone = this.#require();
    try {
      const running = active.filter((row) => row.state === 'running');
      if (running.length > 0) {
        const known = await rclone.jobIds();
        for (const row of running) await this.#follow(rclone, row, known);
      }
      const free = MAX_RUNNING - this.#countRunning();
      for (const row of active.filter((r) => r.state === 'queued').slice(0, Math.max(0, free))) {
        await this.#launch(rclone, row);
      }
      this.#unreachable = null;
    } catch (error) {
      // rclone arrêté : les envois attendent son retour, signalé une seule fois.
      if (!(error instanceof RcloneError) || error.status !== undefined) throw error;
      if (this.#unreachable !== error.message) log.warn({ reason: error.message }, 'Envois vers le cloud en attente');
      this.#unreachable = error.message;
    }
  }

  async #launch(rclone: RcloneClient, row: UploadRow): Promise<void> {
    if (!fs.existsSync(path.join(this.#files.root, ...row.source.split('/')))) {
      this.#finish(row, 'failed', 'Fichiers introuvables (torrent supprimé ?)');
      return;
    }
    let jobId: number;
    try {
      const source = { path: path.posix.join(this.#rcloneRoot, row.source), isDir: row.is_dir === 1 };
      jobId = await rclone.copy(source, row.destination, groupOf(row.id));
    } catch (error) {
      // Refus de rclone (remote supprimé, configuration invalide…) : échec de cet envoi seulement.
      if (!(error instanceof RcloneError) || error.status === undefined) throw error;
      this.#finish(row, 'failed', error.message);
      return;
    }
    const { changes } = this.#db
      .prepare(
        `UPDATE cloud_uploads SET state = 'running', job_id = ?, started_at = ? WHERE id = ? AND state = 'queued'`,
      )
      .run(jobId, Date.now(), row.id);
    // Annulé pendant le lancement : la copie tout juste démarrée est arrêtée.
    if (changes === 0) await rclone.stopJob(jobId).catch(() => undefined);
  }

  async #follow(rclone: RcloneClient, row: UploadRow, known: Set<number>): Promise<void> {
    if (row.job_id === null || !known.has(row.job_id)) {
      this.#finish(row, 'failed', INTERRUPTED);
      return;
    }
    const group = groupOf(row.id);
    const [job, stats] = await Promise.all([rclone.job(row.job_id), rclone.stats(group)]);
    this.#db
      .prepare(`UPDATE cloud_uploads SET bytes = ?, total_bytes = ? WHERE id = ?`)
      .run(stats.bytes, stats.totalBytes, row.id);
    this.#speeds.set(row.id, stats.speed);
    if (!job.finished) return;
    if (job.success) this.#finish(row, 'done', null);
    else this.#finish(row, 'failed', job.error || 'Échec de la copie');
    await rclone.forgetStats(group).catch(() => undefined);
  }

  /** Passe un envoi actif à un état final (sans effet s'il l'est déjà : annulation concurrente). */
  #finish(row: UploadRow, state: Exclude<UploadState, 'queued' | 'running'>, error: string | null): void {
    this.#speeds.delete(row.id);
    // Copie réussie : tout est à destination (rclone ne compte pas les fichiers déjà présents).
    const bytes = state === 'done' ? 'MAX(bytes, total_bytes)' : 'bytes';
    this.#db
      .prepare(
        `UPDATE cloud_uploads SET state = ?, error = ?, finished_at = ?, bytes = ${bytes}
         WHERE id = ? AND state IN ('queued', 'running')`,
      )
      .run(state, error, Date.now(), row.id);
  }

  #countRunning(): number {
    const { n } = this.#db.prepare(`SELECT COUNT(*) AS n FROM cloud_uploads WHERE state = 'running'`).get() as {
      n: number;
    };
    return n;
  }

  #row(id: number): UploadRow | undefined {
    return this.#db.prepare(`${SELECT} WHERE c.id = ?`).get(id) as UploadRow | undefined;
  }

  async #remotes(rclone: RcloneClient): Promise<string[]> {
    try {
      return await rclone.listRemotes();
    } catch (error) {
      throw new HttpError(503, error instanceof Error ? error.message : String(error), 'RCLONE_DOWN');
    }
  }

  #require(): RcloneClient {
    if (!this.#rclone)
      throw new HttpError(503, "L'envoi vers le cloud n'est pas activé sur ce serveur", 'CLOUD_DISABLED');
    return this.#rclone;
  }

  #toUpload(row: UploadRow): CloudUpload {
    return {
      id: row.id,
      userId: row.user_id,
      username: row.username,
      hash: row.hash,
      name: row.name,
      destination: row.destination,
      origin: row.origin,
      state: row.state,
      bytes: row.bytes,
      totalBytes: row.total_bytes,
      speed: row.state === 'running' ? (this.#speeds.get(row.id) ?? 0) : 0,
      error: row.error,
      createdAt: row.created_at,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
    };
  }
}
