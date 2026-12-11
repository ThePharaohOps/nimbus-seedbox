import fs from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { transaction } from '../db.ts';
import { HttpError, badRequest, conflict, notFound, parse } from '../errors.ts';
import { hashPassword, passwordPolicyError } from '../lib/password.ts';
import { currentUser, requireAdmin } from '../plugins/auth.ts';
import { categoryFor, rootCategory } from '../services/ownership.ts';
import { USERNAME_RE, toPublicUser, type UserRow } from '../services/users.ts';

/** Débit maximal en octets/s (de 8 Kio/s à 10 Gio/s), null : illimité. */
const speedLimit = z
  .number()
  .int()
  .min(8 * 1024, 'Débit minimal : 8 Ko/s')
  .max(10 * 1024 ** 3, 'Débit maximal : 10 Go/s')
  .nullable();

const CreateBody = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(USERNAME_RE, 'Nom d’utilisateur invalide : 3 à 32 caractères parmi a-z, 0-9, « . », « _ » et « - »'),
  password: z.string().max(256),
  role: z.enum(['admin', 'user']).default('user'),
  quotaBytes: z.number().int().positive().nullable().default(null),
  downloadLimit: speedLimit.default(null),
  uploadLimit: speedLimit.default(null),
});

const UpdateBody = z
  .object({
    role: z.enum(['admin', 'user']).optional(),
    disabled: z.boolean().optional(),
    quotaBytes: z.number().int().positive().nullable().optional(),
    downloadLimit: speedLimit.optional(),
    uploadLimit: speedLimit.optional(),
    password: z.string().max(256).optional(),
    resetTwoFactor: z.literal(true).optional(),
  })
  .strict();

const IdParams = z.object({ id: z.coerce.number().int().positive() });

