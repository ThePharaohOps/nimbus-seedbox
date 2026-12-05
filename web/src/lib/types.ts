export type Role = 'admin' | 'user';

export interface User {
  id: number;
  username: string;
  role: Role;
  disabled: boolean;
  mustChangePassword: boolean;
  twoFactorEnabled: boolean;
  quotaBytes: number | null;
  createdAt: number;
  lastLoginAt: number | null;
}

export interface AdminUser extends User {
  usage: { torrents: number; bytes: number };
  passkeys: number;
}

export interface Meta {
  name: string;
  version: string;
  sharesEnabled: boolean;
  /** Passkeys disponibles (PUBLIC_URL défini). */
  passkeys: boolean;
}

export interface Passkey {
  id: string;
  name: string;
  /** Sauvegardée et synchronisée entre appareils (trousseau iCloud, Google, gestionnaire…). */
  backedUp: boolean;
  createdAt: number;
  lastUsedAt: number | null;
}

export interface Me {
  user: User;
  recoveryCodesRemaining: number | null;
}

export type LoginResult = { user: User } | { twoFactorRequired: true; challenge: string };

export type TorrentStatus =
  | 'downloading'
  | 'metadata'
  | 'stalled'
  | 'queued'
  | 'seeding'
  | 'completed'
  | 'paused'
  | 'checking'
  | 'moving'
  | 'error'
  | 'unknown';

export interface Torrent {
  hash: string;
  name: string;
  size: number;
  totalSize: number;
  progress: number;
  dlSpeed: number;
  upSpeed: number;
  eta: number | null;
  state: string;
  status: TorrentStatus;
  ratio: number;
  uploaded: number;
  downloaded: number;
  amountLeft: number;
  seeds: number;
  seedsTotal: number;
  peers: number;
  peersTotal: number;
  addedOn: number;
  completedOn: number | null;
  owner: string | null;
  path: string | null;
  folder: string | null;
  tracker: string | null;
  sequential: boolean;
  isPrivate: boolean | null;
  availability: number;
}

export interface TorrentDetails {
  torrent: Torrent;
  details: {
    magnet: string | null;
    comment: string | null;
    createdBy: string | null;
    creationDate: number | null;
    pieceSize: number | null;
    piecesNum: number | null;
    piecesHave: number | null;
    timeElapsed: number | null;
    seedingTime: number | null;
    connections: number | null;
    wasted: number | null;
    dlSpeedAvg: number | null;
    upSpeedAvg: number | null;
    lastSeen: number | null;
    infohashV1: string | null;
    infohashV2: string | null;
  };
}

export interface TorrentFile {
  index: number;
  name: string;
  size: number;
  progress: number;
  priority: number;
  availability: number;
}

export interface Tracker {
  url: string;
  status: number;
  tier: number;
  peers: number;
  seeds: number;
  leeches: number;
  downloaded: number;
  message: string | null;
}

export interface Peer {
  ip: string;
  port: number;
  client: string;
  country: string;
  countryCode: string;
  connection: string;
  flags: string;
  progress: number;
  dlSpeed: number;
  upSpeed: number;
}

export interface SpeedSample {
  t: number;
  dl: number;
  ul: number;
}

export type PrivacyMode = 'none' | 'warp' | 'vpn';
export type PrivacyState = 'protected' | 'down' | 'unknown' | 'exposed';

/** Protection de l'IP du serveur. Les détails (adresses) ne sont envoyés qu'aux administrateurs. */
export interface Privacy {
  mode: PrivacyMode;
  state: PrivacyState;
  checkedAt?: number | null;
  tunnel?: {
    service: string | null;
    ipv4: string | null;
    ipv6: string | null;
    colo: string | null;
    loc: string | null;
  } | null;
  /** Adresse que les trackers et les pairs renvoient à qBittorrent. */
  externalIp?: { v4: string | null; v6: string | null };
}

