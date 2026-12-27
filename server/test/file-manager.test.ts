import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { categoryFor } from '../src/services/ownership.ts';
import { createTestApp, createUser, json, type SessionClient, type TestApp } from './helpers/app.ts';
import { FakeQbt } from './helpers/fake-qbt.ts';

const HASH = 'a'.repeat(40);

let t: TestApp;
let qbt: FakeQbt;
let alice: { id: number; call: SessionClient };
let home: string;

/** Chemin local d'un chemin de qBittorrent. */
const local = (remote: string) => path.join(t.ctx.config.downloadsDir, path.posix.relative('/downloads', remote));
const at = (relative: string) => path.join(home, relative);
const has = (relative: string) => fs.existsSync(at(relative));

function write(relative: string, content = 'x'): void {
  fs.mkdirSync(path.dirname(at(relative)), { recursive: true });
  fs.writeFileSync(at(relative), content);
}

/** Torrent d'Alice dans son propre dossier, avec ses fichiers sur le disque. */
function addTorrent(folder: string, files: string[], hash = HASH): void {
  for (const file of files) write(`${folder}/${file}`);
  qbt.add(hash, {
    name: folder,
    category: categoryFor('alice'),
    progress: 1,
    save_path: '/downloads/users/alice',
    root_path: `/downloads/users/alice/${folder}`,
    content_path: `/downloads/users/alice/${folder}`,
  });
  qbt.contents.set(
    hash,
    files.map((file) => `${folder}/${file}`),
  );
}

beforeEach(async () => {
  qbt = new FakeQbt();
  t = await createTestApp({}, (ctx) => qbt.install(ctx));
  alice = await createUser(t, 'alice');
  home = path.join(t.ctx.config.downloadsDir, 'users', 'alice');
  fs.mkdirSync(home, { recursive: true });

  // qBittorrent ne déplace que les fichiers du torrent.
  const moveFile = (from: string, to: string) => {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(from, to);
  };
  qbt.onRename = (torrent, from, to) => {
    const names = qbt.contents.get(torrent.hash)!.map((name) => {
      if (name !== from && !name.startsWith(`${from}/`)) return name;
      const renamed = to + name.slice(from.length);
      moveFile(local(`${torrent.save_path}/${name}`), local(`${torrent.save_path}/${renamed}`));
      return renamed;
    });
    qbt.contents.set(torrent.hash, names);
    if (torrent.root_path === `${torrent.save_path}/${from}`) {
      torrent.root_path = torrent.content_path = `${torrent.save_path}/${to}`;
    }
  };
  qbt.onMove = (torrent, location) => {
    for (const name of qbt.contents.get(torrent.hash)!) {
      moveFile(local(`${torrent.save_path}/${name}`), local(`${location}/${name}`));
    }
    const moved = (value: string) => value.replace(torrent.save_path, location);
    torrent.root_path = moved(torrent.root_path);
    torrent.content_path = moved(torrent.content_path);
    torrent.save_path = location;
  };
});

afterEach(() => t.close());

const rename = (file: string, name: string) => alice.call('POST', '/api/files/rename', { path: file, name });
const move = (paths: string[], folder: string) => alice.call('POST', '/api/files/move', { paths, folder });

