import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { notFound, parse } from '../errors.ts';
import { requestLang, translate } from '../lib/i18n.ts';
import { currentUser, requireAdmin, requireUser } from '../plugins/auth.ts';
import { type CloudUpload, REMOTE_NAME_RE } from '../services/cloud.ts';
import { ownsCategory } from '../services/ownership.ts';
import { HASH_RE } from '../services/torrent-view.ts';

/** Dossier du remote : segments sans « . » ni « .. », barres obliques superflues retirées. */
const Folder = z
  .string()
  .max(200)
  .transform((value) =>
    value
      .split('/')
      .map((segment) => segment.trim())
      .filter(Boolean)
      .join('/'),
  )
  .refine(
    (value) => !/[\\\p{Cc}]/u.test(value) && value.split('/').every((s) => s !== '.' && s !== '..'),
    'Dossier invalide',
  );

const SettingsBody = z.object({
  remote: z.string().regex(REMOTE_NAME_RE, 'Nom de remote invalide').nullable(),
  folder: Folder,
  auto: z.boolean(),
});

const UploadBody = z.object({ hash: z.string().toLowerCase().regex(HASH_RE, 'Identifiant de torrent invalide') });

const IdParams = z.object({ id: z.coerce.number().int().positive() });

/**
 * Envoi vers le cloud : chacun suit (et annule) ses envois ; l'administrateur choisit la
 * destination et voit tous les envois.
 */
export async function cloudRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { cloud, qbt, audit } = ctx;
  app.addHook('preHandler', requireUser());

  const isAdmin = (request: FastifyRequest) => currentUser(request).role === 'admin';

  /** Messages d'erreur dans la langue de l'interface. */
  const view = (request: FastifyRequest, upload: CloudUpload) => ({
    ...upload,
    error: upload.error && translate(upload.error, requestLang(request.headers)),
  });

  /** Disponibilité des envois (action « Envoyer vers le cloud » des torrents). */
  app.get('/', async () => {
    const { remote, auto } = cloud.settings();
    return { enabled: cloud.enabled, configured: cloud.enabled && remote !== null, auto };
  });

  app.get('/uploads', async (request) => {
    const uploads = cloud.list(isAdmin(request) ? null : currentUser(request).id);
    return { uploads: uploads.map((upload) => view(request, upload)) };
  });

  app.post('/uploads', async (request) => {
    const user = currentUser(request);
    const { hash } = parse(UploadBody, request.body);
    cloud.assertReady();
    const [torrent] = await qbt.torrentsInfo([hash]);
    if (!torrent || (!isAdmin(request) && !ownsCategory(user.username, torrent.category))) {
      throw notFound('Torrent introuvable');
    }
    return { upload: view(request, await cloud.enqueue(torrent, 'manual')) };
  });

  app.delete('/uploads/:id', async (request) => {
    const { id } = parse(IdParams, request.params);
    const upload = await cloud.cancel(id, isAdmin(request) ? null : currentUser(request).id);
    return { upload: view(request, upload) };
  });

  app.get('/settings', { preHandler: requireAdmin }, async () => ({
    settings: cloud.settings(),
    status: await cloud.status(),
  }));

  app.put('/settings', { preHandler: requireAdmin }, async (request) => {
    const user = currentUser(request);
    const settings = parse(SettingsBody, request.body);
    await cloud.saveSettings(settings);
    audit.record({
      action: 'settings.cloud_updated',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      details: settings,
    });
    return { settings };
  });
}
