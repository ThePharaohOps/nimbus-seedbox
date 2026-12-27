import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { badRequest, parse } from '../errors.ts';
import { contentDisposition, extOf, hardenFileResponse, sendFile, srtToVtt } from '../lib/http-file.ts';
import { createZipStream } from '../lib/zip.ts';
import { requestLang, translate } from '../lib/i18n.ts';
import { currentUser, requireAdmin, requireUser, type AuthUser } from '../plugins/auth.ts';
import type { Extraction } from '../services/extractor.ts';
import { createFolder, moveEntry, renameEntry } from '../services/file-manager.ts';
import { analyzeStorage } from '../services/storage.ts';

const PathQuery = z.object({
  path: z.string().max(4096).default(''),
  hidden: z.enum(['0', '1']).default('0'),
});

const FilePath = z.string().min(1, 'Chemin requis').max(4096);
const FolderBody = z.object({ path: z.string().max(4096).default(''), name: z.string().max(255) });
const RenameBody = z.object({ path: FilePath, name: z.string().max(255) });
const MoveBody = z.object({ paths: z.array(FilePath).min(1).max(200), folder: z.string().max(4096) });
const ExtractBody = z.object({ path: FilePath });
const ExtractionSettingsBody = z.object({ auto: z.boolean() });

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
  const { files, audit, extractor } = ctx;
  app.addHook('preHandler', requireUser());

  app.get('/list', async (request) => {
    const user = currentUser(request);
    const query = parse(PathQuery, request.query);
    const base = files.baseFor(user);
    if (user.role !== 'admin') await files.ensureUserDir(user.username);
    const listing = await files.list(base, query.path, query.hidden === '1');
    const progress = ctx.playback.inFolder(user.id, files.toRootPath(await files.resolve(base, listing.path)));
    return {
      ...listing,
      entries: listing.entries.map((entry) => ({
        ...entry,
        progress: progress.get(files.toRootPath(path.join(base, ...entry.path.split('/')))) ?? null,
      })),
    };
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

  // --- Rangement ------------------------------------------------------------------------

  const relativeTo = (user: AuthUser, absolute: string) => files.relative(files.baseFor(user), absolute) ?? '';

  app.post('/folder', async (request) => {
    const user = currentUser(request);
    const body = parse(FolderBody, request.body);
    const created = await createFolder(ctx, files.baseFor(user), body.path, body.name);
    return { path: relativeTo(user, created) };
  });

  app.post('/rename', async (request) => {
    const user = currentUser(request);
    const body = parse(RenameBody, request.body);
    const renamed = await renameEntry(ctx, files.baseFor(user), body.path, body.name);
    audit.record({
      action: 'file.renamed',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      target: body.path,
      details: { name: body.name },
    });
    return { path: relativeTo(user, renamed) };
  });

  app.post('/move', async (request) => {
    const user = currentUser(request);
    const body = parse(MoveBody, request.body);
    for (const source of body.paths) await moveEntry(ctx, files.baseFor(user), source, body.folder);
    audit.record({
      action: 'file.moved',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      target: body.paths.slice(0, 5).join(', '),
      details: { count: body.paths.length, folder: body.folder || '/' },
    });
    return { ok: true };
  });

  /** Répartition de l'espace disque, plus gros fichiers et restes sans torrent. */
  app.get('/storage', async (request) => {
    const base = files.baseFor(currentUser(request));
    await fs.promises.mkdir(base, { recursive: true });
    return { report: await analyzeStorage(ctx, base) };
  });

  // --- Extraction d'archives --------------------------------------------------------------

  /** Extraction vue par un utilisateur : chemins relatifs à son espace, erreur dans sa langue. */
  const extractionView = (request: FastifyRequest, extraction: Extraction) => {
    const user = currentUser(request);
    const local = (rel: string) => relativeTo(user, path.join(files.root, ...rel.split('/')));
    return {
      ...extraction,
      source: local(extraction.source),
      destination: extraction.destination && local(extraction.destination),
      error: extraction.error && translate(extraction.error, requestLang(request.headers)),
    };
  };

  app.get('/extractions', async (request) => {
    const user = currentUser(request);
    const list = extractor.list(user.role === 'admin' ? null : user.id);
    return { extractions: list.map((extraction) => extractionView(request, extraction)) };
  });

  app.post('/extract', async (request) => {
    const user = currentUser(request);
    const body = parse(ExtractBody, request.body);
    const archive = await files.resolve(files.baseFor(user), body.path);
    if (!(await fs.promises.stat(archive)).isFile()) throw badRequest('Ce chemin n’est pas un fichier');
    // Dans l'espace d'un utilisateur, l'espace occupé compte dans son quota.
    const ownerName = files.ownerOf(archive);
    const owner = ownerName ? ctx.users.findByUsername(ownerName) : undefined;
    const extraction = await extractor.enqueue(owner?.id ?? user.id, archive, 'manual');
    audit.record({
      action: 'file.extracted',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      target: body.path,
    });
    return { extraction: extractionView(request, extraction) };
  });

  app.get('/extraction-settings', { preHandler: requireAdmin }, async () => ({
    settings: extractor.settings(),
    available: await extractor.available(),
  }));

  app.put('/extraction-settings', { preHandler: requireAdmin }, async (request) => {
    const user = currentUser(request);
    const settings = parse(ExtractionSettingsBody, request.body);
    extractor.saveSettings(settings);
    audit.record({
      action: 'settings.extraction_updated',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      details: { ...settings },
    });
    return { settings };
  });
}
