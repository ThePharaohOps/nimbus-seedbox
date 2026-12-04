import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { bootstrap } from '../src/bootstrap.ts';
import { loadConfig } from '../src/config.ts';
import { createContext, type AppContext } from '../src/context.ts';
import { openDatabase } from '../src/db.ts';
import { base32Decode, hotp } from '../src/lib/totp.ts';

const ORIGIN = 'https://seedbox.test';
let tmp: string;
let app: FastifyInstance;
let ctx: AppContext;

const silentLog = { info() {}, warn() {}, error() {}, debug() {} } as never;

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-app-'));
  const config = loadConfig({
    NODE_ENV: 'test',
    PUBLIC_URL: ORIGIN,
    APP_SECRET: 'test-secret-'.padEnd(48, 'x'),
    QBT_PASSWORD: 'unused',
    QBT_URL: 'http://127.0.0.1:9',
    DATA_DIR: path.join(tmp, 'data'),
    DOWNLOADS_DIR: path.join(tmp, 'downloads'),
    INITIAL_ADMIN_USERNAME: 'admin',
    INITIAL_ADMIN_PASSWORD: 'Initial-Root-Passw0rd',
  });
  ctx = createContext(config, openDatabase(':memory:'));
  app = await buildApp(ctx);
  await bootstrap(ctx, silentLog);
});

afterAll(async () => {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** Petit client qui conserve le cookie de session et envoie les en-têtes attendus. */
function client() {
  let cookie = '';
  const call = async (
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) => {
    const res = await app.inject({
      method,
      url,
      payload: body as never,
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(method === 'GET' ? {} : { origin: ORIGIN, 'x-nimbus-request': '1', 'sec-fetch-site': 'same-origin' }),
        ...headers,
      },
    });
    const setCookie = res.cookies.find((c) => c.name === ctx.config.cookieName);
    if (setCookie) cookie = setCookie.value ? `${setCookie.name}=${setCookie.value}` : '';
    return res;
  };
  return {
    call,
    get cookie() {
      return cookie;
    },
  };
}

const json = (res: LightMyRequestResponse) => res.json() as Record<string, any>;

async function loginAs(username: string, password: string) {
  const c = client();
  const res = await c.call('POST', '/api/auth/login', { username, password });
  return { c, res };
}

describe('authentification', () => {
  it('refuse les identifiants invalides sans révéler si le compte existe', async () => {
    const a = await loginAs('admin', 'mauvais-mot-de-passe');
    const b = await loginAs('inconnu', 'mauvais-mot-de-passe');
    expect(a.res.statusCode).toBe(401);
    expect(b.res.statusCode).toBe(401);
    expect(json(a.res).message).toBe(json(b.res).message);
  });

  it('pose un cookie de session durci', async () => {
    const { res } = await loginAs('admin', 'Initial-Root-Passw0rd');
    expect(res.statusCode).toBe(200);
    const cookie = res.cookies.find((c) => c.name === '__Host-nimbus_session')!;
    expect(cookie).toBeDefined();
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.secure).toBe(true);
    expect(cookie.sameSite).toBe('Strict');
    expect(cookie.path).toBe('/');
    expect(json(res).user).toMatchObject({ username: 'admin', role: 'admin', mustChangePassword: true });
    expect(JSON.stringify(json(res))).not.toMatch(/argon2|password_hash/);
  });

  it('impose le changement du mot de passe initial', async () => {
    const { c } = await loginAs('admin', 'Initial-Root-Passw0rd');
    expect((await c.call('GET', '/api/torrents')).statusCode).toBe(403);
    expect(json(await c.call('GET', '/api/users')).error).toBe('PASSWORD_CHANGE_REQUIRED');
    expect((await c.call('GET', '/api/auth/me')).statusCode).toBe(200);
    const weak = await c.call('POST', '/api/auth/password', {
      currentPassword: 'Initial-Root-Passw0rd',
      newPassword: 'court',
    });
    expect(weak.statusCode).toBe(400);
    const ok = await c.call('POST', '/api/auth/password', {
      currentPassword: 'Initial-Root-Passw0rd',
      newPassword: 'Nouveau-Chef-Passw0rd',
    });
    expect(ok.statusCode).toBe(200);
    expect((await c.call('GET', '/api/torrents')).statusCode).toBe(200);
  });

  it('sert le manifeste de l’application installable (gestionnaire de liens magnet)', async () => {
    const res = await app.inject({ method: 'GET', url: '/manifest.webmanifest' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/manifest+json');
    const manifest = res.json();
    expect(manifest.name).toBe(ctx.config.appName);
    expect(manifest.protocol_handlers).toEqual([{ protocol: 'magnet', url: '/torrents?magnet=%s' }]);
    expect(manifest.icons.some((icon: { purpose: string }) => icon.purpose === 'maskable')).toBe(true);
  });

  it('renvoie les messages d’erreur dans la langue de l’interface', async () => {
    const anonymous = client();
    expect(json(await anonymous.call('GET', '/api/torrents')).message).toBe('Authentification requise');
    const english = await anonymous.call('GET', '/api/torrents', undefined, { 'x-nimbus-lang': 'en' });
    expect(english.statusCode).toBe(401);
    expect(json(english).message).toBe('Authentication required');
  });

  it('déconnecte les autres sessions au changement de mot de passe', async () => {
    const first = await loginAs('admin', 'Nouveau-Chef-Passw0rd');
    const second = await loginAs('admin', 'Nouveau-Chef-Passw0rd');
    expect((await first.c.call('GET', '/api/auth/me')).statusCode).toBe(200);
    await second.c.call('POST', '/api/auth/password', {
      currentPassword: 'Nouveau-Chef-Passw0rd',
      newPassword: 'Encore-Chef-Passw0rd',
    });
    expect((await first.c.call('GET', '/api/auth/me')).statusCode).toBe(401);
    expect((await second.c.call('GET', '/api/auth/me')).statusCode).toBe(200);
  });

  it('invalide la session à la déconnexion', async () => {
    const { c } = await loginAs('admin', 'Encore-Chef-Passw0rd');
    const stolen = c.cookie;
    await c.call('POST', '/api/auth/logout');
    const replay = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: stolen } });
    expect(replay.statusCode).toBe(401);
  });
});

