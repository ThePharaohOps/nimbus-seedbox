import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { HttpError, forbidden, notFound, parse } from '../errors.ts';
import { sendFile } from '../lib/http-file.ts';
import { currentUser, requireUser } from '../plugins/auth.ts';
import { shareIsActive, type PublicShare, type ShareRow } from '../services/shares.ts';
import { sendZip } from './files.ts';

const CreateBody = z.object({
  path: z.string().min(1, 'Chemin requis').max(4096),
  expiresIn: z
    .number()
    .int()
    .min(300)
    .max(365 * 86_400)
    .nullable()
    .default(7 * 86_400),
  maxDownloads: z.number().int().min(1).max(100_000).nullable().default(null),
});

const TokenParams = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Lien invalide') });
const IdParams = z.object({ id: z.string().min(5).max(32) });

const publicLimit = { rateLimit: { max: 60, timeWindow: '1 minute' } };

export async function shareRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { shares, files, users, audit, config } = ctx;

  function origin(request: FastifyRequest): string {
    return config.publicOrigin ?? `${request.protocol}://${request.host}`;
  }

  function toPublic(row: ShareRow & { owner?: string }, request: FastifyRequest): PublicShare {
    return {
      id: row.id,
      url: `${origin(request)}/s/${shares.token(row)}`,
      path: row.path,
      name: row.name,
      isDir: row.is_dir === 1,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      maxDownloads: row.max_downloads,
      downloadCount: row.download_count,
      lastDownloadAt: row.last_download_at,
      active: shareIsActive(row),
      ...(row.owner ? { owner: row.owner } : {}),
    };
  }

  /**
   * Résout la cible d'un partage au moment du téléchargement : le propriétaire doit
   * toujours exister, être actif, et le chemin doit toujours être dans SON espace actuel.
   */
  async function resolveShare(token: string) {
    const share = shares.findByToken(token);
    if (!share || !shareIsActive(share))
      throw notFound('Ce lien de partage n’existe pas ou a expiré', 'SHARE_UNAVAILABLE');
    const owner = users.findById(share.user_id);
    if (!owner || owner.disabled) throw notFound('Ce lien de partage n’existe pas ou a expiré', 'SHARE_UNAVAILABLE');
    const base = files.baseFor(owner);
    const abs = await files.resolve(files.root, share.path).catch(() => {
      throw notFound('Le fichier partagé n’existe plus', 'SHARE_UNAVAILABLE');
    });
    if (!files.relative(base, abs)) throw notFound('Ce lien de partage n’existe pas ou a expiré', 'SHARE_UNAVAILABLE');
    const stat = await fs.promises.stat(abs);
    return { share, owner, base, abs, stat };
  }

  // --- Gestion (authentifiée) ---------------------------------------------------------

  app.get('/shares', { preHandler: requireUser() }, async (request) => {
    const user = currentUser(request);
    return { shares: shares.list(user.role === 'admin' ? null : user.id).map((row) => toPublic(row, request)) };
  });

  app.post('/shares', { preHandler: requireUser() }, async (request) => {
    if (!config.sharesEnabled) throw forbidden('Les liens de partage sont désactivés sur ce serveur');
    const user = currentUser(request);
    const body = parse(CreateBody, request.body);
    const abs = await files.resolve(files.baseFor(user), body.path);
    const rel = files.relative(files.root, abs);
    if (!rel) throw forbidden('Impossible de partager la racine');
    const stat = await fs.promises.stat(abs);
    const share = shares.create({
      userId: user.id,
      path: rel,
      name: path.basename(abs),
      isDir: stat.isDirectory(),
      expiresAt: body.expiresIn === null ? null : Date.now() + body.expiresIn * 1000,
      maxDownloads: body.maxDownloads,
    });
    audit.record({
      action: 'share.created',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      target: rel,
      details: { expiresIn: body.expiresIn, maxDownloads: body.maxDownloads },
    });
    return { share: toPublic(share, request) };
  });

  app.delete('/shares/:id', { preHandler: requireUser() }, async (request) => {
    const user = currentUser(request);
    const { id } = parse(IdParams, request.params);
    const share = shares.findById(id);
    if (!share || (share.user_id !== user.id && user.role !== 'admin')) throw notFound('Lien introuvable');
    shares.revoke(id);
    audit.record({
      action: 'share.revoked',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      target: share.path,
    });
    return { ok: true };
  });

  // --- Accès public -------------------------------------------------------------------

  app.get('/public/shares/:token', { config: publicLimit }, async (request) => {
    if (!config.sharesEnabled) throw notFound('Ce lien de partage n’existe pas ou a expiré', 'SHARE_UNAVAILABLE');
    const { token } = parse(TokenParams, request.params);
    const { share, stat } = await resolveShare(token);
    return {
      appName: config.appName,
      name: share.name,
      isDir: stat.isDirectory(),
      size: stat.isDirectory() ? null : stat.size,
      expiresAt: share.expires_at,
      downloadsLeft: share.max_downloads === null ? null : share.max_downloads - share.download_count,
    };
  });

  app.route({
    method: ['GET', 'HEAD'],
    url: '/public/shares/:token/download',
    config: publicLimit,
    handler: async (request, reply) => {
      if (!config.sharesEnabled) throw notFound('Ce lien de partage n’existe pas ou a expiré', 'SHARE_UNAVAILABLE');
      const { token } = parse(TokenParams, request.params);
      const { share, owner, base, abs, stat } = await resolveShare(token);
      const register = () => {
        if (!shares.registerDownload(share.id)) {
          throw new HttpError(410, 'Ce lien a atteint son nombre maximal de téléchargements', 'SHARE_UNAVAILABLE');
        }
        audit.record({
          action: 'share.downloaded',
          userId: owner.id,
          username: owner.username,
          ip: request.ip,
          target: share.path,
        });
      };
      // Un téléchargement est compté à son début (pas pour chaque requête de reprise).
      const range = request.headers.range?.trim();
      if (request.method !== 'HEAD' && (!range || range.startsWith('bytes=0-'))) register();
      if (stat.isDirectory()) return sendZip(ctx, request, reply, base, abs, share.name);
      return sendFile(request, reply, abs, { disposition: 'attachment' });
    },
  });
}
