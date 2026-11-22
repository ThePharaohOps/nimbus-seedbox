import fs from 'node:fs';
import path from 'node:path';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { LogController, type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { AppContext } from './context.ts';
import { HttpError } from './errors.ts';
import { registerAuth } from './plugins/auth.ts';
import { registerSecurity } from './plugins/security.ts';
import { adminRoutes, metaRoutes } from './routes/admin.ts';
import { authRoutes } from './routes/auth.ts';
import { fileRoutes } from './routes/files.ts';
import { shareRoutes } from './routes/shares.ts';
import { statsRoutes } from './routes/stats.ts';
import { torrentRoutes } from './routes/torrents.ts';
import { userRoutes } from './routes/users.ts';
import { QbtError } from './services/qbittorrent.ts';

/** Masque les jetons de partage dans les journaux. */
const maskUrl = (url: string) => url.replace(/(\/s(?:hares)?\/)[A-Za-z0-9_-]{20,}/g, '$1***');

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
    if (error instanceof HttpError) {
      return reply.code(error.statusCode).send({ error: error.code, message: error.message });
    }
    if (error instanceof QbtError) {
      request.log.warn({ reason: error.message, status: error.status }, 'Erreur qBittorrent');
      if (error.status === 404) return reply.code(404).send({ error: 'NOT_FOUND', message: 'Torrent introuvable' });
      return reply.code(502).send({ error: 'QBITTORRENT_ERROR', message: `qBittorrent : ${error.message}` });
    }
    const err = error as { statusCode?: number; code?: string; message?: string };
    if (err.statusCode === 429) {
      return reply.code(429).send({ error: 'RATE_LIMITED', message: 'Trop de requêtes : patientez un instant.' });
    }
    if (err.statusCode === 413 || err.code === 'FST_REQ_FILE_TOO_LARGE') {
      return reply.code(413).send({ error: 'PAYLOAD_TOO_LARGE', message: 'Fichier trop volumineux (10 Mo maximum).' });
    }
    if (err.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
      return reply.code(err.statusCode).send({ error: err.code ?? 'BAD_REQUEST', message: 'Requête invalide' });
    }
    request.log.error({ err: error }, 'Erreur interne');
    return reply.code(500).send({ error: 'INTERNAL_ERROR', message: 'Erreur interne du serveur' });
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
      await api.register(async (scope) => userRoutes(scope, ctx), { prefix: '/users' });
      await api.register(async (scope) => torrentRoutes(scope, ctx), { prefix: '/torrents' });
      await api.register(async (scope) => fileRoutes(scope, ctx), { prefix: '/files' });
      await api.register(async (scope) => statsRoutes(scope, ctx));
      await api.register(async (scope) => shareRoutes(scope, ctx));
      await api.register(async (scope) => adminRoutes(scope, ctx), { prefix: '/admin' });
    },
    { prefix: '/api' },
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
    const isPage = (request.method === 'GET' || request.method === 'HEAD') && !request.url.startsWith('/api/');
    if (isPage && hasWeb) {
      return reply.header('Cache-Control', 'no-cache').type('text/html; charset=utf-8').sendFile('index.html');
    }
    return reply.code(404).send({ error: 'NOT_FOUND', message: 'Ressource introuvable' });
  });

  return app;
}
