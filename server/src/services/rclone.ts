/**
 * Client de l'API de contrôle de rclone (`rclone rcd`). Comme qBittorrent, rclone n'est
 * jamais exposé : seul le panneau le joint, sur le réseau Docker interne, avec un mot de passe.
 * https://rclone.org/rc/
 */

export interface RcloneJob {
  finished: boolean;
  success: boolean;
  error: string;
}

export interface RcloneStats {
  bytes: number;
  totalBytes: number;
  /** Octets/s. */
  speed: number;
}

export class RcloneError extends Error {
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'RcloneError';
    this.status = status;
  }
}

export interface RcloneOptions {
  url: string;
  username: string;
  password: string;
}

export class RcloneClient {
  readonly #url: string;
  readonly #authorization: string;

  constructor(options: RcloneOptions) {
    this.#url = options.url.replace(/\/+$/, '');
    this.#authorization = `Basic ${Buffer.from(`${options.username}:${options.password}`).toString('base64')}`;
  }

  async version(): Promise<string> {
    const { version } = await this.#call<{ version: string }>('core/version');
    return version.replace(/^v/, '');
  }

  async listRemotes(): Promise<string[]> {
    const { remotes } = await this.#call<{ remotes?: string[] | null }>('config/listremotes');
    return (remotes ?? []).toSorted((a, b) => a.localeCompare(b));
  }

  /**
   * Copie un fichier ou un dossier (chemins vus par rclone) en tâche de fond. Les fichiers
   * déjà présents et identiques à destination sont ignorés : relancer une copie est sans risque.
   * Les statistiques de la tâche sont regroupées sous `group`.
   */
  async copy(source: { path: string; isDir: boolean }, destination: string, group: string): Promise<number> {
    const params = source.isDir
      ? { srcFs: source.path, dstFs: destination, createEmptySrcDirs: true }
      : {
          srcFs: parentOf(source.path),
          srcRemote: leafOf(source.path),
          dstFs: parentOf(destination),
          dstRemote: leafOf(destination),
        };
    const { jobid } = await this.#call<{ jobid: number }>(source.isDir ? 'sync/copy' : 'operations/copyfile', {
      ...params,
      _async: true,
      _group: group,
    });
    return jobid;
  }

  /** Identifiants des tâches connues de rclone (en cours ou terminées récemment). */
  async jobIds(): Promise<Set<number>> {
    const { jobids } = await this.#call<{ jobids?: number[] | null }>('job/list');
    return new Set(jobids ?? []);
  }

  async job(id: number): Promise<RcloneJob> {
    const job = await this.#call<Partial<RcloneJob>>('job/status', { jobid: id });
    return { finished: job.finished === true, success: job.success === true, error: job.error ?? '' };
  }

  async stats(group: string): Promise<RcloneStats> {
    const stats = await this.#call<Partial<RcloneStats>>('core/stats', { group });
    return { bytes: stats.bytes ?? 0, totalBytes: stats.totalBytes ?? 0, speed: stats.speed ?? 0 };
  }

  async stopJob(id: number): Promise<void> {
    await this.#call('job/stop', { jobid: id });
  }

  /** Libère les statistiques d'une tâche terminée (rclone les garde sinon en mémoire). */
  async forgetStats(group: string): Promise<void> {
    await this.#call('core/stats-delete', { group });
  }

  async #call<T = unknown>(command: string, params: Record<string, unknown> = {}): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${this.#url}/${command}`, {
        method: 'POST',
        headers: { authorization: this.#authorization, 'content-type': 'application/json' },
        body: JSON.stringify(params),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      throw new RcloneError(`rclone injoignable (${error instanceof Error ? error.message : String(error)})`);
    }
    if (response.status === 401 || response.status === 403) {
      throw new RcloneError('rclone refuse les identifiants (RCLONE_RC_PASS)', response.status);
    }
    const body = (await response.json().catch(() => ({}))) as T & { error?: string };
    if (!response.ok) throw new RcloneError(body.error || `rclone a répondu ${response.status}`, response.status);
    return body;
  }
}

/**
 * Position du « : » qui suit le nom du remote (`gdrive:dossier`), -1 pour un chemin local
 * absolu. Un nom de remote ne contient jamais « : » ; un nom de fichier, si.
 */
const remoteColon = (fsPath: string): number => (fsPath.startsWith('/') ? -1 : fsPath.indexOf(':'));

/** `remote:dossier/nom` → `remote:dossier`, `/downloads/nom` → `/downloads`. */
export function parentOf(fsPath: string): string {
  const slash = fsPath.lastIndexOf('/');
  const colon = remoteColon(fsPath);
  if (slash > colon) return fsPath.slice(0, slash) || '/';
  return fsPath.slice(0, colon + 1);
}

/** `remote:dossier/nom` → `nom`. */
export function leafOf(fsPath: string): string {
  return fsPath.slice(Math.max(fsPath.lastIndexOf('/'), remoteColon(fsPath)) + 1);
}
