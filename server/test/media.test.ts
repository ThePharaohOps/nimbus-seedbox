import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buffer, text } from 'node:stream/consumers';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MediaService, conversionArgs, parseProbe, type MediaInfo } from '../src/services/media.ts';
import { createTestApp, createUser, json, type SessionClient, type TestApp } from './helpers/app.ts';
import { fakeFfmpeg, fakeFfprobe } from './helpers/tools.ts';

const probe = (streams: object[]) => parseProbe(JSON.stringify({ format: { duration: '90.5' }, streams }));
const h264 = { index: 0, codec_type: 'video', codec_name: 'h264', profile: 'High', level: 41, pix_fmt: 'yuv420p' };

describe('analyse des pistes', () => {
  it('décrit les codecs comme les navigateurs les attendent', () => {
    const info = probe([
      h264,
      { index: 1, codec_type: 'audio', codec_name: 'eac3', channels: 6, tags: { language: 'eng', title: 'VO' } },
      { index: 2, codec_type: 'audio', codec_name: 'dts', tags: { language: 'und' } },
      { index: 3, codec_type: 'subtitle', codec_name: 'subrip' },
    ]);
    expect(info.duration).toBe(90.5);
    expect(info.video).toMatchObject({ index: 0, mime: 'avc1.640029' });
    expect(info.audio).toMatchObject([
      { index: 1, mime: 'ec-3', language: 'eng', title: 'VO' },
      { index: 2, mime: null, language: null, title: null },
    ]);
  });

  it('ne promet pas la lecture d’un H.264 10 bits et ignore les pochettes d’album', () => {
    expect(probe([{ ...h264, pix_fmt: 'yuv420p10le' }]).video?.mime).toBeNull();
    expect(probe([{ ...h264, disposition: { attached_pic: 1 } }]).video).toBeNull();
    expect(
      probe([{ index: 0, codec_type: 'video', codec_name: 'hevc', profile: 'Main 10', level: 120 }]).video?.mime,
    ).toBe('hvc1.2.4.L120.B0');
  });
});

describe('arguments de conversion', () => {
  const info: MediaInfo = probe([h264, { index: 1, codec_type: 'audio' }, { index: 2, codec_type: 'audio' }]);
  const args = (request: Partial<Parameters<typeof conversionArgs>[2]> = {}, media = info) =>
    conversionArgs('/dl/-i film.mkv', media, { start: 0, audio: null, copyVideo: false, ...request }).join(' ');

  it('limite FFmpeg aux fichiers locaux, sans listes de lecture', () => {
    expect(args()).toContain('-protocol_whitelist file');
    expect(args()).not.toMatch(/hls|concat/);
    expect(args()).toContain('-i file:/dl/-i film.mkv');
  });

  it('recopie une vidéo lisible, convertit les autres', () => {
    expect(args({ copyVideo: true })).toContain('-c:v copy');
    expect(args()).toContain('-c:v libx264');
    const mpeg4 = probe([{ index: 0, codec_type: 'video', codec_name: 'mpeg4' }]);
    expect(args({ copyVideo: true }, mpeg4)).toContain('-c:v libx264');
  });

  it('part de la position et de la piste audio demandées', () => {
    expect(args({ start: 61.5, audio: 2 })).toMatch(/-ss 61\.500 .*-map 0:0 .*-map 0:2 /);
    expect(args()).toMatch(/-map 0:0 .*-map 0:1 /);
    expect(() => args({ audio: 9 })).toThrow('Piste audio introuvable');
  });
});

