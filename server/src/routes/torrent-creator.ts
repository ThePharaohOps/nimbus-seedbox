import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { badRequest, parse } from '../errors.ts';
import { requestLang, translate } from '../lib/i18n.ts';
import { currentUser, requireUser } from '../plugins/auth.ts';
import { assertTrackerUrls } from '../services/torrent-add.ts';
import type { CreationJob } from '../services/torrent-creator.ts';

const CreateBody = z.object({
  path: z.string().min(1).max(4096),
  private: z.boolean().default(false),
  trackers: z.array(z.string().trim().min(1).max(2048)).max(50).default([]),
  comment: z.string().trim().max(500).default(''),
  seed: z.boolean().default(false),
});

const IdParams = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{16}$/, 'Identifiant invalide') });

/** Création de .torrent depuis un fichier ou un dossier de son espace. */
export async function torrentCreatorRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { creator, files } = ctx;
  app.addHook('preHandler', requireUser());

  /** Messages d'erreur dans la langue de l'interface. */
  const view = (request: FastifyRequest, job: CreationJob) => {
    const lang = requestLang(request.headers);
    return {
      ...job,
      error: job.error && translate(job.error, lang),
      seedError: job.seedError && translate(job.seedError, lang),
    };
  };

  app.post('/', async (request) => {
    const user = currentUser(request);
    const body = parse(CreateBody, request.body);
    const base = files.baseFor(user);
    const source = await files.resolve(base, body.path);
    if (source === (await files.resolve(base, ''))) throw badRequest('Choisissez un fichier ou un dossier');
    assertTrackerUrls(body.trackers);
    const job = await creator.create(
      ctx,
      user,
      { source, private: body.private, trackers: body.trackers, comment: body.comment, seed: body.seed },
      { ip: request.ip, log: request.log },
    );
    return { job: view(request, job) };
  });

  app.get('/:id', async (request) => {
    const { id } = parse(IdParams, request.params);
    return { job: view(request, creator.get(currentUser(request).id, id)) };
  });

  app.get('/:id/file', async (request, reply) => {
    const { id } = parse(IdParams, request.params);
    const file = creator.file(currentUser(request).id, id);
    return reply
      .header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`)
      .header('Cache-Control', 'no-store')
      .type('application/x-bittorrent')
      .send(file.data);
  });
}
