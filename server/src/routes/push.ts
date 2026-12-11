import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { parse } from '../errors.ts';
import { requestLang } from '../lib/i18n.ts';
import { currentUser, requireUser } from '../plugins/auth.ts';
import { EVENTS } from '../services/notifications.ts';
import { eventsFor } from '../services/push.ts';

/**
 * L'adresse d'abonnement (endpoint) permet d'écrire à l'appareil : elle voyage dans le corps
 * des requêtes, jamais dans l'URL (journaux d'accès).
 */
const Endpoint = z.object({ endpoint: z.url({ protocol: /^https$/ }).max(2048) });

const base64url = z
  .string()
  .max(200)
  .regex(/^[A-Za-z0-9_-]+=*$/, 'Clé invalide');

const SubscribeBody = Endpoint.extend({
  keys: z.object({ p256dh: base64url, auth: base64url }),
  events: z.array(z.enum(EVENTS)).max(EVENTS.length),
  device: z.string().trim().max(80).nullable().default(null),
});

const TEST_TEXT = {
  fr: { title: 'Notification de test', body: 'Les notifications de cet appareil fonctionnent.' },
  en: { title: 'Test notification', body: 'Notifications on this device are working.' },
};

/** Notifications push : abonnement de l'appareil courant aux évènements de son choix. */
export async function pushRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { push } = ctx;
  app.addHook('preHandler', requireUser());

  app.get('/', async (request) => {
    const user = currentUser(request);
    return { publicKey: push.publicKey(), events: eventsFor(user.role), devices: push.countDevices(user.id) };
  });

  /** Abonnement de cet appareil (null s'il n'est pas abonné avec ce compte). */
  app.post('/subscription/status', async (request) => {
    const { endpoint } = parse(Endpoint, request.body);
    return { device: push.device(currentUser(request).id, endpoint) };
  });

  app.post('/subscription', async (request) => {
    const body = parse(SubscribeBody, request.body);
    const device = push.subscribe(currentUser(request), {
      endpoint: body.endpoint,
      keys: body.keys,
      events: body.events,
      lang: requestLang(request.headers),
      device: body.device || null,
    });
    return { device };
  });

  app.post('/subscription/remove', async (request) => {
    const { endpoint } = parse(Endpoint, request.body);
    return { removed: push.unsubscribe(currentUser(request).id, endpoint) };
  });

  // Chaque test part vers le service push du navigateur : limité pour ne pas s'en faire bannir.
  app.post('/subscription/test', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (request) => {
    const { endpoint } = parse(Endpoint, request.body);
    const text = TEST_TEXT[requestLang(request.headers)];
    await push.test(currentUser(request).id, endpoint, { ...text, url: '/settings/notifications', tag: 'test' });
    return { ok: true };
  });
}
