import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TorrentCreator, type CreationJob } from '../src/services/torrent-creator.ts';
import { FakeQbt } from './helpers/fake-qbt.ts';
import { createTestApp, createUser, json, type SessionClient, type TestApp } from './helpers/app.ts';

let t: TestApp;
let qbt: FakeQbt;
let alice: { id: number; call: SessionClient };

beforeAll(async () => {
  t = await createTestApp({}, (ctx) => {
    ctx.creator = new TorrentCreator({ pollMs: 1 });
  });
  qbt = new FakeQbt().install(t.ctx);
  alice = await createUser(t, 'alice');
  await createUser(t, 'bob');
  const dir = t.ctx.files.userDir('alice');
  fs.mkdirSync(path.join(dir, 'Vacances'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'Vacances', 'video.mp4'), Buffer.alloc(1000, 1));
  fs.mkdirSync(t.ctx.files.userDir('bob'), { recursive: true });
  fs.writeFileSync(path.join(t.ctx.files.userDir('bob'), 'secret.txt'), 'bob');
});

afterAll(() => t.close());

beforeEach(() => {
  qbt.calls.length = 0;
  qbt.nextCreation = ['Running', 'Finished'];
});

const create = (body: Record<string, unknown>) => alice.call('POST', '/api/torrent-creator', body);

/** Interroge l'état de la création jusqu'à ce qu'elle se termine. */
async function finished(id: string): Promise<CreationJob> {
  for (let i = 0; i < 200; i++) {
    const job = json(await alice.call('GET', `/api/torrent-creator/${id}`)).job as CreationJob;
    if (job.state === 'done' || job.state === 'failed') return job;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('création interminable');
}

describe('création de .torrent', () => {
  it('crée le .torrent d’un dossier de son espace, sans le partager', async () => {
    const res = await create({ path: 'Vacances', private: true, trackers: ['https://tracker.example.org/announce'] });
    expect(res.statusCode).toBe(200);
    const { job } = json(res);
    expect(job).toMatchObject({ name: 'Vacances', seed: false });
    const [options] = qbt.callsTo('createTorrent')[0] as [Record<string, unknown>];
    expect(options).toEqual({
      sourcePath: t.ctx.files.toQbtPath(path.join(t.ctx.files.userDir('alice'), 'Vacances')),
      private: true,
      trackers: ['https://tracker.example.org/announce'],
      comment: '',
    });

    expect(await finished(job.id)).toMatchObject({ state: 'done', progress: 100, error: null });
    expect(qbt.callsTo('deleteTorrentCreatorTask')).toHaveLength(1);
    expect(qbt.callsTo('addTorrents')).toEqual([]);
    const file = await alice.call('GET', `/api/torrent-creator/${job.id}/file`);
    expect(file.headers['content-type']).toBe('application/x-bittorrent');
    expect(file.headers['content-disposition']).toBe("attachment; filename*=UTF-8''Vacances.torrent");
    expect(file.body.startsWith('d4:info')).toBe(true);
  });

  it('partage aussitôt depuis les fichiers existants si demandé', async () => {
    const { job } = json(await create({ path: 'Vacances/video.mp4', seed: true }));
    expect((await finished(job.id)).seedError).toBeNull();
    const [options] = qbt.callsTo('addTorrents')[0] as [Record<string, unknown>];
    expect(options).toMatchObject({
      category: 'seedbox-alice',
      savePath: t.ctx.files.toQbtPath(path.join(t.ctx.files.userDir('alice'), 'Vacances')),
      contentLayout: 'Original',
      stopped: false,
    });
    expect(t.ctx.audit.list({ limit: 1, action: 'torrent.added' })[0]).toMatchObject({
      details: { source: 'creator' },
    });
  });

  it('signale l’échec de qBittorrent', async () => {
    qbt.nextCreation = ['Running', 'Failed'];
    const { job } = json(await create({ path: 'Vacances' }));
    expect(await finished(job.id)).toMatchObject({ state: 'failed', error: 'Disk read error' });
    expect((await alice.call('GET', `/api/torrent-creator/${job.id}/file`)).statusCode).toBe(409);
  });

  it('reste dans l’espace de l’utilisateur', async () => {
    // Les « .. » sont ramenés dans l'espace : le fichier de bob n'y existe pas.
    expect((await create({ path: '../bob/secret.txt' })).statusCode).toBe(404);
    expect((await create({ path: '' })).statusCode).toBe(400);
    expect((await create({ path: '/' })).statusCode).toBe(400);
    expect((await create({ path: 'absent' })).statusCode).toBe(404);
    expect(qbt.callsTo('createTorrent')).toEqual([]);
  });

  it('refuse les trackers du réseau interne', async () => {
    const res = await create({ path: 'Vacances', trackers: ['http://192.168.1.1/announce'] });
    expect(res.statusCode).toBe(400);
    expect(json(res).error).toBe('INVALID_TRACKER');
  });

  it('ne montre une création qu’à son auteur', async () => {
    const { job } = json(await create({ path: 'Vacances' }));
    await finished(job.id);
    const bob = await createUser(t, 'carol');
    expect((await bob.call('GET', `/api/torrent-creator/${job.id}`)).statusCode).toBe(404);
    expect((await bob.call('GET', `/api/torrent-creator/${job.id}/file`)).statusCode).toBe(404);
  });
});
