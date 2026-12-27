import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { HttpError, parse } from '../errors.ts';
import { requestLang, translate } from '../lib/i18n.ts';
import { currentUser, requireAdmin, requireUser } from '../plugins/auth.ts';
import { GLOBAL_SCOPE } from '../services/torrent-sync.ts';
import { usedBytes } from '../services/torrent-add.ts';
import { statusOf } from '../services/torrent-view.ts';
import { categoryFor, ownsCategory } from '../services/ownership.ts';

const StatsQuery = z.object({ since: z.coerce.number().int().min(0).default(0) });

const limit = z
  .number()
  .int()
  .min(0)
  .max(10 * 1024 ** 3); // octets/s, 0 = illimité
const count = z.number().int().min(-1).max(100_000);

/** Réglages de qBittorrent exposés dans l'interface (liste blanche stricte). */
const SettingsBody = z
  .object({
    dl_limit: limit,
    up_limit: limit,
    alt_dl_limit: limit,
    alt_up_limit: limit,
    // Planificateur : vitesse réduite (limites alternatives) sur une plage horaire.
    scheduler_enabled: z.boolean(),
    schedule_from_hour: z.number().int().min(0).max(23),
    schedule_from_min: z.number().int().min(0).max(59),
    schedule_to_hour: z.number().int().min(0).max(23),
    schedule_to_min: z.number().int().min(0).max(59),
    scheduler_days: z.number().int().min(0).max(9), // 0 : tous, 1 : semaine, 2 : week-end, 3-9 : lundi-dimanche
    queueing_enabled: z.boolean(),
    max_active_downloads: count,
    max_active_uploads: count,
    max_active_torrents: count,
    max_ratio_enabled: z.boolean(),
    max_ratio: z.number().min(0).max(10_000),
    max_seeding_time_enabled: z.boolean(),
    max_seeding_time: z.number().int().min(0).max(5_256_000),
    max_ratio_act: z.number().int().min(0).max(3),
    dht: z.boolean(),
    pex: z.boolean(),
    lsd: z.boolean(),
    encryption: z.number().int().min(0).max(2),
    anonymous_mode: z.boolean(),
    max_connec: count,
    max_connec_per_torrent: count,
    max_uploads: count,
    max_uploads_per_torrent: count,
  })
  .partial()
  .strict();

const SETTINGS_KEYS = Object.keys(SettingsBody.shape);

const SCHEDULE_TIMES = [
  ['schedule_from_hour', 'schedule_from_min'],
  ['schedule_to_hour', 'schedule_to_min'],
] as const;

/**
 * qBittorrent ignore une heure du planificateur si l'heure et les minutes n'arrivent pas
 * ensemble : une heure modifiée à moitié (20:00 → 19:00 ne change que l'heure) est complétée
 * par la valeur actuelle.
 */
async function withScheduleTimes(
  settings: z.infer<typeof SettingsBody>,
  currentPreferences: () => Promise<Record<string, unknown>>,
): Promise<Record<string, unknown>> {
  const halves = SCHEDULE_TIMES.filter(
    ([hour, minute]) => (settings[hour] === undefined) !== (settings[minute] === undefined),
  );
  if (halves.length === 0) return settings;
  const current = await currentPreferences();
  const complete: Record<string, unknown> = { ...settings };
  for (const pair of halves) for (const key of pair) complete[key] ??= current[key];
  return complete;
}

