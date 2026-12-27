/**
 * Client de l'API Web de qBittorrent (v2). qBittorrent n'est jamais exposé : seul le
 * panneau lui parle, sur un réseau Docker interne, avec un compte dédié.
 */

export interface QbtTorrent {
  hash: string;
  name: string;
  size: number;
  total_size: number;
  progress: number;
  dlspeed: number;
  upspeed: number;
  eta: number;
  state: string;
  ratio: number;
  uploaded: number;
  downloaded: number;
  amount_left: number;
  num_seeds: number;
  num_complete: number;
  num_leechs: number;
  num_incomplete: number;
  added_on: number;
  completion_on: number;
  category: string;
  tags: string;
  save_path: string;
  content_path: string;
  /** Dossier racine du torrent (vide pour un torrent mono-fichier). */
  root_path: string;
  tracker: string;
  seq_dl: boolean;
  f_l_piece_prio: boolean;
  availability: number;
  private: boolean | null;
  has_metadata: boolean;
  magnet_uri: string;
  time_active: number;
  seeding_time: number;
  dl_limit: number;
  up_limit: number;
  priority: number;
  last_activity: number;
  comment: string;
  infohash_v1: string;
  infohash_v2: string;
}

export interface QbtServerState {
  dl_info_speed: number;
  up_info_speed: number;
  dl_info_data: number;
  up_info_data: number;
  alltime_dl: number;
  alltime_ul: number;
  free_space_on_disk: number;
  global_ratio: string;
  use_alt_speed_limits: boolean;
  dl_rate_limit: number;
  up_rate_limit: number;
  connection_status: string;
  dht_nodes: number;
  total_peer_connections: number;
  last_external_address_v4: string;
  last_external_address_v6: string;
}

export interface QbtCategory {
  name: string;
  savePath: string;
}

export interface QbtMainData {
  rid: number;
  full_update?: boolean;
  torrents?: Record<string, Partial<QbtTorrent>>;
  torrents_removed?: string[];
  categories?: Record<string, Partial<QbtCategory>>;
  categories_removed?: string[];
  server_state?: Partial<QbtServerState>;
}

export interface QbtFile {
  index: number;
  name: string;
  size: number;
  progress: number;
  priority: number;
  availability: number;
  is_seed?: boolean;
}

export interface QbtTracker {
  url: string;
  status: number;
  tier: number;
  num_peers: number;
  num_seeds: number;
  num_leeches: number;
  num_downloaded: number;
  msg: string;
}

export interface QbtPeer {
  ip: string;
  port: number;
  client: string;
  country: string;
  country_code: string;
  connection: string;
  flags: string;
  progress: number;
  dl_speed: number;
  up_speed: number;
  downloaded: number;
  uploaded: number;
  relevance: number;
}

export type QbtProperties = Record<string, unknown>;

/** Tâche de création de .torrent (qBittorrent 5). */
export interface QbtCreatorTask {
  taskID: string;
  status: 'Queued' | 'Running' | 'Finished' | 'Failed';
  /** De 0 à 100, pendant la création. */
  progress?: number;
  errorMessage?: string;
}

/** Article d'un flux RSS (qBittorrent ≥ 4.1). */
export interface QbtRssArticle {
  id: string;
  title: string;
  date?: string;
  link?: string;
  torrentURL?: string;
  description?: string;
  isRead?: boolean;
}

/** Flux RSS tel que renvoyé par `rss/items?withData=true`. */
export interface QbtRssFeed {
  uid: string;
  url: string;
  title?: string;
  lastBuildDate?: string;
  isLoading?: boolean;
  hasError?: boolean;
  articles?: QbtRssArticle[];
}

/** Arborescence RSS : dossiers (objets) et flux (objets avec `uid`). */
export type QbtRssTree = { [name: string]: QbtRssTree | QbtRssFeed };