describe('conversion à la volée', () => {
  let t: TestApp;
  let alice: SessionClient;
  let tools: string;
  let home: string;

  beforeEach(async () => {
    tools = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-outils-'));
    t = await createTestApp({ FFMPEG_PATH: fakeFfmpeg(tools), FFPROBE_PATH: fakeFfprobe(tools) });
    alice = (await createUser(t, 'alice')).call;
    home = path.join(t.ctx.config.downloadsDir, 'users', 'alice');
    fs.mkdirSync(home, { recursive: true });
    for (const kind of ['normal', 'illisible', 'vide', 'long']) fs.writeFileSync(path.join(home, `${kind}.mkv`), kind);
  });

  afterEach(async () => {
    await t.close();
    fs.rmSync(tools, { recursive: true, force: true });
  });

  it('annonce les pistes, puis envoie le flux converti', async () => {
    expect(json(await alice('GET', '/api/meta')).mediaConversion).toBe(true);
    const { info } = json(await alice('GET', '/api/media/info?path=normal.mkv'));
    expect(info).toMatchObject({ duration: 120.5, video: { codec: 'hevc' } });
    expect(info.audio).toHaveLength(2);
    const res = await alice('GET', '/api/media/stream?path=normal.mkv&start=30&audio=2&copy=1');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('video/mp4');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toContain('-ss 30.000');
    expect(res.body).toContain('-c:v copy -tag:v hvc1');
  });

  it('donne une erreur claire pour un fichier illisible', async () => {
    expect((await alice('GET', '/api/media/info?path=illisible.mkv')).statusCode).toBe(422);
    expect((await alice('GET', '/api/media/stream?path=vide.mkv')).statusCode).toBe(422);
  });

  it('reste dans l’espace de l’utilisateur et ne répond pas à HEAD', async () => {
    fs.writeFileSync(path.join(t.ctx.config.downloadsDir, 'secret.mkv'), 'normal');
    expect((await alice('GET', '/api/media/stream?path=../../secret.mkv')).statusCode).toBe(404);
    expect((await t.app.inject({ method: 'GET', url: '/api/media/stream?path=normal.mkv' })).statusCode).toBe(401);
    expect((await t.app.inject({ method: 'HEAD', url: '/api/media/stream?path=normal.mkv' })).statusCode).toBe(404);
  });

  it('limite les conversions simultanées et rend la place à la fermeture', async () => {
    const media = new MediaService({ ...t.ctx.config.media, maxConversions: 1 });
    const request = { start: 0, audio: null, copyVideo: false };
    const first = await media.convert(path.join(home, 'long.mkv'), request);
    let started = false;
    const second = media.convert(path.join(home, 'normal.mkv'), request).then((stream) => {
      started = true;
      return stream;
    });
    await sleep(200);
    expect(started).toBe(false);
    first.destroy();
    expect(await text(await second)).toContain('libx264');
  });

  it('arrête une conversion que plus personne ne lit', async () => {
    // Assez long pour que le faux FFmpeg démarre, même sur une machine chargée.
    const media = new MediaService({ ...t.ctx.config.media, idleMs: 1500 });
    const stream = await media.convert(path.join(home, 'long.mkv'), { start: 0, audio: null, copyVideo: false });
    await new Promise((resolve) => stream.once('close', resolve));
    expect(stream.destroyed).toBe(true);
  });

  it('se désactive par la configuration', async () => {
    const media = new MediaService({ ...t.ctx.config.media, conversion: false });
    await expect(media.available()).resolves.toBe(false);
    await expect(media.probe(path.join(home, 'normal.mkv'))).rejects.toMatchObject({ statusCode: 503 });
  });
});

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0 && spawnSync('ffprobe', ['-version']).status === 0;

describe.skipIf(!hasFfmpeg)('avec le vrai FFmpeg', () => {
  const media = new MediaService({ conversion: true, maxConversions: 2, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' });
  let dir: string;
  let film: string;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-ffmpeg-'));
    film = path.join(dir, 'film.mkv');
    const sources = ['-f', 'lavfi', '-i', 'testsrc=d=20:s=320x180:r=25', '-f', 'lavfi', '-i', 'sine=d=20'];
    execFileSync('ffmpeg', ['-v', 'error', ...sources, '-c:v', 'libx264', '-g', '50', '-c:a', 'ac3', film]);
  });

  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  /** Horodatage du premier fragment de chaque piste, en unités de la piste. */
  const firstTimes = (mp4: Buffer) => {
    const times = new Map<number, number>();
    for (let at = mp4.indexOf('tfhd'); at !== -1; at = mp4.indexOf('tfhd', at + 4)) {
      const track = mp4.readUInt32BE(at + 8);
      const tfdt = mp4.indexOf('tfdt', at);
      if (!times.has(track)) times.set(track, Number(mp4.readBigUInt64BE(tfdt + 8)));
    }
    return times;
  };

  it.each([true, false])('produit un MP4 aux horodatages d’origine (vidéo recopiée : %s)', async (copyVideo) => {
    const info = await media.probe(film);
    expect(info.video?.codec).toBe('h264');
    expect(info.audio[0]?.codec).toBe('ac3');
    const start = await buffer(await media.convert(film, { start: 0, audio: null, copyVideo }));
    const later = await buffer(await media.convert(film, { start: 10, audio: null, copyVideo }));
    expect(later.subarray(4, 8).toString()).toBe('ftyp');
    expect(later.length).toBeLessThan(start.length);
    // L'audio (48 ou 44,1 kHz) commence à 10 s, pas à zéro.
    const audio = firstTimes(later).get(2)!;
    expect(audio / 44_100).toBeGreaterThan(9.5);
    expect(audio / 44_100).toBeLessThan(11.5);
  });

  it('refuse une liste de lecture déguisée en vidéo', async () => {
    const trap = path.join(dir, 'piege.mkv');
    fs.writeFileSync(trap, '#EXTM3U\n#EXTINF:10,\nfile:///etc/passwd\n#EXT-X-ENDLIST\n');
    await expect(media.probe(trap)).rejects.toMatchObject({ statusCode: 422 });
  });
});
