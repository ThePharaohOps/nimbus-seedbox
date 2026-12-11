import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.ts';
import { PROMETHEUS_CONTENT_TYPE } from '../lib/prometheus.ts';
import { collectMetrics } from '../services/metrics.ts';

export const METRICS_PATH = '/metrics';

/**
 * Métriques pour Prometheus. Authentification par jeton d'accès de portée « metrics »
 * (administrateurs) : `Authorization: Bearer nimbus_…`, comme le permet `authorization`
 * dans la configuration de collecte de Prometheus.
 */
export async function metricsRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { tokens, limits } = ctx;

  app.get(METRICS_PATH, async (request, reply) => {
    const ipKey = `ip:${request.ip}`;
    const token = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? '')?.[1];
    if (limits.ip.retryAfter(ipKey) > 0) return reply.code(429).type('text/plain').send('Too Many Requests\n');
    const result = token ? tokens.authenticate(token, 'metrics', request.ip) : null;
    if (!result) {
      // Un jeton refusé compte comme un échec de connexion (protection contre le bourrinage).
      if (token && limits.ip.fail(ipKey)) ctx.notifications.loginBlocked(request.ip, null);
      return reply
        .code(401)
        .header('WWW-Authenticate', 'Bearer realm="nimbus"')
        .type('text/plain')
        .send('Unauthorized\n');
    }
    return reply
      .header('Cache-Control', 'no-store')
      .type(PROMETHEUS_CONTENT_TYPE)
      .send(await collectMetrics(ctx));
  });
}
