import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { contentDisposition, fileKind, inlineContentType, parseRange, srtToVtt } from '../src/lib/http-file.ts';
import { createZipStream } from '../src/lib/zip.ts';
import { FileService } from '../src/services/files.ts';

let tmp: string;
let root: string;

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-files-'));
  root = path.join(tmp, 'downloads');
  fs.mkdirSync(path.join(root, 'users', 'alice', 'Film (2024)', 'Extras'), { recursive: true });
  fs.mkdirSync(path.join(root, 'users', 'bob'), { recursive: true });
  fs.writeFileSync(path.join(root, 'users', 'alice', 'Film (2024)', 'film.mkv'), Buffer.alloc(300_000, 7));
  fs.writeFileSync(path.join(root, 'users', 'alice', 'Film (2024)', 'Extras', 'café crème — été.txt'), 'bonjour 🌍');
  fs.writeFileSync(path.join(root, 'users', 'alice', 'Film (2024)', 'vide.nfo'), '');
  fs.writeFileSync(path.join(root, 'users', 'bob', 'secret.txt'), 'secret de bob');
  fs.writeFileSync(path.join(tmp, 'outside.txt'), 'hors racine');
  fs.symlinkSync(path.join(tmp, 'outside.txt'), path.join(root, 'users', 'alice', 'evil-link.txt'));
  fs.symlinkSync(path.join(root, 'users', 'bob'), path.join(root, 'users', 'alice', 'bob-link'));
});

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('FileService : confinement des chemins', () => {
  const alice = () => new FileService(root).userDir('alice');

  it('résout les chemins légitimes', async () => {
    const files = new FileService(root);
    const abs = await files.resolve(alice(), 'Film (2024)/film.mkv');
    expect(abs).toBe(path.join(fs.realpathSync(root), 'users', 'alice', 'Film (2024)', 'film.mkv'));
  });

  it.each([
    '../bob/secret.txt',
    '../../../etc/passwd',
    '/../../bob/secret.txt',
    '..\\bob\\secret.txt',
    'Film (2024)/../../bob/secret.txt',
  ])('neutralise la traversée « %s »', async (attempt) => {
    const files = new FileService(root);
    await expect(files.resolve(alice(), attempt)).rejects.toMatchObject({ statusCode: expect.any(Number) });
    // Quoi qu'il arrive, le fichier de bob n'est jamais atteint.
    const result = await files.resolve(alice(), attempt).catch(() => null);
    expect(result).toBeNull();
  });

  it('refuse les liens symboliques qui sortent de l’espace', async () => {
    const files = new FileService(root);
    await expect(files.resolve(alice(), 'evil-link.txt')).rejects.toMatchObject({ statusCode: 403 });
    await expect(files.resolve(alice(), 'bob-link/secret.txt')).rejects.toMatchObject({ statusCode: 403 });
  });

  it('refuse les octets nuls', async () => {
    const files = new FileService(root);
    await expect(files.resolve(alice(), 'film\0.mkv')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('liste un dossier en masquant les liens sortants', async () => {
    const files = new FileService(root);
    const { entries } = await files.list(alice(), '');
    expect(entries.map((e) => e.name)).toEqual(['Film (2024)']);
    const sub = await files.list(alice(), 'Film (2024)');
    expect(sub.entries.map((e) => [e.name, e.type, e.kind])).toEqual([
      ['Extras', 'dir', 'folder'],
      ['film.mkv', 'file', 'video'],
      ['vide.nfo', 'file', 'text'],
    ]);
  });

  it('l’administrateur voit toute l’arborescence', async () => {
    const files = new FileService(root);
    const base = files.baseFor({ username: 'admin', role: 'admin' });
    expect(base).toBe(fs.realpathSync(root));
    expect((await files.list(base, 'users')).entries.map((e) => e.name)).toEqual(['alice', 'bob']);
  });

  it('interdit de supprimer la racine d’un utilisateur', async () => {
    const files = new FileService(root);
    await expect(files.remove(alice(), '')).rejects.toMatchObject({ statusCode: 403 });
    await expect(files.remove(alice(), '/')).rejects.toMatchObject({ statusCode: 403 });
  });

  it('accepte une racine atteinte par un lien symbolique (montage, macOS)', async () => {
    const link = path.join(tmp, 'downloads-link');
    fs.symlinkSync(root, link);
    const files = new FileService(link);
    expect(files.root).toBe(fs.realpathSync(root));
    // Les chemins résolus restent dans la racine : partages et chemins qBittorrent cohérents.
    const abs = await files.resolve(files.userDir('alice'), 'Film (2024)/film.mkv');
    expect(files.relative(files.root, abs)).toBe('users/alice/Film (2024)/film.mkv');
    expect(files.toQbtPath(abs)).toBe(path.join(files.root, 'users', 'alice', 'Film (2024)', 'film.mkv'));
    // Racine pas encore créée sous un parent qui est un lien : résolue elle aussi.
    expect(new FileService(path.join(link, 'nouveau')).root).toBe(path.join(fs.realpathSync(root), 'nouveau'));
  });
});

describe('ZIP en streaming', () => {
  it('produit une archive valide (CRC, noms UTF-8, dossiers vides)', async () => {
    const files = new FileService(root);
    const base = files.userDir('alice');
    const dir = await files.resolve(base, 'Film (2024)');
    const out = path.join(tmp, 'test.zip');
    await pipeline(createZipStream(files.walk(base, dir, 'Film (2024)')), fs.createWriteStream(out));

    const script = `
import sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
bad = z.testzip()
assert bad is None, bad
for i in z.infolist():
    print(i.filename, i.file_size, i.compress_type)
`;
    const listing = execFileSync('python3', ['-I', '-c', script, out], { encoding: 'utf8' });
    expect(listing).toContain('Film (2024)/film.mkv 300000 0');
    expect(listing).toContain('Film (2024)/Extras/café crème — été.txt 12 0');
    expect(listing).toContain('Film (2024)/vide.nfo 0 0');
    expect(listing).toContain('Film (2024)/Extras/ 0 0');

    const unzip = spawnSync('unzip', ['-tq', out], { encoding: 'utf8' });
    if (!unzip.error) expect(unzip.stdout).toMatch(/No errors detected/);
  });
});

describe('HTTP : plages et en-têtes', () => {
  it('analyse les en-têtes Range', () => {
    expect(parseRange(undefined, 100)).toBeNull();
    expect(parseRange('bytes=0-49', 100)).toEqual({ start: 0, end: 49 });
    expect(parseRange('bytes=50-', 100)).toEqual({ start: 50, end: 99 });
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=90-500', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=100-', 100)).toBe('unsatisfiable');
    expect(parseRange('bytes=50-10', 100)).toBe('unsatisfiable');
    expect(parseRange('bytes=0-1,5-9', 100)).toBeNull();
    expect(parseRange('items=0-1', 100)).toBeNull();
  });

  it('ne sert jamais en ligne de contenu exécutable', () => {
    for (const name of ['page.html', 'image.svg', 'script.js', 'doc.xhtml', 'x.htm', 'flash.swf', 'doc.pdf']) {
      expect(inlineContentType(name)).toBeNull();
    }
    expect(inlineContentType('film.mp4')).toBe('video/mp4');
    expect(inlineContentType('release.nfo')).toBe('text/plain; charset=utf-8');
    expect(inlineContentType('data.xml')).toBe('text/plain; charset=utf-8');
  });

  it('classe les fichiers', () => {
    expect(fileKind('a.MKV')).toBe('video');
    expect(fileKind('a.flac')).toBe('audio');
    expect(fileKind('a.srt')).toBe('subtitle');
    expect(fileKind('a.iso')).toBe('disc');
    expect(fileKind('a.rar')).toBe('archive');
    expect(fileKind('Makefile')).toBe('other');
  });

  it('encode Content-Disposition (RFC 6266)', () => {
    expect(contentDisposition('attachment', 'été "x".mkv')).toBe(
      `attachment; filename="_t_ _x_.mkv"; filename*=UTF-8''%C3%A9t%C3%A9%20_x_.mkv`,
    );
    expect(contentDisposition('inline', 'a\r\nb.txt')).not.toMatch(/[\r\n]/);
  });

  it('convertit les sous-titres SRT en WebVTT', () => {
    expect(srtToVtt('﻿1\r\n00:00:01,500 --> 00:00:03,000\r\nBonjour\r\n')).toBe(
      'WEBVTT\n\n1\n00:00:01.500 --> 00:00:03.000\nBonjour\n',
    );
  });
});

describe('correspondance des chemins qBittorrent ↔ panneau', () => {
  it('traduit dans les deux sens et rejette les chemins extérieurs', () => {
    const files = new FileService('/srv/data/downloads', '/downloads');
    expect(files.toQbtPath('/srv/data/downloads/users/alice')).toBe('/downloads/users/alice');
    expect(files.toQbtPath('/srv/data/downloads')).toBe('/downloads');
    expect(files.fromQbtPath('/downloads/users/alice/Film')).toBe('/srv/data/downloads/users/alice/Film');
    expect(files.fromQbtPath('/downloads')).toBe('/srv/data/downloads');
    expect(files.fromQbtPath('/etc/passwd')).toBeNull();
    expect(files.fromQbtPath('/downloads-evil/x')).toBeNull();
    expect(files.fromQbtPath('/downloads/../etc')).toBeNull();
    const same = new FileService('/downloads');
    expect(same.toQbtPath('/downloads/users/bob')).toBe('/downloads/users/bob');
  });
});
