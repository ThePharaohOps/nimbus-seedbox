import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeQbt } from './helpers/fake-qbt.ts';
import { createTestApp, createUser, type SessionClient, type TestApp } from './helpers/app.ts';

const MAGNET = `magnet:?xt=urn:btih:${'c'.repeat(40)}&dn=Serie`;
const A1 = 'a'.repeat(40);
const A2 = 'a'.repeat(39) + 'b';
const B1 = 'b'.repeat(40);

let t: TestApp;
let qbt: FakeQbt;
let alice: { id: number; call: SessionClient };
let aliceToken: string;

beforeAll(async () => {
  t = await createTestApp();
  qbt = new FakeQbt().install(t.ctx);
  alice = await createUser(t, 'alice');
  await createUser(t, 'bob');
  aliceToken = t.ctx.tokens.create(alice.id, { name: 'Sonarr', scopes: ['torrents'], expiresAt: null }).token;
});

afterAll(() => t.close());

beforeEach(async () => {
  qbt.torrents.clear();
  qbt.categories.clear();
  qbt.calls.length = 0;
  qbt.add(A1, { name: 'Film', category: 'seedbox-alice', progress: 1, state: 'stalledUP' });
  qbt.add(A2, { name: 'Série S01E01', category: 'seedbox-alice/tv', state: 'downloading', dlspeed: 500 });
  qbt.add(B1, { name: 'Secret de Bob', category: 'seedbox-bob' });
  qbt.categories.set('seedbox-alice', { name: 'seedbox-alice', savePath: '/downloads/alice' });
  qbt.categories.set('seedbox-alice/tv', { name: 'seedbox-alice/tv', savePath: '/downloads/alice/tv' });
  await t.ctx.sync.refresh();
});

/** Corps multipart (fichiers .torrent), comme l'envoient Sonarr et Radarr. */
class Multipart {
  readonly boundary = '----nimbus-test';
  readonly payload: string;

  constructor(fields: Record<string, string>, files: { name: string; content: string }[]) {
    const part = (disposition: string, value: string) =>
      `--${this.boundary}\r\nContent-Disposition: form-data; ${disposition}\r\n\r\n${value}\r\n`;
    this.payload =
      Object.entries(fields)
        .map(([name, value]) => part(`name="${name}"`, value))
        .join('') +
      files.map((file) => part(`name="torrents"; filename="${file.name}"`, file.content)).join('') +
      `--${this.boundary}--\r\n`;
  }
}

/** Client façon Sonarr : formulaires, cookie SID, aucun en-tête Origin. */
function appClient(remoteAddress = '127.0.0.1') {
  let sid = '';
  return async (
    method: 'GET' | 'POST',
    route: string,
    body?: Record<string, string> | Multipart,
    headers: Record<string, string> = {},
  ) => {
    const type =
      body instanceof Multipart
        ? `multipart/form-data; boundary=${body.boundary}`
        : body && 'application/x-www-form-urlencoded';
    const res = await t.app.inject({
      method,
      url: `/qbittorrent/api/v2${route}`,
      remoteAddress,
      headers: { ...(sid ? { cookie: `SID=${sid}` } : {}), ...(type ? { 'content-type': type } : {}), ...headers },
      payload: body instanceof Multipart ? body.payload : body && new URLSearchParams(body).toString(),
    });
    const set = res.cookies.find((c) => c.name === 'SID');
    if (set) sid = set.value;
    return res;
  };
}

let shared: ReturnType<typeof appClient> | null = null;

/** Session d'application d'alice, ouverte une fois (comme Sonarr, qui garde son cookie). */
async function connected() {
  if (!shared) {
    shared = appClient();
    const res = await shared('POST', '/auth/login', { username: 'alice', password: aliceToken });
    expect(res.body).toBe('Ok.');
  }
  return shared;
}

