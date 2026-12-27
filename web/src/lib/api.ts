import type {
  AccountLimits,
  AdminUser,
  ApiToken,
  ApiTokensState,
  AuditEntry,
  Backup,
  BackupSettings,
  CloudAvailability,
  CloudSettings,
  CloudStatus,
  CloudUpload,
  Extraction,
  FileEntry,
  Invitation,
  LibraryInput,
  LibraryStatus,
  LoginResult,
  Me,
  MediaInfo,
  Meta,
  NotificationEvent,
  NotificationInput,
  NotificationSettings,
  Passkey,
  PlaybackProgress,
  PublicInvitation,
  PushDevice,
  PushInfo,
  RssRuleInput,
  SeedingRule,
  RssState,
  Peer,
  PublicShare,
  Session,
  Share,
  Stats,
  StorageReport,
  Torrent,
  TorrentCreation,
  TorrentDetails,
  TorrentFile,
  TokenScope,
  TorrentSettings,
  Tracker,
  UnfinishedPlayback,
  UpdateState,
  User,
} from './types.ts';
import { defineMessages, getLang, messagesFor } from './i18n.tsx';
import type {
  AuthenticationJSON,
  PasskeyCreationOptions,
  PasskeyRequestOptions,
  RegistrationJSON,
} from './webauthn.ts';

const messages = defineMessages({
  fr: { network: 'Connexion au serveur impossible', status: (code: number) => `Erreur ${code}` },
  en: { network: 'Unable to reach the server', status: (code: number) => `Error ${code}` },
});

export interface TrackerReplacePreview {
  torrents: number;
  trackers: number;
  duplicates: number;
  invalid: number;
  examples: { name: string; from: string; to: string }[];
  invalidExamples: { from: string; to: string; reason: string }[];
}

export interface TrackerReplaceResult {
  torrents: number;
  trackers: number;
  failed: number;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

type ErrorListener = (error: ApiError, url: string) => void;
const listeners = new Set<ErrorListener>();

/** Abonnement global aux erreurs d'API (session expirée, mot de passe à changer…). */
export function onApiError(listener: ErrorListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Envoie une requête à l'API ; une réponse en erreur devient une `ApiError` (message traduit). */
async function send(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  body?: unknown,
  keepalive = false,
): Promise<Response> {
  // La langue choisie dans l'interface : le serveur traduit ses messages d'erreur.
  const headers: Record<string, string> = { Accept: 'application/json', 'X-Nimbus-Lang': getLang() };
  let payload: BodyInit | undefined;
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  // En-tête anti-CSRF exigé par le serveur pour toute requête modifiante.
  if (method !== 'GET') headers['X-Nimbus-Request'] = '1';

  let response: Response;
  try {
    response = await fetch(url, { method, headers, body: payload, credentials: 'same-origin', keepalive });
  } catch {
    throw new ApiError(messagesFor(messages).network, 0, 'NETWORK_ERROR');
  }
  if (!response.ok) {
    const data = (await response.json().catch(() => null)) as { error?: string; message?: string } | null;
    const error = new ApiError(
      data?.message ?? messagesFor(messages).status(response.status),
      response.status,
      data?.error ?? 'ERROR',
    );
    for (const listener of listeners) listener(error, url);
    throw error;
  }
  return response;
}

async function request<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  body?: unknown,
  keepalive = false,
): Promise<T> {
  const response = await send(method, url, body, keepalive);
  return (await response.json().catch(() => null)) as T;
}

const enc = encodeURIComponent;

export const api = {
  meta: () => request<Meta>('GET', '/api/meta'),

  // Authentification
  me: () => request<Me>('GET', '/api/auth/me'),
  login: (username: string, password: string) =>
    request<LoginResult>('POST', '/api/auth/login', { username, password }),
  login2fa: (challenge: string, code: string) =>
    request<{ user: User }>('POST', '/api/auth/login/2fa', { challenge, code }),
  logout: () => request<{ ok: true }>('POST', '/api/auth/logout'),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: true }>('POST', '/api/auth/password', { currentPassword, newPassword }),
  sessions: () => request<{ sessions: Session[] }>('GET', '/api/auth/sessions'),
  revokeSession: (id: string) => request<{ ok: true }>('DELETE', `/api/auth/sessions/${enc(id)}`),
  setup2fa: () => request<{ secret: string; uri: string; qrSvg: string }>('POST', '/api/auth/2fa/setup'),
  enable2fa: (code: string) => request<{ recoveryCodes: string[] }>('POST', '/api/auth/2fa/enable', { code }),
  disable2fa: (password: string) => request<{ ok: true }>('POST', '/api/auth/2fa/disable', { password }),
  regenerateRecoveryCodes: (password: string) =>
    request<{ recoveryCodes: string[] }>('POST', '/api/auth/2fa/recovery-codes', { password }),
  passkeys: () => request<{ passkeys: Passkey[] }>('GET', '/api/auth/passkeys'),
  passkeyOptions: (password: string) =>
    request<PasskeyCreationOptions>('POST', '/api/auth/passkeys/options', { password }),
  addPasskey: (challenge: string, name: string, credential: RegistrationJSON) =>
    request<{ passkey: Passkey }>('POST', '/api/auth/passkeys', { challenge, name, credential }),
  removePasskey: (id: string) => request<{ ok: true }>('DELETE', `/api/auth/passkeys/${enc(id)}`),
  apiTokens: () => request<ApiTokensState>('GET', '/api/auth/tokens'),
  createApiToken: (body: { name: string; scopes: TokenScope[]; expiresInDays: number | null; password: string }) =>
    request<{ token: string; apiToken: ApiToken }>('POST', '/api/auth/tokens', body),
  revokeApiToken: (id: string) => request<{ ok: true }>('DELETE', `/api/auth/tokens/${enc(id)}`),
  passkeyLoginOptions: () => request<PasskeyRequestOptions>('POST', '/api/auth/login/passkey/options'),
  loginWithPasskey: (challenge: string, credential: AuthenticationJSON) =>
    request<{ user: User }>('POST', '/api/auth/login/passkey', { challenge, credential }),

