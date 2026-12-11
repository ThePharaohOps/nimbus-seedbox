import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PASSWORD, createTestApp, createUser, json, type SessionClient, type TestApp } from './helpers/app.ts';

let t: TestApp;
let admin: { id: number; call: SessionClient };
let alice: { id: number; call: SessionClient };

beforeAll(async () => {
  t = await createTestApp();
  admin = await createUser(t, 'chef', { role: 'admin' });
  alice = await createUser(t, 'alice');
});

afterAll(() => t.close());

const create = (call: SessionClient, body: Record<string, unknown>) =>
  call('POST', '/api/auth/tokens', {
    name: 'Sonarr',
    scopes: ['torrents'],
    expiresInDays: 90,
    password: PASSWORD,
    ...body,
  });

describe('jetons d’accès personnels', () => {
  it('redemande le mot de passe avant de créer un jeton', async () => {
    const res = await create(alice.call, { password: 'pas-le-bon' });
    expect(res.statusCode).toBe(400);
    expect(json(res).error).toBe('INVALID_PASSWORD');
    expect(t.ctx.tokens.count(alice.id)).toBe(0);
  });

  it('affiche le jeton une seule fois et n’en garde que l’empreinte', async () => {
    const res = await create(alice.call, {});
    expect(res.statusCode).toBe(200);
    const { token, apiToken } = json(res);
    expect(token).toMatch(/^nimbus_[A-Za-z0-9_-]{43}$/);
    expect(apiToken).toMatchObject({ name: 'Sonarr', scopes: ['torrents'], lastUsedAt: null });
    expect(apiToken.expiresAt).toBeGreaterThan(Date.now() + 89 * 86_400_000);

    const list = await alice.call('GET', '/api/auth/tokens');
    expect(json(list).tokens).toHaveLength(1);
    expect(list.body).not.toContain(token);
    expect(list.body).not.toContain('token_hash');
    expect(t.ctx.audit.list({ limit: 1, action: 'auth.token_created' })[0]).toMatchObject({ username: 'alice' });
  });

  it('réserve les métriques aux administrateurs', async () => {
    expect((await create(alice.call, { scopes: ['metrics'] })).statusCode).toBe(403);
    const res = await create(admin.call, { name: 'Prometheus', scopes: ['metrics'], expiresInDays: null });
    expect(res.statusCode).toBe(200);
    expect(json(res).apiToken.expiresAt).toBeNull();
  });

  it('valide la demande', async () => {
    expect((await create(alice.call, { scopes: [] })).statusCode).toBe(400);
    expect((await create(alice.call, { scopes: ['admin'] })).statusCode).toBe(400);
    expect((await create(alice.call, { name: ' ' })).statusCode).toBe(400);
    expect((await create(alice.call, { expiresInDays: 0 })).statusCode).toBe(400);
  });

  it('révoque un jeton, uniquement pour son propriétaire', async () => {
    const { token, apiToken } = json(await create(alice.call, { name: 'Radarr' }));
    expect(t.ctx.tokens.authenticate(token, 'torrents', '127.0.0.1')).not.toBeNull();
    expect((await admin.call('DELETE', `/api/auth/tokens/${apiToken.id}`)).statusCode).toBe(404);
    expect((await alice.call('DELETE', '/api/auth/tokens/../../users')).statusCode).toBe(404);
    expect((await alice.call('DELETE', '/api/auth/tokens/court')).statusCode).toBe(400);
    expect((await alice.call('DELETE', `/api/auth/tokens/${apiToken.id}`)).statusCode).toBe(200);
    expect((await alice.call('DELETE', `/api/auth/tokens/${apiToken.id}`)).statusCode).toBe(404);
    expect(t.ctx.tokens.authenticate(token, 'torrents', '127.0.0.1')).toBeNull();
  });
});

describe('validité d’un jeton', () => {
  const issue = (userId: number, scopes: ('torrents' | 'metrics')[] = ['torrents'], expiresAt: number | null = null) =>
    t.ctx.tokens.create(userId, { name: 'test', scopes, expiresAt }).token;

  it('n’accorde que ses portées', () => {
    const token = issue(alice.id);
    expect(t.ctx.tokens.authenticate(token, 'torrents', '127.0.0.1')?.user.username).toBe('alice');
    expect(t.ctx.tokens.authenticate(token, 'metrics', '127.0.0.1')).toBeNull();
    expect(t.ctx.tokens.authenticate(`${token.slice(0, -1)}x`, 'torrents', '127.0.0.1')).toBeNull();
    expect(t.ctx.tokens.authenticate('nimbus_court', 'torrents', '127.0.0.1')).toBeNull();
  });

  it('note la dernière utilisation', () => {
    const token = issue(alice.id);
    const { token: row } = t.ctx.tokens.authenticate(token, 'torrents', '203.0.113.7')!;
    const stored = t.ctx.tokens.list(alice.id).find((r) => r.id === row.id)!;
    expect(stored.last_used_ip).toBe('203.0.113.7');
    expect(stored.last_used_at).toBeGreaterThan(0);
  });

  it('expire, puis est purgé', () => {
    const token = issue(alice.id, ['torrents'], Date.now() - 1);
    expect(t.ctx.tokens.authenticate(token, 'torrents', '127.0.0.1')).toBeNull();
    const before = t.ctx.tokens.count(alice.id);
    expect(t.ctx.tokens.purgeExpired()).toBe(1);
    expect(t.ctx.tokens.count(alice.id)).toBe(before - 1);
  });

  it('cesse de fonctionner si le compte est désactivé ou perd ses droits', () => {
    const bob = t.ctx.users.create({
      username: 'bob',
      passwordHash: 'x',
      role: 'admin',
      quotaBytes: null,
      mustChangePassword: false,
    });
    const torrents = issue(bob.id);
    const metrics = issue(bob.id, ['metrics']);
    t.ctx.users.update(bob.id, { role: 'user' });
    expect(t.ctx.tokens.authenticate(metrics, 'metrics', '127.0.0.1')).toBeNull();
    expect(t.ctx.tokens.authenticate(torrents, 'torrents', '127.0.0.1')).not.toBeNull();
    t.ctx.users.update(bob.id, { disabled: 1 });
    expect(t.ctx.tokens.authenticate(torrents, 'torrents', '127.0.0.1')).toBeNull();
  });

  it('est révoqué quand un administrateur change le mot de passe du compte', async () => {
    const token = issue(alice.id);
    const res = await admin.call('PATCH', `/api/users/${alice.id}`, { password: 'Nouveau-Wonder-Passw0rd' });
    expect(res.statusCode).toBe(200);
    expect(t.ctx.tokens.authenticate(token, 'torrents', '127.0.0.1')).toBeNull();
    expect(t.ctx.tokens.count(alice.id)).toBe(0);
  });
});
