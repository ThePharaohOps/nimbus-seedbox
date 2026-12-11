import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudService } from '../src/services/cloud.ts';
import {
  RcloneClient,
  RcloneError,
  type RcloneJob,
  type RcloneStats,
  leafOf,
  parentOf,
} from '../src/services/rclone.ts';
import { FakeQbt } from './helpers/fake-qbt.ts';
import { createTestApp, createUser, json, silentLog, type SessionClient, type TestApp } from './helpers/app.ts';

describe('chemins rclone', () => {
  it('sépare le dossier parent et le nom, en local comme sur un remote', () => {
    expect(parentOf('/downloads/users/alice/film.mkv')).toBe('/downloads/users/alice');
    expect(leafOf('/downloads/users/alice/film.mkv')).toBe('film.mkv');
    expect(parentOf('gdrive:nimbus/alice/film.mkv')).toBe('gdrive:nimbus/alice');
    expect(leafOf('gdrive:nimbus/alice/film.mkv')).toBe('film.mkv');
    expect(parentOf('gdrive:film.mkv')).toBe('gdrive:');
    expect(leafOf('gdrive:film.mkv')).toBe('film.mkv');
  });

  it('garde les « : » des noms de fichiers', () => {
    expect(parentOf('/downloads/users/alice/Saison 1: Pilote.mkv')).toBe('/downloads/users/alice');
    expect(leafOf('/downloads/users/alice/Saison 1: Pilote.mkv')).toBe('Saison 1: Pilote.mkv');
    expect(parentOf('mon s3:nimbus/a:b.mkv')).toBe('mon s3:nimbus');
    expect(leafOf('mon s3:a:b.mkv')).toBe('a:b.mkv');
  });
});

