import type { Config } from './config.ts';
import type { Database } from './db.ts';
import { SecretBox } from './lib/crypto.ts';
import { AttemptLimiter } from './lib/limiter.ts';
import { ApiTokenService } from './services/api-tokens.ts';
import { AuditService } from './services/audit.ts';
import { BackupService } from './services/backups.ts';
import { ChallengeStore } from './services/challenges.ts';
import { CloudService } from './services/cloud.ts';
import { ExtractorService } from './services/extractor.ts';
import { FileService } from './services/files.ts';
import { InvitationService } from './services/invitations.ts';
import { MediaLibraryService } from './services/media-library.ts';
import { MediaService } from './services/media.ts';
import { NotificationService } from './services/notifications.ts';
import { PasskeyService, WebAuthnChallenges } from './services/passkeys.ts';
import { PlaybackService } from './services/playback.ts';
import { PrivacyService } from './services/privacy.ts';
import { PushService } from './services/push.ts';
import { RssAutoDownloader } from './services/rss-downloader.ts';
import { RssService } from './services/rss.ts';
import { QBittorrentClient } from './services/qbittorrent.ts';
import { RcloneClient } from './services/rclone.ts';
import { SeedingRuleService } from './services/seeding-rules.ts';
import { SessionService } from './services/sessions.ts';
import { SpeedLimiter } from './services/speed-limiter.ts';
import { ShareService } from './services/shares.ts';
import { usedBytes } from './services/torrent-add.ts';
import { TorrentCreator } from './services/torrent-creator.ts';
import { TorrentSync } from './services/torrent-sync.ts';
import { UpdateService } from './services/updates.ts';
import { UserService } from './services/users.ts';

export interface AppContext {
  config: Config;
  db: Database;
  box: SecretBox;
  users: UserService;
  sessions: SessionService;
  tokens: ApiTokenService;
  audit: AuditService;
  backups: BackupService;
  files: FileService;
  shares: ShareService;
  qbt: QBittorrentClient;
  sync: TorrentSync;
  creator: TorrentCreator;
  cloud: CloudService;
  extractor: ExtractorService;
  media: MediaService;
  mediaLibrary: MediaLibraryService;
  playback: PlaybackService;
  invitations: InvitationService;
  privacy: PrivacyService;
  notifications: NotificationService;
  push: PushService;
  rss: RssService;
  rssAuto: RssAutoDownloader;
  seeding: SeedingRuleService;
  speedLimiter: SpeedLimiter;
  limits: { ip: AttemptLimiter; user: AttemptLimiter };
  challenges: ChallengeStore;
  passkeys: PasskeyService;
  webauthnChallenges: WebAuthnChallenges;
  updates: UpdateService;
}

export function createContext(config: Config, db: Database): AppContext {
  const box = new SecretBox(config.appSecret);
  const qbt = new QBittorrentClient(config.qbt);
  const users = new UserService(db);
  const files = new FileService(config.downloadsDir, config.qbtDownloadsDir);
  const push = new PushService(db, box, { publicOrigin: config.publicOrigin });
  const sync = new TorrentSync(qbt, { intervalMs: config.pollIntervalMs });
  const extractor: ExtractorService = new ExtractorService({
    db,
    files,
    users,
    sevenZip: config.sevenZip,
    quotaLeft: (userId) => {
      const user = users.findById(userId);
      return user && user.quota_bytes !== null ? user.quota_bytes - usedBytes({ sync, extractor }, user) : null;
    },
  });
  return {
    config,
    db,
    box,
    users,
    sessions: new SessionService(db, { idleMs: config.sessionIdleMs, maxMs: config.sessionMaxMs }),
    tokens: new ApiTokenService(db),
    audit: new AuditService(db),
    backups: new BackupService(db, { dataDir: config.dataDir, version: config.version }),
    files,
    shares: new ShareService(db, box),
    qbt,
    sync,
    creator: new TorrentCreator(),
    cloud: new CloudService({
      db,
      files,
      users,
      rclone: config.rclone ? new RcloneClient(config.rclone) : null,
      rcloneRoot: config.rclone?.downloadsDir ?? '/downloads',
    }),
    extractor,
    media: new MediaService(config.media),
    mediaLibrary: new MediaLibraryService(db, box),
    playback: new PlaybackService(db),
    invitations: new InvitationService(db, box),
    privacy: new PrivacyService(config.privacy),
    notifications: new NotificationService(db, box, config.appName, push),
    push,
    rss: new RssService(qbt),
    rssAuto: new RssAutoDownloader(),
    seeding: new SeedingRuleService(db),
    speedLimiter: new SpeedLimiter(),
    limits: {
      // 10 échecs / 15 min par IP, 20 échecs / heure par compte → blocage 15 min.
      ip: new AttemptLimiter({ max: 10, windowMs: 15 * 60_000, blockMs: 15 * 60_000 }),
      user: new AttemptLimiter({ max: 20, windowMs: 60 * 60_000, blockMs: 15 * 60_000 }),
    },
    challenges: new ChallengeStore(),
    passkeys: new PasskeyService(db),
    webauthnChallenges: new WebAuthnChallenges(),
    updates: new UpdateService(db, {
      dataDir: config.dataDir,
      currentVersion: config.version,
      repo: config.updateRepo,
    }),
  };
}
