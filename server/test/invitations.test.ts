import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ORIGIN,
  PASSWORD,
  createTestApp,
  createUser,
  json,
  sessionClient,
  type SessionClient,
  type TestApp,
} from './helpers/app.ts';

let t: TestApp;
let admin: { id: number; call: SessionClient };

beforeEach(async () => {
  t = await createTestApp();
  admin = await createUser(t, 'chef', { role: 'admin' });
});

afterEach(() => t.close());

const invite = async (body: object = {}) => json(await admin.call('POST', '/api/admin/invitations', body)).invitation;
const publicUrl = (url: string) => `/api/public/invitations/${url.split('/').at(-1)}`;

describe('invitations', () => {
  it('crée un compte aux limites choisies, et ouvre sa session', async () => {
    const invitation = await invite({ note: 'Pour Zoé', quotaBytes: 5_000, downloadLimit: 1_000_000 });
    expect(invitation.url.startsWith(`${ORIGIN}/invite/`)).toBe(true);
    const zoe = sessionClient(t);
    expect(json(await zoe('GET', publicUrl(invitation.url)))).toMatchObject({ quotaBytes: 5_000 });

    const res = await zoe('POST', publicUrl(invitation.url), { username: 'zoe', password: PASSWORD });
    expect(res.statusCode).toBe(200);
    expect(json(await zoe('GET', '/api/auth/me')).user).toMatchObject({
      username: 'zoe',
      role: 'user',
      quotaBytes: 5_000,
      mustChangePassword: false,
    });
    expect(t.ctx.users.findByUsername('zoe')).toMatchObject({ download_limit: 1_000_000 });

    const { invitations } = json(await admin.call('GET', '/api/admin/invitations'));
    expect(invitations).toMatchObject([{ note: 'Pour Zoé', acceptedBy: 'zoe', url: null }]);
  });

  it('ne sert qu’une fois, même en deux envois simultanés', async () => {
    const { url } = await invite();
    const results = await Promise.all(
      ['un', 'deux'].map((name) =>
        sessionClient(t)('POST', publicUrl(url), { username: `${name}-compte`, password: PASSWORD }),
      ),
    );
    expect(results.map((res) => res.statusCode).sort()).toEqual([200, 404]);
  });

  it('reste valable après un nom déjà pris ou un mot de passe faible', async () => {
    const { url } = await invite();
    const guest = sessionClient(t);
    expect((await guest('POST', publicUrl(url), { username: 'chef', password: PASSWORD })).statusCode).toBe(409);
    expect((await guest('POST', publicUrl(url), { username: 'zoe', password: 'motdepasse' })).statusCode).toBe(400);
    expect((await guest('POST', publicUrl(url), { username: 'zoe', password: PASSWORD })).statusCode).toBe(200);
  });

  it('cesse de fonctionner une fois révoquée, expirée, ou son auteur rétrogradé', async () => {
    const guest = sessionClient(t);
    const revoked = await invite();
    expect((await admin.call('DELETE', `/api/admin/invitations/${revoked.id}`)).statusCode).toBe(200);
    expect((await guest('GET', publicUrl(revoked.url))).statusCode).toBe(404);

    const expired = await invite();
    t.ctx.db.prepare('UPDATE invitations SET expires_at = 1').run();
    expect((await guest('GET', publicUrl(expired.url))).statusCode).toBe(404);
    expect(t.ctx.invitations.purge()).toBe(1);

    const orphan = await invite();
    t.ctx.users.update(admin.id, { role: 'user' });
    expect((await guest('GET', publicUrl(orphan.url))).statusCode).toBe(404);
  });

  it('se gère entre administrateurs, sans jeton en clair dans la base', async () => {
    const { url } = await invite();
    const stored = JSON.stringify(t.ctx.db.prepare('SELECT * FROM invitations').all());
    expect(stored).not.toContain(url.split('/').at(-1));
    const alice = await createUser(t, 'alice');
    expect((await alice.call('GET', '/api/admin/invitations')).statusCode).toBe(403);
    expect((await alice.call('POST', '/api/admin/invitations', {})).statusCode).toBe(403);
  });
});
