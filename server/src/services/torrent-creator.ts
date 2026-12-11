import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { FastifyBaseLogger } from 'fastify';
import type { AppContext } from '../context.ts';
import { HttpError, conflict, notFound } from '../errors.ts';
import { randomToken } from '../lib/crypto.ts';
import type { AuthUser } from '../plugins/auth.ts';
import { QbtError } from './qbittorrent.ts';
import { addTorrentsForUser } from './torrent-add.ts';

/**
 * Création de .torrent à partir d'un fichier ou d'un dossier de l'espace de l'utilisateur,
 * par qBittorrent 5 (`torrentcreator`). Le panneau suit la tâche, récupère le fichier puis
 * efface la tâche ; le .torrent reste téléchargeable une heure. Sur demande, le torrent est
 * ensuite partagé depuis les fichiers existants, dans la catégorie de l'utilisateur.
 */

export type CreationState = 'queued' | 'running' | 'done' | 'failed';

export interface CreationJob {
  id: string;
  name: string;
  state: CreationState;
  /** De 0 à 100. */
  progress: number;
  error: string | null;
  seed: boolean;
  /** Partage demandé mais refusé (quota atteint, torrent déjà présent…). */
  seedError: string | null;
  createdAt: number;
}

export interface CreationInput {
  /** Fichier ou dossier (chemin local, déjà vérifié dans l'espace de l'utilisateur). */
  source: string;
  private: boolean;
  trackers: string[];
  comment: string;
  seed: boolean;
}

interface Job extends CreationJob {
  userId: number;
  file: Buffer | null;
  finishedAt: number | null;
}

const KEEP_MS = 60 * 60_000;
const TIMEOUT_MS = 12 * 60 * 60_000;
const MAX_ACTIVE_PER_USER = 2;

const toPublic = ({ userId: _user, file: _file, finishedAt: _finished, ...job }: Job): CreationJob => job;

export class TorrentCreator {
  readonly #jobs = new Map<string, Job>();
  readonly #pollMs: number;

  constructor(options: { pollMs?: number } = {}) {
    this.#pollMs = options.pollMs ?? 1000;
  }

  async create(
    ctx: AppContext,
    user: AuthUser,
    input: CreationInput,
    origin: { ip: string; log: FastifyBaseLogger },
  ): Promise<CreationJob> {
    this.#purge();
    const active = [...this.#jobs.values()].filter(
      (job) => job.userId === user.id && (job.state === 'queued' || job.state === 'running'),
    );
    if (active.length >= MAX_ACTIVE_PER_USER) throw conflict('Deux créations au plus en même temps : patientez');
    let taskId: string;
    try {
      taskId = await ctx.qbt.createTorrent({
        sourcePath: ctx.files.toQbtPath(input.source),
        private: input.private,
        trackers: input.trackers,
        comment: input.comment,
      });
    } catch (error) {
      if (error instanceof QbtError && error.status === 404) {
        throw new HttpError(501, 'Créer des torrents demande qBittorrent 5 ou plus récent', 'UNSUPPORTED');
      }
      if (error instanceof QbtError && error.status === 409) throw conflict('qBittorrent crée déjà trop de torrents');
      throw error;
    }
    const job: Job = {
      id: randomToken(12),
      userId: user.id,
      name: path.basename(input.source),
      state: 'queued',
      progress: 0,
      error: null,
      seed: input.seed,
      seedError: null,
      createdAt: Date.now(),
      file: null,
      finishedAt: null,
    };
    this.#jobs.set(job.id, job);
    void this.#follow(ctx, user, job, taskId, input, origin);
    return toPublic(job);
  }

  get(userId: number, id: string): CreationJob {
    return toPublic(this.#owned(userId, id));
  }

  file(userId: number, id: string): { name: string; data: Buffer } {
    const job = this.#owned(userId, id);
    if (!job.file) throw conflict('Le .torrent n’est pas encore prêt');
    return { name: `${job.name}.torrent`, data: job.file };
  }

  #owned(userId: number, id: string): Job {
    this.#purge();
    const job = this.#jobs.get(id);
    if (!job || job.userId !== userId) throw notFound('Création introuvable');
    return job;
  }

  /**
   * Suit la tâche jusqu'au bout, récupère le .torrent et efface la tâche, puis partage si
   * demandé. La création n'est « terminée » qu'une fois le partage tenté.
   */
  async #follow(
    ctx: AppContext,
    user: AuthUser,
    job: Job,
    taskId: string,
    input: CreationInput,
    origin: { ip: string; log: FastifyBaseLogger },
  ): Promise<void> {
    try {
      const deadline = Date.now() + TIMEOUT_MS;
      for (;;) {
        const task = await ctx.qbt.torrentCreatorStatus(taskId);
        if (!task) throw new Error('tâche disparue de qBittorrent');
        if (task.status === 'Failed') throw new Error(task.errorMessage || 'création impossible');
        if (task.status === 'Finished') break;
        job.state = task.status === 'Running' ? 'running' : 'queued';
        job.progress = task.progress ?? job.progress;
        if (Date.now() > deadline) throw new Error('délai dépassé');
        await sleep(this.#pollMs);
      }
      job.file = await ctx.qbt.torrentCreatorFile(taskId);
    } catch (error) {
      job.state = 'failed';
      job.error = error instanceof Error ? error.message : String(error);
      origin.log.warn({ reason: job.error, user: user.username }, 'Création de torrent impossible');
    } finally {
      await ctx.qbt.deleteTorrentCreatorTask(taskId).catch(() => undefined);
    }
    if (job.file) {
      if (job.seed) await this.#seed(ctx, user, job, input, origin.ip);
      job.progress = 100;
      job.state = 'done';
    }
    job.finishedAt = Date.now();
  }

  async #seed(ctx: AppContext, user: AuthUser, job: Job, input: CreationInput, ip: string): Promise<void> {
    try {
      await addTorrentsForUser(
        ctx,
        user,
        {
          stopped: false,
          urls: [],
          files: [{ name: `${job.name}.torrent`, data: job.file! }],
          seedFrom: ctx.files.toQbtPath(path.dirname(input.source)),
        },
        { ip, source: 'creator' },
      );
    } catch (error) {
      job.seedError = error instanceof Error ? error.message : String(error);
    }
  }

  #purge(): void {
    const now = Date.now();
    for (const [id, job] of this.#jobs) {
      if (job.finishedAt !== null && now - job.finishedAt > KEEP_MS) this.#jobs.delete(id);
    }
  }
}