export async function userRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { users, sessions, audit, files, qbt, sync } = ctx;
  app.addHook('preHandler', requireAdmin);

  function usageOf(user: UserRow) {
    const torrents = sync.list(categoryFor(user.username));
    return { torrents: torrents.length, bytes: torrents.reduce((sum, t) => sum + (t.size ?? 0), 0) };
  }

  const view = (user: UserRow) => ({
    ...toPublicUser(user),
    usage: usageOf(user),
    passkeys: ctx.passkeys.count(user.id),
  });

  app.get('/', async () => ({ users: users.list().map(view) }));

  app.post('/', async (request) => {
    const body = parse(CreateBody, request.body);
    if (users.findByUsername(body.username)) throw conflict('Ce nom d’utilisateur est déjà pris');
    const policy = passwordPolicyError(body.password, body.username);
    if (policy) throw badRequest(policy, 'WEAK_PASSWORD');
    const user = users.create({
      username: body.username,
      passwordHash: await hashPassword(body.password),
      role: body.role,
      quotaBytes: body.quotaBytes,
      downloadLimit: body.downloadLimit,
      uploadLimit: body.uploadLimit,
      mustChangePassword: true,
    });
    await files.ensureUserDir(user.username);
    if (sync.connected)
      await qbt.ensureCategory(categoryFor(user.username), files.toQbtPath(files.userDir(user.username)));
    const actor = currentUser(request);
    audit.record({
      action: 'user.created',
      userId: actor.id,
      username: actor.username,
      ip: request.ip,
      target: user.username,
      details: { role: user.role },
    });
    return { user: view(user) };
  });

  app.patch('/:id', async (request) => {
    const { id } = parse(IdParams, request.params);
    const body = parse(UpdateBody, request.body);
    const actor = currentUser(request);
    const user = users.findById(id);
    if (!user) throw notFound('Utilisateur introuvable');

    const demoting = body.role === 'user' && user.role === 'admin';
    const disabling = body.disabled === true && !user.disabled;
    if (user.id === actor.id && (demoting || disabling)) {
      throw badRequest('Vous ne pouvez pas retirer vos propres droits ni désactiver votre compte');
    }
    if ((demoting || (disabling && user.role === 'admin')) && users.countActiveAdmins() <= 1) {
      throw badRequest('Il doit rester au moins un administrateur actif');
    }

    const changes: string[] = [];
    let passwordHash: string | undefined;
    if (body.password !== undefined) {
      const policy = passwordPolicyError(body.password, user.username);
      if (policy) throw badRequest(policy, 'WEAK_PASSWORD');
      passwordHash = await hashPassword(body.password);
      changes.push('password');
    }
    transaction(ctx.db, () => {
      users.update(user.id, {
        role: body.role,
        disabled: body.disabled === undefined ? undefined : body.disabled ? 1 : 0,
        quota_bytes: body.quotaBytes,
        download_limit: body.downloadLimit,
        upload_limit: body.uploadLimit,
        ...(passwordHash
          ? { password_hash: passwordHash, must_change_password: 1, password_changed_at: Date.now() }
          : {}),
        ...(body.resetTwoFactor ? { totp_secret: null, totp_pending_secret: null, totp_last_step: 0 } : {}),
      });
      // Réinitialiser la double authentification retire aussi les passkeys (appareil perdu).
      if (body.resetTwoFactor) {
        users.replaceRecoveryCodes(user.id, []);
        ctx.passkeys.deleteAll(user.id);
      }
    });
    if (body.role !== undefined && body.role !== user.role) changes.push('role');
    if (body.disabled !== undefined && Boolean(user.disabled) !== body.disabled)
      changes.push(body.disabled ? 'disabled' : 'enabled');
    if (body.quotaBytes !== undefined) changes.push('quota');
    const speedChanged =
      (body.downloadLimit !== undefined && body.downloadLimit !== user.download_limit) ||
      (body.uploadLimit !== undefined && body.uploadLimit !== user.upload_limit);
    if (speedChanged) {
      changes.push('speed');
      ctx.speedLimiter.trigger();
    }
    if (body.resetTwoFactor) changes.push('2fa_reset');
    // Toute modification sensible déconnecte l'utilisateur concerné, applications comprises.
    if (passwordHash || disabling || demoting || body.resetTwoFactor) {
      sessions.revokeAllForUser(user.id);
      ctx.tokens.revokeAll(user.id);
    }
    // Un compte désactivé ne doit plus rien télécharger : ses règles RSS sont coupées.
    if (disabling) await ctx.rss.disableRules(user.username).catch(() => undefined);
    audit.record({
      action: 'user.updated',
      userId: actor.id,
      username: actor.username,
      ip: request.ip,
      target: user.username,
      details: { changes },
    });
    return { user: view(users.findById(user.id)!) };
  });

  /** Supprime le compte ET ses données (torrents + fichiers). Pour les conserver : désactiver. */
  app.delete('/:id', async (request) => {
    const { id } = parse(IdParams, request.params);
    const actor = currentUser(request);
    const user = users.findById(id);
    if (!user) throw notFound('Utilisateur introuvable');
    if (user.id === actor.id) throw badRequest('Vous ne pouvez pas supprimer votre propre compte');
    if (user.role === 'admin' && !user.disabled && users.countActiveAdmins() <= 1) {
      throw badRequest('Il doit rester au moins un administrateur actif');
    }
    const category = categoryFor(user.username);
    if (!sync.connected) {
      throw new HttpError(
        503,
        'qBittorrent est indisponible : impossible de supprimer les torrents de ce compte',
        'QBITTORRENT_DOWN',
      );
    }
    const hashes = sync.list(category).map((t) => t.hash);
    if (hashes.length) await qbt.deleteTorrents(hashes, true);
    // Catégorie de l'utilisateur et celles de ses applications (Sonarr, Radarr…).
    const categories = new Set([category, ...[...sync.categories.keys()].filter((c) => rootCategory(c) === category)]);
    await qbt.removeCategories([...categories]).catch(() => undefined);
    await ctx.rss.removeUser(user.username).catch(() => undefined);
    await fs.promises.rm(files.userDir(user.username), { recursive: true, force: true });
    users.delete(user.id);
    void sync.refresh();
    audit.record({
      action: 'user.deleted',
      userId: actor.id,
      username: actor.username,
      ip: request.ip,
      target: user.username,
      details: { torrents: hashes.length },
    });
    return { ok: true };
  });
}