describe('protections transverses', () => {
  it('rejette les requêtes inter-sites (CSRF)', async () => {
    const { c } = await loginAs('admin', 'Encore-Chef-Passw0rd');
    const evilOrigin = await c.call('POST', '/api/auth/logout', {}, { origin: 'https://evil.example' });
    expect(evilOrigin.statusCode).toBe(403);
    const crossSite = await c.call('POST', '/api/auth/logout', {}, { 'sec-fetch-site': 'cross-site' });
    expect(crossSite.statusCode).toBe(403);
    const noHeader = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie: c.cookie, origin: ORIGIN },
    });
    expect(noHeader.statusCode).toBe(403);
    expect(json(noHeader).error).toBe('CSRF_REJECTED');
  });

  it('envoie les en-têtes de sécurité', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/meta' });
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['strict-transport-security']).toContain('max-age=63072000');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['permissions-policy']).toContain('camera=()');
  });

  it('exige une authentification sur l’API', async () => {
    for (const url of ['/api/torrents', '/api/files/list', '/api/stats', '/api/users', '/api/shares']) {
      expect((await app.inject({ method: 'GET', url })).statusCode).toBe(401);
    }
  });
});

describe('gestion des utilisateurs et cloisonnement', () => {
  let admin: ReturnType<typeof client>;
  let alice: ReturnType<typeof client>;

  beforeAll(async () => {
    admin = (await loginAs('admin', 'Encore-Chef-Passw0rd')).c;
    const created = await admin.call('POST', '/api/users', { username: 'Alice', password: 'Temp-Wonder-Passw0rd' });
    expect(created.statusCode).toBe(200);
    expect(json(created).user.username).toBe('alice');
    alice = (await loginAs('alice', 'Temp-Wonder-Passw0rd')).c;
    await alice.call('POST', '/api/auth/password', {
      currentPassword: 'Temp-Wonder-Passw0rd',
      newPassword: 'Definitif-Wonder-Passw0rd',
    });
    const dir = ctx.files.userDir('alice');
    fs.mkdirSync(path.join(dir, 'Série'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'Série', 'episode.mp4'), Buffer.alloc(10_000, 1));
    fs.writeFileSync(path.join(dir, 'page.html'), '<script>alert(1)</script>');
    fs.writeFileSync(path.join(ctx.files.root, 'admin-only.txt'), 'confidentiel');
  });

  it('un utilisateur ne peut pas administrer', async () => {
    expect((await alice.call('GET', '/api/users')).statusCode).toBe(403);
    expect(
      (await alice.call('POST', '/api/users', { username: 'mallory', password: 'Mallory-Passw0rd-1' })).statusCode,
    ).toBe(403);
    expect((await alice.call('GET', '/api/admin/audit')).statusCode).toBe(403);
  });

  it('un utilisateur ne voit que son espace', async () => {
    const list = json(await alice.call('GET', '/api/files/list'));
    expect(list.entries.map((e: { name: string }) => e.name)).toEqual(['Série', 'page.html']);
    expect((await alice.call('GET', '/api/files/download?path=../../admin-only.txt')).statusCode).toBe(404);
    expect((await alice.call('GET', '/api/files/download?path=%2e%2e/%2e%2e/admin-only.txt')).statusCode).toBe(404);
    const adminList = json(await admin.call('GET', '/api/files/list'));
    expect(adminList.entries.map((e: { name: string }) => e.name)).toContain('admin-only.txt');
  });

  it('sert les vidéos par plages et jamais le HTML en ligne', async () => {
    const video = await alice.call(
      'GET',
      `/api/files/stream?path=${encodeURIComponent('Série/episode.mp4')}`,
      undefined,
      { range: 'bytes=0-99' },
    );
    expect(video.statusCode).toBe(206);
    expect(video.headers['content-type']).toBe('video/mp4');
    expect(video.headers['content-range']).toBe('bytes 0-99/10000');
    expect(video.rawPayload.length).toBe(100);
    const html = await alice.call('GET', '/api/files/stream?path=page.html');
    expect(html.headers['content-type']).toBe('application/octet-stream');
    expect(html.headers['content-disposition']).toMatch(/^attachment/);
    expect(html.headers['content-security-policy']).toContain('sandbox');
  });

  it('répond aux requêtes HEAD avec la vraie taille, sans corps', async () => {
    const res = await alice.call(
      'HEAD' as 'GET',
      `/api/files/download?path=${encodeURIComponent('Série/episode.mp4')}`,
    );
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-length']).toBe('10000');
    expect(res.rawPayload.length).toBe(0);
    const dir = await alice.call('HEAD' as 'GET', '/api/files/download?path=S%C3%A9rie');
    expect(dir.headers['content-type']).toBe('application/zip');
    expect(dir.rawPayload.length).toBe(0);
  });

  it('télécharge un dossier en ZIP', async () => {
    const res = await alice.call('GET', '/api/files/download?path=S%C3%A9rie');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/zip');
    expect(res.rawPayload.subarray(0, 4).toString('hex')).toBe('504b0304');
  });

  it('crée un lien de partage public, compte les téléchargements et le révoque', async () => {
    const created = await alice.call('POST', '/api/shares', {
      path: 'Série/episode.mp4',
      expiresIn: 3600,
      maxDownloads: 1,
    });
    expect(created.statusCode).toBe(200);
    const share = json(created).share;
    expect(share.url).toMatch(new RegExp(`^${ORIGIN}/s/[A-Za-z0-9_-]{43}$`));
    const token = share.url.split('/s/')[1];

    const meta = await app.inject({ method: 'GET', url: `/api/public/shares/${token}` });
    expect(json(meta)).toMatchObject({ name: 'episode.mp4', size: 10_000, downloadsLeft: 1 });
    const download = await app.inject({ method: 'GET', url: `/api/public/shares/${token}/download` });
    expect(download.statusCode).toBe(200);
    expect(download.rawPayload.length).toBe(10_000);
    const again = await app.inject({ method: 'GET', url: `/api/public/shares/${token}/download` });
    expect(again.statusCode).toBe(404);

    const second = json(await alice.call('POST', '/api/shares', { path: 'Série', expiresIn: null })).share;
    expect((await alice.call('DELETE', `/api/shares/${second.id}`)).statusCode).toBe(200);
    const revoked = await app.inject({ method: 'GET', url: `/api/public/shares/${second.url.split('/s/')[1]}` });
    expect(revoked.statusCode).toBe(404);
  });

  it('refuse de partager hors de son espace', async () => {
    const res = await alice.call('POST', '/api/shares', { path: '../../admin-only.txt' });
    expect([403, 404]).toContain(res.statusCode);
  });

  it('refuse les trackers visant le réseau interne, avant même de contacter qBittorrent', async () => {
    const hash = 'a'.repeat(40);
    const local = await alice.call('POST', `/api/torrents/${hash}/trackers`, {
      urls: ['http://127.0.0.1:8080/announce'],
    });
    expect(local.statusCode).toBe(400);
    expect(json(local).error).toBe('INVALID_TRACKER');
    const edit = await alice.call('PATCH', `/api/torrents/${hash}/trackers`, {
      url: 'udp://tracker.example.org:6969/announce',
      newUrl: 'http://qbittorrent:8080/api/v2/app/shutdown',
    });
    expect(edit.statusCode).toBe(400);
    const pseudo = await alice.call('PATCH', `/api/torrents/${hash}/trackers`, {
      url: '** [DHT] **',
      newUrl: 'udp://tracker.example.org:6969/announce',
    });
    expect(pseudo.statusCode).toBe(400);
    const short = await alice.call('POST', '/api/torrents/trackers/replace', { find: 'ab', replace: 'cd' });
    expect(short.statusCode).toBe(400);
  });

  it('protège le dernier administrateur', async () => {
    const me = json(await admin.call('GET', '/api/auth/me')).user;
    const res = await admin.call('PATCH', `/api/users/${me.id}`, { role: 'user' });
    expect(res.statusCode).toBe(400);
  });

  it('déconnecte un compte désactivé', async () => {
    const aliceId = json(await alice.call('GET', '/api/auth/me')).user.id;
    expect((await admin.call('PATCH', `/api/users/${aliceId}`, { disabled: true })).statusCode).toBe(200);
    expect((await alice.call('GET', '/api/auth/me')).statusCode).toBe(401);
    const relog = await loginAs('alice', 'Definitif-Wonder-Passw0rd');
    expect(relog.res.statusCode).toBe(403);
    await admin.call('PATCH', `/api/users/${aliceId}`, { disabled: false });
  });
});

