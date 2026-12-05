import type { Config } from './config.ts';
import type { Database } from './db.ts';
import { SecretBox } from './lib/crypto.ts';
import { AttemptLimiter } from './lib/limiter.ts';
import { AuditService } from './services/audit.ts';
import { ChallengeStore } from './services/challenges.ts';
import { FileService } from './services/files.ts';
import { NotificationService } from './services/notifications.ts';
import { PasskeyService, WebAuthnChallenges } from './services/passkeys.ts';
import { PrivacyService } from './services/privacy.ts';
import { RssAutoDownloader } from './services/rss-downloader.ts';
import { RssService } from './services/rss.ts';
import { QBittorrentClient } from './services/qbittorrent.ts';
import { SessionService } from './services/sessions.ts';
import { ShareService } from './services/shares.ts';
import { TorrentSync } from './services/torrent-sync.ts';
import { UserService } from './services/users.ts';

export interface AppContext {
  config: Config;
  db: Database;
  box: SecretBox;
  users: UserService;
  sessions: SessionService;
  audit: AuditService;
  files: FileService;
  shares: ShareService;
  qbt: QBittorrentClient;
  sync: TorrentSync;
  privacy: PrivacyService;
  notifications: NotificationService;
  rss: RssService;
  rssAuto: RssAutoDownloader;
  limits: { ip: AttemptLimiter; user: AttemptLimiter };
  challenges: ChallengeStore;
  passkeys: PasskeyService;
  webauthnChallenges: WebAuthnChallenges;
}

export function createContext(config: Config, db: Database): AppContext {
  const box = new SecretBox(config.appSecret);
  const qbt = new QBittorrentClient(config.qbt);
  return {
    config,
    db,
    box,
    users: new UserService(db),
    sessions: new SessionService(db, { idleMs: config.sessionIdleMs, maxMs: config.sessionMaxMs }),
    audit: new AuditService(db),
    files: new FileService(config.downloadsDir, config.qbtDownloadsDir),
    shares: new ShareService(db, box),
    qbt,
    sync: new TorrentSync(qbt, { intervalMs: config.pollIntervalMs }),
    privacy: new PrivacyService(config.privacy),
    notifications: new NotificationService(db, box, config.appName),
    rss: new RssService(qbt),
    rssAuto: new RssAutoDownloader(),
    limits: {
      // 10 échecs / 15 min par IP, 20 échecs / heure par compte → blocage 15 min.
      ip: new AttemptLimiter({ max: 10, windowMs: 15 * 60_000, blockMs: 15 * 60_000 }),
      user: new AttemptLimiter({ max: 20, windowMs: 60 * 60_000, blockMs: 15 * 60_000 }),
    },
    challenges: new ChallengeStore(),
    passkeys: new PasskeyService(db),
    webauthnChallenges: new WebAuthnChallenges(),
  };
}
