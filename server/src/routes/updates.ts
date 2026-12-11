import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { conflict, parse } from '../errors.ts';
import { currentUser, requireAdmin } from '../plugins/auth.ts';
import { UpdateError } from '../services/updates.ts';

const SettingsBody = z.object({ check: z.boolean(), auto: z.boolean() });

/**
 * Mises à jour (administrateurs) : état, vérification à la demande, réglages, demande
 * d'installation à l'assistant de l'hôte et journal du dernier passage.
 */
export async function updateRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  app.addHook('preHandler', requireAdmin);
  const { updates, audit } = ctx;

  app.get('/', async () => updates.state());

  app.post('/check', async () => {
    await updates.check(true);
    return updates.state();
  });

  app.put('/settings', async (request) => {
    const body = parse(SettingsBody, request.body);
    updates.saveSettings(body);
    const actor = currentUser(request);
    audit.record({
      action: 'settings.updates_updated',
      userId: actor.id,
      username: actor.username,
      ip: request.ip,
      details: { check: body.check, auto: body.auto },
    });
    return updates.state();
  });

  app.post('/install', async (request) => {
    try {
      updates.requestInstall();
    } catch (error) {
      if (error instanceof UpdateError) throw conflict(error.message, error.code);
      throw error;
    }
    const actor = currentUser(request);
    const state = updates.state();
    audit.record({
      action: 'update.requested',
      userId: actor.id,
      username: actor.username,
      ip: request.ip,
      target: state.latest?.version ?? null,
      details: { from: state.current },
    });
    return state;
  });

  app.get('/log', async () => ({ log: updates.log() }));
}