export interface Stats {
  connected: boolean;
  speeds: { dl: number; ul: number };
  history: SpeedSample[];
  counts: {
    total: number;
    downloading: number;
    seeding: number;
    completed: number;
    paused: number;
    queued: number;
    checking: number;
    error: number;
    active: number;
  };
  usage: { bytes: number; quotaBytes: number | null; torrents: number };
  totals: { downloaded: number; uploaded: number; ratio: number };
  disk: { total: number; free: number };
  privacy: Privacy;
  server: {
    appVersion: string | null;
    apiVersion: string | null;
    connectionStatus: string | null;
    dhtNodes: number;
    peers: number;
    altSpeed: boolean;
    dlLimit: number;
    ulLimit: number;
    lastError: string | null;
  } | null;
}

export type FileKindName =
  'video' | 'audio' | 'image' | 'text' | 'subtitle' | 'archive' | 'disc' | 'pdf' | 'other' | 'folder';

export interface FileEntry {
  name: string;
  path: string;
  type: 'file' | 'dir';
  kind: FileKindName;
  size: number;
  mtime: number;
}

export interface Share {
  id: string;
  url: string;
  path: string;
  name: string;
  isDir: boolean;
  createdAt: number;
  expiresAt: number | null;
  maxDownloads: number | null;
  downloadCount: number;
  lastDownloadAt: number | null;
  active: boolean;
  owner?: string;
}

export interface PublicShare {
  appName: string;
  name: string;
  isDir: boolean;
  size: number | null;
  expiresAt: number | null;
  downloadsLeft: number | null;
}

export interface Session {
  id: string;
  current: boolean;
  createdAt: number;
  lastSeenAt: number;
  ip: string | null;
  userAgent: string | null;
}

export interface AuditEntry {
  id: number;
  ts: number;
  userId: number | null;
  username: string | null;
  action: string;
  target: string | null;
  ip: string | null;
  details: Record<string, unknown> | null;
}

export interface TorrentSettings {
  dl_limit: number;
  up_limit: number;
  alt_dl_limit: number;
  alt_up_limit: number;
  queueing_enabled: boolean;
  max_active_downloads: number;
  max_active_uploads: number;
  max_active_torrents: number;
  max_ratio_enabled: boolean;
  max_ratio: number;
  max_seeding_time_enabled: boolean;
  max_seeding_time: number;
  max_ratio_act: number;
  dht: boolean;
  pex: boolean;
  lsd: boolean;
  encryption: number;
  anonymous_mode: boolean;
  max_connec: number;
  max_connec_per_torrent: number;
  max_uploads: number;
  max_uploads_per_torrent: number;
}

export interface RssArticle {
  id: string;
  title: string;
  date: number | null;
  url: string | null;
  isRead: boolean;
}

export interface RssFeed {
  name: string;
  url: string;
  title: string;
  lastBuildDate: number | null;
  isLoading: boolean;
  hasError: boolean;
  articles: RssArticle[];
}

export interface RssRule {
  name: string;
  enabled: boolean;
  mustContain: string;
  mustNotContain: string;
  useRegex: boolean;
  episodeFilter: string;
  smartFilter: boolean;
  feeds: string[];
  addPaused: boolean;
  lastMatch: number | null;
}

export type RssRuleInput = Omit<RssRule, 'name' | 'lastMatch'>;

export interface RssState {
  feeds: RssFeed[];
  rules: RssRule[];
  quotaReached: boolean;
}

export type NotificationChannel = 'ntfy' | 'discord' | 'telegram' | 'webhook';
export type NotificationEvent = 'torrentCompleted' | 'tunnel' | 'diskLow' | 'loginBlocked';

/** Réglages de notification tels que renvoyés par le serveur (sans les secrets). */
export interface NotificationSettings {
  channel: NotificationChannel | null;
  urlHint: string | null;
  hasToken: boolean;
  chatId: string;
  events: Record<NotificationEvent, boolean>;
  diskThreshold: number;
}

/** Saisie envoyée au serveur : un secret absent ou vide conserve la valeur enregistrée. */
export interface NotificationInput {
  channel: NotificationChannel | null;
  url?: string;
  token?: string;
  chatId?: string;
  events: Record<NotificationEvent, boolean>;
  diskThreshold: number;
}
