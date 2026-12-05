import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import QRCode from 'qrcode';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { transaction } from '../db.ts';
import { HttpError, badRequest, conflict, forbidden, notFound, parse, unauthorized } from '../errors.ts';
import { burnVerifyTime, hashPassword, needsRehash, passwordPolicyError, verifyPassword } from '../lib/password.ts';
import {
  base32Decode,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  otpauthUri,
  verifyTotp,
} from '../lib/totp.ts';
import { clearSessionCookie, currentUser, requireUser, setSessionCookie } from '../plugins/auth.ts';
import { toPublicUser, type UserRow } from '../services/users.ts';

const LoginBody = z.object({
  username: z.string().trim().min(1, 'Identifiant requis').max(64),
  password: z.string().min(1, 'Mot de passe requis').max(256),
});

const TwoFactorBody = z.object({
  challenge: z.string().min(20).max(100),
  code: z.string().trim().min(6, 'Code requis').max(20),
});

const PasswordBody = z.object({
  currentPassword: z.string().min(1, 'Mot de passe actuel requis').max(256),
  newPassword: z.string().max(256),
});

const CodeBody = z.object({ code: z.string().trim().min(6).max(20) });
const ConfirmBody = z.object({ password: z.string().min(1, 'Mot de passe requis').max(256) });

export const authLimit = { rateLimit: { max: 20, timeWindow: '1 minute' } };

/** Ouvre une session après une connexion réussie (mot de passe, 2FA ou passkey). */
export function completeLogin(
  ctx: AppContext,
  request: FastifyRequest,
  reply: FastifyReply,
  user: UserRow,
  method: string,
) {
  // Nouvelle session à chaque connexion (pas de fixation de session possible).
  const { token } = ctx.sessions.create(user.id, { ip: request.ip, userAgent: request.headers['user-agent'] });
  ctx.users.update(user.id, { last_login_at: Date.now(), last_login_ip: request.ip });
  setSessionCookie(ctx, reply, token);
  ctx.audit.record({
    action: 'auth.login',
    userId: user.id,
    username: user.username,
    ip: request.ip,
    details: { method },
  });
  return { user: toPublicUser(ctx.users.findById(user.id)!) };
}

