import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { parse } from '../errors.ts';
import { requireAdmin } from '../plugins/auth.ts';

const AuditQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  before: z.coerce.number().int().positive().optional(),
  action: z
    .string()
    .regex(/^[a-z0-9_.]{1,40}$/)
    .optional(),
});

export async function adminRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  app.addHook('preHandler', requireAdmin);

  app.get('/audit', async (request) => {
    const query = parse(AuditQuery, request.query);
    const entries = ctx.audit.list({ limit: query.limit, before: query.before, action: query.action });
    return { entries, nextBefore: entries.length === query.limit ? (entries.at(-1)?.id ?? null) : null };
  });
}

export async function metaRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  app.get('/meta', async () => ({
    name: ctx.config.appName,
    version: ctx.config.version,
    sharesEnabled: ctx.config.sharesEnabled,
  }));

  /** Sonde de santé (Docker). Ne divulgue aucune information sensible. */
  app.get('/health', { config: { rateLimit: false } }, async () => ({
    status: 'ok',
    qbittorrent: ctx.sync.connected ? 'up' : 'down',
  }));
}