describe('double authentification', () => {
  it('active la 2FA puis l’exige à la connexion, sans rejeu possible', async () => {
    const { c } = await loginAs('admin', 'Encore-Chef-Passw0rd');
    const setup = json(await c.call('POST', '/api/auth/2fa/setup'));
    expect(setup.qrSvg).toMatch(/^<svg/);
    const secret = base32Decode(setup.secret);
    const step = Math.floor(Date.now() / 30_000);

    expect((await c.call('POST', '/api/auth/2fa/enable', { code: '000000' })).statusCode).toBe(400);
    const enabled = await c.call('POST', '/api/auth/2fa/enable', { code: hotp(secret, step) });
    expect(enabled.statusCode).toBe(200);
    const recoveryCodes: string[] = json(enabled).recoveryCodes;
    expect(recoveryCodes).toHaveLength(10);

    const login = await loginAs('admin', 'Encore-Chef-Passw0rd');
    expect(json(login.res)).toMatchObject({ twoFactorRequired: true });
    expect(login.res.cookies.find((ck) => ck.name === ctx.config.cookieName)).toBeUndefined();
    const challenge = json(login.res).challenge;

    // Le code utilisé pour l'activation ne peut pas être rejoué.
    const replay = await login.c.call('POST', '/api/auth/login/2fa', { challenge, code: hotp(secret, step) });
    expect(replay.statusCode).toBe(401);
    const ok = await login.c.call('POST', '/api/auth/login/2fa', { challenge, code: hotp(secret, step + 1) });
    expect(ok.statusCode).toBe(200);
    expect((await login.c.call('GET', '/api/auth/me')).statusCode).toBe(200);

    // Code de secours : utilisable une seule fois.
    const viaRecovery = await loginAs('admin', 'Encore-Chef-Passw0rd');
    const ch2 = json(viaRecovery.res).challenge;
    expect(
      (await viaRecovery.c.call('POST', '/api/auth/login/2fa', { challenge: ch2, code: recoveryCodes[0] })).statusCode,
    ).toBe(200);
    const reuse = await loginAs('admin', 'Encore-Chef-Passw0rd');
    const ch3 = json(reuse.res).challenge;
    expect(
      (await reuse.c.call('POST', '/api/auth/login/2fa', { challenge: ch3, code: recoveryCodes[0] })).statusCode,
    ).toBe(401);
  });

  it('chiffre le secret TOTP en base', () => {
    const row = ctx.users.findByUsername('admin')!;
    expect(row.totp_secret).toMatch(/^v1\./);
  });

  it('bloque le bourrinage de mots de passe', async () => {
    let last: LightMyRequestResponse | undefined;
    for (let i = 0; i < 12; i++) {
      last = (await loginAs('alice', `mauvais-${i}-mot-de-passe`)).res;
    }
    expect(last!.statusCode).toBe(429);
    const audit = ctx.audit.list({ limit: 5, action: 'auth.login_failed' });
    expect(audit.length).toBeGreaterThan(0);
  });
});
