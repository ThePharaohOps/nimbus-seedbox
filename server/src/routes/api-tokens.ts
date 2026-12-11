import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { badRequest, forbidden, notFound, parse } from '../errors.ts';
import { confirmPassword, currentUser, requireUser } from '../plugins/auth.ts';
import { MAX_TOKENS_PER_USER, TOKEN_SCOPES, scopeAllowed, toPublicToken } from '../services/api-tokens.ts';
import { authLimit } from './auth.ts';
import { COMPAT_PREFIX } from './qbittorrent-compat.ts';

const CreateBody = z.object({
  name: z.string().trim().min(1, 'Nom requis').max(60, 'Nom trop long (60 caractères maximum)'),
  scopes: z.array(z.enum(TOKEN_SCOPES)).min(1, 'Choisissez au moins un usage'),
  expiresInDays: z.number().int().min(1).max(3650).nullable(),
  password: z.string().min(1, 'Mot de passe requis').max(256),
});

const IdParams = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{12}$/, 'Identifiant invalide') });

/** Jetons d'accès personnels de l'utilisateur connecté. */
export async function apiTokenRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { tokens, audit } = ctx;
  app.addHook('preHandler', requireUser());

  // Avec les jetons, ce qu'il faut pour configurer une application compatible qBittorrent :
  // la base d'URL et le dossier de l'utilisateur tel que qBittorrent (donc l'application) le voit.
  app.get('/', async (request) => {
    const user = currentUser(request);
    return {
      tokens: tokens.list(user.id).map(toPublicToken),
      compat: { basePath: COMPAT_PREFIX, savePath: ctx.files.toQbtPath(ctx.files.userDir(user.username)) },
    };
  });

  /** Le mot de passe est redemandé : un jeton donne un accès durable, sans double authentification. */
  app.post('/', { config: authLimit }, async (request) => {
    const body = parse(CreateBody, request.body);
    const user = await confirmPassword(ctx, request, body.password);
    if (body.scopes.some((scope) => !scopeAllowed(user, scope))) {
      throw forbidden('Les métriques sont réservées aux administrateurs');
    }
    if (tokens.count(user.id) >= MAX_TOKENS_PER_USER) {
      throw badRequest(`${MAX_TOKENS_PER_USER} jetons au maximum par compte`, 'TOO_MANY_TOKENS');
    }
    const expiresAt = body.expiresInDays === null ? null : Date.now() + body.expiresInDays * 86_400_000;
    const { token, row } = tokens.create(user.id, { name: body.name, scopes: body.scopes, expiresAt });
    audit.record({
      action: 'auth.token_created',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      target: row.name,
      details: { scopes: body.scopes },
    });
    return { token, apiToken: toPublicToken(row) };
  });

  app.delete('/:id', async (request) => {
    const { id } = parse(IdParams, request.params);
    const user = currentUser(request);
    const row = tokens.revoke(user.id, id);
    if (!row) throw notFound('Jeton introuvable');
    audit.record({
      action: 'auth.token_revoked',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      target: row.name,
    });
    return { ok: true };
  });
}
