import fs from 'node:fs';
import path from 'node:path';
import type { FastifyBaseLogger } from 'fastify';
import type { Database } from '../db.ts';
import { compareVersions, formatVersion, parseVersion } from '../lib/semver.ts';
import { readSetting, writeSetting } from './settings.ts';

/**
 * Mises à jour de Nimbus.
 *
 * Vérification : le panneau interroge l'API GitHub (dernière release publiée du dépôt) deux
 * fois par jour, ou à la demande, et prévient l'administrateur.
 *
 * Installation : jamais depuis le conteneur, qui n'a aucun accès à Docker (le socket Docker
 * vaut les droits root sur l'hôte). Elle est confiée à l'assistant `scripts/update.sh`, lancé
 * sur l'hôte par systemd (ou cron). Les deux communiquent par un dossier partagé
 * (`data/app/updates` sur l'hôte, `/data/updates` dans le conteneur) :
 *
 *   agent        écrit par l'assistant à chaque passage (date = signe de vie)
 *   status       état du dernier passage (clé=valeur), écrit par l'assistant
 *   update.log   journal du dernier passage, écrit par l'assistant
 *   request      déposé par le panneau : « mettre à jour maintenant » (contenu ignoré)
 *   auto         présent si les mises à jour automatiques sont activées
 *
 * L'assistant ne fait confiance à aucun contenu de ce dossier : il détermine lui-même la
 * version à installer (dernière release GitHub). Un panneau compromis ne peut donc, au pire,
 * que déclencher l'installation d'une version officielle.
 */

export interface ReleaseInfo {
  version: string;
  notes: string;
  url: string;
  publishedAt: number | null;
}

export const RUN_STATES = ['running', 'success', 'failed', 'rolled-back', 'up-to-date'] as const;
export type RunState = (typeof RUN_STATES)[number];

export interface UpdateRun {
  id: string;
  state: RunState;
  from: string | null;
  to: string | null;
  startedAt: number | null;
  finishedAt: number | null;
  /** Étape en échec (codes de l'assistant), traduite par l'interface. */
  code: string | null;
}

export interface UpdateSettings {
  /** Vérification automatique auprès de GitHub. */
  check: boolean;
  /** Installation automatique par l'assistant (chaque nuit). */
  auto: boolean;
}

export type CheckError = 'unreachable' | 'rate-limited' | 'no-release' | 'invalid-response';

export interface UpdateState {
  current: string;
  latest: ReleaseInfo | null;
  available: boolean;
  checkedAt: number | null;
  error: CheckError | null;
  settings: UpdateSettings;
  agent: { installed: boolean; lastSeen: number | null };
  pending: { since: number } | null;
  run: UpdateRun | null;
  repo: string;
}

interface Stored extends UpdateSettings {
  /** Dernière version signalée (une notification par version). */
  notified: string | null;
  /** Dernier passage de l'assistant consigné au journal d'audit. */
  recordedRun: string | null;
}

export interface UpdateEvents {
  available(release: ReleaseInfo): void;
  finished(run: UpdateRun): void;
}

const SETTINGS_KEY = 'updates';
const DEFAULTS: Stored = { check: true, auto: false, notified: null, recordedRun: null };
const CHECK_INTERVAL_MS = 12 * 3_600_000;
const FIRST_CHECK_DELAY_MS = 60_000;
const STATUS_INTERVAL_MS = 30_000;
const MANUAL_CHECK_MIN_MS = 60_000;
const AGENT_STALE_MS = 3 * 86_400_000;
/** Au-delà, un passage « en cours » est considéré comme interrompu. */
const RUN_STALE_MS = 2 * 3_600_000;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_NOTES = 20_000;
const MAX_LOG = 64 * 1024;
export const REPO_RE = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;

export class UpdateError extends Error {
  readonly code: 'UPDATER_MISSING' | 'UPDATE_RUNNING' | 'UPDATE_PENDING' | 'NO_UPDATE';
  constructor(code: UpdateError['code'], message: string) {
    super(message);
    this.code = code;
  }
}

/** Lit le fichier d'état de l'assistant ; toute valeur inattendue est ignorée. */
export function parseStatus(text: string): UpdateRun | null {
  const values = new Map<string, string>();
  for (const line of text.split('\n').slice(0, 20)) {
    const match = /^([a-z]{2,10})=(.{0,64})$/.exec(line.trim());
    if (match) values.set(match[1]!, match[2]!);
  }
  const state = values.get('state') as RunState | undefined;
  const id = values.get('id') ?? '';
  if (!state || !RUN_STATES.includes(state) || !/^[0-9TZ-]{8,32}$/.test(id)) return null;
  const version = (key: string) => {
    const parsed = parseVersion(values.get(key) ?? '');
    return parsed ? formatVersion(parsed) : null;
  };
  const time = (key: string) => {
    const value = values.get(key) ?? '';
    return /^\d{9,11}$/.test(value) ? Number(value) * 1000 : null;
  };
  const code = values.get('code') ?? '';
  return {
    id,
    state,
    from: version('from'),
    to: version('to'),
    startedAt: time('started'),
    finishedAt: time('finished'),
    code: /^[a-z-]{1,32}$/.test(code) ? code : null,
  };
}

