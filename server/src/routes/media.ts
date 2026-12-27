import type { FastifyInstance, FastifyRequest } from 'fastify';
import path from 'node:path';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { parse } from '../errors.ts';
import { fileKind, hardenFileResponse } from '../lib/http-file.ts';
import { currentUser, requireUser } from '../plugins/auth.ts';

const seconds = z.number().finite().min(0).max(1_000_000);

const PathQuery = z.object({ path: z.string().min(1, 'Chemin requis').max(4096) });
const StreamQuery = PathQuery.extend({
  start: z.coerce.number().pipe(seconds).default(0),
  audio: z.coerce.number().int().min(0).max(1000).nullable().default(null),
  copy: z.enum(['0', '1']).default('0'),
});
const ProgressBody = PathQuery.extend({ position: seconds, duration: seconds });
const WatchedBody = PathQuery.extend({ watched: z.boolean() });

const UNFINISHED = 12;

/** Lecture : pistes d'une vidéo, conversion à la volée et reprise là où l'on s'était arrêté. */
export async function mediaRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { files, media, playback } = ctx;
  app.addHook('preHandler', requireUser());

  const resolve = (request: FastifyRequest, relative: string) =>
    files.resolve(files.baseFor(currentUser(request)), relative);

  app.get('/info', async (request) => {
    const { path: relative } = parse(PathQuery, request.query);
    return { info: await media.probe(await resolve(request, relative)) };
  });

  // Pas de route HEAD : elle lancerait une conversion entière pour rien.
  app.get('/stream', { exposeHeadRoute: false }, async (request, reply) => {
    const query = parse(StreamQuery, request.query);
    const file = await resolve(request, query.path);
    const stream = await media.convert(file, { start: query.start, audio: query.audio, copyVideo: query.copy === '1' });
    // Lecteur fermé avant même le début de l'envoi : FFmpeg n'a plus de raison de tourner.
    if (request.raw.destroyed || reply.raw.destroyed) stream.destroy();
    hardenFileResponse(reply);
    return (
      reply
        .header('Content-Type', 'video/mp4')
        .header('Cache-Control', 'no-store')
        // nginx ne doit pas tout accumuler : c'est la lecture qui règle le rythme de la conversion.
        .header('X-Accel-Buffering', 'no')
        .send(stream)
    );
  });

  /** Lectures à reprendre, sans celles dont le fichier a disparu ou n'est plus accessible. */
  app.get('/progress', async (request) => {
    const user = currentUser(request);
    const base = files.baseFor(user);
    const entries = await Promise.all(
      playback.unfinished(user.id, UNFINISHED * 2).map(async ({ path: rootPath, ...progress }) => {
        const relative = files.relative(base, path.join(files.root, ...rootPath.split('/')));
        if (!relative || !(await files.resolve(base, relative).catch(() => null))) return null;
        const name = path.posix.basename(relative);
        return { ...progress, path: relative, name, kind: fileKind(name) };
      }),
    );
    return { entries: entries.filter((entry) => entry !== null).slice(0, UNFINISHED) };
  });

  app.put('/progress', async (request) => {
    const body = parse(ProgressBody, request.body);
    const file = files.toRootPath(await resolve(request, body.path));
    return { progress: playback.save(currentUser(request).id, file, body.position, body.duration) };
  });

  app.put('/watched', async (request) => {
    const body = parse(WatchedBody, request.body);
    playback.setWatched(currentUser(request).id, files.toRootPath(await resolve(request, body.path)), body.watched);
    return { ok: true };
  });
}
