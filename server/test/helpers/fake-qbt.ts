import crypto from 'node:crypto';
import type { AppContext } from '../../src/context.ts';
import {
  QbtError,
  type QBittorrentClient,
  type QbtCategory,
  type QbtCreatorTask,
  type QbtMainData,
  type QbtTorrent,
} from '../../src/services/qbittorrent.ts';

/**
 * qBittorrent simulé en mémoire. Remplace, sur le client du contexte, les méthodes dont
 * le panneau se sert ; `sync/maindata` renvoie toujours l'état complet.
 */
export class FakeQbt {
  readonly torrents = new Map<string, QbtTorrent>();
  readonly categories = new Map<string, QbtCategory>();
  /** Appels reçus, dans l'ordre : `[méthode, ...arguments]`. */
  readonly calls: [string, ...unknown[]][] = [];
  prefs: Record<string, unknown> = { max_ratio_enabled: false, max_ratio: -1, dht: true, save_path: '/downloads' };
  /** Tâches de création de .torrent : états successifs renvoyés par `torrentcreator/status`. */
  readonly creations = new Map<string, QbtCreatorTask[]>();
  /** États que prendra la prochaine tâche créée (une étape par interrogation). */
  nextCreation: QbtCreatorTask['status'][] = ['Running', 'Finished'];
  /** Fichiers des torrents, par empreinte (noms relatifs à `save_path`). */
  readonly contents = new Map<string, string[]>();
  #rid = 0;