describe('client rclone', () => {
  let server: http.Server;
  let url: string;
  const received: { path: string; auth: string; body: Record<string, unknown> }[] = [];
  let reply: (path: string) => [number, unknown] = () => [200, {}];

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let data = '';
      req.on('data', (chunk) => (data += chunk));
      req.on('end', () => {
        received.push({ path: req.url ?? '', auth: req.headers.authorization ?? '', body: JSON.parse(data) });
        const [status, body] = reply(req.url ?? '');
        res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  beforeEach(() => {
    received.length = 0;
    reply = () => [200, {}];
  });

  const client = () => new RcloneClient({ url, username: 'nimbus', password: 'secret' });

  it('copie un dossier avec sync/copy, un fichier avec operations/copyfile, en tâche de fond', async () => {
    reply = () => [200, { jobid: 7 }];
    const rclone = client();
    await expect(
      rclone.copy({ path: '/dl/users/alice/Série', isDir: true }, 'gdrive:n/alice/Série', 'g1'),
    ).resolves.toBe(7);
    await rclone.copy({ path: '/dl/users/alice/a.mkv', isDir: false }, 'gdrive:n/alice/a.mkv', 'g2');

    expect(received[0]).toEqual({
      path: '/sync/copy',
      auth: `Basic ${Buffer.from('nimbus:secret').toString('base64')}`,
      body: {
        srcFs: '/dl/users/alice/Série',
        dstFs: 'gdrive:n/alice/Série',
        createEmptySrcDirs: true,
        _async: true,
        _group: 'g1',
      },
    });
    expect(received[1]!.path).toBe('/operations/copyfile');
    expect(received[1]!.body).toEqual({
      srcFs: '/dl/users/alice',
      srcRemote: 'a.mkv',
      dstFs: 'gdrive:n/alice',
      dstRemote: 'a.mkv',
      _async: true,
      _group: 'g2',
    });
  });

  it('lit la version, les remotes (triés), les tâches et leurs statistiques', async () => {
    reply = (p) =>
      ({
        '/core/version': [200, { version: 'v1.76.1' }],
        '/config/listremotes': [200, { remotes: ['s3', 'gdrive'] }],
        '/job/list': [200, { jobids: [3, 4] }],
        '/job/status': [200, { finished: true, success: false, error: 'quota exceeded' }],
        '/core/stats': [200, { bytes: 10, totalBytes: 40, speed: 5, transfers: 1 }],
      })[p] as [number, unknown];
    const rclone = client();
    expect(await rclone.version()).toBe('1.76.1');
    expect(await rclone.listRemotes()).toEqual(['gdrive', 's3']);
    expect(await rclone.jobIds()).toEqual(new Set([3, 4]));
    expect(await rclone.job(3)).toEqual({ finished: true, success: false, error: 'quota exceeded' });
    expect(await rclone.stats('g1')).toEqual({ bytes: 10, totalBytes: 40, speed: 5 });
    expect(received.find((r) => r.path === '/core/stats')!.body).toEqual({ group: 'g1' });
  });

  it('remonte les erreurs de rclone, les identifiants refusés et l’absence de réponse', async () => {
    reply = () => [500, { error: 'didn\'t find section in config file ("nope")' }];
    await expect(client().copy({ path: '/x', isDir: true }, 'nope:x', 'g')).rejects.toMatchObject({
      name: 'RcloneError',
      status: 500,
      message: 'didn\'t find section in config file ("nope")',
    });
    reply = () => [401, {}];
    await expect(client().version()).rejects.toThrow('rclone refuse les identifiants (RCLONE_RC_PASS)');
    const down = new RcloneClient({ url: 'http://127.0.0.1:9', username: 'n', password: 'p' });
    const error = await down.version().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RcloneError);
    expect((error as RcloneError).status).toBeUndefined();
  });
});

/** rclone simulé : chaque copie devient une tâche dont le test fixe l'avancement. */
class FakeRclone implements Pick<RcloneClient, keyof RcloneClient> {
  remotes = ['gdrive', 'mon s3'];
  reachable = true;
  /** Refus de la prochaine copie (remote mal configuré…). */
  refuseCopy: string | null = null;
  readonly copies: { source: { path: string; isDir: boolean }; destination: string; group: string; jobId: number }[] =
    [];
  readonly jobs = new Map<number, RcloneJob>();
  readonly groups = new Map<string, RcloneStats>();
  readonly stopped: number[] = [];
  #next = 1;

  async version() {
    this.#check();
    return '1.76.1';
  }

  async listRemotes() {
    this.#check();
    return this.remotes;
  }

  async copy(source: { path: string; isDir: boolean }, destination: string, group: string) {
    this.#check();
    if (this.refuseCopy) throw new RcloneError(this.refuseCopy, 500);
    const jobId = this.#next++;
    this.copies.push({ source, destination, group, jobId });
    this.jobs.set(jobId, { finished: false, success: false, error: '' });
    this.groups.set(group, { bytes: 0, totalBytes: 1000, speed: 0 });
    return jobId;
  }

  async jobIds() {
    this.#check();
    return new Set(this.jobs.keys());
  }

  async job(id: number) {
    this.#check();
    return this.jobs.get(id)!;
  }

  async stats(group: string) {
    this.#check();
    return this.groups.get(group) ?? { bytes: 0, totalBytes: 0, speed: 0 };
  }

  async stopJob(id: number) {
    this.#check();
    this.stopped.push(id);
    this.jobs.set(id, { finished: true, success: false, error: 'context canceled' });
  }

  async forgetStats(group: string) {
    this.groups.delete(group);
  }

  /** Fait avancer la dernière copie lancée. */
  progress(jobId: number, stats: RcloneStats, job?: Partial<RcloneJob>) {
    const copy = this.copies.find((c) => c.jobId === jobId)!;
    this.groups.set(copy.group, stats);
    if (job) this.jobs.set(jobId, { finished: false, success: false, error: '', ...job });
  }

  #check() {
    if (!this.reachable) throw new RcloneError('rclone injoignable (connect ECONNREFUSED)');
  }
}

