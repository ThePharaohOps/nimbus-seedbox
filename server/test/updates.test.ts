import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.ts';
import { bootstrap } from '../src/bootstrap.ts';
import { loadConfig } from '../src/config.ts';
import { createContext, type AppContext } from '../src/context.ts';
import { openDatabase } from '../src/db.ts';
import { compareVersions, parseVersion } from '../src/lib/semver.ts';
import { parseRelease, parseStatus, UpdateService, type UpdateRun } from '../src/services/updates.ts';

const ORIGIN = 'https://seedbox.test';
const silent = { info() {}, warn() {}, error() {}, debug() {} } as never;

const githubRelease = (tag: string, extra: Record<string, unknown> = {}) => ({
  tag_name: tag,
  html_url: `https://github.com/ThePharaohOps/nimbus-seedbox/releases/tag/${tag}`,
  body: '### Added\n\n- **Passkeys**',
  published_at: '2026-12-05T20:00:00Z',
  draft: false,
  prerelease: false,
  ...extra,
});

/** Faux `fetch` : renvoie successivement les réponses données. */
function fakeFetch(...responses: Array<{ status: number; body?: unknown } | Error>) {
  const calls: string[] = [];
  const fn = (async (url: string) => {
    calls.push(String(url));
    const next = responses.length > 1 ? responses.shift()! : responses[0]!;
    if (next instanceof Error) throw next;
    return new Response(JSON.stringify(next.body ?? {}), { status: next.status });
  }) as unknown as typeof fetch;
  return Object.assign(fn, { calls });
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-updates-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
let n = 0;
function service(fetchImpl: typeof fetch, current = '1.2.0') {
  const dataDir = path.join(tmp, `s${++n}`);
  fs.mkdirSync(dataDir);
  const db = openDatabase(':memory:');
  return new UpdateService(db, {
    dataDir,
    currentVersion: current,
    repo: 'ThePharaohOps/nimbus-seedbox',
    fetch: fetchImpl,
  });
}
const touch = (dir: string, name: string, content = '', ageMs = 0) => {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, content);
  if (ageMs) fs.utimesSync(file, new Date(Date.now() - ageMs), new Date(Date.now() - ageMs));
};

describe('versions et réponses', () => {
  it('compare les versions sémantiques', () => {
    expect(parseVersion('v1.10.0')).toEqual([1, 10, 0]);
    expect(parseVersion('1.2')).toBeNull();
    expect(parseVersion('1.2.3-beta')).toBeNull();
    expect(compareVersions(parseVersion('1.10.0')!, parseVersion('1.9.9')!)).toBeGreaterThan(0);
    expect(compareVersions(parseVersion('2.0.0')!, parseVersion('2.0.0')!)).toBe(0);
  });

  it('lit une release GitHub et écarte brouillons, pré-versions et liens étrangers', () => {
    expect(parseRelease(githubRelease('v1.3.0'))).toMatchObject({
      version: '1.3.0',
      publishedAt: Date.parse('2026-12-05T20:00:00Z'),
    });
    expect(parseRelease(githubRelease('v1.3.0', { draft: true }))).toBeNull();
    expect(parseRelease(githubRelease('v1.3.0-rc.1'))).toBeNull();
    expect(parseRelease(githubRelease('v1.3.0', { html_url: 'https://evil.example/x' }))?.url).toBe('');
    expect(parseRelease(githubRelease('v1.3.0', { body: 'x'.repeat(50_000) }))?.notes).toHaveLength(20_000);
  });

  it('lit le fichier d’état de l’assistant et ignore toute valeur inattendue', () => {
    const run = parseStatus(
      'id=20261210T040000Z\nstate=rolled-back\nfrom=1.2.0\nto=1.3.0\nstarted=1796600000\nfinished=1796600100\ncode=health\n',
    );
    expect(run).toEqual({
      id: '20261210T040000Z',
      state: 'rolled-back',
      from: '1.2.0',
      to: '1.3.0',
      startedAt: 1796600000000,
      finishedAt: 1796600100000,
      code: 'health',
    });
    expect(parseStatus('id=20261210T040000Z\nstate=pwned\n')).toBeNull();
    expect(parseStatus('id=x\nstate=success\n')).toBeNull();
    expect(parseStatus('id=20261210T040000Z\nstate=success\nfrom=<script>\ncode=Rm -rf\n')).toMatchObject({
      from: null,
      code: null,
    });
  });
});