  install(ctx: AppContext): this {
    const record =
      <A extends unknown[], R>(name: string, fn: (...args: A) => R) =>
      (...args: A): R => {
        this.calls.push([name, ...args]);
        return fn(...args);
      };
    const methods = {
      mainData: async () => this.#mainData(),
      appVersion: async () => 'v5.1.2',
      apiVersion: async () => '2.11.4',
      preferences: async () => ({ ...this.prefs }),
      setPreferences: record('setPreferences', async (prefs: Record<string, unknown>) => {
        Object.assign(this.prefs, prefs);
      }),
      ensureCategory: record('ensureCategory', async (name: string, savePath: string) => {
        this.categories.set(name, { name, savePath });
      }),
      removeCategories: record('removeCategories', async (names: string[]) => {
        for (const name of names) this.categories.delete(name);
        for (const t of this.torrents.values()) if (names.includes(t.category)) t.category = '';
      }),
      addTorrents: record('addTorrents', async (options: Parameters<QBittorrentClient['addTorrents']>[0]) => {
        if (options.files.some((file) => file.data.includes('corrompu'))) throw new QbtError('Invalid torrent', 415);
        const sources = [...options.urls, ...options.files.map((file) => file.data.toString('latin1'))];
        for (const source of sources) {
          const hash = /btih:([a-f0-9]{40})/i.exec(source)?.[1]?.toLowerCase() ?? sha1(source);
          this.add(hash, { category: options.category, save_path: options.savePath, state: 'downloading' });
        }
        return { added: sources.length, failed: 0 };
      }),
      setCategory: record('setCategory', async (hashes: string[], category: string) => {
        for (const hash of hashes) this.#torrent(hash).category = category;
      }),
      deleteTorrents: record('deleteTorrents', async (hashes: string[], _deleteFiles: boolean) => {
        for (const hash of hashes) this.torrents.delete(hash);
      }),
      control: record('control', async (action: 'start' | 'stop' | 'recheck' | 'reannounce', hashes: string[]) => {
        if (action !== 'start' && action !== 'stop') return;
        for (const hash of hashes) {
          const torrent = this.#torrent(hash);
          const done = torrent.progress >= 1;
          if (action === 'stop') torrent.state = done ? 'stoppedUP' : 'stoppedDL';
          else torrent.state = done ? 'stalledUP' : 'downloading';
        }
      }),
      queue: record('queue', async (_action: string, _hashes: string[]) => {}),
      setForceStart: record('setForceStart', async (_hashes: string[], _value: boolean) => {}),
      setShareLimits: record('setShareLimits', async (_hashes: string[], _limits: object) => {}),
      setSpeedLimit: record(
        'setSpeedLimit',
        async (direction: 'download' | 'upload', hashes: string[], limit: number) => {
          for (const hash of hashes) this.#torrent(hash)[direction === 'download' ? 'dl_limit' : 'up_limit'] = limit;
        },
      ),
      createTorrent: record('createTorrent', async (_options: Parameters<QBittorrentClient['createTorrent']>[0]) => {
        const taskID = `task-${this.creations.size + 1}`;
        this.creations.set(
          taskID,
          this.nextCreation.map((status) => ({
            taskID,
            status,
            progress: 50,
            ...(status === 'Failed' ? { errorMessage: 'Disk read error' } : {}),
          })),
        );
        return taskID;
      }),
      torrentCreatorStatus: async (taskId: string) => {
        const steps = this.creations.get(taskId);
        if (!steps) return null;
        return steps.length > 1 ? steps.shift()! : steps[0]!;
      },
      torrentCreatorFile: async (taskId: string) => Buffer.from(`d4:infod4:name${taskId.length}:${taskId}ee`),
      deleteTorrentCreatorTask: record('deleteTorrentCreatorTask', async (taskId: string) => {
        this.creations.delete(taskId);
      }),
      torrentsInfo: async (hashes: string[]) => hashes.flatMap((hash) => this.torrents.get(hash) ?? []),
      properties: async (hash: string) => ({ save_path: this.#torrent(hash).save_path }),
      files: async (hash: string) =>
        (this.contents.get(hash) ?? []).map((name, index) => ({
          index,
          name,
          size: 1,
          progress: 1,
          priority: 1,
          availability: 1,
        })),
      addTags: record('addTags', async (hashes: string[], tags: string[]) => {
        for (const hash of hashes) this.#editTags(hash, (current) => [...new Set([...current, ...tags])]);
      }),
      removeTags: record('removeTags', async (hashes: string[], tags: string[]) => {
        for (const hash of hashes) this.#editTags(hash, (current) => current.filter((tag) => !tags.includes(tag)));
      }),
      deleteTags: record('deleteTags', async (_tags: string[]) => {}),
      setLocation: record('setLocation', async (hashes: string[], location: string) => {
        for (const hash of hashes) this.onMove(this.#torrent(hash), location);
      }),
      renamePath: record('renamePath', async (hash: string, _kind: 'file' | 'folder', from: string, to: string) => {
        this.onRename(this.#torrent(hash), from, to);
      }),
      trackers: async (_hash: string) => [],
    } satisfies Partial<QBittorrentClient>;
    Object.assign(ctx.qbt, methods);
    return this;
  }

  /** Ajoute (ou complète) un torrent ; les champs absents prennent une valeur neutre. */
  add(hash: string, fields: Partial<QbtTorrent> = {}): QbtTorrent {
    const torrent: QbtTorrent = {
      ...EMPTY_TORRENT,
      name: `Torrent ${hash.slice(0, 6)}`,
      added_on: Math.floor(Date.now() / 1000),
      ...this.torrents.get(hash),
      ...fields,
      hash,
    };
    this.torrents.set(hash, torrent);
    return torrent;
  }

  /** Effet d'un déplacement ou d'un renommage sur le disque, au choix du test. */
  onMove: (torrent: QbtTorrent, location: string) => void = () => {};
  onRename: (torrent: QbtTorrent, from: string, to: string) => void = () => {};

  /** Appels reçus pour une méthode donnée (arguments seuls). */
  callsTo(name: string): unknown[][] {
    return this.calls.filter(([method]) => method === name).map(([, ...args]) => args);
  }

  #editTags(hash: string, edit: (tags: string[]) => string[]): void {
    const torrent = this.#torrent(hash);
    torrent.tags = edit(torrent.tags.split(', ').filter(Boolean)).join(', ');
  }

  #torrent(hash: string): QbtTorrent {
    const torrent = this.torrents.get(hash);
    if (!torrent) throw new QbtError('Not Found', 404);
    return torrent;
  }

  #mainData(): QbtMainData {
    return {
      rid: ++this.#rid,
      full_update: true,
      torrents: Object.fromEntries([...this.torrents].map(([hash, t]) => [hash, { ...t }])),
      categories: Object.fromEntries([...this.categories].map(([name, c]) => [name, { ...c }])),
      server_state: { dl_info_speed: 0, up_info_speed: 0, connection_status: 'connected', dht_nodes: 42 },
    };
  }
}

const sha1 = (value: string) => crypto.createHash('sha1').update(value).digest('hex');

const EMPTY_TORRENT: Omit<QbtTorrent, 'hash'> = {
  name: '',
  size: 1_000,
  total_size: 1_000,
  progress: 0,
  dlspeed: 0,
  upspeed: 0,
  eta: 0,
  state: 'stoppedDL',
  ratio: 0,
  uploaded: 0,
  downloaded: 0,
  amount_left: 1_000,
  num_seeds: 0,
  num_complete: 0,
  num_leechs: 0,
  num_incomplete: 0,
  added_on: 0,
  completion_on: 0,
  category: '',
  tags: '',
  save_path: '/downloads',
  content_path: '/downloads',
  root_path: '',
  tracker: '',
  seq_dl: false,
  f_l_piece_prio: false,
  availability: 0,
  private: false,
  has_metadata: true,
  magnet_uri: '',
  time_active: 0,
  seeding_time: 0,
  dl_limit: 0,
  up_limit: 0,
  priority: 0,
  last_activity: 0,
  comment: '',
  infohash_v1: '',
  infohash_v2: '',
};
