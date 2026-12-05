import type {
  AdminUser,
  AuditEntry,
  FileEntry,
  LoginResult,
  Me,
  Meta,
  NotificationInput,
  NotificationSettings,
  Passkey,
  RssRuleInput,
  RssState,
  Peer,
  PublicShare,
  Session,
  Share,
  Stats,
  Torrent,
  TorrentDetails,
  TorrentFile,
  TorrentSettings,
  Tracker,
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

async function request<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  body?: unknown,
): Promise<T> {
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
    response = await fetch(url, { method, headers, body: payload, credentials: 'same-origin' });
  } catch {
    throw new ApiError(messagesFor(messages).network, 0, 'NETWORK_ERROR');
  }
  const data = (await response.json().catch(() => null)) as { error?: string; message?: string } | null;
  if (!response.ok) {
    const error = new ApiError(
      data?.message ?? messagesFor(messages).status(response.status),
      response.status,
      data?.error ?? 'ERROR',
    );
    for (const listener of listeners) listener(error, url);
    throw error;
  }
  return data as T;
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

  // Fichiers & partages
  files: (path: string, hidden = false) =>
    request<{ path: string; entries: FileEntry[] }>(
      'GET',
      `/api/files/list?path=${enc(path)}&hidden=${hidden ? 1 : 0}`,
    ),
  deleteFiles: (paths: string[]) => request<{ ok: true }>('POST', '/api/files/delete', { paths }),
  shares: () => request<{ shares: Share[] }>('GET', '/api/shares'),
  createShare: (body: { path: string; expiresIn: number | null; maxDownloads: number | null }) =>
    request<{ share: Share }>('POST', '/api/shares', body),
  revokeShare: (id: string) => request<{ ok: true }>('DELETE', `/api/shares/${enc(id)}`),
  publicShare: (token: string) => request<PublicShare>('GET', `/api/public/shares/${enc(token)}`),

  // Administration
  users: () => request<{ users: AdminUser[] }>('GET', '/api/users'),
  createUser: (body: { username: string; password: string; role: 'admin' | 'user'; quotaBytes: number | null }) =>
    request<{ user: AdminUser }>('POST', '/api/users', body),
  updateUser: (
    id: number,
    body: Partial<{
      role: 'admin' | 'user';
      disabled: boolean;
      quotaBytes: number | null;
      password: string;
      resetTwoFactor: true;
    }>,
  ) => request<{ user: AdminUser }>('PATCH', `/api/users/${id}`, body),
  deleteUser: (id: number) => request<{ ok: true }>('DELETE', `/api/users/${id}`),
  setAltSpeed: (enabled: boolean) => request<{ ok: true }>('POST', '/api/transfer/alt-speed', { enabled }),
  torrentSettings: () =>
    request<{ settings: Partial<TorrentSettings>; listenPort: number | null }>('GET', '/api/settings/torrent'),
  updateTorrentSettings: (patch: Partial<TorrentSettings>) =>
    request<{ ok: true }>('PATCH', '/api/settings/torrent', patch),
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
  subtitle: (path: string) => `/api/files/subtitle?path=${enc(path)}`,
  share: (token: string) => `/api/public/shares/${enc(token)}/download`,
};