export async function statsRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { sync, files, qbt, audit, privacy } = ctx;

  app.get('/stats', { preHandler: requireUser() }, async (request) => {
    const user = currentUser(request);
    const { since } = parse(StatsQuery, request.query);
    const admin = user.role === 'admin';
    const category = categoryFor(user.username);
    const scoped = sync.list(admin ? null : category);
    const own = admin ? scoped : scoped.filter((t) => ownsCategory(user.username, t.category));

    const counts = {
      total: scoped.length,
      downloading: 0,
      seeding: 0,
      completed: 0,
      paused: 0,
      queued: 0,
      checking: 0,
      error: 0,
      active: 0,
    };
    let dl = 0;
    let ul = 0;
    let downloaded = 0;
    let uploaded = 0;
    for (const t of scoped) {
      const status = statusOf(t.state ?? '');
      if (status === 'downloading' || status === 'metadata' || status === 'stalled') counts.downloading++;
      else if (status === 'seeding') counts.seeding++;
      else if (status === 'completed') counts.completed++;
      else if (status === 'paused') counts.paused++;
      else if (status === 'queued') counts.queued++;
      else if (status === 'checking' || status === 'moving') counts.checking++;
      else if (status === 'error') counts.error++;
      if ((t.dlspeed ?? 0) > 0 || (t.upspeed ?? 0) > 0) counts.active++;
      dl += t.dlspeed ?? 0;
      ul += t.upspeed ?? 0;
      downloaded += t.downloaded ?? 0;
      uploaded += t.uploaded ?? 0;
    }
    const server = sync.server;
    // Un administrateur voit l'espace occupé par tout le serveur.
    const bytes = admin ? own.reduce((sum, t) => sum + (t.size ?? 0), 0) : usedBytes(ctx, user);
    const protection = await privacy.status();

    return {
      connected: sync.connected,
      speeds: admin ? { dl: server.dl_info_speed ?? dl, ul: server.up_info_speed ?? ul } : { dl, ul },
      history: sync.history(admin ? GLOBAL_SCOPE : category, since),
      counts,
      usage: { bytes, quotaBytes: user.quotaBytes, torrents: own.length },
      totals: admin
        ? {
            downloaded: server.alltime_dl ?? downloaded,
            uploaded: server.alltime_ul ?? uploaded,
            ratio: Number(server.global_ratio ?? 0),
          }
        : { downloaded, uploaded, ratio: downloaded > 0 ? uploaded / downloaded : 0 },
      disk: await files.disk(),
      // Tout le monde voit si la connexion est protégée ; seuls les administrateurs voient
      // les adresses (celle du serveur doit rester confidentielle quand rien ne la masque).
      privacy: admin
        ? {
            ...protection,
            externalIp: {
              v4: server.last_external_address_v4 || null,
              v6: server.last_external_address_v6 || null,
            },
          }
        : { mode: protection.mode, state: protection.state },
      server: admin
        ? {
            appVersion: sync.appVersion,
            apiVersion: sync.apiVersion,
            connectionStatus: server.connection_status ?? null,
            dhtNodes: server.dht_nodes ?? 0,
            peers: server.total_peer_connections ?? 0,
            altSpeed: server.use_alt_speed_limits ?? false,
            dlLimit: server.dl_rate_limit ?? 0,
            ulLimit: server.up_rate_limit ?? 0,
            lastError: sync.lastError && translate(sync.lastError, requestLang(request.headers)),
          }
        : null,
    };
  });

  app.post('/transfer/alt-speed', { preHandler: requireAdmin }, async (request) => {
    const { enabled } = parse(z.object({ enabled: z.boolean() }), request.body);
    if (!sync.connected) throw new HttpError(503, 'qBittorrent est momentanément indisponible', 'QBITTORRENT_DOWN');
    await qbt.setAltSpeed(enabled);
    await sync.refresh();
    return { ok: true, enabled };
  });

  app.get('/settings/torrent', { preHandler: requireAdmin }, async () => {
    const prefs = await qbt.preferences();
    const settings = Object.fromEntries(SETTINGS_KEYS.filter((k) => k in prefs).map((k) => [k, prefs[k]]));
    return { settings, listenPort: prefs.listen_port ?? null };
  });

  app.patch('/settings/torrent', { preHandler: requireAdmin }, async (request) => {
    const body = parse(SettingsBody, request.body);
    const keys = Object.keys(body);
    if (keys.length === 0) return { ok: true };
    await qbt.setPreferences(await withScheduleTimes(body, () => qbt.preferences()));
    const actor = currentUser(request);
    audit.record({
      action: 'settings.updated',
      userId: actor.id,
      username: actor.username,
      ip: request.ip,
      details: { keys },
    });
    await sync.refresh();
    return { ok: true };
  });
}
