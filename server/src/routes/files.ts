import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { badRequest, parse } from '../errors.ts';
import { contentDisposition, extOf, hardenFileResponse, sendFile, srtToVtt } from '../lib/http-file.ts';
import { createZipStream } from '../lib/zip.ts';
import { currentUser, requireUser } from '../plugins/auth.ts';

const PathQuery = z.object({
  path: z.string().max(4096).default(''),
  hidden: z.enum(['0', '1']).default('0'),
});

const DeleteBody = z.object({ paths: z.array(z.string().min(1).max(4096)).min(1).max(200) });

/** Envoie un dossier sous forme d'archive ZIP générée à la volée. */
export function sendZip(
  ctx: AppContext,
  request: FastifyRequest,
  reply: FastifyReply,
  base: string,
  dir: string,
  name: string,
): FastifyReply {
  hardenFileResponse(reply);
  reply
    .header('Content-Type', 'application/zip')
    .header('Content-Disposition', contentDisposition('attachment', `${name}.zip`))
    .header('Cache-Control', 'no-store');
  // HEAD : en-têtes seulement, sans parcourir ni lire le dossier.
  if (request.method === 'HEAD') return reply.send();
  return reply.send(createZipStream(ctx.files.walk(base, dir, name)));
}

export async function fileRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { files, audit } = ctx;
  app.addHook('preHandler', requireUser());

  app.get('/list', async (request) => {
    const user = currentUser(request);
    const query = parse(PathQuery, request.query);
    const base = files.baseFor(user);
    if (user.role !== 'admin') await files.ensureUserDir(user.username);
    return files.list(base, query.path, query.hidden === '1');
  });

  // GET et HEAD déclarés explicitement : la route HEAD automatique de Fastify remplacerait
  // Content-Length par 0, alors que les gestionnaires de téléchargement s'en servent.
  app.route({
    method: ['GET', 'HEAD'],
    url: '/download',
    handler: async (request, reply) => {
      const user = currentUser(request);
      const { path: rel } = parse(PathQuery, request.query);
      const base = files.baseFor(user);
      const abs = await files.resolve(base, rel);
      const stat = await fs.promises.stat(abs);
      if (stat.isDirectory()) {
        const name =
          path.basename(abs) === path.basename(base) && rel.replace(/^\/+|\/+$/g, '') === ''
            ? user.username
            : path.basename(abs);
        return sendZip(ctx, request, reply, base, abs, name);
      }
      return sendFile(request, reply, abs, { disposition: 'attachment' });
    },
  });

  app.route({
    method: ['GET', 'HEAD'],
    url: '/stream',
    handler: async (request, reply) => {
      const user = currentUser(request);
      const { path: rel } = parse(PathQuery, request.query);
      const abs = await files.resolve(files.baseFor(user), rel);
      const stat = await fs.promises.stat(abs);
      if (!stat.isFile()) throw badRequest('Ce chemin n’est pas un fichier');
      return sendFile(request, reply, abs, { disposition: 'inline' });
    },
  });

  app.get('/subtitle', async (request, reply) => {
    const user = currentUser(request);
    const { path: rel } = parse(PathQuery, request.query);
    const abs = await files.resolve(files.baseFor(user), rel);
    const ext = extOf(abs);
    if (ext !== 'srt' && ext !== 'vtt') throw badRequest('Format de sous-titres non pris en charge');
    const stat = await fs.promises.stat(abs);
    if (!stat.isFile() || stat.size > 5 * 1024 * 1024) throw badRequest('Fichier de sous-titres invalide');
    const raw = await fs.promises.readFile(abs);
    let text = raw.toString('utf8');
    if (text.includes('�')) text = raw.toString('latin1'); // anciens .srt en Windows-1252
    hardenFileResponse(reply);
    return reply
      .header('Content-Type', 'text/vtt; charset=utf-8')
      .header('Cache-Control', 'private, max-age=300')
      .send(ext === 'srt' ? srtToVtt(text) : text);
  });

  app.post('/delete', async (request) => {
    const user = currentUser(request);
    const { paths } = parse(DeleteBody, request.body);
    const base = files.baseFor(user);
    for (const rel of paths) await files.remove(base, rel);
    audit.record({
      action: 'file.deleted',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      target: paths.slice(0, 5).join(', '),
      details: { count: paths.length },
    });
    return { ok: true };
  });
}
