import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { archiveBaseName, archiveSize, extractArchive } from '../src/lib/archives.ts';
import { categoryFor } from '../src/services/ownership.ts';
import { usedBytes } from '../src/services/torrent-add.ts';
import { createTestApp, createUser, json, silentLog, type SessionClient, type TestApp } from './helpers/app.ts';
import { FakeQbt } from './helpers/fake-qbt.ts';
import { fakeSevenZip } from './helpers/tools.ts';

describe('noms d’archives', () => {
  it.each([
    ['Film.rar', 'Film'],
    ['Film.part1.rar', 'Film'],
    ['Film.part01.rar', 'Film'],
    ['Film.part02.rar', null],
    ['Photos.v2.zip', 'Photos.v2'],
    ['Gros.7z.001', 'Gros'],
    ['Gros.7z.002', null],
    ['Film.r00', null],
    ['Film.mkv', null],
    ['.rar', null],
  ])('%s → %s', (name, expected) => expect(archiveBaseName(name)).toBe(expected));
});

describe('extraction', () => {
  let t: TestApp;
  let qbt: FakeQbt;
  let alice: { id: number; call: SessionClient };
  let tools: string;
  let home: string;

  beforeEach(async () => {
    tools = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-outils-'));
    qbt = new FakeQbt();
    t = await createTestApp({ SEVENZIP_PATH: fakeSevenZip(tools) }, (ctx) => qbt.install(ctx));
    vi.spyOn(t.ctx.files, 'disk').mockResolvedValue({ free: 1e12, total: 2e12 } as never);
    alice = await createUser(t, 'alice', { quotaBytes: 5_000 });
    home = path.join(t.ctx.config.downloadsDir, 'users', 'alice');
    fs.mkdirSync(path.join(home, 'Film'), { recursive: true });
    t.ctx.extractor.start(silentLog);
  });

  afterEach(async () => {
    t.ctx.extractor.stop();
    await t.close();
    fs.rmSync(tools, { recursive: true, force: true });
  });

  const archive = (relative: string, kind: string) => fs.writeFileSync(path.join(home, relative), kind);
  const extract = (relative: string) => alice.call('POST', '/api/files/extract', { path: relative });
  const list = async () => json(await alice.call('GET', '/api/files/extractions')).extractions;
  const finished = () =>
    vi.waitFor(async () => {
      const [last] = await list();
      expect(['done', 'failed']).toContain(last?.state);
      return last;
    });

  it('pose le fichier à côté de l’archive, sans lien symbolique ni dossier temporaire', async () => {
    archive('Film/Film.rar', 'ok');
    expect((await extract('Film/Film.rar')).statusCode).toBe(200);
    expect(await finished()).toMatchObject({ state: 'done', destination: 'Film/Film.mkv', bytes: 500, progress: 100 });
    expect(fs.readdirSync(path.join(home, 'Film')).sort()).toEqual(['Film.mkv', 'Film.rar']);
  });

  it('regroupe plusieurs fichiers dans un dossier, sans rien écraser', async () => {
    archive('Photos.zip', 'plusieurs');
    fs.mkdirSync(path.join(home, 'Photos'));
    await extract('Photos.zip');
    expect(await finished()).toMatchObject({ state: 'done', destination: 'Photos (2)' });
    expect(fs.readdirSync(path.join(home, 'Photos (2)')).sort()).toEqual(['Film.mkv', 'Lisez-moi.txt']);
  });

  it('explique un échec et ne laisse rien derrière lui', async () => {
    archive('Secret.zip', 'chiffre');
    await extract('Secret.zip');
    expect(await finished()).toMatchObject({ state: 'failed', error: 'Archive protégée par un mot de passe' });
    archive('Abime.zip', 'casse');
    await extract('Abime.zip');
    await vi.waitFor(async () =>
      expect((await list())[0]).toMatchObject({ state: 'failed', error: 'Archive illisible ou endommagée' }),
    );
    expect(fs.readdirSync(home).sort()).toEqual(['Abime.zip', 'Film', 'Secret.zip']);
  });

  it('compte l’espace extrait dans le quota, et le respecte', async () => {
    t.ctx.users.update(alice.id, { quota_bytes: 700 });
    archive('Un.zip', 'ok');
    await extract('Un.zip');
    await finished();
    expect(usedBytes(t.ctx, { id: alice.id, username: 'alice' })).toBe(500);
    archive('Deux.zip', 'ok');
    await extract('Deux.zip');
    await vi.waitFor(async () =>
      expect((await list())[0].error).toBe('Quota de stockage insuffisant pour extraire cette archive'),
    );
    fs.rmSync(path.join(home, 'Film.mkv'));
    expect(usedBytes(t.ctx, { id: alice.id, username: 'alice' })).toBe(0);
    expect(t.ctx.extractor.purge()).toBe(1);
  });

  it('refuse ce qui n’est pas une archive et ne montre que ses propres extractions', async () => {
    archive('Film.mkv', 'ok');
    expect((await extract('Film.mkv')).statusCode).toBe(400);
    archive('A.zip', 'ok');
    await extract('A.zip');
    await finished();
    const bob = await createUser(t, 'bob');
    expect(json(await bob.call('GET', '/api/files/extractions')).extractions).toEqual([]);
  });

  it('extrait les téléchargements terminés seulement si l’option est activée', async () => {
    archive('Film/Film.part1.rar', 'ok');
    archive('Film/Film.part2.rar', 'ok');
    const torrent = qbt.add('a'.repeat(40), {
      category: categoryFor('alice'),
      progress: 1,
      save_path: '/downloads/users/alice',
      root_path: '/downloads/users/alice/Film',
      content_path: '/downloads/users/alice/Film',
    });
    t.ctx.extractor.onTorrentCompleted(torrent, silentLog);
    expect(await list()).toEqual([]);

    const admin = await createUser(t, 'chef', { role: 'admin' });
    expect((await alice.call('PUT', '/api/files/extraction-settings', { auto: true })).statusCode).toBe(403);
    expect((await admin.call('PUT', '/api/files/extraction-settings', { auto: true })).statusCode).toBe(200);
    t.ctx.extractor.onTorrentCompleted(torrent, silentLog);
    expect(await finished()).toMatchObject({ origin: 'auto', source: 'Film/Film.part1.rar', state: 'done' });
    expect(await list()).toHaveLength(1);
  });

  it('reprend au démarrage une extraction interrompue', async () => {
    t.ctx.extractor.stop();
    archive('A.zip', 'ok');
    await extract('A.zip');
    t.ctx.db.prepare("UPDATE extractions SET state = 'running'").run();
    t.ctx.extractor.start(silentLog);
    expect(await finished()).toMatchObject({ state: 'done' });
  });
});

