import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

const flag = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined ? fallback : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  APP_NAME: z.string().trim().min(1).max(40).default('Nimbus'),
  PUBLIC_URL: z.url({ protocol: /^https?$/, error: 'PUBLIC_URL doit être une URL http(s) valide' }).optional(),
  TRUST_PROXY: z.string().default('loopback,uniquelocal'),
  DATA_DIR: z.string().default('./data'),
  DOWNLOADS_DIR: z.string().default('/downloads'),
  QBT_DOWNLOADS_DIR: z.string().default('/downloads'),
  WEB_DIST: z.string().optional(),
  QBT_URL: z.url({ protocol: /^https?$/ }).default('http://qbittorrent:8080'),
  QBT_USERNAME: z.string().min(1).default('nimbus'),
  QBT_PASSWORD: z.string().min(1, 'QBT_PASSWORD est obligatoire'),
  TORRENT_PORT: z.coerce.number().int().min(1024).max(65535).optional(),
  APP_SECRET: z
    .string()
    .min(32, 'APP_SECRET doit contenir au moins 32 caractères (générez-le avec scripts/install.sh)'),
  SESSION_IDLE_HOURS: z.coerce
    .number()
    .positive()
    .max(24 * 30)
    .default(24),
  SESSION_MAX_DAYS: z.coerce.number().positive().max(90).default(7),
  INITIAL_ADMIN_USERNAME: z.string().default('admin'),
  INITIAL_ADMIN_PASSWORD: z.string().optional(),
  AUDIT_RETENTION_DAYS: z.coerce.number().int().positive().default(90),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  SHARES_ENABLED: flag(true),
  POLL_INTERVAL_MS: z.coerce.number().int().min(500).max(60_000).default(2000),
  // Protection de l'IP : « warp » (docker-compose.warp.yml), « vpn » (Gluetun) ou « none ».
  PRIVACY_MODE: z.enum(['none', 'warp', 'vpn']).default('none'),
  WARP_STATUS_FILE: z.string().optional(),
  // Dépôt GitHub dont les releases sont suivies (à changer pour un fork).
  UPDATE_REPO: z
    .string()
    .regex(/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/, 'UPDATE_REPO doit être de la forme propriétaire/dépôt')
    .default('ThePharaohOps/nimbus-seedbox'),
  // Conversion des vidéos que le navigateur ne sait pas lire (demande du processeur).
  MEDIA_CONVERSION: flag(true),
  MEDIA_CONVERSION_MAX: z.coerce.number().int().min(1).max(16).default(2),
  FFMPEG_PATH: z.string().default('ffmpeg'),
  FFPROBE_PATH: z.string().default('ffprobe'),
  SEVENZIP_PATH: z.string().default('7zz'),
  // Envoi vers le cloud (docker-compose.rclone.yml) : API de contrôle de rclone.
  RCLONE_URL: z.url({ protocol: /^https?$/ }).optional(),
  RCLONE_USER: z.string().min(1).default('nimbus'),
  RCLONE_PASS: z.string().optional(),
  RCLONE_DOWNLOADS_DIR: z.string().default('/downloads'),
});

export interface Config {
  env: 'development' | 'production' | 'test';
  isProd: boolean;
  version: string;
  host: string;
  port: number;
  appName: string;
  /** Origine publique (sans slash final), ex. https://seedbox.example.com */
  publicOrigin: string | null;
  cookieSecure: boolean;
  cookieName: string;
  trustProxy: string;
  dataDir: string;
  downloadsDir: string;
  /** Le même dossier, tel que qBittorrent le voit (chemin dans son conteneur). */
  qbtDownloadsDir: string;
  webDist: string | null;
  qbt: { url: string; username: string; password: string };
  torrentPort: number | null;
  appSecret: string;
  sessionIdleMs: number;
  sessionMaxMs: number;
  initialAdmin: { username: string; password: string | null };
  auditRetentionDays: number;
  logLevel: string;
  sharesEnabled: boolean;
  pollIntervalMs: number;
  privacy: { mode: 'none' | 'warp' | 'vpn'; warpStatusFile: string | null };
  updateRepo: string;
  media: { conversion: boolean; maxConversions: number; ffmpeg: string; ffprobe: string };
  sevenZip: string;
  /** rclone (envoi vers le cloud), null quand l'option n'est pas activée. */
  rclone: { url: string; username: string; password: string; downloadsDir: string } | null;
}

function readVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      version?: string;
    };
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  // Les variables vides (« FOO= » dans un .env) sont traitées comme absentes.
  const env = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v !== ''));
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Configuration invalide :\n${details}`);
  }
  const e = parsed.data;
  const isProd = e.NODE_ENV === 'production';
  if (isProd && !e.PUBLIC_URL) {
    throw new Error(
      'Configuration invalide : PUBLIC_URL est obligatoire en production (ex. https://seedbox.example.com)',
    );
  }
  const publicOrigin = e.PUBLIC_URL ? new URL(e.PUBLIC_URL).origin : null;
  const cookieSecure = publicOrigin?.startsWith('https://') ?? false;
  const webDist = e.WEB_DIST ? path.resolve(e.WEB_DIST) : null;
  if (e.RCLONE_URL && !e.RCLONE_PASS) {
    throw new Error('Configuration invalide : RCLONE_PASS est obligatoire avec RCLONE_URL');
  }

  return {
    env: e.NODE_ENV,
    isProd,
    version: readVersion(),
    host: e.HOST,
    port: e.PORT,
    appName: e.APP_NAME,
    publicOrigin,
    cookieSecure,
    // Le préfixe __Host- impose Secure + Path=/ + pas de Domain : le cookie ne peut pas être
    // posé ni écrasé par un sous-domaine.
    cookieName: cookieSecure ? '__Host-nimbus_session' : 'nimbus_session',
    trustProxy: e.TRUST_PROXY,
    dataDir: path.resolve(e.DATA_DIR),
    downloadsDir: path.resolve(e.DOWNLOADS_DIR),
    qbtDownloadsDir: path.posix.resolve(e.QBT_DOWNLOADS_DIR),
    webDist,
    qbt: { url: e.QBT_URL.replace(/\/+$/, ''), username: e.QBT_USERNAME, password: e.QBT_PASSWORD },
    torrentPort: e.TORRENT_PORT ?? null,
    appSecret: e.APP_SECRET,
    sessionIdleMs: e.SESSION_IDLE_HOURS * 3_600_000,
    sessionMaxMs: e.SESSION_MAX_DAYS * 86_400_000,
    initialAdmin: { username: e.INITIAL_ADMIN_USERNAME.toLowerCase(), password: e.INITIAL_ADMIN_PASSWORD ?? null },
    auditRetentionDays: e.AUDIT_RETENTION_DAYS,
    logLevel: e.LOG_LEVEL,
    sharesEnabled: e.SHARES_ENABLED,
    pollIntervalMs: e.POLL_INTERVAL_MS,
    privacy: { mode: e.PRIVACY_MODE, warpStatusFile: e.WARP_STATUS_FILE ?? null },
    updateRepo: e.UPDATE_REPO,
    media: {
      conversion: e.MEDIA_CONVERSION,
      maxConversions: e.MEDIA_CONVERSION_MAX,
      ffmpeg: e.FFMPEG_PATH,
      ffprobe: e.FFPROBE_PATH,
    },
    sevenZip: e.SEVENZIP_PATH,
    rclone:
      e.RCLONE_URL && e.RCLONE_PASS
        ? {
            url: e.RCLONE_URL.replace(/\/+$/, ''),
            username: e.RCLONE_USER,
            password: e.RCLONE_PASS,
            downloadsDir: path.posix.resolve(e.RCLONE_DOWNLOADS_DIR),
          }
        : null,
  };
}