/** Lit la réponse de l'API GitHub « releases/latest ». */
export function parseRelease(data: unknown): ReleaseInfo | null {
  if (!data || typeof data !== 'object') return null;
  const release = data as Record<string, unknown>;
  if (release.draft === true || release.prerelease === true) return null;
  const version = typeof release.tag_name === 'string' ? parseVersion(release.tag_name) : null;
  if (!version) return null;
  const url = typeof release.html_url === 'string' && release.html_url.startsWith('https://github.com/');
  const published = typeof release.published_at === 'string' ? Date.parse(release.published_at) : NaN;
  return {
    version: formatVersion(version),
    notes: typeof release.body === 'string' ? release.body.slice(0, MAX_NOTES) : '',
    url: url ? (release.html_url as string) : '',
    publishedAt: Number.isFinite(published) ? published : null,
  };
}

export class UpdateService {
  readonly #db: Database;
  readonly #dir: string;
  readonly #current: string;
  readonly #repo: string;
  readonly #fetch: typeof fetch;
  #stored: Stored;
  #latest: ReleaseInfo | null = null;
  #checkedAt: number | null = null;
  #error: CheckError | null = null;
  #checking: Promise<void> | null = null;
  #timers: NodeJS.Timeout[] = [];

  constructor(db: Database, options: { dataDir: string; currentVersion: string; repo: string; fetch?: typeof fetch }) {
    this.#db = db;
    this.#dir = path.join(options.dataDir, 'updates');
    this.#current = options.currentVersion;
    this.#repo = options.repo;
    this.#fetch = options.fetch ?? fetch;
    this.#stored = this.#load();
  }

  get dir(): string {
    return this.#dir;
  }

  // --- Réglages --------------------------------------------------------------------------

  #load(): Stored {
    return readSetting(this.#db, SETTINGS_KEY, DEFAULTS);
  }

  #save(patch: Partial<Stored>): void {
    this.#stored = { ...this.#stored, ...patch };
    writeSetting(this.#db, SETTINGS_KEY, this.#stored);
  }

  settings(): UpdateSettings {
    return { check: this.#stored.check, auto: this.#stored.auto };
  }

  saveSettings(settings: UpdateSettings): void {
    this.#save(settings);
    this.#syncAutoMarker();
  }

  /** Le fichier « auto » reflète le réglage (l'assistant ne lit pas la base). */
  #syncAutoMarker(): void {
    const marker = path.join(this.#dir, 'auto');
    try {
      if (this.#stored.auto) {
        this.#ensureDir();
        fs.writeFileSync(marker, 'enabled\n', { mode: 0o644 });
      } else {
        fs.rmSync(marker, { force: true });
      }
    } catch {
      // Dossier non inscriptible : l'état affiché le signalera (assistant absent).
    }
  }

  #ensureDir(): void {
    fs.mkdirSync(this.#dir, { recursive: true, mode: 0o700 });
  }

  // --- Vérification auprès de GitHub -----------------------------------------------------

  /** Interroge GitHub. `manual` : à la demande de l'administrateur (au plus une fois par minute). */
  async check(manual = false): Promise<void> {
    if (manual && this.#checkedAt !== null && Date.now() - this.#checkedAt < MANUAL_CHECK_MIN_MS) return;
    this.#checking ??= this.#doCheck().finally(() => {
      this.#checking = null;
    });
    await this.#checking;
  }

