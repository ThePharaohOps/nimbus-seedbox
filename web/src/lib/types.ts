export type Role = 'admin' | 'user';

export interface User {
  id: number;
  username: string;
  role: Role;
  disabled: boolean;
  mustChangePassword: boolean;
  twoFactorEnabled: boolean;
  quotaBytes: number | null;
  /** Débit maximal en octets/s (null : illimité). */
  downloadLimit: number | null;
  uploadLimit: number | null;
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
  /** Conversion des vidéos à la volée (FFmpeg) disponible. */
  mediaConversion: boolean;
  /** Extraction d'archives (7-Zip) disponible. */
  extraction: boolean;
}

export interface Passkey {
  id: string;
  name: string;
  /** Sauvegardée et synchronisée entre appareils (trousseau iCloud, Google, gestionnaire…). */
  backedUp: boolean;
  createdAt: number;
  lastUsedAt: number | null;
}

/** Usages d'un jeton d'accès : applications compatibles qBittorrent, métriques Prometheus. */
export type TokenScope = 'torrents' | 'metrics';

export interface ApiToken {
  id: string;
  name: string;
  scopes: TokenScope[];
  createdAt: number;
  expiresAt: number | null;
  lastUsedAt: number | null;
  lastUsedIp: string | null;
}

export interface ApiTokensState {
  tokens: ApiToken[];
  /** Pour configurer Sonarr, Radarr… : base d'URL et dossier de l'utilisateur vu par qBittorrent. */
  compat: { basePath: string; savePath: string };
}

export type SeedingAction = 'stop' | 'delete' | 'delete_files';

/** Règle de partage de l'utilisateur : objectif (ratio ou jours, null = ignoré) et action. */
export interface SeedingRule {
  enabled: boolean;
  ratio: number | null;
  days: number | null;
  action: SeedingAction;
}

export type BackupKind = 'manual' | 'auto' | 'pre-update' | 'pre-restore';

export interface Backup {
  name: string;
  kind: BackupKind;
  version: string;
  createdAt: number;
  size: number;
}

export interface BackupSettings {
  auto: boolean;
  keep: number;
}

/** Création d'un .torrent sur la seedbox (suivie par le panneau). */
export interface TorrentCreation {
  id: string;
  name: string;
  state: 'queued' | 'running' | 'done' | 'failed';
  progress: number;
  error: string | null;
  seed: boolean;
  /** Partage demandé mais refusé (quota atteint…). */
  seedError: string | null;
  createdAt: number;
}

/** Envoi vers le cloud (rclone). */
export type CloudUploadState = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface CloudUpload {
  id: number;
  userId: number;
  username: string;
  hash: string;
  name: string;
  /** « remote:dossier/utilisateur/nom ». */
  destination: string;
  origin: 'auto' | 'manual';
  state: CloudUploadState;
  bytes: number;
  totalBytes: number;
  speed: number;
  error: string | null;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
}

export interface CloudAvailability {
  /** Option activée sur le serveur (docker-compose.rclone.yml). */
  enabled: boolean;
  /** Destination choisie : les envois sont possibles. */
  configured: boolean;
  auto: boolean;
}

export interface CloudSettings {
  remote: string | null;
  folder: string;
  auto: boolean;
}

