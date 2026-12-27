import fs from 'node:fs';
import path from 'node:path';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { LogController, type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { AppContext } from './context.ts';
import { HttpError } from './errors.ts';
import { requestLang, translate } from './lib/i18n.ts';
import { webManifest } from './lib/manifest.ts';
import { registerAuth } from './plugins/auth.ts';
import { registerSecurity } from './plugins/security.ts';
import { adminRoutes, metaRoutes } from './routes/admin.ts';
import { apiTokenRoutes } from './routes/api-tokens.ts';
import { backupRoutes } from './routes/backups.ts';
import { cloudRoutes } from './routes/cloud.ts';
import { updateRoutes } from './routes/updates.ts';
import { authRoutes } from './routes/auth.ts';
import { metricsRoutes } from './routes/metrics.ts';
import { passkeyRoutes } from './routes/passkeys.ts';
import { pushRoutes } from './routes/push.ts';
import { COMPAT_PREFIX, qbittorrentCompatRoutes } from './routes/qbittorrent-compat.ts';
import { fileRoutes } from './routes/files.ts';
import { invitationRoutes, publicInvitationRoutes } from './routes/invitations.ts';
import { mediaLibraryRoutes } from './routes/media-library.ts';
import { mediaRoutes } from './routes/media.ts';
import { shareRoutes } from './routes/shares.ts';
import { statsRoutes } from './routes/stats.ts';
import { rssRoutes } from './routes/rss.ts';
import { seedingRoutes } from './routes/seeding.ts';
import { torrentCreatorRoutes } from './routes/torrent-creator.ts';
import { torrentRoutes } from './routes/torrents.ts';
import { userRoutes } from './routes/users.ts';
import { QbtError } from './services/qbittorrent.ts';
import { RcloneError } from './services/rclone.ts';

/** Masque les jetons de partage et d'invitation dans les journaux. */
const maskUrl = (url: string) => url.replace(/(\/(?:s|shares|invite|invitations)\/)[A-Za-z0-9_-]{20,}/g, '$1***');

function loggerOptions(ctx: AppContext): FastifyServerOptions['logger'] {
  const base = {
    level: ctx.config.logLevel,
    redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
    serializers: {
      req: (req: { method: string; url: string; ip?: string }) => ({
        method: req.method,
        url: maskUrl(req.url),
        ip: req.ip,
      }),
    },
  };
  if (ctx.config.env === 'test') return false;
  if (!ctx.config.isProd) {
    return {
      ...base,
      transport: { target: 'pino-pretty', options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname' } },
    };
  }
  return base;
}

export async function buildApp(ctx: AppContext): Promise<FastifyInstance> {
  const app = Fastify({
    logger: loggerOptions(ctx),
    trustProxy: ctx.config.trustProxy,
    bodyLimit: 1024 * 1024,
    logController: new LogController({ disableRequestLogging: true }),
    requestIdHeader: false,
    forceCloseConnections: true,
  });

  // Défini avant les routes : Fastify fige le gestionnaire d'erreurs à l'enregistrement.
  app.setErrorHandler((error, request, reply) => {
    // Message traduit dans la langue de l'interface (en-tête X-Nimbus-Lang).
    const lang = requestLang(request.headers);
    const send = (status: number, code: string, message: string) =>
      reply.code(status).send({ error: code, message: translate(message, lang) });

    if (error instanceof HttpError) return send(error.statusCode, error.code, error.message);
    if (error instanceof QbtError) {
      request.log.warn({ reason: error.message, status: error.status }, 'Erreur qBittorrent');
      if (error.status === 404) return send(404, 'NOT_FOUND', 'Torrent introuvable');
      return send(502, 'QBITTORRENT_ERROR', `qBittorrent : ${error.message}`);
    }
    if (error instanceof RcloneError) {
      request.log.warn({ reason: error.message, status: error.status }, 'Erreur rclone');
      return send(502, 'RCLONE_ERROR', `rclone : ${error.message}`);
    }
    const err = error as { statusCode?: number; code?: string; message?: string };
    if (err.statusCode === 429) return send(429, 'RATE_LIMITED', 'Trop de requêtes : patientez un instant.');
    if (err.statusCode === 413 || err.code === 'FST_REQ_FILE_TOO_LARGE') {
      return send(413, 'PAYLOAD_TOO_LARGE', 'Fichier trop volumineux (10 Mo maximum).');
    }
    if (err.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
      return send(err.statusCode, err.code ?? 'BAD_REQUEST', 'Requête invalide');
    }
    request.log.error({ err: error }, 'Erreur interne');
    return send(500, 'INTERNAL_ERROR', 'Erreur interne du serveur');
  });

  await app.register(cookie);
  await registerSecurity(app, ctx.config);
  await app.register(rateLimit, {
    global: true,
    max: 1200,
    timeWindow: '1 minute',
    keyGenerator: (request) => request.ip,
  });
  await app.register(multipart, {
    limits: { fileSize: 10 * 1024 * 1024, files: 50, fields: 10, fieldSize: 512 * 1024, parts: 70 },
  });
  registerAuth(app, ctx);

  // Journal des requêtes : mutations et erreurs en « info », le reste en « debug ».
  app.addHook('onResponse', async (request, reply) => {
    const status = reply.statusCode;
    const level = status >= 500 ? 'error' : status >= 400 || request.method !== 'GET' ? 'info' : 'debug';
    request.log[level](
      {
        method: request.method,
        url: maskUrl(request.url),
        status,
        ms: Math.round(reply.elapsedTime),
        user: request.user?.username,
      },
      'requête',
    );
  });

  await app.register(
    async (api) => {
      await api.register(async (scope) => metaRoutes(scope, ctx));
      await api.register(async (scope) => authRoutes(scope, ctx), { prefix: '/auth' });
      await api.register(async (scope) => passkeyRoutes(scope, ctx), { prefix: '/auth' });
      await api.register(async (scope) => apiTokenRoutes(scope, ctx), { prefix: '/auth/tokens' });
      await api.register(async (scope) => userRoutes(scope, ctx), { prefix: '/users' });
      await api.register(async (scope) => torrentRoutes(scope, ctx), { prefix: '/torrents' });
      await api.register(async (scope) => torrentCreatorRoutes(scope, ctx), { prefix: '/torrent-creator' });
      await api.register(async (scope) => fileRoutes(scope, ctx), { prefix: '/files' });
      await api.register(async (scope) => mediaRoutes(scope, ctx), { prefix: '/media' });
      await api.register(async (scope) => rssRoutes(scope, ctx), { prefix: '/rss' });
      await api.register(async (scope) => seedingRoutes(scope, ctx), { prefix: '/seeding' });
      await api.register(async (scope) => cloudRoutes(scope, ctx), { prefix: '/cloud' });
      await api.register(async (scope) => pushRoutes(scope, ctx), { prefix: '/push' });
      await api.register(async (scope) => statsRoutes(scope, ctx));
      await api.register(async (scope) => shareRoutes(scope, ctx));
      await api.register(async (scope) => publicInvitationRoutes(scope, ctx), { prefix: '/public/invitations' });
      await api.register(async (scope) => invitationRoutes(scope, ctx), { prefix: '/admin/invitations' });
      await api.register(async (scope) => mediaLibraryRoutes(scope, ctx), { prefix: '/admin/media-library' });
      await api.register(async (scope) => adminRoutes(scope, ctx), { prefix: '/admin' });
      await api.register(async (scope) => updateRoutes(scope, ctx), { prefix: '/admin/updates' });
      await api.register(async (scope) => backupRoutes(scope, ctx), { prefix: '/admin/backups' });
    },
    { prefix: '/api' },
  );

  // API compatible qBittorrent (Sonarr, Radarr, Prowlarr…), authentifiée par jeton d'accès.
  await app.register(async (scope) => qbittorrentCompatRoutes(scope, ctx), { prefix: `${COMPAT_PREFIX}/api/v2` });

  // Métriques Prometheus, authentifiées par jeton d'accès.
  await app.register(async (scope) => metricsRoutes(scope, ctx));

  // Manifeste de l'application installable (public : nécessaire dès la page de connexion).
  const manifest = JSON.stringify(webManifest(ctx.config.appName));
  app.get('/manifest.webmanifest', (_request, reply) =>
    reply.type('application/manifest+json; charset=utf-8').header('Cache-Control', 'no-cache').send(manifest),
  );

  // Interface web (fichiers statiques de Vite) + repli SPA.
  const webDist = ctx.config.webDist;
  const hasWeb = webDist !== null && fs.existsSync(path.join(webDist, 'index.html'));
  if (hasWeb) {
    await app.register(fastifyStatic, {
      root: webDist,
      wildcard: false,
      index: false,
      setHeaders: (res, filePath) => {
        res.header(
          'Cache-Control',
          filePath.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
        );
      },
    });
  }

  app.setNotFoundHandler((request, reply) => {
    // Un fichier d'/assets absent (onglet resté sur une ancienne version) reçoit une vraie 404 :
    // renvoyer la page d'accueil à la place casserait le chargement du module côté navigateur.
    const isPage =
      (request.method === 'GET' || request.method === 'HEAD') &&
      !request.url.startsWith('/api/') &&
      !request.url.startsWith('/assets/');
    if (isPage && hasWeb) {
      return reply.header('Cache-Control', 'no-cache').type('text/html; charset=utf-8').sendFile('index.html');
    }
    return reply
      .code(404)
      .send({ error: 'NOT_FOUND', message: translate('Ressource introuvable', requestLang(request.headers)) });
  });

  return app;
}
