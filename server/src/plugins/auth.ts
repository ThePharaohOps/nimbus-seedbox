import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppContext } from '../context.ts';
import { badRequest, forbidden, unauthorized } from '../errors.ts';
import { verifyPassword } from '../lib/password.ts';
import type { Role, UserRow } from '../services/users.ts';

export interface AuthUser {
  id: number;
  username: string;
  role: Role;
  mustChangePassword: boolean;
  quotaBytes: number | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser | null;
    sessionId: string | null;
  }
}

export function toAuthUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    mustChangePassword: row.must_change_password === 1,
    quotaBytes: row.quota_bytes,
  };
}

export function registerAuth(app: FastifyInstance, ctx: AppContext): void {
  app.decorateRequest('user', null);
  app.decorateRequest('sessionId', null);

  app.addHook('onRequest', async (request) => {
    if (!request.url.startsWith('/api/')) return;
    const token = request.cookies[ctx.config.cookieName];
    if (!token) return;
    const result = ctx.sessions.validate(token, { ip: request.ip });
    if (!result) return;
    request.user = toAuthUser(result.user);
    request.sessionId = result.session.id;
  });
}

export function setSessionCookie(ctx: AppContext, reply: FastifyReply, token: string): void {
  reply.setCookie(ctx.config.cookieName, token, {
    path: '/',
    httpOnly: true,
    secure: ctx.config.cookieSecure,
    sameSite: 'strict',
    maxAge: ctx.sessions.maxAgeSeconds,
  });
}

export function clearSessionCookie(ctx: AppContext, reply: FastifyReply): void {
  reply.clearCookie(ctx.config.cookieName, {
    path: '/',
    httpOnly: true,
    secure: ctx.config.cookieSecure,
    sameSite: 'strict',
  });
}

/** Garde : utilisateur connecté (et mot de passe à jour, sauf exception explicite). */
export function requireUser(options: { allowPendingPasswordChange?: boolean } = {}) {
  return async (request: FastifyRequest) => {
    if (!request.user) throw unauthorized();
    if (request.user.mustChangePassword && !options.allowPendingPasswordChange) {
      throw forbidden('Vous devez d’abord changer votre mot de passe', 'PASSWORD_CHANGE_REQUIRED');
    }
  };
}

/** Garde : administrateur. */
export async function requireAdmin(request: FastifyRequest): Promise<void> {
  await requireUser()(request);
  if (request.user?.role !== 'admin') throw forbidden('Accès réservé aux administrateurs');
}

/** Redemande le mot de passe avant une action sensible : une session volée ne suffit pas. */
export async function confirmPassword(ctx: AppContext, request: FastifyRequest, password: string): Promise<UserRow> {
  const user = ctx.users.findById(currentUser(request).id);
  if (!user || !(await verifyPassword(password, user.password_hash))) {
    throw badRequest('Mot de passe incorrect', 'INVALID_PASSWORD');
  }
  return user;
}

/** Utilisateur courant (à n'appeler qu'après une garde). */
export function currentUser(request: FastifyRequest): AuthUser {
  if (!request.user) throw unauthorized();
  return request.user;
}