const hasSevenZip = spawnSync('7zz', ['i']).status === 0;

describe.skipIf(!hasSevenZip)('avec le vrai 7-Zip', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-7zip-'));
    fs.writeFileSync(path.join(dir, 'texte.txt'), 'bonjour');
    fs.symlinkSync('/etc/passwd', path.join(dir, 'lien'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const pack = (name: string, ...options: string[]) => {
    const file = path.join(dir, name);
    expect(spawnSync('7zz', ['a', '-snl', ...options, file, 'texte.txt', 'lien'], { cwd: dir }).status).toBe(0);
    return file;
  };

  it('extrait les fichiers et retire les liens symboliques', async () => {
    const file = pack('a.7z');
    expect(await archiveSize('7zz', file)).toBeGreaterThanOrEqual(7);
    const out = path.join(dir, 'sortie');
    await extractArchive('7zz', file, out);
    expect(fs.readdirSync(out)).toEqual(['texte.txt']);
  });

  it('reconnaît une archive protégée, même quand la liste des fichiers est chiffrée', async () => {
    await expect(archiveSize('7zz', pack('b.7z', '-psecret'))).rejects.toThrow('mot de passe');
    await expect(archiveSize('7zz', pack('c.7z', '-psecret', '-mhe=on'))).rejects.toThrow('mot de passe');
  });

  it('reconnaît une archive endommagée', async () => {
    fs.writeFileSync(path.join(dir, 'd.rar'), 'rien');
    await expect(archiveSize('7zz', path.join(dir, 'd.rar'))).rejects.toThrow('endommagée');
  });
});