  // Tableau de bord & torrents
  stats: (since: number) => request<Stats>('GET', `/api/stats?since=${since}`),
  torrents: () => request<{ connected: boolean; torrents: Torrent[] }>('GET', '/api/torrents'),
  addTorrents: (form: FormData) => request<{ added: number; failed: number }>('POST', '/api/torrents', form),
  torrentAction: (
    hashes: string[],
    action: 'start' | 'stop' | 'recheck' | 'reannounce' | 'delete',
    deleteFiles = false,
  ) => request<{ ok: true }>('POST', '/api/torrents/action', { hashes, action, deleteFiles }),
  torrent: (hash: string) => request<TorrentDetails>('GET', `/api/torrents/${hash}`),
  createTorrent: (body: { path: string; private: boolean; trackers: string[]; comment: string; seed: boolean }) =>
    request<{ job: TorrentCreation }>('POST', '/api/torrent-creator', body),
  torrentCreation: (id: string) => request<{ job: TorrentCreation }>('GET', `/api/torrent-creator/${enc(id)}`),
  torrentFiles: (hash: string) => request<{ files: TorrentFile[] }>('GET', `/api/torrents/${hash}/files`),
  setFilePriority: (hash: string, indexes: number[], priority: number) =>
    request<{ ok: true }>('POST', `/api/torrents/${hash}/files/priority`, { indexes, priority }),
  torrentTrackers: (hash: string) => request<{ trackers: Tracker[] }>('GET', `/api/torrents/${hash}/trackers`),
  torrentPeers: (hash: string) => request<{ peers: Peer[] }>('GET', `/api/torrents/${hash}/peers`),
  addTrackers: (hash: string, urls: string[]) =>
    request<{ ok: true }>('POST', `/api/torrents/${hash}/trackers`, { urls }),
  editTracker: (hash: string, url: string, newUrl: string) =>
    request<{ ok: true }>('PATCH', `/api/torrents/${hash}/trackers`, { url, newUrl }),
  removeTrackers: (hash: string, urls: string[]) =>
    request<{ ok: true }>('POST', `/api/torrents/${hash}/trackers/remove`, { urls }),
  previewTrackerReplace: (body: { hashes: string[] | null; find: string; replace: string }) =>
    request<TrackerReplacePreview>('POST', '/api/torrents/trackers/replace', { ...body, apply: false }),
  applyTrackerReplace: (body: { hashes: string[] | null; find: string; replace: string }) =>
    request<TrackerReplaceResult>('POST', '/api/torrents/trackers/replace', { ...body, apply: true }),

