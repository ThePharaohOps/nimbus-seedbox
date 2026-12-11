import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { parse } from '../errors.ts';
import { currentUser, requireUser } from '../plugins/auth.ts';
import { categoryFor } from '../services/ownership.ts';
import { SEEDING_ACTIONS, ruleTargets } from '../services/seeding-rules.ts';

const Criteria = z.object({
  ratio: z.number().min(0.1).max(1000).nullable(),
  days: z.number().int().min(1).max(3650).nullable(),
  action: z.enum(SEEDING_ACTIONS),
});

const RuleBody = Criteria.extend({ enabled: z.boolean() }).refine(
  (rule) => !rule.enabled || rule.ratio !== null || rule.days !== null,
  'Indiquez un ratio ou une durée de partage',
);

const PreviewQuery = z.object({
  ratio: z.coerce.number().min(0.1).max(1000).optional(),
  days: z.coerce.number().int().min(1).max(3650).optional(),
  action: z.enum(SEEDING_ACTIONS),
});

/** Règle de partage de l'utilisateur connecté (ses propres torrents). */
export async function seedingRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { seeding, sync, audit } = ctx;
  app.addHook('preHandler', requireUser());

  app.get('/', async (request) => ({ rule: seeding.get(currentUser(request).id) }));

  app.put('/', async (request) => {
    const user = currentUser(request);
    const rule = parse(RuleBody, request.body);
    seeding.save(user.id, rule);
    audit.record({
      action: 'settings.seeding_updated',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      details: rule,
    });
    return { rule };
  });

  /** Torrents qui atteignent déjà l'objectif : la règle s'appliquera à eux dès son activation. */
  app.get('/preview', async (request) => {
    const user = currentUser(request);
    const query = parse(PreviewQuery, request.query);
    const targets = ruleTargets(
      { ratio: query.ratio ?? null, days: query.days ?? null, action: query.action },
      sync.list(categoryFor(user.username)),
    );
    return { count: targets.length, names: targets.slice(0, 5).map((t) => t.name) };
  });
}
