import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { QbtTorrent } from '../src/services/qbittorrent.ts';
import { allocate, planLimits } from '../src/services/speed-limiter.ts';
import { FakeQbt } from './helpers/fake-qbt.ts';
import { createTestApp, createUser, json, silentLog, type SessionClient, type TestApp } from './helpers/app.ts';

const KiB = 1024;
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const torrent = (hash: string, fields: Partial<QbtTorrent>) =>
  ({
    hash,
    progress: 0.5,
    state: 'downloading',
    dlspeed: 0,
    upspeed: 0,
    dl_limit: 0,
    up_limit: 0,
    ...fields,
  }) as QbtTorrent;

describe('répartition d’un débit', () => {
  it('donne à chacun sa demande, puis répartit le reliquat', () => {
    expect(allocate(1000 * KiB, [100 * KiB, 100 * KiB])).toEqual([500 * KiB, 500 * KiB]);
    const shares = allocate(1000 * KiB, [50 * KiB, 2000 * KiB, 2000 * KiB]);
    // Le petit garde sa demande (+ rien de plus que les autres), les gros se partagent le reste.
    expect(shares[0]).toBe(50 * KiB);
    expect(shares[1]).toBe(shares[2]);
    expect(sum(shares)).toBeLessThanOrEqual(1000 * KiB);
    expect(sum(shares)).toBeGreaterThan(999 * KiB);
  });

  it('ne descend jamais à 0 (qui voudrait dire « illimité »)', () => {
    expect(allocate(100, [8 * KiB, 8 * KiB])).toEqual([KiB, KiB]);
    expect(allocate(1000, [])).toEqual([]);
  });
});

describe('limites à écrire', () => {
  it('limite les téléchargements actifs, pas les torrents arrêtés ou terminés', () => {
    const plan = planLimits('download', 400 * KiB, [
      torrent('a', { dlspeed: 300 * KiB }),
      torrent('b', { dlspeed: 10 * KiB }),
      torrent('stop', { state: 'stoppedDL' }),
      torrent('fini', { progress: 1, state: 'uploading' }),
    ]);
    expect(plan.map(([hash]) => hash)).toEqual(['a', 'b']);
    expect(sum(plan.map(([, value]) => value))).toBeLessThanOrEqual(400 * KiB);
  });

  it('compte les torrents terminés pour l’envoi', () => {
    const plan = planLimits('upload', 100 * KiB, [torrent('fini', { progress: 1, state: 'uploading' })]);
    expect(plan).toEqual([['fini', 100 * KiB]]);
  });

  it('ne réécrit pas une limite presque identique', () => {
    expect(planLimits('upload', 100 * KiB, [torrent('a', { up_limit: 95 * KiB })])).toEqual([]);
    expect(planLimits('upload', 100 * KiB, [torrent('a', { up_limit: 50 * KiB })])).toEqual([['a', 100 * KiB]]);
  });

  it('lève les limites d’un compte devenu illimité', () => {
    const plan = planLimits('download', null, [torrent('a', { dl_limit: 5 * KiB }), torrent('b', {})]);
    expect(plan).toEqual([['a', 0]]);
  });
});

describe('limites par utilisateur', () => {
  let t: TestApp;
  let qbt: FakeQbt;
  let admin: { id: number; call: SessionClient };
  let aliceId: number;

  beforeAll(async () => {
    t = await createTestApp();
    qbt = new FakeQbt().install(t.ctx);
    admin = await createUser(t, 'chef', { role: 'admin' });
    aliceId = (await createUser(t, 'alice')).id;
    qbt.add('a'.repeat(40), { category: 'seedbox-alice', progress: 0.2, state: 'downloading', dlspeed: 900 * KiB });
    qbt.add('b'.repeat(40), { category: 'seedbox-alice/tv', progress: 0.2, state: 'downloading', dlspeed: 900 * KiB });
    qbt.add('c'.repeat(40), { category: 'seedbox-chef', progress: 0.2, state: 'downloading', dlspeed: 900 * KiB });
    await t.ctx.sync.refresh();
  });

  afterAll(() => t.close());

  it('se règle par l’administrateur, dans des bornes raisonnables', async () => {
    const tooLow = await admin.call('PATCH', `/api/users/${aliceId}`, { downloadLimit: 100 });
    expect(tooLow.statusCode).toBe(400);
    const res = await admin.call('PATCH', `/api/users/${aliceId}`, { downloadLimit: 1000 * KiB });
    expect(res.statusCode).toBe(200);
    expect(json(res).user).toMatchObject({ downloadLimit: 1000 * KiB, uploadLimit: null });
  });

  it('partage la limite entre les torrents du compte, sans toucher aux autres', async () => {
    await t.ctx.speedLimiter.apply(t.ctx, silentLog);
    expect(qbt.callsTo('setSpeedLimit')).toEqual([['download', ['a'.repeat(40), 'b'.repeat(40)], 500 * KiB]]);
    expect(qbt.torrents.get('c'.repeat(40))!.dl_limit).toBe(0);
  });

  it('lève les limites quand le compte redevient illimité', async () => {
    await t.ctx.sync.refresh();
    qbt.calls.length = 0;
    await admin.call('PATCH', `/api/users/${aliceId}`, { downloadLimit: null });
    await t.ctx.speedLimiter.apply(t.ctx, silentLog);
    expect(qbt.callsTo('setSpeedLimit')).toEqual([['download', ['a'.repeat(40), 'b'.repeat(40)], 0]]);
  });
});

describe('planificateur de la vitesse réduite', () => {
  let t: TestApp;
  let qbt: FakeQbt;
  let admin: SessionClient;

  beforeAll(async () => {
    t = await createTestApp();
    qbt = new FakeQbt().install(t.ctx);
    qbt.prefs = {
      ...qbt.prefs,
      schedule_from_hour: 8,
      schedule_from_min: 30,
      schedule_to_hour: 20,
      schedule_to_min: 0,
    };
    admin = (await createUser(t, 'chef', { role: 'admin' })).call;
  });

  afterAll(() => t.close());

  it('envoie toujours l’heure et les minutes ensemble, que qBittorrent exige', async () => {
    const res = await admin('PATCH', '/api/settings/torrent', { schedule_to_hour: 19, scheduler_enabled: true });
    expect(res.statusCode).toBe(200);
    expect(qbt.callsTo('setPreferences')).toEqual([
      [{ schedule_to_hour: 19, schedule_to_min: 0, scheduler_enabled: true }],
    ]);
  });

  it('transmet tel quel un réglage complet', async () => {
    qbt.calls.length = 0;
    await admin('PATCH', '/api/settings/torrent', { schedule_from_hour: 7, schedule_from_min: 0, scheduler_days: 1 });
    expect(qbt.callsTo('setPreferences')).toEqual([
      [{ schedule_from_hour: 7, schedule_from_min: 0, scheduler_days: 1 }],
    ]);
  });
});