  async #doCheck(): Promise<void> {
    let error: CheckError | null = null;
    let latest: ReleaseInfo | null = null;
    try {
      const response = await this.#fetch(`https://api.github.com/repos/${this.#repo}/releases/latest`, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'nimbus-seedbox-update-check',
          'X-GitHub-Api-Version': '2022-11-28',
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (response.status === 404) error = 'no-release';
      else if (response.status === 403 || response.status === 429) error = 'rate-limited';
      else if (!response.ok) error = 'unreachable';
      else {
        latest = parseRelease(await response.json());
        if (!latest) error = 'invalid-response';
      }
    } catch {
      error = 'unreachable';
    }
    this.#checkedAt = Date.now();
    this.#error = error;
    // Une erreur passagère n'efface pas la dernière information connue.
    if (latest || error === 'no-release') this.#latest = latest;
  }

  get available(): boolean {
    const latest = this.#latest ? parseVersion(this.#latest.version) : null;
    const current = parseVersion(this.#current);
    return Boolean(latest && current && compareVersions(latest, current) > 0);
  }

  // --- Assistant de l'hôte ----------------------------------------------------------------

  #read(name: string, max = 4096): string | null {
    try {
      const file = path.join(this.#dir, name);
      const { size } = fs.statSync(file);
      const fd = fs.openSync(file, 'r');
      try {
        const length = Math.min(size, max);
        const buffer = Buffer.alloc(length);
        fs.readSync(fd, buffer, 0, length, size - length);
        return buffer.toString('utf8');
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      return null;
    }
  }

  #mtime(name: string): number | null {
    try {
      return fs.statSync(path.join(this.#dir, name)).mtimeMs;
    } catch {
      return null;
    }
  }

  agent(): { installed: boolean; lastSeen: number | null } {
    const lastSeen = this.#mtime('agent');
    return { installed: lastSeen !== null && Date.now() - lastSeen < AGENT_STALE_MS, lastSeen };
  }

  run(): UpdateRun | null {
    const text = this.#read('status');
    const run = text === null ? null : parseStatus(text);
    // Assistant interrompu (redémarrage du serveur…) : le passage ne se terminera jamais.
    if (run?.state === 'running' && run.startedAt !== null && Date.now() - run.startedAt > RUN_STALE_MS) {
      return { ...run, state: 'failed', code: run.code ?? 'interrupted' };
    }
    return run;
  }

  /** Journal du dernier passage (fin du fichier). */
  log(): string {
    return this.#read('update.log', MAX_LOG) ?? '';
  }

  state(): UpdateState {
    const requested = this.#mtime('request');
    return {
      current: this.#current,
      latest: this.#latest,
      available: this.available,
      checkedAt: this.#checkedAt,
      error: this.#error,
      settings: this.settings(),
      agent: this.agent(),
      pending: requested === null ? null : { since: requested },
      run: this.run(),
      repo: this.#repo,
    };
  }

  /** Demande l'installation de la dernière version à l'assistant. */
  requestInstall(): void {
    if (!this.agent().installed) {
      throw new UpdateError('UPDATER_MISSING', 'L’assistant de mise à jour n’est pas installé sur le serveur');
    }
    if (this.run()?.state === 'running') throw new UpdateError('UPDATE_RUNNING', 'Une mise à jour est déjà en cours');
    if (!this.available) throw new UpdateError('NO_UPDATE', 'Aucune nouvelle version à installer');
    try {
      this.#ensureDir();
      // « wx » : échoue si une demande attend déjà (pas de double déclenchement).
      fs.writeFileSync(path.join(this.#dir, 'request'), `${new Date().toISOString()}\n`, { flag: 'wx', mode: 0o644 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        throw new UpdateError('UPDATE_PENDING', 'Une mise à jour a déjà été demandée');
      }
      throw error;
    }
  }

  // --- Surveillance -----------------------------------------------------------------------

  /**
   * Vérifie GitHub une minute après le démarrage puis toutes les 12 heures (si activé), et
   * suit les passages de l'assistant pour les signaler une seule fois.
   */
  start(log: FastifyBaseLogger, events: UpdateEvents): void {
    this.#syncAutoMarker();
    const automaticCheck = async () => {
      if (!this.#stored.check) return;
      await this.check();
      const latest = this.#latest;
      if (latest && this.available && this.#stored.notified !== latest.version) {
        this.#save({ notified: latest.version });
        events.available(latest);
      }
      if (this.#error && this.#error !== 'no-release')
        log.warn({ reason: this.#error }, 'Vérification des mises à jour');
    };
    const watchRuns = () => {
      const run = this.run();
      if (!run || run.state === 'running' || run.id === this.#stored.recordedRun) return;
      this.#save({ recordedRun: run.id });
      if (run.state !== 'up-to-date') events.finished(run);
    };
    const first = setTimeout(() => void automaticCheck().catch(() => undefined), FIRST_CHECK_DELAY_MS);
    const periodic = setInterval(() => void automaticCheck().catch(() => undefined), CHECK_INTERVAL_MS);
    const runs = setInterval(watchRuns, STATUS_INTERVAL_MS);
    for (const timer of [first, periodic, runs]) timer.unref();
    this.#timers = [first, periodic, runs];
    watchRuns();
  }

  stop(): void {
    for (const timer of this.#timers) clearTimeout(timer);
    this.#timers = [];
  }
}
