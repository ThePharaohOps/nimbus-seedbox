import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { HttpError, badRequest, conflict, forbidden, notFound, parse, unauthorized } from '../errors.ts';
import { verifyPassword } from '../lib/password.ts';
import { ALGORITHMS, WebAuthnError, verifyAuthentication, verifyRegistration } from '../lib/webauthn.ts';
import { currentUser, requireUser } from '../plugins/auth.ts';
import { MAX_PASSKEYS_PER_USER, toPublicPasskey } from '../services/passkeys.ts';
import { authLimit, completeLogin } from './auth.ts';

const TIMEOUT_MS = 5 * 60_000;

const B64 = (max: number) =>
  z
    .string()
    .max(max)
    .regex(/^[A-Za-z0-9_-]*$/, 'Encodage invalide');
const CredentialId = B64(1400).min(16, 'Identifiant de passkey invalide');

const RegisterOptionsBody = z.object({ password: z.string().min(1, 'Mot de passe requis').max(256) });
const RegisterBody = z.object({
  challenge: B64(100).min(32),
  name: z.string().trim().min(1, 'Nom requis').max(64),
  credential: z.object({
    id: CredentialId,
    rawId: CredentialId,
    type: z.literal('public-key'),
    response: z.object({
      clientDataJSON: B64(4096),
      attestationObject: B64(16_384),
      transports: z.array(z.string().max(20)).max(10).optional(),
    }),
  }),
});
const LoginBody = z.object({
  challenge: B64(100).min(32),
  credential: z.object({
    id: CredentialId,
    rawId: CredentialId,
    type: z.literal('public-key'),
    response: z.object({
      clientDataJSON: B64(4096),
      authenticatorData: B64(4096),
      signature: B64(2048),
      userHandle: B64(512).nullable().optional(),
    }),
  }),
});
const IdParams = z.object({ id: CredentialId });

/**
 * Passkeys (WebAuthn) : enregistrement depuis Paramètres › Sécurité, connexion sans mot de
 * passe. Une passkey vérifie l'utilisateur (biométrie ou code) : elle remplace mot de passe
 * et double authentification, et ne fonctionne que sur l'adresse du panneau.
 */