describe('connexion des applications', () => {
  it('accepte le nom d’utilisateur et un jeton, avec un cookie de session durci', async () => {
    const call = appClient();
    const res = await call('POST', '/auth/login', { username: 'Alice', password: aliceToken });
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('Ok.');
    const cookie = res.cookies.find((c) => c.name === 'SID')!;
    expect(cookie).toMatchObject({ path: '/qbittorrent', httpOnly: true, secure: true, sameSite: 'Strict' });
    expect((await call('GET', '/app/version')).body).toBe('v5.1.2');
    expect((await call('GET', '/app/webapiVersion')).body).toBe('2.11.4');
  });

  it('répond « Fails. » comme qBittorrent, sans accepter le mot de passe du compte', async () => {
    const call = appClient();
    for (const [username, password] of [
      ['alice', 'Tests-Nimbus-Passw0rd'],
      ['bob', aliceToken],
      ['alice', `${aliceToken.slice(0, -1)}x`],
    ]) {
      const res = await call('POST', '/auth/login', { username: username!, password: password! });
      expect(res.statusCode).toBe(200);
      expect(res.body).toBe('Fails.');
    }
    expect(t.ctx.audit.list({ limit: 1, action: 'auth.login_failed' })[0]).toMatchObject({
      username: 'alice',
      details: { reason: 'token' },
    });
  });

  it('refuse un jeton sans la portée « torrents »', async () => {
    const chef = await createUser(t, 'chef', { role: 'admin' });
    const metrics = t.ctx.tokens.create(chef.id, { name: 'Prometheus', scopes: ['metrics'], expiresAt: null }).token;
    expect((await appClient()('POST', '/auth/login', { username: 'chef', password: metrics })).body).toBe('Fails.');
  });

  it('exige une session, et la coupe dès que le jeton est révoqué', async () => {
    expect((await appClient()('GET', '/torrents/info')).statusCode).toBe(403);
    const { token, row } = t.ctx.tokens.create(alice.id, { name: 'Radarr', scopes: ['torrents'], expiresAt: null });
    const call = appClient();
    await call('POST', '/auth/login', { username: 'alice', password: token });
    expect((await call('GET', '/torrents/info')).statusCode).toBe(200);
    t.ctx.tokens.revoke(alice.id, row.id);
    const res = await call('GET', '/torrents/info');
    expect(res.statusCode).toBe(403);
    expect(res.body).toBe('Forbidden');
  });

  it('ferme la session à la déconnexion', async () => {
    const call = appClient();
    await call('POST', '/auth/login', { username: 'alice', password: aliceToken });
    expect((await call('GET', '/torrents/info')).statusCode).toBe(200);
    await call('POST', '/auth/logout');
    expect((await call('GET', '/torrents/info')).statusCode).toBe(403);
  });

  it('rejette les requêtes inter-sites', async () => {
    const call = await connected();
    const res = await call('POST', '/torrents/delete', { hashes: 'all' }, { origin: 'https://evil.example' });
    expect(res.statusCode).toBe(403);
    expect(qbt.callsTo('deleteTorrents')).toEqual([]);
  });
});

describe('cloisonnement des torrents', () => {
  it('ne liste que les torrents du compte, avec les catégories de l’application', async () => {
    const call = await connected();
    const list = (await call('GET', '/torrents/info')).json() as { hash: string; category: string }[];
    expect(list.map((t) => [t.hash, t.category])).toEqual([
      [A1, ''],
      [A2, 'tv'],
    ]);
    const tv = (await call('GET', '/torrents/info?category=tv')).json() as { hash: string }[];
    expect(tv.map((t) => t.hash)).toEqual([A2]);
    const done = (await call('GET', '/torrents/info?filter=completed')).json() as { hash: string }[];
    expect(done.map((t) => t.hash)).toEqual([A1]);
    const sorted = (await call('GET', '/torrents/info?sort=name&reverse=true&limit=1')).json() as { name: string }[];
    expect(sorted.map((t) => t.name)).toEqual(['Série S01E01']);
    expect((await call('GET', `/torrents/info?hashes=${B1}`)).json()).toEqual([]);
  });

  it('additionne uniquement les débits du compte', async () => {
    const call = await connected();
    expect((await call('GET', '/transfer/info')).json()).toMatchObject({ dl_info_speed: 500, dht_nodes: 42 });
  });

  it('ignore les torrents des autres comptes dans les actions', async () => {
    const call = await connected();
    expect((await call('POST', '/torrents/stop', { hashes: `${A1}|${B1}` })).body).toBe('Ok.');
    expect(qbt.callsTo('control')).toEqual([['stop', [A1]]]);
    expect((await call('POST', '/torrents/delete', { hashes: B1, deleteFiles: 'true' })).body).toBe('Ok.');
    expect(qbt.callsTo('deleteTorrents')).toEqual([]);
    expect((await call('GET', `/torrents/properties?hash=${B1}`)).statusCode).toBe(404);
  });

  it('supprime ses torrents et le note au journal', async () => {
    const call = await connected();
    await call('POST', '/torrents/delete', { hashes: 'all', deleteFiles: 'false' });
    expect(qbt.callsTo('deleteTorrents')).toEqual([[[A1, A2], false]]);
    expect(qbt.torrents.has(B1)).toBe(true);
    expect(t.ctx.audit.list({ limit: 1, action: 'torrent.deleted' })[0]).toMatchObject({
      username: 'alice',
      details: { count: 2, source: 'api' },
    });
  });
});