  updateLabels: (body: { hashes: string[]; add: string[]; remove: string[] }) =>
    request<{ ok: true }>('POST', '/api/torrents/labels', body),

  // Lecture
  mediaInfo: (path: string) => request<{ info: MediaInfo }>('GET', `/api/media/info?path=${enc(path)}`),
  unfinished: () => request<{ entries: UnfinishedPlayback[] }>('GET', '/api/media/progress'),
  /** `keepalive` : la requête aboutit même si la page se ferme. */
  saveProgress: (path: string, position: number, duration: number) =>
    request<{ progress: PlaybackProgress }>('PUT', '/api/media/progress', { path, position, duration }, true),
  setWatched: (path: string, watched: boolean) => request<{ ok: true }>('PUT', '/api/media/watched', { path, watched }),

  // Fichiers & partages
  files: (path: string, hidden = false) =>
    request<{ path: string; entries: FileEntry[] }>(
      'GET',
      `/api/files/list?path=${enc(path)}&hidden=${hidden ? 1 : 0}`,
    ),
  deleteFiles: (paths: string[]) => request<{ ok: true }>('POST', '/api/files/delete', { paths }),
  createFolder: (path: string, name: string) => request<{ path: string }>('POST', '/api/files/folder', { path, name }),
  renameFile: (path: string, name: string) => request<{ path: string }>('POST', '/api/files/rename', { path, name }),
  moveFiles: (paths: string[], folder: string) => request<{ ok: true }>('POST', '/api/files/move', { paths, folder }),
  storage: () => request<{ report: StorageReport }>('GET', '/api/files/storage'),
  extractions: () => request<{ extractions: Extraction[] }>('GET', '/api/files/extractions'),
  extract: (path: string) => request<{ extraction: Extraction }>('POST', '/api/files/extract', { path }),
  extractionSettings: () =>
    request<{ settings: { auto: boolean }; available: boolean }>('GET', '/api/files/extraction-settings'),
  saveExtractionSettings: (settings: { auto: boolean }) =>
    request<{ settings: { auto: boolean } }>('PUT', '/api/files/extraction-settings', settings),
  shares: () => request<{ shares: Share[] }>('GET', '/api/shares'),
  createShare: (body: { path: string; expiresIn: number | null; maxDownloads: number | null }) =>
    request<{ share: Share }>('POST', '/api/shares', body),
  revokeShare: (id: string) => request<{ ok: true }>('DELETE', `/api/shares/${enc(id)}`),
  publicShare: (token: string) => request<PublicShare>('GET', `/api/public/shares/${enc(token)}`),

  // Invitations
  publicInvitation: (token: string) => request<PublicInvitation>('GET', `/api/public/invitations/${enc(token)}`),
  acceptInvitation: (token: string, username: string, password: string) =>
    request<{ user: User }>('POST', `/api/public/invitations/${enc(token)}`, { username, password }),
  invitations: () => request<{ invitations: Invitation[] }>('GET', '/api/admin/invitations'),
  createInvitation: (body: AccountLimits & { note: string; expiresInDays: number }) =>
    request<{ invitation: Invitation }>('POST', '/api/admin/invitations', body),
  revokeInvitation: (id: string) => request<{ ok: true }>('DELETE', `/api/admin/invitations/${enc(id)}`),