describe('envoi vers le cloud', () => {
  let t: TestApp;
  let qbt: FakeQbt;
  let rclone: FakeRclone;
  let admin: { id: number; call: SessionClient };
  let alice: { id: number; call: SessionClient };
  let bob: { id: number; call: SessionClient };
  const SHOW = 'a'.repeat(40);
  const MOVIE = 'b'.repeat(40);

  beforeAll(async () => {
    rclone = new FakeRclone();
    t = await createTestApp({}, (ctx) => {
      ctx.cloud = new CloudService({
        db: ctx.db,
        files: ctx.files,
        users: ctx.users,
        rclone: rclone as unknown as RcloneClient,
        rcloneRoot: '/rclone/downloads',
        intervalMs: 3_600_000,
      });
    });
    qbt = new FakeQbt().install(t.ctx);
    t.ctx.cloud.start(silentLog);
    admin = await createUser(t, 'chef', { role: 'admin' });
    alice = await createUser(t, 'alice');
    bob = await createUser(t, 'bob');
    const dir = path.join(t.ctx.files.userDir('alice'), 'Ma Série');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'e01.mkv'), 'video');
    fs.writeFileSync(path.join(t.ctx.files.userDir('alice'), 'Film.mkv'), 'video');
  });

  afterAll(async () => {
    t.ctx.cloud.stop();
    await t.close();
  });

  beforeEach(() => {
    t.ctx.db.exec('DELETE FROM cloud_uploads');
    rclone.reachable = true;
    rclone.refuseCopy = null;
    rclone.copies.length = 0;
    rclone.stopped.length = 0;
    qbt.torrents.clear();
    qbt.add(SHOW, {
      name: 'Ma Série',
      category: 'seedbox-alice/tv',
      progress: 1,
      content_path: '/downloads/users/alice/Ma Série',
    });
    qbt.add(MOVIE, {
      name: 'Film',
      category: 'seedbox-alice',
      progress: 1,
      content_path: '/downloads/users/alice/Film.mkv',
    });
    t.ctx.db.prepare("DELETE FROM settings WHERE key = 'cloud'").run();
  });

  afterEach(() => t.ctx.cloud.run());

  const configure = (settings: object = {}) =>
    admin.call('PUT', '/api/cloud/settings', { remote: 'gdrive', folder: 'nimbus', auto: false, ...settings });

  const upload = (call: SessionClient, hash: string) => call('POST', '/api/cloud/uploads', { hash });

  const uploads = async (call: SessionClient) =>
    json(await call('GET', '/api/cloud/uploads')).uploads as Record<string, any>[];

  it("refuse tout tant que l'option n'est pas activée", async () => {
    const off = await createTestApp();
    try {
      const user = await createUser(off, 'alice');
      expect(json(await user.call('GET', '/api/cloud'))).toMatchObject({ enabled: false, configured: false });
      const res = await upload(user.call, SHOW);
      expect(res.statusCode).toBe(503);
      expect(json(res).error).toBe('CLOUD_DISABLED');
    } finally {
      await off.close();
    }
  });

  it('réserve les réglages à l’administrateur et vérifie le remote', async () => {
    expect((await alice.call('GET', '/api/cloud/settings')).statusCode).toBe(403);
    expect(
      (await alice.call('PUT', '/api/cloud/settings', { remote: 'gdrive', folder: '', auto: true })).statusCode,
    ).toBe(403);

    const status = json(await admin.call('GET', '/api/cloud/settings'));
    expect(status.status).toEqual({
      enabled: true,
      connected: true,
      version: '1.76.1',
      remotes: ['gdrive', 'mon s3'],
      error: null,
    });
    expect(status.settings).toEqual({ remote: null, folder: 'nimbus', auto: false });

    const unknown = await configure({ remote: 'dropbox' });
    expect(unknown.statusCode).toBe(400);
    expect(json(unknown).message).toBe('Remote rclone inconnu : dropbox');
    expect((await configure({ folder: 'films/../..' })).statusCode).toBe(400);

    const saved = await configure({ remote: 'mon s3', folder: ' /Seedbox// Partage / ', auto: true });
    expect(json(saved).settings).toEqual({ remote: 'mon s3', folder: 'Seedbox/Partage', auto: true });
    expect(t.ctx.cloud.settings()).toEqual({ remote: 'mon s3', folder: 'Seedbox/Partage', auto: true });
    const [entry] = t.ctx.audit.list({ limit: 1, action: 'settings.cloud_updated' });
    expect(entry).toMatchObject({ username: 'chef', details: { remote: 'mon s3', auto: true } });
  });

  it('indique rclone injoignable sans échouer', async () => {
    rclone.reachable = false;
    const { status } = json(await admin.call('GET', '/api/cloud/settings'));
    expect(status).toMatchObject({
      enabled: true,
      connected: false,
      error: 'rclone injoignable (connect ECONNREFUSED)',
    });
    expect((await configure()).statusCode).toBe(503);
  });

  it("copie un torrent terminé dans le dossier de l'utilisateur, puis suit la copie", async () => {
    expect((await upload(alice.call, SHOW)).statusCode).toBe(409); // pas encore de destination
    expect(json(await alice.call('GET', '/api/cloud'))).toEqual({ enabled: true, configured: false, auto: false });
    await configure();
    expect(json(await alice.call('GET', '/api/cloud'))).toEqual({ enabled: true, configured: true, auto: false });

    const res = await upload(alice.call, SHOW);
    expect(res.statusCode).toBe(200);
    expect(json(res).upload).toMatchObject({
      name: 'Ma Série',
      destination: 'gdrive:nimbus/alice/Ma Série',
      origin: 'manual',
    });
    await t.ctx.cloud.run();

    expect(rclone.copies).toEqual([
      {
        source: { path: '/rclone/downloads/users/alice/Ma Série', isDir: true },
        destination: 'gdrive:nimbus/alice/Ma Série',
        group: expect.stringMatching(/^nimbus-upload-\d+$/),
        jobId: expect.any(Number),
      },
    ]);
    const { jobId } = rclone.copies[0]!;
    rclone.progress(jobId, { bytes: 400, totalBytes: 1000, speed: 200 });
    await t.ctx.cloud.run();
    expect(await uploads(alice.call)).toMatchObject([{ state: 'running', bytes: 400, totalBytes: 1000, speed: 200 }]);

    rclone.progress(jobId, { bytes: 1000, totalBytes: 1000, speed: 0 }, { finished: true, success: true });
    await t.ctx.cloud.run();
    expect(await uploads(alice.call)).toMatchObject([{ state: 'done', bytes: 1000, speed: 0, error: null }]);
  });

  it('copie un torrent mono-fichier sous son nom', async () => {
    await configure({ folder: '' });
    await upload(alice.call, MOVIE);
    await t.ctx.cloud.run();
    expect(rclone.copies[0]).toMatchObject({
      source: { path: '/rclone/downloads/users/alice/Film.mkv', isDir: false },
      destination: 'gdrive:alice/Film.mkv',
    });
  });

  it('refuse les doublons, les téléchargements en cours et les torrents des autres', async () => {
    await configure();
    expect((await upload(alice.call, SHOW)).statusCode).toBe(200);
    const twice = await upload(alice.call, SHOW);
    expect(twice.statusCode).toBe(409);
    expect(json(twice).message).toBe("Ce torrent est déjà en cours d'envoi");

    qbt.add(MOVIE, { progress: 0.5 });
    expect((await upload(alice.call, MOVIE)).statusCode).toBe(409);
    expect((await upload(bob.call, MOVIE)).statusCode).toBe(404);
    expect((await upload(alice.call, 'c'.repeat(40))).statusCode).toBe(404);
    expect((await upload(alice.call, 'pas-un-hash')).statusCode).toBe(400);
  });

  it("montre à chacun ses envois, tous à l'administrateur", async () => {
    await configure();
    const { upload: created } = json(await upload(alice.call, SHOW));
    expect(await uploads(bob.call)).toEqual([]);
    expect((await uploads(admin.call)).map((u) => u.username)).toEqual(['alice']);
    expect((await bob.call('DELETE', `/api/cloud/uploads/${created.id}`)).statusCode).toBe(404);
  });

  it("l'administrateur peut envoyer le torrent d'un utilisateur, rangé chez celui-ci", async () => {
    await configure();
    const res = await upload(admin.call, MOVIE);
    expect(json(res).upload).toMatchObject({ username: 'alice', destination: 'gdrive:nimbus/alice/Film.mkv' });
  });

  it('annule un envoi en cours (rclone arrêté) ; un envoi terminé ne s’annule plus', async () => {
    await configure();
    const { upload: created } = json(await upload(alice.call, SHOW));
    await t.ctx.cloud.run();
    const res = await alice.call('DELETE', `/api/cloud/uploads/${created.id}`);
    expect(json(res).upload).toMatchObject({ state: 'cancelled' });
    expect(rclone.stopped).toEqual([rclone.copies[0]!.jobId]);

    await t.ctx.cloud.run(); // la fin de la tâche arrêtée ne change plus l'état
    expect((await uploads(alice.call))[0]).toMatchObject({ state: 'cancelled' });
    expect((await alice.call('DELETE', `/api/cloud/uploads/${created.id}`)).statusCode).toBe(409);
  });

  it('consigne les échecs : copie refusée, copie en erreur, suivi perdu', async () => {
    await configure();
    rclone.refuseCopy = 'directory not found';
    await upload(alice.call, SHOW);
    await t.ctx.cloud.run();
    expect((await uploads(alice.call))[0]).toMatchObject({ state: 'failed', error: 'directory not found' });

    rclone.refuseCopy = null;
    await upload(alice.call, SHOW);
    await t.ctx.cloud.run();
    rclone.progress(
      rclone.copies[0]!.jobId,
      { bytes: 10, totalBytes: 1000, speed: 0 },
      { finished: true, error: 'quota exceeded' },
    );
    await t.ctx.cloud.run();
    expect((await uploads(alice.call))[0]).toMatchObject({ state: 'failed', error: 'quota exceeded' });

    await upload(alice.call, MOVIE);
    await t.ctx.cloud.run();
    rclone.jobs.clear(); // rclone a redémarré
    await t.ctx.cloud.run();
    const lost = await alice.call('GET', '/api/cloud/uploads', undefined, { 'x-nimbus-lang': 'en' });
    expect(json(lost).uploads[0]).toMatchObject({
      state: 'failed',
      error: 'Tracking interrupted (rclone restarted): upload again',
    });
  });

  it('lance deux copies à la fois et garde la file pendant une panne de rclone', async () => {
    await configure();
    const third = 'd'.repeat(40);
    qbt.add(third, { category: 'seedbox-alice', progress: 1, content_path: '/downloads/users/alice/Film.mkv' });

    rclone.reachable = false;
    for (const hash of [SHOW, MOVIE, third]) expect((await upload(alice.call, hash)).statusCode).toBe(200);
    await t.ctx.cloud.run();
    expect((await uploads(alice.call)).map((u) => u.state)).toEqual(['queued', 'queued', 'queued']);

    rclone.reachable = true;
    await t.ctx.cloud.run();
    expect(rclone.copies).toHaveLength(2);
    expect((await uploads(alice.call)).map((u) => u.state)).toEqual(['queued', 'running', 'running']);
  });

  it('envoie automatiquement les téléchargements terminés quand c’est activé', async () => {
    await configure({ auto: false });
    const torrent = qbt.torrents.get(SHOW)!;
    t.ctx.cloud.onTorrentCompleted(torrent, silentLog);
    await t.ctx.cloud.run();
    expect(await uploads(alice.call)).toEqual([]);

    await configure({ auto: true });
    t.ctx.cloud.onTorrentCompleted({ ...torrent, category: '' }, silentLog); // hors du panneau
    t.ctx.cloud.onTorrentCompleted(torrent, silentLog);
    await vi.waitFor(async () => {
      expect(await uploads(alice.call)).toMatchObject([{ name: 'Ma Série', origin: 'auto', state: 'running' }]);
    });
  });
});