describe('catégories', () => {
  it('crée les catégories de l’application dans un sous-dossier du compte', async () => {
    const call = await connected();
    expect((await call('POST', '/torrents/createCategory', { category: 'movies', savePath: '/etc' })).body).toBe('Ok.');
    const [name, savePath] = qbt.callsTo('ensureCategory')[0] as [string, string];
    expect(name).toBe('seedbox-alice/movies');
    expect(savePath).toBe(t.ctx.files.toQbtPath(path.join(t.ctx.files.userDir('alice'), 'movies')));
    expect(Object.keys((await call('GET', '/torrents/categories')).json() as object).sort()).toEqual(['movies', 'tv']);
  });

  it('refuse les noms de catégorie dangereux', async () => {
    const call = await connected();
    for (const category of ['../bob', 'a/b', '', '.cache']) {
      expect((await call('POST', '/torrents/createCategory', { category })).statusCode).toBe(400);
    }
    expect(qbt.callsTo('ensureCategory')).toEqual([]);
  });

  it('ne range un torrent que dans une catégorie existante du compte', async () => {
    const call = await connected();
    expect((await call('POST', '/torrents/setCategory', { hashes: A1, category: 'tv' })).body).toBe('Ok.');
    expect(qbt.callsTo('setCategory')).toEqual([[[A1], 'seedbox-alice/tv']]);
    expect((await call('POST', '/torrents/setCategory', { hashes: A1, category: 'inconnue' })).statusCode).toBe(409);
  });

  it('rend les torrents au compte avant de supprimer une catégorie', async () => {
    const call = await connected();
    expect((await call('POST', '/torrents/removeCategories', { categories: 'tv\nseedbox-bob' })).body).toBe('Ok.');
    expect(qbt.calls.map(([method]) => method)).toEqual(['setCategory', 'removeCategories']);
    expect(qbt.callsTo('setCategory')).toEqual([[[A2], 'seedbox-alice']]);
    expect(qbt.callsTo('removeCategories')).toEqual([[['seedbox-alice/tv']]]);
  });
});

describe('ajout de torrents', () => {
  it('ajoute un lien magnet dans la catégorie demandée', async () => {
    const call = await connected();
    const res = await call('POST', '/torrents/add', { urls: MAGNET, category: 'tv', paused: 'true' });
    expect(res.body).toBe('Ok.');
    expect(qbt.callsTo('addTorrents')[0]![0]).toMatchObject({
      urls: [MAGNET],
      category: 'seedbox-alice/tv',
      stopped: true,
    });
    expect(t.ctx.audit.list({ limit: 1, action: 'torrent.added' })[0]).toMatchObject({ details: { source: 'api' } });
  });

  it('accepte les fichiers .torrent envoyés en multipart', async () => {
    const call = await connected();
    const body = new Multipart({ category: 'movies' }, [{ name: 'film.torrent', content: 'd4:infod4:name4:filmee' }]);
    expect((await call('POST', '/torrents/add', body)).body).toBe('Ok.');
    const [options] = qbt.callsTo('addTorrents')[0] as [{ category: string; files: { name: string }[] }];
    expect(options.category).toBe('seedbox-alice/movies');
    expect(options.files.map((f) => f.name)).toEqual(['film.torrent']);
  });

  it('répond 415 pour un fichier .torrent invalide, comme qBittorrent', async () => {
    const call = await connected();
    const res = await call(
      'POST',
      '/torrents/add',
      new Multipart({}, [{ name: 'x.torrent', content: 'pas un torrent' }]),
    );
    expect(res.statusCode).toBe(415);
    expect(qbt.callsTo('addTorrents')).toEqual([]);
  });

  it('refuse les liens vers le réseau interne', async () => {
    const call = await connected();
    const res = await call('POST', '/torrents/add', { urls: 'http://127.0.0.1:8080/x.torrent' });
    expect(res.body).toBe('Fails.');
    expect(qbt.callsTo('addTorrents')).toEqual([]);
  });

  it('applique le quota du compte', async () => {
    const carol = await createUser(t, 'carol', { quotaBytes: 1 });
    qbt.add('d'.repeat(40), { category: 'seedbox-carol', size: 10 });
    await t.ctx.sync.refresh();
    const token = t.ctx.tokens.create(carol.id, { name: 'Sonarr', scopes: ['torrents'], expiresAt: null }).token;
    const call = appClient();
    await call('POST', '/auth/login', { username: 'carol', password: token });
    expect((await call('POST', '/torrents/add', { urls: MAGNET })).body).toBe('Fails.');
    expect(qbt.callsTo('addTorrents')).toEqual([]);
  });
});

describe('protection contre le bourrinage', () => {
  it('bannit l’adresse après trop d’échecs, avec la réponse de qBittorrent', async () => {
    const call = appClient('203.0.113.50');
    for (let i = 0; i < 10; i++) await call('POST', '/auth/login', { username: 'alice', password: 'nimbus_faux' });
    const res = await call('POST', '/auth/login', { username: 'alice', password: aliceToken });
    expect(res.statusCode).toBe(403);
    expect(res.body).toMatch(/banned/);
  });
});
