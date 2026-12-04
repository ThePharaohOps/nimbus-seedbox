import path from 'node:path';
import { buildApp } from './app.ts';
import { bootstrap, onQbittorrentConnected, runMaintenance } from './bootstrap.ts';
import { loadConfig } from './config.ts';
import { createContext } from './context.ts';
import { openDatabase } from './db.ts';
import { usedBytes } from './services/torrent-add.ts';

async function main(): Promise<void> {
  const config = loadConfig();
  const db = openDatabase(path.join(config.dataDir, 'nimbus.db'));
  const ctx = createContext(config, db);
  const app = await buildApp(ctx);
  const log = app.log;

  await bootstrap(ctx, log);
  runMaintenance(ctx, log);
  const maintenance = setInterval(() => runMaintenance(ctx, log), 60 * 60_000);
  maintenance.unref();

  ctx.sync.start(log, () => onQbittorrentConnected(ctx, log));
  ctx.sync.onTorrentCompleted((torrent) => ctx.notifications.torrentCompleted(torrent.name));
  ctx.notifications.startMonitoring(log, {
    // true/false : tunnel WARP actif ou coupé ; null : rien à surveiller ou pas encore d'état.
    tunnel: async () => {
      const status = await ctx.privacy.status();
      if (status.mode !== 'warp' || (status.state === 'unknown' && status.checkedAt === null)) return null;
      return status.state === 'protected';
    },
    disk: () => ctx.files.disk(),
  });
  const stopQuotaGuard = ctx.rss.startQuotaGuard(log, () =>
    ctx.users
      .list()
      .filter((u) => u.quota_bytes !== null && !u.disabled && usedBytes(ctx, u.username) >= u.quota_bytes)
      .map((u) => u.username),
  );

  await app.listen({ host: config.host, port: config.port });
  log.info({ version: config.version, env: config.env, publicUrl: config.publicOrigin }, `${config.appName} est prêt`);

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    log.info({ signal }, 'Arrêt en cours…');
    const force = setTimeout(() => process.exit(1), 10_000);
    force.unref();
    ctx.sync.stop();
    ctx.notifications.stop();
    stopQuotaGuard();
    clearInterval(maintenance);
    try {
      await app.close();
      db.close();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