export async function authRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { users, sessions, audit, limits, challenges, box } = ctx;

  function ensureNotBlocked(request: FastifyRequest, reply: FastifyReply, keys: string[]): void {
    const wait = Math.max(...keys.map((key) => (key.startsWith('ip:') ? limits.ip : limits.user).retryAfter(key)));
    if (wait > 0) {
      const minutes = Math.ceil(wait / 60_000);
      reply.header('Retry-After', Math.ceil(wait / 1000));
      request.log.warn({ ip: request.ip }, 'Tentatives de connexion bloquées');
      throw new HttpError(
        429,
        `Trop de tentatives. Réessayez dans ${minutes} minute${minutes > 1 ? 's' : ''}.`,
        'RATE_LIMITED',
      );
    }
  }

  app.post('/login', { config: authLimit }, async (request, reply) => {
    const { username, password } = parse(LoginBody, request.body);
    const name = username.toLowerCase();
    const ipKey = `ip:${request.ip}`;
    const userKey = `user:${name}`;
    ensureNotBlocked(request, reply, [ipKey, userKey]);

    const user = users.findByUsername(name);
    let valid = false;
    if (user) valid = await verifyPassword(password, user.password_hash);
    else await burnVerifyTime(password);

    if (!user || !valid) {
      const ipBlocked = limits.ip.fail(ipKey);
      const userBlocked = limits.user.fail(userKey);
      if (ipBlocked || userBlocked) ctx.notifications.loginBlocked(request.ip, userBlocked ? name.slice(0, 64) : null);
      audit.record({
        action: 'auth.login_failed',
        userId: user?.id ?? null,
        username: name.slice(0, 64),
        ip: request.ip,
        details: { reason: 'password' },
      });
      throw unauthorized('Identifiant ou mot de passe incorrect', 'INVALID_CREDENTIALS');
    }
    if (user.disabled) {
      audit.record({
        action: 'auth.login_failed',
        userId: user.id,
        username: user.username,
        ip: request.ip,
        details: { reason: 'disabled' },
      });
      throw forbidden('Ce compte est désactivé. Contactez un administrateur.', 'ACCOUNT_DISABLED');
    }
    limits.user.reset(userKey);
    if (needsRehash(user.password_hash)) users.update(user.id, { password_hash: await hashPassword(password) });

    if (user.totp_secret) {
      return { twoFactorRequired: true, challenge: challenges.create(user.id) };
    }
    return completeLogin(ctx, request, reply, user, 'password');
  });

  app.post('/login/2fa', { config: authLimit }, async (request, reply) => {
    const { challenge, code } = parse(TwoFactorBody, request.body);
    const ipKey = `ip:${request.ip}`;
    ensureNotBlocked(request, reply, [ipKey]);

    const pending = challenges.get(challenge);
    if (!pending) throw unauthorized('La vérification a expiré. Reconnectez-vous.', 'CHALLENGE_EXPIRED');
    const user = users.findById(pending.userId);
    if (!user || user.disabled || !user.totp_secret) {
      challenges.delete(challenge);
      throw unauthorized('La vérification a expiré. Reconnectez-vous.', 'CHALLENGE_EXPIRED');
    }

    let method = 'totp';
    const compact = code.replace(/\s/g, '');
    if (/^\d{6}$/.test(compact)) {
      const step = verifyTotp(base32Decode(box.open(user.totp_secret)), compact, { lastUsedStep: user.totp_last_step });
      if (step !== null) users.update(user.id, { totp_last_step: step });
      else method = '';
    } else if (users.consumeRecoveryCode(user.id, hashRecoveryCode(compact))) {
      method = 'recovery_code';
      audit.record({ action: 'auth.recovery_code_used', userId: user.id, username: user.username, ip: request.ip });
    } else {
      method = '';
    }

    if (!method) {
      if (limits.ip.fail(ipKey)) ctx.notifications.loginBlocked(request.ip, user.username);
      const remaining = challenges.fail(challenge);
      audit.record({
        action: 'auth.login_failed',
        userId: user.id,
        username: user.username,
        ip: request.ip,
        details: { reason: '2fa' },
      });
      throw unauthorized(
        remaining > 0 ? 'Code incorrect ou déjà utilisé' : 'Trop d’essais. Reconnectez-vous.',
        remaining > 0 ? 'INVALID_2FA_CODE' : 'CHALLENGE_EXPIRED',
      );
    }
    challenges.delete(challenge);
    return completeLogin(ctx, request, reply, user, method);
  });

  app.post('/logout', async (request, reply) => {
    if (request.sessionId && request.user) {
      sessions.revoke(request.sessionId);
      audit.record({ action: 'auth.logout', userId: request.user.id, username: request.user.username, ip: request.ip });
    }
    clearSessionCookie(ctx, reply);
    return { ok: true };
  });

  app.get('/me', { preHandler: requireUser({ allowPendingPasswordChange: true }) }, async (request) => {
    const user = users.findById(currentUser(request).id)!;
    return {
      user: toPublicUser(user),
      recoveryCodesRemaining: user.totp_secret ? users.remainingRecoveryCodes(user.id) : null,
    };
  });

  app.post(
    '/password',
    {
      preHandler: requireUser({ allowPendingPasswordChange: true }),
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (request) => {
      const { currentPassword, newPassword } = parse(PasswordBody, request.body);
      const user = users.findById(currentUser(request).id)!;
      if (!(await verifyPassword(currentPassword, user.password_hash))) {
        throw badRequest('Le mot de passe actuel est incorrect', 'INVALID_PASSWORD');
      }
      const policy = passwordPolicyError(newPassword, user.username);
      if (policy) throw badRequest(policy, 'WEAK_PASSWORD');
      if (newPassword === currentPassword)
        throw badRequest('Le nouveau mot de passe doit être différent de l’actuel', 'WEAK_PASSWORD');
      users.update(user.id, {
        password_hash: await hashPassword(newPassword),
        must_change_password: 0,
        password_changed_at: Date.now(),
      });
      // Toutes les autres sessions sont déconnectées.
      sessions.revokeAllForUser(user.id, request.sessionId ?? undefined);
      audit.record({ action: 'auth.password_changed', userId: user.id, username: user.username, ip: request.ip });
      return { ok: true };
    },
  );

  // --- Sessions actives ---------------------------------------------------------------

  app.get('/sessions', { preHandler: requireUser() }, async (request) => {
    const user = currentUser(request);
    return {
      sessions: sessions.listForUser(user.id).map((s) => ({
        id: s.public_id,
        current: s.id === request.sessionId,
        createdAt: s.created_at,
        lastSeenAt: s.last_seen_at,
        ip: s.ip,
        userAgent: s.user_agent,
      })),
    };
  });

  app.delete('/sessions/:id', { preHandler: requireUser() }, async (request) => {
    const { id } = parse(z.object({ id: z.string().min(5).max(32) }), request.params);
    const user = currentUser(request);
    if (!sessions.revokeByPublicId(user.id, id)) throw notFound('Session introuvable');
    audit.record({ action: 'auth.session_revoked', userId: user.id, username: user.username, ip: request.ip });
    return { ok: true };
  });

  // --- Double authentification (TOTP) -------------------------------------------------

  app.post('/2fa/setup', { preHandler: requireUser() }, async (request) => {
    const user = users.findById(currentUser(request).id)!;
    if (user.totp_secret) throw conflict('La double authentification est déjà activée');
    const secret = generateTotpSecret();
    users.update(user.id, { totp_pending_secret: box.seal(secret) });
    const uri = otpauthUri(ctx.config.appName, user.username, secret);
    const qrSvg = await QRCode.toString(uri, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
    return { secret, uri, qrSvg };
  });

  app.post('/2fa/enable', { preHandler: requireUser(), config: authLimit }, async (request) => {
    const { code } = parse(CodeBody, request.body);
    const user = users.findById(currentUser(request).id)!;
    if (user.totp_secret) throw conflict('La double authentification est déjà activée');
    if (!user.totp_pending_secret) throw badRequest('Lancez d’abord la configuration de la double authentification');
    const step = verifyTotp(base32Decode(box.open(user.totp_pending_secret)), code);
    if (step === null)
      throw badRequest('Code incorrect. Vérifiez que l’heure de votre téléphone est juste.', 'INVALID_2FA_CODE');
    const recoveryCodes = generateRecoveryCodes();
    transaction(ctx.db, () => {
      users.update(user.id, { totp_secret: user.totp_pending_secret, totp_pending_secret: null, totp_last_step: step });
      users.replaceRecoveryCodes(user.id, recoveryCodes.map(hashRecoveryCode));
    });
    sessions.revokeAllForUser(user.id, request.sessionId ?? undefined);
    audit.record({ action: 'auth.2fa_enabled', userId: user.id, username: user.username, ip: request.ip });
    return { recoveryCodes };
  });

  app.post('/2fa/disable', { preHandler: requireUser(), config: authLimit }, async (request) => {
    const { password } = parse(ConfirmBody, request.body);
    const user = users.findById(currentUser(request).id)!;
    if (!(await verifyPassword(password, user.password_hash)))
      throw badRequest('Mot de passe incorrect', 'INVALID_PASSWORD');
    transaction(ctx.db, () => {
      users.update(user.id, { totp_secret: null, totp_pending_secret: null, totp_last_step: 0 });
      users.replaceRecoveryCodes(user.id, []);
    });
    audit.record({ action: 'auth.2fa_disabled', userId: user.id, username: user.username, ip: request.ip });
    return { ok: true };
  });

  app.post('/2fa/recovery-codes', { preHandler: requireUser(), config: authLimit }, async (request) => {
    const { password } = parse(ConfirmBody, request.body);
    const user = users.findById(currentUser(request).id)!;
    if (!user.totp_secret) throw badRequest('La double authentification n’est pas activée');
    if (!(await verifyPassword(password, user.password_hash)))
      throw badRequest('Mot de passe incorrect', 'INVALID_PASSWORD');
    const recoveryCodes = generateRecoveryCodes();
    users.replaceRecoveryCodes(user.id, recoveryCodes.map(hashRecoveryCode));
    audit.record({
      action: 'auth.recovery_codes_regenerated',
      userId: user.id,
      username: user.username,
      ip: request.ip,
    });
    return { recoveryCodes };
  });
}