describe('UpdateService', () => {
  afterEach(() => vi.useRealTimers());

  it('signale une nouvelle version, et garde la dernière connue si GitHub refuse', async () => {
    const fetchImpl = fakeFetch({ status: 200, body: githubRelease('v1.3.0') }, { status: 403 });
    const updates = service(fetchImpl);
    await updates.check();
    expect(updates.state()).toMatchObject({
      current: '1.2.0',
      available: true,
      error: null,
      latest: { version: '1.3.0' },
    });
    expect(fetchImpl.calls[0]).toBe('https://api.github.com/repos/ThePharaohOps/nimbus-seedbox/releases/latest');
    await updates.check();
    expect(updates.state()).toMatchObject({ available: true, error: 'rate-limited', latest: { version: '1.3.0' } });
  });

  it('à jour, ou aucune release : rien à installer', async () => {
    const upToDate = service(fakeFetch({ status: 200, body: githubRelease('v1.2.0') }));
    await upToDate.check();
    expect(upToDate.available).toBe(false);
    const none = service(fakeFetch({ status: 404 }));
    await none.check();
    expect(none.state()).toMatchObject({ available: false, error: 'no-release', latest: null });
    const offline = service(fakeFetch(new Error('ECONNREFUSED')));
    await offline.check();
    expect(offline.state().error).toBe('unreachable');
  });

  it('vérification à la demande : au plus une par minute', async () => {
    const fetchImpl = fakeFetch({ status: 200, body: githubRelease('v1.3.0') });
    const updates = service(fetchImpl);
    await updates.check(true);
    await updates.check(true);
    expect(fetchImpl.calls).toHaveLength(1);
  });

  it('demande d’installation : assistant présent, version disponible, une seule à la fois', async () => {
    const updates = service(fakeFetch({ status: 200, body: githubRelease('v1.3.0') }));
    await updates.check();
    expect(() => updates.requestInstall()).toThrow(expect.objectContaining({ code: 'UPDATER_MISSING' }));
    touch(updates.dir, 'agent', '', 4 * 86_400_000); // signe de vie trop ancien
    expect(updates.agent().installed).toBe(false);
    touch(updates.dir, 'agent');
    updates.requestInstall();
    expect(fs.existsSync(path.join(updates.dir, 'request'))).toBe(true);
    expect(updates.state().pending).not.toBeNull();
    expect(() => updates.requestInstall()).toThrow(expect.objectContaining({ code: 'UPDATE_PENDING' }));
    fs.rmSync(path.join(updates.dir, 'request'));
    touch(updates.dir, 'status', `id=20261210T040000Z\nstate=running\nstarted=${Math.floor(Date.now() / 1000)}\n`);
    expect(() => updates.requestInstall()).toThrow(expect.objectContaining({ code: 'UPDATE_RUNNING' }));
  });

  it('un passage « en cours » depuis plus de deux heures est considéré comme interrompu', () => {
    const updates = service(fakeFetch({ status: 404 }));
    const started = Math.floor((Date.now() - 3 * 3_600_000) / 1000);
    touch(updates.dir, 'status', `id=20261210T040000Z\nstate=running\nstarted=${started}\n`);
    expect(updates.run()).toMatchObject({ state: 'failed', code: 'interrupted' });
  });

  it('le réglage « automatique » se reflète dans le dossier partagé', () => {
    const updates = service(fakeFetch({ status: 404 }));
    updates.saveSettings({ check: true, auto: true });
    expect(fs.readFileSync(path.join(updates.dir, 'auto'), 'utf8')).toBe('enabled\n');
    updates.saveSettings({ check: false, auto: false });
    expect(fs.existsSync(path.join(updates.dir, 'auto'))).toBe(false);
    expect(updates.settings()).toEqual({ check: false, auto: false });
  });

  it('prévient une seule fois par version, et une seule fois par passage terminé', async () => {
    vi.useFakeTimers();
    const updates = service(fakeFetch({ status: 200, body: githubRelease('v1.3.0') }));
    touch(updates.dir, 'status', 'id=20261210T040000Z\nstate=success\nfrom=1.1.0\nto=1.2.0\nfinished=1796600100\n');
    const available = vi.fn();
    const finished = vi.fn<(run: UpdateRun) => void>();
    updates.start(silent, { available, finished });
    expect(finished).toHaveBeenCalledTimes(1);
    expect(finished.mock.calls[0]![0]).toMatchObject({ state: 'success', to: '1.2.0' });
    await vi.advanceTimersByTimeAsync(61_000);
    expect(available).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(12 * 3_600_000);
    expect(available).toHaveBeenCalledTimes(1);
    expect(finished).toHaveBeenCalledTimes(1);
    updates.stop();
  });
});

