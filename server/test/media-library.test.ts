import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MediaLibraryService } from '../src/services/media-library.ts';
import { createTestApp, createUser, json, silentLog, type SessionClient, type TestApp } from './helpers/app.ts';

let t: TestApp;
let admin: SessionClient;
let server: http.Server;
let url: string;
let status: number;
let received: { method?: string; path?: string; headers: http.IncomingHttpHeaders }[];

beforeEach(async () => {
  status = 200;
  received = [];
  server = http.createServer((req, res) => {
    received.push({ method: req.method, path: req.url, headers: req.headers });
    res.writeHead(status, { 'content-type': 'application/json', location: '/ailleurs' });
    res.end(JSON.stringify({ ServerName: 'Salon', Version: '10.10' }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  t = await createTestApp();
  admin = (await createUser(t, 'chef', { role: 'admin' })).call;
});

afterEach(async () => {
  server.closeAllConnections();
  server.close();
  await t.close();
});

const PATH = '/api/admin/media-library';
const save = (body: object) => admin('PUT', PATH, body);
const test = (body: object) => admin('POST', `${PATH}/test`, body);

describe('Jellyfin et Plex', () => {
  it('teste la connexion à Jellyfin, puis actualise la bibliothèque', async () => {
    const library = { kind: 'jellyfin', url: `${url}/`, token: 'cle' };
    expect(json(await test(library)).server).toBe('Salon 10.10');
    const saved = await save(library);
    expect(json(saved).library).toEqual({ kind: 'jellyfin', url, hasToken: true, last: null });
    expect(saved.body).not.toContain('"cle"');

    await t.ctx.mediaLibrary.refresh();
    expect(received.at(-1)).toMatchObject({ method: 'POST', path: '/Library/Refresh' });
    expect(received.at(-1)!.headers.authorization).toBe('MediaBrowser Token="cle"');
    expect(json(await admin('GET', PATH)).library.last.error).toBeNull();
  });

  it('actualise Plex', async () => {
    await save({ kind: 'plex', url, token: 'cle' });
    await t.ctx.mediaLibrary.refresh();
    expect(received.at(-1)).toMatchObject({ method: 'GET', path: '/library/sections/all/refresh' });
    expect(received.at(-1)!.headers['x-plex-token']).toBe('cle');
  });

  it('garde la clé enregistrée, sauf vers une autre adresse', async () => {
    await save({ kind: 'jellyfin', url, token: 'cle' });
    expect((await test({ kind: 'jellyfin', url })).statusCode).toBe(200);
    expect((await test({ kind: 'jellyfin', url: 'http://127.0.0.1:1' })).statusCode).toBe(400);
    expect((await test({ kind: 'jellyfin', url: 'file:///etc/passwd', token: 'x' })).statusCode).toBe(400);
  });

  it('explique un échec et ne suit pas les redirections', async () => {
    status = 401;
    const refused = await test({ kind: 'jellyfin', url, token: 'x' });
    expect(refused.statusCode).toBe(502);
    expect(json(refused).message ?? json(refused).error).toContain('clé d’API refusée');
    status = 302;
    expect((await test({ kind: 'jellyfin', url, token: 'x' })).statusCode).toBe(502);
    expect(received.map((request) => request.path)).not.toContain('/ailleurs');
  });

  it('regroupe les demandes rapprochées, et ne fait rien sans serveur configuré', async () => {
    const library = new MediaLibraryService(t.ctx.db, t.ctx.box, { delayMs: 20 });
    library.schedule(silentLog);
    library.save({ kind: 'plex', url, token: 'cle' });
    for (let i = 0; i < 5; i++) library.schedule(silentLog);
    await vi.waitFor(() => expect(library.status().last).not.toBeNull());
    expect(received).toHaveLength(1);
  });

  it('se désactive, et reste réservé aux administrateurs', async () => {
    await save({ kind: 'plex', url, token: 'cle' });
    expect(json(await save({ kind: null })).library).toMatchObject({ kind: null, hasToken: false });
    const alice = await createUser(t, 'alice');
    expect((await alice.call('GET', PATH)).statusCode).toBe(403);
  });
});