/** Règle de téléchargement automatique (format qBittorrent 5, champs utilisés). */
export interface QbtRssRule {
  enabled: boolean;
  mustContain: string;
  mustNotContain: string;
  useRegex: boolean;
  episodeFilter: string;
  smartFilter: boolean;
  affectedFeeds: string[];
  lastMatch?: string;
  ignoreDays?: number;
  previouslyMatchedEpisodes?: string[];
  addPaused?: boolean | null;
  assignedCategory?: string;
  savePath?: string;
  torrentParams?: { category?: string; save_path?: string; stopped?: boolean; use_auto_tmm?: boolean };
}

export class QbtError extends Error {
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'QbtError';
    this.status = status;
  }
}

type Query = Record<string, string | number | boolean | undefined>;

interface RequestOptions {
  method?: 'GET' | 'POST';
  query?: Query;
  form?: Query;
  body?: FormData;
  timeoutMs?: number;
}

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export class QBittorrentClient {
  readonly #base: string;
  readonly #username: string;
  readonly #password: string;
  #cookie: string | null = null;
  #loginInFlight: Promise<void> | null = null;
  #apiVersion: string | null = null;

  constructor(options: { url: string; username: string; password: string }) {
    this.#base = options.url;
    this.#username = options.username;
    this.#password = options.password;
  }

  async #login(): Promise<void> {
    let response: Response;
    try {
      response = await fetch(`${this.#base}/api/v2/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ username: this.#username, password: this.#password }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      throw new QbtError(`qBittorrent injoignable (${(error as Error).message})`);
    }
    const text = (await response.text()).trim();
    if (response.status === 403) {
      throw new QbtError('qBittorrent a temporairement banni le panneau après trop d’échecs d’authentification', 403);
    }
    // 204 depuis qBittorrent 5.x, « Ok. » en 200 sur les versions antérieures.
    const ok = response.status === 204 || (response.status === 200 && text === 'Ok.');
    if (!ok) throw new QbtError('qBittorrent a refusé les identifiants du panneau (QBT_USERNAME / QBT_PASSWORD)', 401);
    const cookie = response.headers
      .getSetCookie()
      .map((c) => c.split(';')[0] ?? '')
      .find((c) => /SID/i.test(c));
    if (!cookie) throw new QbtError('qBittorrent n’a pas renvoyé de cookie de session');
    this.#cookie = cookie;
  }

  async #ensureSession(): Promise<void> {
    if (this.#cookie) return;
    this.#loginInFlight ??= this.#login().finally(() => {
      this.#loginInFlight = null;
    });
    await this.#loginInFlight;
  }

  async request(path: string, options: RequestOptions = {}, retry = true): Promise<Response> {
    await this.#ensureSession();
    const url = new URL(`${this.#base}${path}`);
    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    const headers: Record<string, string> = { Cookie: this.#cookie ?? '' };
    let body: RequestInit['body'] = options.body;
    if (options.form) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(options.form)) {
        if (value !== undefined) params.set(key, String(value));
      }
      body = params;
    }
    let response: Response;
    try {
      response = await fetch(url, {
        method: options.method ?? (body ? 'POST' : 'GET'),
        headers,
        body,
        signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
      });
    } catch (error) {
      throw new QbtError(`qBittorrent injoignable (${(error as Error).message})`);
    }
    if ((response.status === 401 || response.status === 403) && retry) {
      await response.body?.cancel();
      this.#cookie = null;
      return this.request(path, options, false);
    }
    if (!response.ok) {
      const text = (await response.text().catch(() => '')).trim();
      throw new QbtError(text || `qBittorrent a répondu ${response.status}`, response.status);
    }
    return response;
  }

  async #json<T>(path: string, options?: RequestOptions): Promise<T> {
    const response = await this.request(path, options);
    return (await response.json()) as T;
  }

  async #post(path: string, form: Query): Promise<void> {
    const response = await this.request(path, { method: 'POST', form });
    await response.body?.cancel();
  }

  async apiVersion(): Promise<string> {
    if (!this.#apiVersion) {
      const response = await this.request('/api/v2/app/webapiVersion');
      this.#apiVersion = (await response.text()).trim();
    }
    return this.#apiVersion;
  }

  async appVersion(): Promise<string> {
    const response = await this.request('/api/v2/app/version');
    return (await response.text()).trim();
  }

  /** qBittorrent 5 (API 2.11) a renommé pause/resume en stop/start. */
  async #usesStopStart(): Promise<boolean> {
    return compareVersions(await this.apiVersion(), '2.11.0') >= 0;
  }

  mainData(rid: number): Promise<QbtMainData> {
    return this.#json<QbtMainData>('/api/v2/sync/maindata', { query: { rid } });
  }

  torrentsInfo(hashes: string[]): Promise<QbtTorrent[]> {
    return this.#json<QbtTorrent[]>('/api/v2/torrents/info', { query: { hashes: hashes.join('|') } });
  }

  async addTorrents(options: {
    urls: string[];
    files: { name: string; data: Buffer }[];
    savePath: string;
    category: string;
    stopped: boolean;
    sequential: boolean;
    firstLastPiecePrio: boolean;
    /** « Original » : fichiers déjà présents dans `savePath`, sous leur nom d'origine. */
    contentLayout?: 'Original';
  }): Promise<{ added: number; failed: number }> {
    const form = new FormData();
    if (options.urls.length) form.set('urls', options.urls.join('\n'));
    for (const file of options.files) {
      form.append('torrents', new Blob([new Uint8Array(file.data)], { type: 'application/x-bittorrent' }), file.name);
    }
    form.set('savepath', options.savePath);
    form.set('category', options.category);
    form.set('autoTMM', 'false');
    form.set('stopped', String(options.stopped));
    form.set('paused', String(options.stopped));
    form.set('sequentialDownload', String(options.sequential));
    form.set('firstLastPiecePrio', String(options.firstLastPiecePrio));
    if (options.contentLayout) form.set('contentLayout', options.contentLayout);
    const response = await this.request('/api/v2/torrents/add', { method: 'POST', body: form, timeoutMs: 60_000 });
    const text = await response.text();
    try {
      const result = JSON.parse(text) as { success_count?: number; failure_count?: number; pending_count?: number };
      return { added: (result.success_count ?? 0) + (result.pending_count ?? 0), failed: result.failure_count ?? 0 };
    } catch {
      // Versions antérieures : « Ok. » ou « Fails. »
      const total = options.urls.length + options.files.length;
      return text.trim() === 'Fails.' ? { added: 0, failed: total } : { added: total, failed: 0 };
    }
  }

  async control(action: 'start' | 'stop' | 'recheck' | 'reannounce', hashes: string[]): Promise<void> {
    let endpoint: string = action;
    if (!(await this.#usesStopStart())) {
      if (action === 'start') endpoint = 'resume';
      if (action === 'stop') endpoint = 'pause';
    }
    await this.#post(`/api/v2/torrents/${endpoint}`, { hashes: hashes.join('|') });
  }

  deleteTorrents(hashes: string[], deleteFiles: boolean): Promise<void> {
    return this.#post('/api/v2/torrents/delete', { hashes: hashes.join('|'), deleteFiles });
  }

  setCategory(hashes: string[], category: string): Promise<void> {
    return this.#post('/api/v2/torrents/setCategory', { hashes: hashes.join('|'), category });
  }

  addTags(hashes: string[], tags: string[]): Promise<void> {
    return this.#post('/api/v2/torrents/addTags', { hashes: hashes.join('|'), tags: tags.join(',') });
  }

  removeTags(hashes: string[], tags: string[]): Promise<void> {
    return this.#post('/api/v2/torrents/removeTags', { hashes: hashes.join('|'), tags: tags.join(',') });
  }

  /** Supprime des étiquettes de la liste de qBittorrent (et des torrents qui les portent). */
  deleteTags(tags: string[]): Promise<void> {
    return this.#post('/api/v2/torrents/deleteTags', { tags: tags.join(',') });
  }

  /** Déplace le contenu de torrents vers un dossier existant (en arrière-plan). */
  setLocation(hashes: string[], location: string): Promise<void> {
    return this.#post('/api/v2/torrents/setLocation', { hashes: hashes.join('|'), location });
  }

  /** Renomme un fichier ou un dossier d'un torrent ; chemins relatifs à son dossier (`save_path`). */
  renamePath(hash: string, kind: 'file' | 'folder', oldPath: string, newPath: string): Promise<void> {
    const endpoint = kind === 'file' ? 'renameFile' : 'renameFolder';
    return this.#post(`/api/v2/torrents/${endpoint}`, { hash, oldPath, newPath });
  }

  /** Position dans la file d'attente (qBittorrent répond 409 si la file est désactivée). */
  queue(action: 'topPrio' | 'bottomPrio' | 'increasePrio' | 'decreasePrio', hashes: string[]): Promise<void> {
    return this.#post(`/api/v2/torrents/${action}`, { hashes: hashes.join('|') });
  }

  setForceStart(hashes: string[], value: boolean): Promise<void> {
    return this.#post('/api/v2/torrents/setForceStart', { hashes: hashes.join('|'), value });
  }

  /** Objectifs de partage d'un torrent (-2 : réglage global, -1 : illimité). */
  setShareLimits(
    hashes: string[],
    limits: { ratioLimit: number; seedingTimeLimit: number; inactiveSeedingTimeLimit: number },
  ): Promise<void> {
    return this.#post('/api/v2/torrents/setShareLimits', { hashes: hashes.join('|'), ...limits });
  }

  /** Limite de débit par torrent, en octets/s (0 : illimité). */
  setSpeedLimit(direction: 'download' | 'upload', hashes: string[], limit: number): Promise<void> {
    const endpoint = direction === 'download' ? 'setDownloadLimit' : 'setUploadLimit';
    return this.#post(`/api/v2/torrents/${endpoint}`, { hashes: hashes.join('|'), limit });
  }

  properties(hash: string): Promise<QbtProperties> {
    return this.#json<QbtProperties>('/api/v2/torrents/properties', { query: { hash } });
  }

  async files(hash: string): Promise<QbtFile[]> {
    const files = await this.#json<QbtFile[]>('/api/v2/torrents/files', { query: { hash } });
    return files.map((file, i) => ({ ...file, index: file.index ?? i }));
  }

  trackers(hash: string): Promise<QbtTracker[]> {
    return this.#json<QbtTracker[]>('/api/v2/torrents/trackers', { query: { hash } });
  }

  addTrackers(hash: string, urls: string[]): Promise<void> {
    return this.#post('/api/v2/torrents/addTrackers', { hash, urls: urls.join('\n') });
  }

  /**
   * Remplace l'URL d'un tracker (le palier est conservé). qBittorrent 5.1+ attend `url`,
   * les versions antérieures `origUrl` : on envoie les deux, chacune ignore l'autre.
   * Attention : qBittorrent ne valide pas `newUrl`, la validation est faite en amont.
   */
  editTracker(hash: string, url: string, newUrl: string): Promise<void> {
    return this.#post('/api/v2/torrents/editTracker', { hash, url, origUrl: url, newUrl });
  }

  removeTrackers(hash: string, urls: string[]): Promise<void> {
    return this.#post('/api/v2/torrents/removeTrackers', { hash, urls: urls.join('|') });
  }

  async peers(hash: string): Promise<QbtPeer[]> {
    const data = await this.#json<{ peers?: Record<string, QbtPeer> }>('/api/v2/sync/torrentPeers', {
      query: { hash, rid: 0 },
    });
    return Object.values(data.peers ?? {});
  }

  setFilePriority(hash: string, indexes: number[], priority: number): Promise<void> {
    return this.#post('/api/v2/torrents/filePrio', { hash, id: indexes.join('|'), priority });
  }

  async ensureCategory(name: string, savePath: string): Promise<void> {
    try {
      await this.#post('/api/v2/torrents/createCategory', { category: name, savePath });
    } catch (error) {
      if (error instanceof QbtError && error.status === 409) {
        await this.#post('/api/v2/torrents/editCategory', { category: name, savePath });
        return;
      }
      throw error;
    }
  }

  removeCategories(names: string[]): Promise<void> {
    return this.#post('/api/v2/torrents/removeCategories', { categories: names.join('\n') });
  }

  // --- Création de .torrent (qBittorrent 5) ---------------------------------------------

  /**
   * Lance la création d'un .torrent ; renvoie l'identifiant de la tâche. Le torrent n'est pas
   * ajouté par qBittorrent (il le serait sans catégorie, donc sans propriétaire).
   */
  async createTorrent(options: {
    sourcePath: string;
    private: boolean;
    trackers: string[];
    comment: string;
  }): Promise<string> {
    const response = await this.request('/api/v2/torrentcreator/addTask', {
      method: 'POST',
      form: {
        sourcePath: options.sourcePath,
        private: options.private,
        trackers: options.trackers.join('|'),
        comment: options.comment || undefined,
        format: 'v1', // le plus compatible (trackers privés, anciens clients)
        startSeeding: false,
      },
    });
    return ((await response.json()) as { taskID: string }).taskID;
  }

  /** État d'une tâche de création, ou null si qBittorrent ne la connaît plus. */
  async torrentCreatorStatus(taskId: string): Promise<QbtCreatorTask | null> {
    try {
      const tasks = await this.#json<QbtCreatorTask[]>('/api/v2/torrentcreator/status', { query: { taskID: taskId } });
      return tasks[0] ?? null;
    } catch (error) {
      if (error instanceof QbtError && error.status === 404) return null;
      throw error;
    }
  }

  async torrentCreatorFile(taskId: string): Promise<Buffer> {
    const response = await this.request('/api/v2/torrentcreator/torrentFile', { query: { taskID: taskId } });
    return Buffer.from(await response.arrayBuffer());
  }

  deleteTorrentCreatorTask(taskId: string): Promise<void> {
    return this.#post('/api/v2/torrentcreator/deleteTask', { taskID: taskId });
  }

  async setAltSpeed(enabled: boolean): Promise<void> {
    const response = await this.request('/api/v2/transfer/speedLimitsMode');
    const current = (await response.text()).trim() === '1';
    if (current !== enabled) await this.#post('/api/v2/transfer/toggleSpeedLimitsMode', {});
  }

  preferences(): Promise<Record<string, unknown>> {
    return this.#json<Record<string, unknown>>('/api/v2/app/preferences');
  }

  setPreferences(preferences: Record<string, unknown>): Promise<void> {
    return this.#post('/api/v2/app/setPreferences', { json: JSON.stringify(preferences) });
  }

  // --- RSS (dans les chemins d'éléments, le séparateur est la barre oblique inverse) -----

  rssItems(withData: boolean): Promise<QbtRssTree> {
    return this.#json<QbtRssTree>('/api/v2/rss/items', { query: { withData } });
  }

  rssAddFolder(path: string): Promise<void> {
    return this.#post('/api/v2/rss/addFolder', { path });
  }

  rssAddFeed(url: string, path: string): Promise<void> {
    return this.#post('/api/v2/rss/addFeed', { url, path });
  }

  rssRemoveItem(path: string): Promise<void> {
    return this.#post('/api/v2/rss/removeItem', { path });
  }

  rssRefreshItem(itemPath: string): Promise<void> {
    return this.#post('/api/v2/rss/refreshItem', { itemPath });
  }

  rssMarkAsRead(itemPath: string, articleId: string): Promise<void> {
    return this.#post('/api/v2/rss/markAsRead', { itemPath, articleId });
  }

  rssRules(): Promise<Record<string, QbtRssRule>> {
    return this.#json<Record<string, QbtRssRule>>('/api/v2/rss/rules');
  }

  rssSetRule(ruleName: string, rule: QbtRssRule): Promise<void> {
    return this.#post('/api/v2/rss/setRule', { ruleName, ruleDef: JSON.stringify(rule) });
  }

  rssRemoveRule(ruleName: string): Promise<void> {
    return this.#post('/api/v2/rss/removeRule', { ruleName });
  }

  /** Titres des articles correspondant à une règle, par nom de flux. */
  rssMatchingArticles(ruleName: string): Promise<Record<string, string[]>> {
    return this.#json<Record<string, string[]>>('/api/v2/rss/matchingArticles', { query: { ruleName } });
  }
}
