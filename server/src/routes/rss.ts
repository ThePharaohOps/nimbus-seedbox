import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { HttpError, badRequest, parse } from '../errors.ts';
import { publicHttpUrlError } from '../lib/trackers.ts';
import { currentUser, requireUser } from '../plugins/auth.ts';
import { NAME_RE } from '../services/rss.ts';
import { addTorrentsForUser, assertMagnet, quotaReached, userTarget } from '../services/torrent-add.ts';

const Name = z.string().trim().regex(NAME_RE, 'Nom invalide (1 à 64 caractères)');
const NameParams = z.object({ name: Name });
const FeedBody = z.object({ name: Name, url: z.string().trim().min(1, 'URL vide').max(2048) });
const RuleBody = z.object({
  enabled: z.boolean(),
  mustContain: z.string().max(500),
  mustNotContain: z.string().max(500),
  useRegex: z.boolean(),
  episodeFilter: z.string().max(200),
  smartFilter: z.boolean(),
  feeds: z.array(Name).max(100),
  addPaused: z.boolean(),
});
const DownloadBody = z.object({ feed: Name, articleId: z.string().min(1).max(4096) });

/** Flux RSS et téléchargement automatique, propres à chaque utilisateur. */
export async function rssRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { rss, audit } = ctx;
  app.addHook('preHandler', requireUser());

  app.get('/', async (request) => {
    const user = currentUser(request);
    return { ...(await rss.list(user.username)), quotaReached: quotaReached(ctx, user) };
  });

  app.post('/feeds', async (request) => {
    const user = currentUser(request);
    const body = parse(FeedBody, request.body);
    await rss.addFeed(user.username, body.name, body.url);
    audit.record({
      action: 'rss.feed_added',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      target: body.name,
      details: { host: new URL(body.url).host },
    });
    return { ok: true };
  });

  app.delete('/feeds/:name', async (request) => {
    const user = currentUser(request);
    const { name } = parse(NameParams, request.params);
    await rss.removeFeed(user.username, name);
    audit.record({
      action: 'rss.feed_removed',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      target: name,
    });
    return { ok: true };
  });

  app.post('/feeds/:name/refresh', async (request) => {
    const user = currentUser(request);
    const { name } = parse(NameParams, request.params);
    await rss.refreshFeed(user.username, name);
    return { ok: true };
  });

  app.put('/rules/:name', async (request) => {
    const user = currentUser(request);
    const { name } = parse(NameParams, request.params);
    const body = parse(RuleBody, request.body);
    if (body.enabled && quotaReached(ctx, user)) {
      throw new HttpError(
        403,
        'Quota de stockage atteint : libérez de l’espace avant d’activer une règle',
        'QUOTA_EXCEEDED',
      );
    }
    await rss.saveRule(user.username, name, body, await userTarget(ctx, user.username));
    audit.record({
      action: 'rss.rule_saved',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      target: name,
      details: { enabled: body.enabled, feeds: body.feeds.length },
    });
    return { ok: true };
  });

  app.delete('/rules/:name', async (request) => {
    const user = currentUser(request);
    const { name } = parse(NameParams, request.params);
    await rss.removeRule(user.username, name);
    audit.record({
      action: 'rss.rule_removed',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      target: name,
    });
    return { ok: true };
  });

  app.get('/rules/:name/matches', async (request) => {
    const user = currentUser(request);
    const { name } = parse(NameParams, request.params);
    return { titles: await rss.matches(user.username, name) };
  });

  /** Ajoute l'article d'un flux, avec les mêmes contrôles qu'un ajout manuel (quota compris). */
  app.post('/download', async (request) => {
    const user = currentUser(request);
    const body = parse(DownloadBody, request.body);
    const url = await rss.articleUrl(user.username, body.feed, body.articleId);
    if (url.toLowerCase().startsWith('magnet:')) {
      assertMagnet(url);
    } else {
      const error = publicHttpUrlError(url);
      if (error) throw badRequest(`Lien de l’article refusé : ${error}`, 'INVALID_URL');
    }
    return addTorrentsForUser(
      ctx,
      user,
      { urls: [url], files: [], stopped: false, sequential: false },
      { ip: request.ip, source: 'rss' },
    );
  });
}
