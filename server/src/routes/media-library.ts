import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { badRequest, HttpError, parse } from '../errors.ts';
import { requestLang, translate } from '../lib/i18n.ts';
import { currentUser, requireAdmin } from '../plugins/auth.ts';
import { LIBRARY_KINDS } from '../services/media-library.ts';

const Body = z.object({
  kind: z.enum(LIBRARY_KINDS).nullable(),
  url: z.string().max(2048).default(''),
  token: z.string().max(512).default(''),
});

/** Réglages de l'actualisation de Jellyfin ou de Plex (administrateurs). */
export async function mediaLibraryRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { mediaLibrary, audit } = ctx;
  app.addHook('preHandler', requireAdmin);

  /** État de l'intégration, dernière erreur dans la langue de l'interface. */
  const status = (request: FastifyRequest) => {
    const { last, ...library } = mediaLibrary.status();
    const error = last?.error && translate(last.error, requestLang(request.headers));
    return { ...library, last: last && { ...last, error: error ?? null } };
  };

  app.get('/', async (request) => ({ library: status(request) }));

  app.put('/', async (request) => {
    const user = currentUser(request);
    const target = mediaLibrary.resolve(parse(Body, request.body));
    mediaLibrary.save(target);
    audit.record({
      action: 'settings.library_updated',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      details: { kind: target?.kind ?? null },
    });
    return { library: status(request) };
  });

  /** Vérifie l'adresse et la clé en cours de saisie, sans rien enregistrer. */
  app.post('/test', async (request) => {
    const target = mediaLibrary.resolve(parse(Body, request.body));
    if (!target) throw badRequest('Choisissez Jellyfin ou Plex', 'INVALID_LIBRARY');
    try {
      return { server: await mediaLibrary.test(target) };
    } catch (error) {
      throw new HttpError(502, `Connexion impossible : ${(error as Error).message}`, 'LIBRARY_FAILED');
    }
  });
}