  // Administration
  mediaLibrary: () => request<{ library: LibraryStatus }>('GET', '/api/admin/media-library'),
  saveMediaLibrary: (body: LibraryInput) =>
    request<{ library: LibraryStatus }>('PUT', '/api/admin/media-library', body),
  testMediaLibrary: (body: LibraryInput) => request<{ server: string }>('POST', '/api/admin/media-library/test', body),
  users: () => request<{ users: AdminUser[] }>('GET', '/api/users'),
  createUser: (body: {
    username: string;
    password: string;
    role: 'admin' | 'user';
    quotaBytes: number | null;
    downloadLimit: number | null;
    uploadLimit: number | null;
  }) => request<{ user: AdminUser }>('POST', '/api/users', body),
  updateUser: (
    id: number,
    body: Partial<{
      role: 'admin' | 'user';
      disabled: boolean;
      quotaBytes: number | null;
      downloadLimit: number | null;
      uploadLimit: number | null;
      password: string;
      resetTwoFactor: true;
    }>,
  ) => request<{ user: AdminUser }>('PATCH', `/api/users/${id}`, body),
  deleteUser: (id: number) => request<{ ok: true }>('DELETE', `/api/users/${id}`),
  backups: () => request<{ backups: Backup[]; settings: BackupSettings }>('GET', '/api/admin/backups'),
  createBackup: () => request<{ backup: Backup }>('POST', '/api/admin/backups'),
  saveBackupSettings: (settings: BackupSettings) =>
    request<{ settings: BackupSettings }>('PUT', '/api/admin/backups/settings', settings),
  deleteBackup: (name: string) => request<{ ok: true }>('DELETE', `/api/admin/backups/${enc(name)}`),
  downloadBackup: async (name: string, password: string) =>
    (await send('POST', `/api/admin/backups/${enc(name)}/download`, { password })).blob(),
  restoreBackup: (name: string, password: string) =>
    request<{ ok: true; restarting: true }>('POST', `/api/admin/backups/${enc(name)}/restore`, { password }),
  /** Le mot de passe précède le fichier : le serveur le vérifie avant de recevoir la sauvegarde. */
  restoreUpload: (file: File, password: string) => {
    const form = new FormData();
    form.append('password', password);
    form.append('file', file);
    return request<{ ok: true; restarting: true }>('POST', '/api/admin/backups/restore', form);
  },
  setAltSpeed: (enabled: boolean) => request<{ ok: true }>('POST', '/api/transfer/alt-speed', { enabled }),
  torrentSettings: () =>
    request<{ settings: Partial<TorrentSettings>; listenPort: number | null }>('GET', '/api/settings/torrent'),
  updateTorrentSettings: (patch: Partial<TorrentSettings>) =>
    request<{ ok: true }>('PATCH', '/api/settings/torrent', patch),
  // Règles de partage
  seedingRule: () => request<{ rule: SeedingRule }>('GET', '/api/seeding'),
  saveSeedingRule: (rule: SeedingRule) => request<{ rule: SeedingRule }>('PUT', '/api/seeding', rule),
  seedingPreview: ({ ratio, days, action }: Omit<SeedingRule, 'enabled'>) => {
    const query = new URLSearchParams({ action });
    if (ratio !== null) query.set('ratio', String(ratio));
    if (days !== null) query.set('days', String(days));
    return request<{ count: number; names: string[] }>('GET', `/api/seeding/preview?${query}`);
  },
  // Notifications push (l'adresse d'abonnement voyage dans le corps, jamais dans l'URL)
  pushInfo: () => request<PushInfo>('GET', '/api/push'),
  pushDevice: (endpoint: string) =>
    request<{ device: PushDevice | null }>('POST', '/api/push/subscription/status', { endpoint }),
  subscribePush: (body: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    events: NotificationEvent[];
    device: string | null;
  }) => request<{ device: PushDevice }>('POST', '/api/push/subscription', body),
  unsubscribePush: (endpoint: string) =>
    request<{ removed: boolean }>('POST', '/api/push/subscription/remove', { endpoint }),
  testPush: (endpoint: string) => request<{ ok: true }>('POST', '/api/push/subscription/test', { endpoint }),
  // Cloud
  cloud: () => request<CloudAvailability>('GET', '/api/cloud'),
  cloudUploads: () => request<{ uploads: CloudUpload[] }>('GET', '/api/cloud/uploads'),
  uploadToCloud: (hash: string) => request<{ upload: CloudUpload }>('POST', '/api/cloud/uploads', { hash }),
  cancelCloudUpload: (id: number) => request<{ upload: CloudUpload }>('DELETE', `/api/cloud/uploads/${id}`),
  cloudSettings: () => request<{ settings: CloudSettings; status: CloudStatus }>('GET', '/api/cloud/settings'),
  saveCloudSettings: (settings: CloudSettings) =>
    request<{ settings: CloudSettings }>('PUT', '/api/cloud/settings', settings),
  // RSS
  rss: () => request<RssState>('GET', '/api/rss'),
  addRssFeed: (body: { name: string; url: string }) => request<{ ok: true }>('POST', '/api/rss/feeds', body),
  removeRssFeed: (name: string) => request<{ ok: true }>('DELETE', `/api/rss/feeds/${enc(name)}`),
  refreshRssFeed: (name: string) => request<{ ok: true }>('POST', `/api/rss/feeds/${enc(name)}/refresh`),
  /** `create` : refusé si une règle porte déjà ce nom (pas d'écrasement silencieux). */
  saveRssRule: (name: string, rule: RssRuleInput, create = false) =>
    request<{ ok: true }>('PUT', `/api/rss/rules/${enc(name)}`, { ...rule, create }),
  removeRssRule: (name: string) => request<{ ok: true }>('DELETE', `/api/rss/rules/${enc(name)}`),
  rssRuleMatches: (name: string) => request<{ titles: string[] }>('GET', `/api/rss/rules/${enc(name)}/matches`),
  downloadRssArticle: (feed: string, articleId: string) =>
    request<{ added: number; failed: number }>('POST', '/api/rss/download', { feed, articleId }),

  notifications: () => request<{ settings: NotificationSettings }>('GET', '/api/admin/notifications'),
  saveNotifications: (body: NotificationInput) =>
    request<{ settings: NotificationSettings }>('PUT', '/api/admin/notifications', body),
  testNotifications: (body: NotificationInput) => request<{ ok: true }>('POST', '/api/admin/notifications/test', body),
  updates: () => request<UpdateState>('GET', '/api/admin/updates'),
  checkUpdates: () => request<UpdateState>('POST', '/api/admin/updates/check'),
  saveUpdateSettings: (settings: { check: boolean; auto: boolean }) =>
    request<UpdateState>('PUT', '/api/admin/updates/settings', settings),
  installUpdate: () => request<UpdateState>('POST', '/api/admin/updates/install'),
  updateLog: () => request<{ log: string }>('GET', '/api/admin/updates/log'),
  audit: (params: { before?: number; action?: string; limit?: number }) => {
    const query = new URLSearchParams();
    if (params.before) query.set('before', String(params.before));
    if (params.action) query.set('action', params.action);
    query.set('limit', String(params.limit ?? 50));
    return request<{ entries: AuditEntry[]; nextBefore: number | null }>('GET', `/api/admin/audit?${query}`);
  },
};

export const fileUrl = {
  download: (path: string) => `/api/files/download?path=${enc(path)}`,
  stream: (path: string) => `/api/files/stream?path=${enc(path)}`,
  converted: (
    path: string,
    { start, audio, copyVideo }: { start: number; audio: number | null; copyVideo: boolean },
  ) => {
    const query = new URLSearchParams({ path, start: start.toFixed(3), copy: copyVideo ? '1' : '0' });
    if (audio !== null) query.set('audio', String(audio));
    return `/api/media/stream?${query}`;
  },
  subtitle: (path: string) => `/api/files/subtitle?path=${enc(path)}`,
  share: (token: string) => `/api/public/shares/${enc(token)}/download`,
  createdTorrent: (id: string) => `/api/torrent-creator/${enc(id)}/file`,
};
