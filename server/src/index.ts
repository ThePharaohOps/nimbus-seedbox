import path from 'node:path';
import { buildApp } from './app.ts';
import { bootstrap, onQbittorrentConnected, runMaintenance } from './bootstrap.ts';
import { loadConfig } from './config.ts';
import { createContext } from './context.ts';
import { openDatabase } from './db.ts';
import { applyPendingRestore } from './services/backups.ts';
import { ownerOf } from './services/ownership.ts';

async function main(): Promise<void> {
  const config = loadConfig();
  // Restauration demandée depuis l'interface : appliquée avant d'ouvrir la base.
  const restored = applyPendingRestore(config.dataDir, config.version);
  const db = openDatabase(path.join(config.dataDir, 'nimbus.db'));
  const ctx = createContext(config, db);
  const app = await buildApp(ctx);
  const log = app.log;
  if (restored) {
    log.warn({ source: restored.source }, 'Base restaurée depuis une sauvegarde');
    ctx.audit.record({
      action: 'backup.restored',
      username: restored.username,
      ip: restored.ip,
      target: restored.source,
    });
  }

  await bootstrap(ctx, log);
  runMaintenance(ctx, log);
  const maintenance = setInterval(() => runMaintenance(ctx, log), 60 * 60_000);
  maintenance.unref();

  ctx.push.setLogger(log);
  ctx.sync.start(log, () => onQbittorrentConnected(ctx, log));
  ctx.sync.onTorrentCompleted((torrent) => {
    ctx.notifications.torrentCompleted(torrent.name, ownerOf(torrent.category));
    ctx.cloud.onTorrentCompleted(torrent, log);
    ctx.extractor.onTorrentCompleted(torrent, log);
    ctx.mediaLibrary.schedule(log);
  });
  ctx.extractor.onDone(() => ctx.mediaLibrary.schedule(log));
  ctx.notifications.startMonitoring(log, {
    // Pas de WARP, ou pas encore d'état : rien à surveiller. Fichier d'état périmé : inconnu.
    tunnel: async () => {
      const status = await ctx.privacy.status();
      if (status.mode !== 'warp' || status.checkedAt === null) return null;
      return status.state === 'protected' ? 'up' : status.state === 'down' ? 'down' : 'unknown';
    },
    disk: () => ctx.files.disk(),
  });
  ctx.rssAuto.start(ctx, log);
  ctx.seeding.start(ctx, log);
  ctx.speedLimiter.start(ctx, log);
  ctx.backups.start(log);
  ctx.cloud.start(log);
  ctx.extractor.start(log);
  ctx.updates.start(log, {
    available: (release) => {
      log.info({ version: release.version }, 'Nouvelle version disponible');
      ctx.notifications.updateAvailable(release.version, release.url);
    },
    // Passage de l'assistant terminé (le panneau a pu redémarrer entre-temps) : consigné une fois.
    finished: (run) => {
      ctx.audit.record({
        action: run.state === 'success' ? 'update.installed' : 'update.failed',
        username: 'system',
        target: run.to,
        details: { from: run.from, state: run.state, ...(run.code ? { step: run.code } : {}) },
      });
      ctx.notifications.updateFinished(run);
    },
  });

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
    ctx.rssAuto.stop();
    ctx.seeding.stop();
    ctx.speedLimiter.stop();
    ctx.backups.stop();
    ctx.cloud.stop();
    ctx.extractor.stop();
    ctx.mediaLibrary.stop();
    ctx.updates.stop();
    clearInterval(maintenance);
    try {
      await app.close();
      db.close();
    } finally {
      process.exit(0);
    }
  };
  // Restauration préparée : arrêt propre, Docker relance le panneau qui l'applique.
  ctx.backups.onRestart(() => void shutdown('restore'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
