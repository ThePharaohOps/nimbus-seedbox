import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, createUser, json, type SessionClient, type TestApp } from './helpers/app.ts';

let t: TestApp;
let alice: { id: number; call: SessionClient };

beforeEach(async () => {
  t = await createTestApp();
  alice = await createUser(t, 'alice');
  const home = path.join(t.ctx.config.downloadsDir, 'users', 'alice');
  fs.mkdirSync(path.join(home, 'Série'), { recursive: true });
  fs.writeFileSync(path.join(home, 'Série', 'E01.mkv'), 'x');
  fs.writeFileSync(path.join(home, 'Film.mp4'), 'x');
});

afterEach(() => t.close());

const save = (file: string, position: number, duration = 1000, call = alice.call) =>
  call('PUT', '/api/media/progress', { path: file, position, duration });
const unfinished = async (call = alice.call) => json(await call('GET', '/api/media/progress')).entries;

describe('reprise de lecture', () => {
  it('retient la position et la montre dans l’explorateur et parmi les lectures à reprendre', async () => {
    expect(json(await save('Série/E01.mkv', 300)).progress).toMatchObject({ position: 300, watched: false });
    expect(await unfinished()).toMatchObject([{ path: 'Série/E01.mkv', name: 'E01.mkv', position: 300 }]);
    const { entries } = json(await alice.call('GET', `/api/files/list?path=${encodeURIComponent('Série')}`));
    expect(entries[0].progress).toMatchObject({ position: 300, duration: 1000 });
    const root = json(await alice.call('GET', '/api/files/list?path='));
    expect(root.entries.every((entry: { progress: unknown }) => entry.progress === null)).toBe(true);
  });

  it('ignore les premières secondes et marque comme vu près de la fin', async () => {
    expect(json(await save('Film.mp4', 5)).progress).toMatchObject({ position: 0, watched: false });
    expect(json(await save('Film.mp4', 960)).progress).toMatchObject({ position: 0, watched: true });
    // Relancé ensuite : la marque reste, et la lecture se reprend.
    expect(json(await save('Film.mp4', 200)).progress).toMatchObject({ position: 200, watched: true });
  });

  it('se marque à la main comme vu ou non vu', async () => {
    await save('Film.mp4', 300);
    await alice.call('PUT', '/api/media/watched', { path: 'Film.mp4', watched: true });
    expect(await unfinished()).toEqual([]);
    await alice.call('PUT', '/api/media/watched', { path: 'Film.mp4', watched: false });
    expect(t.ctx.playback.get(alice.id, 'users/alice/Film.mp4')).toBeNull();
  });

  it('oublie les fichiers disparus et reste propre à chaque compte', async () => {
    const bob = await createUser(t, 'bob');
    await save('Film.mp4', 300);
    expect(await unfinished(bob.call)).toEqual([]);
    expect((await save('../alice/Film.mp4', 300, 1000, bob.call)).statusCode).toBe(404);
    fs.rmSync(path.join(t.ctx.config.downloadsDir, 'users', 'alice', 'Film.mp4'));
    expect(await unfinished()).toEqual([]);
  });

  it('refuse des positions impossibles', async () => {
    expect((await save('Film.mp4', -1)).statusCode).toBe(400);
    expect((await alice.call('PUT', '/api/media/progress', { path: 'Film.mp4', position: 'x' })).statusCode).toBe(400);
  });
});