export async function passkeyRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { passkeys, webauthnChallenges, users, audit, limits } = ctx;
  const origin = ctx.config.publicOrigin;
  const rpId = origin ? new URL(origin).hostname : null;

  /** Paramètres attendus (adresse du panneau) ; sans PUBLIC_URL, les passkeys sont désactivées. */
  const expected = (challenge: string) => {
    if (!origin || !rpId) throw notFound('Passkeys indisponibles : PUBLIC_URL n’est pas défini', 'PASSKEYS_DISABLED');
    return { challenge, origin, rpId };
  };

  // --- Gestion (utilisateur connecté) -----------------------------------------------------

  app.get('/passkeys', { preHandler: requireUser() }, async (request) => ({
    passkeys: passkeys.list(currentUser(request).id).map(toPublicPasskey),
  }));

  /** Options de création : le mot de passe est redemandé (une session volée ne suffit pas). */
  app.post('/passkeys/options', { preHandler: requireUser(), config: authLimit }, async (request) => {
    const { password } = parse(RegisterOptionsBody, request.body);
    const actor = currentUser(request);
    const user = users.findById(actor.id)!;
    if (!(await verifyPassword(password, user.password_hash)))
      throw badRequest('Mot de passe incorrect', 'INVALID_PASSWORD');
    if (passkeys.count(user.id) >= MAX_PASSKEYS_PER_USER) {
      throw badRequest(`${MAX_PASSKEYS_PER_USER} passkeys au maximum par compte`, 'TOO_MANY_PASSKEYS');
    }
    const { rpId: id } = expected('');
    return {
      challenge: webauthnChallenges.create('register', user.id),
      rp: { id, name: ctx.config.appName },
      user: { id: passkeys.userHandle(user.id), name: user.username, displayName: user.username },
      pubKeyCredParams: ALGORITHMS.map((alg) => ({ type: 'public-key', alg })),
      timeout: TIMEOUT_MS,
      attestation: 'none',
      authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
      // L'appareil refuse de créer une seconde passkey pour le même compte.
      excludeCredentials: passkeys.list(user.id).map((row) => ({
        type: 'public-key',
        id: row.id,
        transports: JSON.parse(row.transports) as string[],
      })),
    };
  });

  app.post('/passkeys', { preHandler: requireUser(), config: authLimit }, async (request) => {
    const body = parse(RegisterBody, request.body);
    const actor = currentUser(request);
    if (!webauthnChallenges.take(body.challenge, 'register', actor.id)) {
      throw badRequest('La vérification a expiré. Réessayez.', 'CHALLENGE_EXPIRED');
    }
    let registered;
    try {
      registered = verifyRegistration(body.credential, expected(body.challenge));
    } catch (error) {
      if (error instanceof WebAuthnError) throw badRequest(error.message, 'INVALID_PASSKEY');
      throw error;
    }
    if (passkeys.find(registered.id)) throw conflict('Cette passkey est déjà enregistrée');
    if (passkeys.count(actor.id) >= MAX_PASSKEYS_PER_USER) {
      throw badRequest(`${MAX_PASSKEYS_PER_USER} passkeys au maximum par compte`, 'TOO_MANY_PASSKEYS');
    }
    const row = passkeys.create(actor.id, body.name, registered);
    audit.record({
      action: 'auth.passkey_added',
      userId: actor.id,
      username: actor.username,
      ip: request.ip,
      target: body.name,
      details: { synced: registered.backedUp },
    });
    return { passkey: toPublicPasskey(row) };
  });

  app.delete('/passkeys/:id', { preHandler: requireUser() }, async (request) => {
    const { id } = parse(IdParams, request.params);
    const actor = currentUser(request);
    const row = passkeys.find(id);
    if (!row || row.user_id !== actor.id || !passkeys.delete(actor.id, id)) throw notFound('Passkey introuvable');
    audit.record({
      action: 'auth.passkey_removed',
      userId: actor.id,
      username: actor.username,
      ip: request.ip,
      target: row.name,
    });
    return { ok: true };
  });

  // --- Connexion (publique) -------------------------------------------------------------

  app.post('/login/passkey/options', { config: authLimit }, async () => {
    const { rpId: id } = expected('');
    // Passkeys découvrables : l'appareil propose lui-même les comptes, aucun identifiant
    // n'est demandé (ni révélé) avant la vérification.
    return {
      challenge: webauthnChallenges.create('login', null),
      rpId: id,
      timeout: TIMEOUT_MS,
      userVerification: 'required',
    };
  });

  app.post('/login/passkey', { config: authLimit }, async (request: FastifyRequest, reply: FastifyReply) => {
    const ipKey = `ip:${request.ip}`;
    const wait = limits.ip.retryAfter(ipKey);
    if (wait > 0) {
      const minutes = Math.ceil(wait / 60_000);
      reply.header('Retry-After', Math.ceil(wait / 1000));
      throw new HttpError(
        429,
        `Trop de tentatives. Réessayez dans ${minutes} minute${minutes > 1 ? 's' : ''}.`,
        'RATE_LIMITED',
      );
    }
    const body = parse(LoginBody, request.body);

    const reject = (message: string, userId: number | null = null, username: string | null = null): never => {
      if (limits.ip.fail(ipKey)) ctx.notifications.loginBlocked(request.ip, username);
      audit.record({ action: 'auth.login_failed', userId, username, ip: request.ip, details: { reason: 'passkey' } });
      throw unauthorized(message, 'INVALID_PASSKEY');
    };

    if (!webauthnChallenges.take(body.challenge, 'login', null)) {
      throw badRequest('La vérification a expiré. Réessayez.', 'CHALLENGE_EXPIRED');
    }
    const row = body.credential.id === body.credential.rawId ? passkeys.find(body.credential.id) : undefined;
    if (!row) return reject('Passkey inconnue : elle a peut-être été supprimée du panneau');
    const user = users.findById(row.user_id);
    if (!user) return reject('Passkey inconnue : elle a peut-être été supprimée du panneau');
    const { userHandle } = body.credential.response;
    if (userHandle && userHandle !== passkeys.userHandle(user.id))
      return reject('Passkey invalide', user.id, user.username);

    let result;
    try {
      result = verifyAuthentication(body.credential, expected(body.challenge), {
        publicKey: row.public_key,
        alg: row.alg,
        signCount: row.sign_count,
      });
    } catch (error) {
      if (error instanceof WebAuthnError) return reject(error.message, user.id, user.username);
      throw error;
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
    passkeys.markUsed(row.id, result.signCount, result.backedUp);
    return completeLogin(ctx, request, reply, user, 'passkey');
  });
}
