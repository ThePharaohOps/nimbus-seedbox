import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MetricsWriter } from '../src/lib/prometheus.ts';
import { FakeQbt } from './helpers/fake-qbt.ts';
import { createTestApp, createUser, type TestApp } from './helpers/app.ts';

describe('format d’exposition Prometheus', () => {
  it('écrit l’aide, le type et les échantillons', () => {
    const text = new MetricsWriter()
      .gauge('demo_up', 'Is it up', true)
      .counter('demo_bytes_total', 'Bytes\nsent', [
        { labels: { user: 'a"b\\c\nd' }, value: 3 },
        { labels: { user: 'e' }, value: Infinity },
      ])
      .toString();
    expect(text).toBe(
      [
        '# HELP demo_up Is it up',
        '# TYPE demo_up gauge',
        'demo_up 1',
        '# HELP demo_bytes_total Bytes\\nsent',
        '# TYPE demo_bytes_total counter',
        'demo_bytes_total{user="a\\"b\\\\c\\nd"} 3',
        'demo_bytes_total{user="e"} +Inf',
        '',
      ].join('\n'),
    );
  });

  it('refuse les noms invalides ou en double', () => {
    expect(() => new MetricsWriter().gauge('1abc', 'x', 1)).toThrow();
    expect(() => new MetricsWriter().gauge('ok', 'x', [{ labels: { 'bad-label': 'x' }, value: 1 }])).toThrow();
    expect(() => new MetricsWriter().counter('no_suffix', 'x', 1)).toThrow();
    expect(() => new MetricsWriter().gauge('twice', 'x', 1).gauge('twice', 'x', 1)).toThrow();
  });
});

describe('GET /metrics', () => {
  let t: TestApp;
  let adminToken: string;
  let adminId: number;

  beforeAll(async () => {
    t = await createTestApp();
    const qbt = new FakeQbt().install(t.ctx);
    const admin = await createUser(t, 'chef', { role: 'admin' });
    adminId = admin.id;
    await createUser(t, 'alice', { quotaBytes: 5_000 });
    qbt.add('a'.repeat(40), { category: 'seedbox-alice', state: 'stalledUP', size: 1_500, upspeed: 20 });
    qbt.add('b'.repeat(40), { category: 'seedbox-alice/tv', state: 'downloading', size: 500, dlspeed: 70 });
    await t.ctx.sync.refresh();
    adminToken = t.ctx.tokens.create(admin.id, { name: 'Prometheus', scopes: ['metrics'], expiresAt: null }).token;
  });

  afterAll(() => t.close());

  const scrape = (token?: string) =>
    t.app.inject({ method: 'GET', url: '/metrics', headers: token ? { authorization: `Bearer ${token}` } : {} });

  it('exige un jeton de portée « metrics »', async () => {
    const anonymous = await scrape();
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.headers['www-authenticate']).toBe('Bearer realm="nimbus"');
    const torrentsOnly = t.ctx.tokens.create(adminId, { name: 'Sonarr', scopes: ['torrents'], expiresAt: null });
    expect((await scrape(torrentsOnly.token)).statusCode).toBe(401);
  });

  it('expose l’état de la seedbox, par statut et par utilisateur', async () => {
    const res = await scrape(adminToken);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('text/plain; version=0.0.4; charset=utf-8');
    expect(res.headers['cache-control']).toBe('no-store');
    const lines = res.body.split('\n');
    expect(lines).toEqual(
      expect.arrayContaining([
        'nimbus_qbittorrent_up 1',
        'nimbus_dht_nodes 42',
        'nimbus_torrents{status="seeding"} 1',
        'nimbus_torrents{status="downloading"} 1',
        'nimbus_torrents{status="error"} 0',
        'nimbus_user_torrents{user="alice"} 2',
        'nimbus_user_torrents{user="chef"} 0',
        'nimbus_user_used_bytes{user="alice"} 2000',
        'nimbus_user_quota_bytes{user="alice"} 5000',
        'nimbus_user_download_speed_bytes_per_second{user="alice"} 70',
        'nimbus_user_upload_speed_bytes_per_second{user="alice"} 20',
        'nimbus_users{role="admin",state="active"} 2',
        'nimbus_privacy_info{mode="none",state="exposed"} 1',
      ]),
    );
    expect(res.body).not.toMatch(/nimbus_user_quota_bytes\{user="chef"\}/);
    expect(res.body).toMatch(/^nimbus_info\{version="[^"]+",qbittorrent="v5\.1\.2"\} 1$/m);
  });

  it('cesse de répondre quand le compte perd ses droits d’administrateur', async () => {
    t.ctx.users.update(adminId, { role: 'user' });
    expect((await scrape(adminToken)).statusCode).toBe(401);
    t.ctx.users.update(adminId, { role: 'admin' });
  });
});