describe('API des mises à jour', () => {
  let app: FastifyInstance;
  let ctx: AppContext;
  let cookie = '';

  const call = async (method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown) => {
    const res = await app.inject({
      method,
      url,
      payload: body as never,
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(method === 'GET' ? {} : { origin: ORIGIN, 'x-nimbus-request': '1', 'sec-fetch-site': 'same-origin' }),
      },
    });
    const set = res.cookies.find((c) => c.name === ctx.config.cookieName);
    if (set) cookie = set.value ? `${set.name}=${set.value}` : '';
    return { status: res.statusCode, data: res.json() as Record<string, any> };
  };

  beforeAll(async () => {
    const dir = path.join(tmp, 'api');
    const config = loadConfig({
      NODE_ENV: 'test',
      PUBLIC_URL: ORIGIN,
      APP_SECRET: 'test-secret-'.padEnd(48, 'x'),
      QBT_PASSWORD: 'unused',
      QBT_URL: 'http://127.0.0.1:9',
      DATA_DIR: path.join(dir, 'data'),
      DOWNLOADS_DIR: path.join(dir, 'downloads'),
      INITIAL_ADMIN_USERNAME: 'admin',
      INITIAL_ADMIN_PASSWORD: 'Initial-Root-Passw0rd',
    });
    fs.mkdirSync(config.dataDir, { recursive: true });
    ctx = createContext(config, openDatabase(':memory:'));
    ctx.updates = new UpdateService(ctx.db, {
      dataDir: config.dataDir,
      currentVersion: '1.2.0',
      repo: config.updateRepo,
      fetch: fakeFetch({ status: 200, body: githubRelease('v1.3.0') }),
    });
    app = await buildApp(ctx);
    await bootstrap(ctx, silent);
    await call('POST', '/api/auth/login', { username: 'admin', password: 'Initial-Root-Passw0rd' });
    await call('POST', '/api/auth/password', {
      currentPassword: 'Initial-Root-Passw0rd',
      newPassword: 'Update-Chef-Passw0rd',
    });
    await call('POST', '/api/auth/login', { username: 'admin', password: 'Update-Chef-Passw0rd' });
  });

  afterAll(async () => {
    await app.close();
  });

  it('réservée aux administrateurs', async () => {
    const saved = cookie;
    cookie = '';
    expect((await call('GET', '/api/admin/updates')).status).toBe(401);
    cookie = saved;
  });

  it('vérifie, enregistre les réglages et demande l’installation', async () => {
    let res = await call('POST', '/api/admin/updates/check');
    expect(res.data).toMatchObject({
      current: '1.2.0',
      available: true,
      latest: { version: '1.3.0' },
      repo: 'ThePharaohOps/nimbus-seedbox',
    });

    res = await call('POST', '/api/admin/updates/install');
    expect(res).toMatchObject({ status: 409, data: { error: 'UPDATER_MISSING' } });

    res = await call('PUT', '/api/admin/updates/settings', { check: true, auto: true });
    expect(res.data.settings).toEqual({ check: true, auto: true });

    touch(ctx.updates.dir, 'agent');
    res = await call('POST', '/api/admin/updates/install');
    expect(res.status).toBe(200);
    expect(res.data.pending).not.toBeNull();
    expect((await call('POST', '/api/admin/updates/install')).data.error).toBe('UPDATE_PENDING');

    const actions = ctx.audit.list({ limit: 10 }).map((e) => e.action);
    expect(actions).toContain('update.requested');
    expect(actions).toContain('settings.updates_updated');
  });

  it('renvoie la fin du journal de l’assistant', async () => {
    touch(ctx.updates.dir, 'update.log', 'ligne 1\nligne 2\n');
    expect((await call('GET', '/api/admin/updates/log')).data.log).toBe('ligne 1\nligne 2\n');
  });
});
