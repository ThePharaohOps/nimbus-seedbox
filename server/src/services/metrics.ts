import type { AppContext } from '../context.ts';
import { MetricsWriter, type Sample } from '../lib/prometheus.ts';
import { UPLOAD_STATES } from './cloud.ts';
import { categoryFor } from './ownership.ts';
import type { QbtTorrent } from './qbittorrent.ts';
import { TORRENT_STATUSES, statusOf } from './torrent-view.ts';

/**
 * Métriques Prometheus de la seedbox : état de qBittorrent, débits, torrents, espace disque,
 * comptes et protection de la connexion. Aucune donnée confidentielle (adresses IP, noms de
 * torrents) : seuls des nombres, avec le nom d'utilisateur comme étiquette.
 */
export async function collectMetrics(ctx: AppContext): Promise<string> {
  const { sync, config } = ctx;
  const m = new MetricsWriter();
  const server = sync.server;
  const torrents = sync.list(null);
  const seconds = (ms: number) => Math.floor(ms / 1000);

  m.gauge('nimbus_info', 'Nimbus and qBittorrent versions', [
    { labels: { version: config.version, qbittorrent: sync.appVersion ?? '' }, value: 1 },
  ]);
  m.gauge('nimbus_qbittorrent_up', 'Whether qBittorrent is reachable (1) or not (0)', sync.connected);
  m.gauge(
    'nimbus_qbittorrent_last_sync_timestamp_seconds',
    'Time of the last successful synchronisation with qBittorrent',
    seconds(sync.lastSyncAt),
  );

  // Transferts
  m.gauge('nimbus_download_speed_bytes_per_second', 'Current download speed', server.dl_info_speed ?? 0);
  m.gauge('nimbus_upload_speed_bytes_per_second', 'Current upload speed', server.up_info_speed ?? 0);
  m.counter('nimbus_downloaded_bytes_total', 'Data downloaded since qBittorrent was installed', server.alltime_dl ?? 0);
  m.counter('nimbus_uploaded_bytes_total', 'Data uploaded since qBittorrent was installed', server.alltime_ul ?? 0);
  m.gauge(
    'nimbus_alt_speed_enabled',
    'Whether the alternative speed limits are active',
    server.use_alt_speed_limits ?? false,
  );
  m.gauge('nimbus_dht_nodes', 'DHT nodes known to qBittorrent', server.dht_nodes ?? 0);
  m.gauge('nimbus_peer_connections', 'Open peer connections', server.total_peer_connections ?? 0);

  // Torrents
  const byStatus = new Map<string, number>(TORRENT_STATUSES.map((status) => [status, 0]));
  for (const t of torrents) {
    const status = statusOf(t.state ?? '');
    byStatus.set(status, byStatus.get(status)! + 1);
  }
  m.gauge(
    'nimbus_torrents',
    'Torrents by status',
    [...byStatus].map(([status, value]) => ({ labels: { status }, value })),
  );

  // Comptes
  const users = ctx.users.list();
  const perUser = (pick: (owned: QbtTorrent[]) => number, only = users): Sample[] =>
    only.map((user) => ({ labels: { user: user.username }, value: pick(sync.list(categoryFor(user.username))) }));
  const sum = (field: 'size' | 'dlspeed' | 'upspeed') => (owned: QbtTorrent[]) =>
    owned.reduce((total, t) => total + (t[field] ?? 0), 0);
  m.gauge(
    'nimbus_user_torrents',
    'Torrents per user',
    perUser((owned) => owned.length),
  );
  m.gauge('nimbus_user_used_bytes', 'Storage used by each user’s torrents', perUser(sum('size')));
  m.gauge(
    'nimbus_user_quota_bytes',
    'Storage quota of each user (users without a quota are not listed)',
    users.filter((u) => u.quota_bytes !== null).map((u) => ({ labels: { user: u.username }, value: u.quota_bytes! })),
  );
  m.gauge('nimbus_user_download_speed_bytes_per_second', 'Download speed per user', perUser(sum('dlspeed')));
  m.gauge('nimbus_user_upload_speed_bytes_per_second', 'Upload speed per user', perUser(sum('upspeed')));
  m.gauge(
    'nimbus_users',
    'Accounts by role and state',
    (['admin', 'user'] as const).flatMap((role) =>
      [false, true].map((disabled) => ({
        labels: { role, state: disabled ? 'disabled' : 'active' },
        value: users.filter((u) => u.role === role && Boolean(u.disabled) === disabled).length,
      })),
    ),
  );
  m.gauge('nimbus_sessions_active', 'Signed-in browser sessions', ctx.sessions.countActive());

  // Serveur
  const disk = await ctx.files.disk();
  m.gauge('nimbus_disk_total_bytes', 'Size of the downloads disk', disk.total);
  m.gauge('nimbus_disk_free_bytes', 'Free space on the downloads disk', disk.free);
  const privacy = await ctx.privacy.status();
  m.gauge('nimbus_privacy_info', 'How the server’s IP address is hidden (mode) and whether it works (state)', [
    { labels: { mode: privacy.mode, state: privacy.state }, value: 1 },
  ]);
  m.gauge(
    'nimbus_backup_last_timestamp_seconds',
    'Time of the most recent database backup (0: none)',
    seconds(ctx.backups.lastBackupAt() ?? 0),
  );
  m.gauge('nimbus_update_available', 'Whether a newer Nimbus release is available', ctx.updates.available);
  if (ctx.cloud.enabled) {
    const uploads = ctx.cloud.counts();
    m.gauge(
      'nimbus_cloud_uploads',
      'Cloud uploads by state (finished ones are kept 30 days)',
      UPLOAD_STATES.map((state) => ({ labels: { state }, value: uploads[state] })),
    );
  }

  return m.toString();
}
