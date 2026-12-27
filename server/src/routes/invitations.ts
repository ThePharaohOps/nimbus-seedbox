import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { notFound, parse } from '../errors.ts';
import { currentUser, requireAdmin } from '../plugins/auth.ts';
import { createAccount } from '../services/accounts.ts';
import { TOKEN_RE, type InvitationRow } from '../services/invitations.ts';
import { authLimit, completeLogin } from './auth.ts';
import { speedLimit, username } from './users.ts';

const CreateBody = z.object({
  note: z.string().trim().max(80, 'Note trop longue (80 caractères maximum)').default(''),
  quotaBytes: z.number().int().positive().nullable().default(null),
  downloadLimit: speedLimit.default(null),
  uploadLimit: speedLimit.default(null),
  expiresInDays: z.number().int().min(1).max(30).default(7),
});

const IdParams = z.object({ id: z.string().min(5).max(32) });
const TokenParams = z.object({ token: z.string().regex(TOKEN_RE, 'Lien invalide') });
const AcceptBody = z.object({ username, password: z.string().max(256) });

/** Gestion des invitations (administrateurs). */
export async function invitationRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { invitations, audit, config } = ctx;
  app.addHook('preHandler', requireAdmin);

  const view = (request: FastifyRequest, row: InvitationRow) => ({
    id: row.id,
    // Une invitation qui ne sert plus n'a plus de lien à recopier.
    url:
      row.accepted_at === null && row.expires_at > Date.now()
        ? `${config.publicOrigin ?? `${request.protocol}://${request.host}`}/invite/${invitations.token(row)}`
        : null,
    note: row.note,
    quotaBytes: row.quota_bytes,
    downloadLimit: row.download_limit,
    uploadLimit: row.upload_limit,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    acceptedAt: row.accepted_at,
    acceptedBy: row.accepted_by,
  });

  app.get('/', async (request) => ({ invitations: invitations.list().map((row) => view(request, row)) }));

  app.post('/', async (request) => {
    const user = currentUser(request);
    const { expiresInDays, ...input } = parse(CreateBody, request.body);
    const row = invitations.create({
      ...input,
      createdBy: user.id,
      expiresAt: Date.now() + expiresInDays * 86_400_000,
    });
    audit.record({
      action: 'invitation.created',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      target: row.note || null,
      details: { expiresInDays },
    });
    return { invitation: view(request, row) };
  });

  app.delete('/:id', async (request) => {
    const user = currentUser(request);
    const { id } = parse(IdParams, request.params);
    const row = invitations.findById(id);
    if (!row || !invitations.revoke(id)) throw notFound('Invitation introuvable');
    audit.record({
      action: 'invitation.revoked',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      target: row.accepted_by ?? (row.note || null),
    });
    return { ok: true };
  });
}

/** Acceptation d'une invitation, sans compte. */
export async function publicInvitationRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { invitations, audit, config } = ctx;

  function usable(request: FastifyRequest): InvitationRow {
    const row = invitations.findUsable(parse(TokenParams, request.params).token);
    if (!row) throw unavailable();
    return row;
  }

  app.get('/:token', { config: authLimit }, async (request) => {
    const row = usable(request);
    return { appName: config.appName, quotaBytes: row.quota_bytes, expiresAt: row.expires_at };
  });

  /** Crée le compte, puis ouvre sa session. */
  app.post('/:token', { config: authLimit }, async (request, reply) => {
    const row = usable(request);
    const body = parse(AcceptBody, request.body);
    const user = await createAccount(
      ctx,
      {
        ...body,
        role: 'user',
        quotaBytes: row.quota_bytes,
        downloadLimit: row.download_limit,
        uploadLimit: row.upload_limit,
        mustChangePassword: false, // il vient de le choisir lui-même
      },
      () => {
        if (!invitations.accept(row.id, body.username)) throw unavailable();
      },
    );
    audit.record({
      action: 'invitation.accepted',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      target: row.note || null,
    });
    return completeLogin(ctx, request, reply, user, 'invitation');
  });
}

const unavailable = () => notFound('Cette invitation n’existe pas, a expiré ou a déjà servi', 'INVITATION_UNAVAILABLE');
