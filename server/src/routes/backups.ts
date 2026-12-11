import fs from 'node:fs';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { badRequest, parse } from '../errors.ts';
import { confirmPassword, currentUser, requireAdmin } from '../plugins/auth.ts';
import type { AuditAction } from '../services/audit.ts';
import { MAX_RESTORE_BYTES, type RestoreRecord } from '../services/backups.ts';
import { authLimit } from './auth.ts';

const SettingsBody = z.object({ auto: z.boolean(), keep: z.number().int().min(1).max(60) });
const NameParams = z.object({ name: z.string().max(100) });
const PasswordBody = z.object({ password: z.string().min(1, 'Mot de passe requis').max(256) });

/**
 * Sauvegardes de la base (administrateurs). Télécharger ou restaurer une sauvegarde
 * demande le mot de passe : le fichier contient les empreintes des mots de passe, et une
 * restauration remplace tous les comptes et réglages. Une restauration est appliquée au
 * redémarrage du panneau, que Docker relance aussitôt.
 */
export async function backupRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  app.addHook('preHandler', requireAdmin);
  const { backups, audit } = ctx;

  const record = (request: FastifyRequest, action: AuditAction, target?: string) => {
    const actor = currentUser(request);
    audit.record({ action, userId: actor.id, username: actor.username, ip: request.ip, target });
  };

  /** Restauration prête : réponse envoyée, puis redémarrage. */
  const restartAfter = (request: FastifyRequest, reply: FastifyReply) => {
    request.log.warn('Restauration de la base préparée : redémarrage du panneau');
    reply.raw.once('finish', () => backups.requestRestart());
    return { ok: true, restarting: true };
  };

  const restoreRecord = (request: FastifyRequest, source: string): RestoreRecord => ({
    username: currentUser(request).username,
    ip: request.ip,
    source,
  });

  app.get('/', async () => ({ backups: backups.list(), settings: backups.settings() }));

  app.post('/', async (request) => {
    const backup = backups.create('manual');
    record(request, 'backup.created', backup.name);
    return { backup };
  });

  app.put('/settings', async (request) => {
    const settings = parse(SettingsBody, request.body);
    backups.saveSettings(settings);
    const actor = currentUser(request);
    audit.record({
      action: 'settings.backups_updated',
      userId: actor.id,
      username: actor.username,
      ip: request.ip,
      details: settings,
    });
    return { settings };
  });

  app.delete('/:name', async (request) => {
    const { name } = parse(NameParams, request.params);
    backups.remove(name);
    record(request, 'backup.deleted', name);
    return { ok: true };
  });

  app.post('/:name/download', { config: authLimit }, async (request, reply) => {
    const { name } = parse(NameParams, request.params);
    const file = backups.file(name);
    await confirmPassword(ctx, request, parse(PasswordBody, request.body).password);
    record(request, 'backup.downloaded', name);
    return reply
      .header('Content-Disposition', `attachment; filename="${name}"`)
      .header('Cache-Control', 'no-store')
      .type('application/vnd.sqlite3')
      .send(fs.createReadStream(file));
  });

  app.post('/:name/restore', { config: authLimit }, async (request, reply) => {
    const { name } = parse(NameParams, request.params);
    backups.file(name);
    await confirmPassword(ctx, request, parse(PasswordBody, request.body).password);
    await backups.stageFromBackup(name, restoreRecord(request, name));
    return restartAfter(request, reply);
  });

  /** Fichier envoyé : le champ « password » doit précéder le fichier dans le formulaire. */
  app.post('/restore', { config: authLimit }, async (request, reply) => {
    let confirmed = false;
    let staged = false;
    const parts = request.parts({ limits: { fileSize: MAX_RESTORE_BYTES, files: 1, fields: 1 } });
    for await (const part of parts) {
      if (part.type === 'field' && part.fieldname === 'password') {
        await confirmPassword(ctx, request, String(part.value));
        confirmed = true;
      } else if (part.type === 'file') {
        if (!confirmed) throw badRequest('Mot de passe requis');
        await backups.stageFromUpload(part.file, restoreRecord(request, part.filename.slice(0, 100)));
        staged = true;
      }
    }
    if (!staged) throw badRequest('Choisissez un fichier de sauvegarde');
    return restartAfter(request, reply);
  });
}