export interface CloudStatus {
  enabled: boolean;
  connected: boolean;
  version: string | null;
  remotes: string[];
  error: string | null;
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
  labels: string[];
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

/** Où en est la lecture d'un fichier (position de reprise en secondes, 0 : depuis le début). */
export interface PlaybackProgress {
  position: number;
  duration: number;
  watched: boolean;
}

export interface UnfinishedPlayback extends PlaybackProgress {
  path: string;
  name: string;
  kind: FileKindName;
  updatedAt: number;
}

export interface MediaInfo {
  /** En secondes (0 : inconnue). */
  duration: number;
  video: {
    index: number;
    codec: string;
    mime: string | null;
    copyable: boolean;
    width: number;
    height: number;
  } | null;
  audio: AudioTrack[];
}

export interface AudioTrack {
  index: number;
  codec: string;
  mime: string | null;
  channels: number;
  language: string | null;
  title: string | null;
}

export interface StorageItem {
  path: string;
  name: string;
  isDir: boolean;
  kind: FileKindName;
  size: number;
  mtime: number;
}

export interface StorageReport {
  totalBytes: number;
  files: number;
  byKind: { kind: FileKindName; bytes: number; files: number }[];
  largest: StorageItem[];
  /** Fichiers et dossiers qui n'appartiennent à aucun torrent. */
  orphans: StorageItem[];
  truncated: boolean;
}

export interface Extraction {
  id: number;
  source: string;
  destination: string | null;
  origin: 'auto' | 'manual';
  state: 'queued' | 'running' | 'done' | 'failed';
  /** De 0 à 100. */
  progress: number;
  bytes: number;
  error: string | null;
  createdAt: number;
  finishedAt: number | null;
}

export interface AccountLimits {
  quotaBytes: number | null;
  downloadLimit: number | null;
  uploadLimit: number | null;
}

export interface Invitation extends AccountLimits {
  id: string;
  /** Null si l'invitation ne peut plus servir. */
  url: string | null;
  note: string;
  createdAt: number;
  expiresAt: number;
  acceptedAt: number | null;
  acceptedBy: string | null;
}

export interface PublicInvitation {
  appName: string;
  quotaBytes: number | null;
  expiresAt: number;
}

export type LibraryKind = 'jellyfin' | 'plex';

export interface LibraryInput {
  kind: LibraryKind | null;
  url: string;
  token: string;
}

export interface LibraryStatus {
  kind: LibraryKind | null;
  url: string;
  hasToken: boolean;
  last: { at: number; error: string | null } | null;
}

export interface FileEntry {
  name: string;
  path: string;
  type: 'file' | 'dir';
  kind: FileKindName;
  size: number;
  mtime: number;
  progress: PlaybackProgress | null;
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
  scheduler_enabled: boolean;
  schedule_from_hour: number;
  schedule_from_min: number;
  schedule_to_hour: number;
  schedule_to_min: number;
  /** 0 : tous les jours, 1 : en semaine, 2 : le week-end, 3 à 9 : du lundi au dimanche. */
  scheduler_days: number;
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
export type NotificationEvent = 'torrentCompleted' | 'tunnel' | 'diskLow' | 'loginBlocked' | 'updates';

/** Appareil abonné aux notifications push. */
export interface PushDevice {
  id: number;
  device: string | null;
  events: NotificationEvent[];
  lang: 'fr' | 'en';
  createdAt: number;
  lastSuccessAt: number | null;
}

export interface PushInfo {
  /** Clé publique VAPID du serveur. */
  publicKey: string;
  /** Évènements que ce compte peut recevoir. */
  events: NotificationEvent[];
  /** Appareils abonnés de ce compte. */
  devices: number;
}

export interface ReleaseInfo {
  version: string;
  notes: string;
  url: string;
  publishedAt: number | null;
}

export type UpdateRunState = 'running' | 'success' | 'failed' | 'rolled-back' | 'up-to-date';

export interface UpdateRun {
  id: string;
  state: UpdateRunState;
  from: string | null;
  to: string | null;
  startedAt: number | null;
  finishedAt: number | null;
  code: string | null;
}

export interface UpdateState {
  current: string;
  latest: ReleaseInfo | null;
  available: boolean;
  checkedAt: number | null;
  error: 'unreachable' | 'rate-limited' | 'no-release' | 'invalid-response' | null;
  settings: { check: boolean; auto: boolean };
  agent: { installed: boolean; lastSeen: number | null };
  pending: { since: number } | null;
  run: UpdateRun | null;
  repo: string;
}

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
