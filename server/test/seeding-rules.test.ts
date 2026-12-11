import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { QbtTorrent } from '../src/services/qbittorrent.ts';
import { ruleTargets } from '../src/services/seeding-rules.ts';
import { FakeQbt } from './helpers/fake-qbt.ts';
import { createTestApp, createUser, json, silentLog, type SessionClient, type TestApp } from './helpers/app.ts';

const DAY = 86_400;
const torrent = (hash: string, fields: Partial<QbtTorrent>) =>
  ({ hash, name: hash, progress: 1, state: 'stalledUP', ratio: 0, seeding_time: 0, ...fields }) as QbtTorrent;

describe('torrents concernés par une règle', () => {
  const torrents = [
    torrent('ratio', { ratio: 2.5 }),
    torrent('duree', { seeding_time: 8 * DAY }),
    torrent('jeune', { ratio: 0.3, seeding_time: DAY }),
    torrent('encours', { progress: 0.5, ratio: 9, state: 'downloading' }),
    torrent('arrete', { ratio: 9, state: 'stoppedUP' }),
    torrent('verif', { ratio: 9, state: 'checkingUP' }),
  ];
  const names = (list: QbtTorrent[]) => list.map((t) => t.hash);

  it('retient le ratio ou la durée, le premier atteint', () => {
    expect(names(ruleTargets({ ratio: 2, days: 7, action: 'stop' }, torrents))).toEqual(['ratio', 'duree']);
    expect(names(ruleTargets({ ratio: 2, days: null, action: 'stop' }, torrents))).toEqual(['ratio']);
    expect(names(ruleTargets({ ratio: null, days: 7, action: 'stop' }, torrents))).toEqual(['duree']);
    expect(ruleTargets({ ratio: null, days: null, action: 'stop' }, torrents)).toEqual([]);
  });

  it('supprime aussi les torrents terminés déjà arrêtés, jamais ceux en cours', () => {
    expect(names(ruleTargets({ ratio: 2, days: null, action: 'delete' }, torrents))).toEqual(['ratio', 'arrete']);
  });
});

describe('application des règles', () => {
  let t: TestApp;
  let qbt: FakeQbt;
  let alice: { id: number; call: SessionClient };
  let bobId: number;

  beforeAll(async () => {
    t = await createTestApp();
    qbt = new FakeQbt().install(t.ctx);
    alice = await createUser(t, 'alice');
    bobId = (await createUser(t, 'bob')).id;
  });

  afterAll(() => t.close());

  beforeEach(async () => {
    qbt.torrents.clear();
    qbt.calls.length = 0;
    qbt.add('a'.repeat(40), {
      name: 'Atteint',
      category: 'seedbox-alice/tv',
      progress: 1,
      state: 'uploading',
      ratio: 3,
    });
    qbt.add('b'.repeat(40), {
      name: 'Pas encore',
      category: 'seedbox-alice',
      progress: 1,
      state: 'stalledUP',
      ratio: 1,
    });
    qbt.add('c'.repeat(40), { name: 'Bob', category: 'seedbox-bob', progress: 1, state: 'uploading', ratio: 5 });
    await t.ctx.sync.refresh();
  });

  it('enregistre la règle de chacun, désactivée par défaut', async () => {
    expect(json(await alice.call('GET', '/api/seeding')).rule).toMatchObject({ enabled: false, action: 'stop' });
    const bad = await alice.call('PUT', '/api/seeding', { enabled: true, ratio: null, days: null, action: 'stop' });
    expect(bad.statusCode).toBe(400);
    const res = await alice.call('PUT', '/api/seeding', { enabled: true, ratio: 2, days: null, action: 'stop' });
    expect(res.statusCode).toBe(200);
    expect(t.ctx.seeding.get(alice.id)).toEqual({ enabled: true, ratio: 2, days: null, action: 'stop' });
    expect(t.ctx.seeding.get(bobId).enabled).toBe(false);
  });

  it('prévoit les torrents concernés', async () => {
    const res = await alice.call('GET', '/api/seeding/preview?ratio=2&action=stop');
    expect(json(res)).toEqual({ count: 1, names: ['Atteint'] });
  });

  it('arrête uniquement les torrents du compte qui ont atteint l’objectif', async () => {
    t.ctx.seeding.save(alice.id, { enabled: true, ratio: 2, days: null, action: 'stop' });
    await t.ctx.seeding.apply(t.ctx, silentLog);
    expect(qbt.callsTo('control')).toEqual([['stop', ['a'.repeat(40)]]]);
    expect(qbt.callsTo('deleteTorrents')).toEqual([]);
    // Déjà arrêté : rien à refaire au passage suivant.
    qbt.calls.length = 0;
    await t.ctx.seeding.apply(t.ctx, silentLog);
    expect(qbt.calls).toEqual([]);
  });

  it('supprime avec les fichiers et le note au journal', async () => {
    t.ctx.seeding.save(alice.id, { enabled: true, ratio: 2, days: null, action: 'delete_files' });
    await t.ctx.seeding.apply(t.ctx, silentLog);
    expect(qbt.callsTo('deleteTorrents')).toEqual([[['a'.repeat(40)], true]]);
    expect(t.ctx.audit.list({ limit: 1, action: 'torrent.deleted' })[0]).toMatchObject({
      username: 'alice',
      ip: null,
      target: 'Atteint',
      details: { count: 1, deleteFiles: true, source: 'rule' },
    });
  });

  it('ne fait rien quand la règle est désactivée ou qBittorrent injoignable', async () => {
    t.ctx.seeding.save(alice.id, { enabled: false, ratio: 2, days: null, action: 'delete' });
    await t.ctx.seeding.apply(t.ctx, silentLog);
    t.ctx.seeding.save(alice.id, { enabled: true, ratio: 2, days: null, action: 'delete' });
    t.ctx.sync.connected = false;
    await t.ctx.seeding.apply(t.ctx, silentLog);
    t.ctx.sync.connected = true;
    expect(qbt.calls).toEqual([]);
  });
});