describe('rangement des fichiers', () => {
  it('crée, renomme et déplace ce qui n’appartient à aucun torrent', async () => {
    write('notes.txt');
    expect(json(await alice.call('POST', '/api/files/folder', { path: '', name: 'Documents' })).path).toBe('Documents');
    expect(json(await rename('notes.txt', 'Mes notes.txt')).path).toBe('Mes notes.txt');
    expect((await move(['Mes notes.txt'], 'Documents')).statusCode).toBe(200);
    expect(has('Documents/Mes notes.txt')).toBe(true);
    expect(qbt.callsTo('renamePath')).toEqual([]);
  });

  it('refuse les noms dangereux, cachés ou déjà pris', async () => {
    write('a.txt');
    write('b.txt');
    for (const name of ['', '.', '..', '.cache', 'x/y', 'x\\y', ' a', 'a\n', 'é'.repeat(200)]) {
      expect((await rename('a.txt', name)).statusCode, JSON.stringify(name)).toBe(400);
    }
    expect((await rename('a.txt', 'b.txt')).statusCode).toBe(409);
    expect(has('a.txt') && has('b.txt')).toBe(true);
  });

  it('garde les partages et la lecture en cours', async () => {
    write('Série/E01.mkv');
    await alice.call('POST', '/api/shares', { path: 'Série/E01.mkv' });
    await alice.call('PUT', '/api/media/progress', { path: 'Série/E01.mkv', position: 100, duration: 1000 });
    await rename('Série', 'Ma série');
    expect(json(await alice.call('GET', '/api/media/progress')).entries).toMatchObject([{ path: 'Ma série/E01.mkv' }]);
    const paths = t.ctx.db.prepare('SELECT path FROM shares').all();
    expect(paths).toMatchObject([{ path: 'users/alice/Ma série/E01.mkv' }]);
  });

  it('passe par qBittorrent pour un torrent, et emmène les fichiers ajoutés à côté', async () => {
    addTorrent('Film', ['film.mkv', 'bonus/making-of.mkv']);
    write('Film/ajout.srt');
    expect((await rename('Film', 'Mon film')).statusCode).toBe(200);
    expect(qbt.callsTo('renamePath')).toEqual([[HASH, 'folder', 'Film', 'Mon film']]);
    expect(has('Mon film/film.mkv') && has('Mon film/ajout.srt')).toBe(true);
    expect(has('Film')).toBe(false);

    await alice.call('POST', '/api/files/folder', { path: '', name: 'Cinéma' });
    expect((await move(['Mon film'], 'Cinéma')).statusCode).toBe(200);
    expect(qbt.callsTo('setLocation')).toEqual([[[HASH], '/downloads/users/alice/Cinéma']]);
    expect(has('Cinéma/Mon film/bonus/making-of.mkv') && has('Cinéma/Mon film/ajout.srt')).toBe(true);
  });

  it('renomme un fichier à l’intérieur d’un torrent, mais ne l’en sort pas', async () => {
    addTorrent('Film', ['film.mkv']);
    write('Film/ajout.srt');
    expect((await move(['Film/film.mkv'], '')).statusCode).toBe(409);
    expect((await rename('Film/film.mkv', 'propre.mkv')).statusCode).toBe(200);
    expect(qbt.callsTo('renamePath')).toEqual([[HASH, 'file', 'Film/film.mkv', 'Film/propre.mkv']]);
    // Un fichier ajouté après coup n'appartient pas au torrent : il se déplace librement.
    expect((await move(['Film/ajout.srt'], '')).statusCode).toBe(200);
    expect(has('ajout.srt')).toBe(true);
  });

  it('ne casse pas les torrents rangés dans un dossier ordinaire, ni un téléchargement en cours', async () => {
    addTorrent('Film', ['film.mkv']);
    qbt.add(HASH, {
      save_path: '/downloads/users/alice/Cinéma',
      root_path: '/downloads/users/alice/Cinéma/Film',
      content_path: '/downloads/users/alice/Cinéma/Film',
    });
    write('Cinéma/Film/film.mkv');
    expect((await rename('Cinéma', 'Films')).statusCode).toBe(409);
    qbt.add(HASH, { progress: 0.5 });
    expect((await rename('Cinéma/Film', 'X')).statusCode).toBe(409);
  });

  it('ne touche à rien quand qBittorrent ne répond pas', async () => {
    write('a.txt');
    t.ctx.qbt.mainData = async () => {
      throw new Error('hors ligne');
    };
    expect((await rename('a.txt', 'b.txt')).statusCode).toBe(503);
    expect(has('a.txt')).toBe(true);
  });

  it('protège les dossiers du panneau et l’espace des autres', async () => {
    const admin = await createUser(t, 'chef', { role: 'admin' });
    addTorrent('Film', ['film.mkv']);
    fs.mkdirSync(path.join(t.ctx.config.downloadsDir, 'users', 'bob'));
    const call = (route: string, body: object) => admin.call('POST', `/api/files/${route}`, body);
    expect((await call('rename', { path: 'users/alice', name: 'x' })).statusCode).toBe(403);
    expect((await call('move', { paths: ['users'], folder: '' })).statusCode).toBeGreaterThanOrEqual(400);
    expect((await call('move', { paths: ['users/alice/Film'], folder: 'users/bob' })).statusCode).toBe(409);
    write('Dossier/x');
    expect((await move(['Dossier'], 'Dossier')).statusCode).toBe(400);
  });
});

