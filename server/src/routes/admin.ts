import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { badRequest, HttpError, parse } from '../errors.ts';
import { requestLang } from '../lib/i18n.ts';
import { currentUser, requireAdmin } from '../plugins/auth.ts';
import { CHANNELS, EVENTS, type NotificationEvent } from '../services/notifications.ts';

const AuditQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  before: z.coerce.number().int().positive().optional(),
  action: z
    .string()
    .regex(/^[a-z0-9_.]{1,40}$/)
    .optional(),
});

const NotificationBody = z.object({
  channel: z.enum(CHANNELS).nullable(),
  url: z.string().trim().max(2048).optional(),
  token: z.string().max(512).optional(),
  chatId: z.string().trim().max(64).optional(),
  events: z.object(
    Object.fromEntries(EVENTS.map((event) => [event, z.boolean()])) as Record<NotificationEvent, z.ZodBoolean>,
  ),
  diskThreshold: z.number().int().min(1).max(50),
});

export async function adminRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  app.addHook('preHandler', requireAdmin);

  app.get('/audit', async (request) => {
    const query = parse(AuditQuery, request.query);
    const entries = ctx.audit.list({ limit: query.limit, before: query.before, action: query.action });
    return { entries, nextBefore: entries.length === query.limit ? (entries.at(-1)?.id ?? null) : null };
  });

  // --- Notifications ---------------------------------------------------------------------

  app.get('/notifications', async () => ({ settings: ctx.notifications.publicSettings() }));

  app.put('/notifications', async (request) => {
    const body = parse(NotificationBody, request.body);
    const settings = ctx.notifications.resolve(body, requestLang(request.headers));
    ctx.notifications.save(settings);
    const actor = currentUser(request);
    ctx.audit.record({
      action: 'settings.notifications_updated',
      userId: actor.id,
      username: actor.username,
      ip: request.ip,
      details: { channel: settings.channel },
    });
    return { settings: ctx.notifications.publicSettings() };
  });

  /** Envoie un message de test avec la saisie en cours (les secrets absents sont repris). */
  app.post('/notifications/test', async (request) => {
    const body = parse(NotificationBody, request.body);
    const settings = ctx.notifications.resolve(body, requestLang(request.headers));
    if (settings.channel === null) throw badRequest('Choisissez un canal de notification', 'INVALID_NOTIFICATION');
    try {
      await ctx.notifications.test(settings);
    } catch (error) {
      throw new HttpError(502, `Envoi impossible : ${(error as Error).message}`, 'NOTIFICATION_FAILED');
    }
    return { ok: true };
  });
}

export async function metaRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  app.get('/meta', async () => ({
    name: ctx.config.appName,
    version: ctx.config.version,
    sharesEnabled: ctx.config.sharesEnabled,
    // Les passkeys sont liées à l'adresse publique du panneau.
    passkeys: ctx.config.publicOrigin !== null,
    mediaConversion: await ctx.media.available(),
    extraction: await ctx.extractor.available(),
  }));

  /** Sonde de santé (Docker). Ne divulgue aucune information sensible. */
  app.get('/health', { config: { rateLimit: false } }, async () => ({
    status: 'ok',
    qbittorrent: ctx.sync.connected ? 'up' : 'down',
  }));
}