describe('nettoyage du disque', () => {
  it('distingue les torrents de ce qui ne sert plus', async () => {
    addTorrent('Film', ['film.mkv']);
    write('Film/ajout.srt', 'xx');
    write('Ancien/vieux.mkv', 'x'.repeat(50));
    write('reste.zip', 'x'.repeat(10));
    write('.cache/caché', 'x');
    const { report } = json(await alice.call('GET', '/api/files/storage'));
    expect(report).toMatchObject({ totalBytes: 63, files: 4, truncated: false });
    expect(report.orphans.map((item: { path: string }) => item.path)).toEqual(['Ancien', 'reste.zip']);
    expect(report.largest[0]).toMatchObject({ path: 'Ancien/vieux.mkv', kind: 'video', size: 50 });
    expect(report.byKind[0]).toEqual({ kind: 'video', bytes: 51, files: 2 });
  });

  it('cherche dans les dossiers qui mélangent torrents et fichiers', async () => {
    addTorrent('Film', ['film.mkv']);
    qbt.add(HASH, {
      save_path: '/downloads/users/alice/Cinéma',
      root_path: '/downloads/users/alice/Cinéma/Film',
      content_path: '/downloads/users/alice/Cinéma/Film',
    });
    write('Cinéma/Film/film.mkv');
    write('Cinéma/vieux.mkv');
    const { report } = json(await alice.call('GET', '/api/files/storage'));
    expect(report.orphans.map((item: { path: string }) => item.path).sort()).toEqual(['Cinéma/vieux.mkv', 'Film']);
  });

  it('garde ce qui a été extrait d’un torrent tant qu’il est là', async () => {
    addTorrent('Film', ['film.rar']);
    write('film.mkv');
    t.ctx.db
      .prepare(
        `INSERT INTO extractions (user_id, source, destination, origin, state, created_at)
         VALUES (?, 'users/alice/Film/film.rar', 'users/alice/film.mkv', 'auto', 'done', 1)`,
      )
      .run(alice.id);
    const orphans = async () =>
      json(await alice.call('GET', '/api/files/storage')).report.orphans.map((item: { path: string }) => item.path);
    expect(await orphans()).toEqual([]);
    qbt.torrents.clear();
    expect((await orphans()).sort()).toEqual(['Film', 'film.mkv']);
  });

  it('ne propose jamais les dossiers des comptes, et refuse de deviner sans qBittorrent', async () => {
    const admin = await createUser(t, 'chef', { role: 'admin' });
    write('reste.txt');
    const { report } = json(await admin.call('GET', '/api/files/storage'));
    expect(report.orphans.map((item: { path: string }) => item.path)).toEqual(['users/alice/reste.txt']);
    t.ctx.qbt.mainData = async () => {
      throw new Error('hors ligne');
    };
    expect((await alice.call('GET', '/api/files/storage')).statusCode).toBe(503);
  });
});

describe('étiquettes', () => {
  const labels = (body: object, call = alice.call) => call('POST', '/api/torrents/labels', body);

  it('s’ajoutent et se retirent, puis disparaissent quand plus rien ne les porte', async () => {
    addTorrent('Film', ['film.mkv']);
    await t.ctx.sync.refresh();
    expect((await labels({ hashes: [HASH], add: ['À voir', 'Famille'] })).statusCode).toBe(200);
    const { torrents } = json(await alice.call('GET', '/api/torrents'));
    expect(torrents[0].labels).toEqual(['À voir', 'Famille']);
    await labels({ hashes: [HASH], remove: ['Famille'] });
    expect(qbt.callsTo('deleteTags')).toEqual([[['Famille']]]);
    expect(qbt.torrents.get(HASH)!.tags).toBe('À voir');
  });

  it('refusent une virgule et les torrents des autres', async () => {
    addTorrent('Film', ['film.mkv']);
    await t.ctx.sync.refresh();
    expect((await labels({ hashes: [HASH], add: ['a,b'] })).statusCode).toBe(400);
    const bob = await createUser(t, 'bob');
    expect((await labels({ hashes: [HASH], add: ['x'] }, bob.call)).statusCode).toBe(404);
  });
});
