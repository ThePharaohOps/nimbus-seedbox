import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Database, openDatabase } from '../src/db.ts';
import { SecretBox } from '../src/lib/crypto.ts';
import { NotificationService } from '../src/services/notifications.ts';
import { PushService, type PushTransport } from '../src/services/push.ts';
import { UserService } from '../src/services/users.ts';
import { createTestApp, createUser, json, type SessionClient, type TestApp } from './helpers/app.ts';
import { decryptPayload, fakeBrowser } from './helpers/web-push.ts';

const box = new SecretBox('x'.repeat(48));

/** Services push simulés : enregistre les envois, répond selon l'adresse. */
class FakePushServices {
  readonly sent: { url: string; headers: Record<string, string>; body: Buffer }[] = [];
  readonly status = new Map<string, number>();
  readonly transport: PushTransport = async (url, init) => {
    this.sent.push({ url, ...init });
    return this.status.get(url) ?? 201;
  };
}

function setup() {
  const db = openDatabase(':memory:');
  const users = new UserService(db);
  const create = (username: string, role: 'admin' | 'user' = 'user') =>
    users.create({ username, passwordHash: 'x', role, quotaBytes: null, mustChangePassword: false });
  const services = new FakePushServices();
  const push = new PushService(db, box, { publicOrigin: 'https://seedbox.test', transport: services.transport });
  return { db, users, create, services, push };
}

const subscribe = (
  push: PushService,
  user: { id: number; role: string },
  browser = fakeBrowser(),
  options: { events?: string[]; lang?: 'fr' | 'en' } = {},
) => {
  push.subscribe(user, {
    endpoint: browser.endpoint,
    keys: browser.keys,
    events: (options.events ?? ['torrentCompleted', 'tunnel', 'diskLow', 'loginBlocked', 'updates']) as never,
    lang: options.lang ?? 'fr',
    device: 'Firefox sur Linux',
  });
  return browser;
};

describe('clés VAPID', () => {
  it('sont créées une fois, conservées chiffrées et relues au redémarrage', () => {
    const { db, push } = setup();
    const key = push.publicKey();
    expect(Buffer.from(key, 'base64url')).toHaveLength(65);
    const stored = db.prepare("SELECT value FROM settings WHERE key = 'push'").get() as { value: string };
    expect(JSON.parse(stored.value).privateKey).toMatch(/^v1\./);
    expect(new PushService(db, box, { publicOrigin: null }).publicKey()).toBe(key);
  });

  it('sont remplacées si APP_SECRET change, et les abonnements liés oubliés', () => {
    const { db, create, push } = setup();
    const alice = create('alice');
    const key = push.publicKey();
    subscribe(push, alice);
    const other = new PushService(db, new SecretBox('y'.repeat(48)), { publicOrigin: null });
    expect(other.publicKey()).not.toBe(key);
    expect(other.countDevices(alice.id)).toBe(0);
  });
});

describe('abonnements', () => {
  it('refuse une adresse non https et des clés invalides', () => {
    const { create, push } = setup();
    const alice = create('alice');
    const browser = fakeBrowser();
    const base = { keys: browser.keys, events: [], lang: 'fr' as const, device: null };
    expect(() => push.subscribe(alice, { ...base, endpoint: 'http://push.example.com/x' })).toThrow(
      'Abonnement push invalide',
    );
    expect(() =>
      push.subscribe(alice, { ...base, endpoint: browser.endpoint, keys: { ...browser.keys, auth: 'AAAA' } }),
    ).toThrow('Abonnement push invalide');
  });

  it("ne garde que les évènements permis : alertes du serveur réservées à l'administrateur", () => {
    const { create, push } = setup();
    const alice = create('alice');
    const chef = create('chef', 'admin');
    const a = subscribe(push, alice);
    const c = subscribe(push, chef);
    expect(push.device(alice.id, a.endpoint)!.events).toEqual(['torrentCompleted']);
    expect(push.device(chef.id, c.endpoint)!.events).toEqual([
      'torrentCompleted',
      'tunnel',
      'diskLow',
      'loginBlocked',
      'updates',
    ]);
  });

  it("passe d'un compte à l'autre sur le même navigateur, jamais avec d'autres clés", () => {
    const { create, push } = setup();
    const alice = create('alice');
    const bob = create('bob');
    const browser = subscribe(push, alice);
    subscribe(push, bob, browser);
    expect(push.device(alice.id, browser.endpoint)).toBeNull();
    expect(push.device(bob.id, browser.endpoint)).not.toBeNull();

    const thief = fakeBrowser();
    expect(() => subscribe(push, alice, { ...thief, endpoint: browser.endpoint })).toThrow(
      'Abonnement push déjà utilisé',
    );
  });

  it('oublie les plus anciens appareils au-delà de dix', () => {
    const { create, push } = setup();
    const alice = create('alice');
    const first = subscribe(push, alice);
    for (let i = 0; i < 10; i++) subscribe(push, alice);
    expect(push.countDevices(alice.id)).toBe(10);
    expect(push.device(alice.id, first.endpoint)).toBeNull();
  });
});

describe('envoi', () => {
  it('chiffre le message pour chaque appareil, dans sa langue, avec la signature VAPID', async () => {
    const { create, services, push } = setup();
    const chef = create('chef', 'admin');
    const fr = subscribe(push, chef, fakeBrowser(), { lang: 'fr' });
    const en = subscribe(push, chef, fakeBrowser(), { lang: 'en' });

    await push.notify({ admins: true }, 'diskLow', (lang) => ({
      title: lang === 'fr' ? 'Espace disque faible' : 'Low disk space',
      body: '1 Go',
      url: '/files',
      tag: 'diskLow',
    }));

    expect(services.sent).toHaveLength(2);
    for (const [browser, title] of [
      [fr, 'Espace disque faible'],
      [en, 'Low disk space'],
    ] as const) {
      const request = services.sent.find((r) => r.url === browser.endpoint)!;
      expect(request.headers).toMatchObject({
        Authorization: expect.stringMatching(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/),
        'Content-Encoding': 'aes128gcm',
        TTL: '86400',
      });
      const message = JSON.parse(decryptPayload(request.body, browser.ecdh, browser.keys.auth).toString());
      expect(message).toEqual({ title, body: '1 Go', url: '/files', tag: 'diskLow' });
    }
    expect(push.device(chef.id, fr.endpoint)!.lastSuccessAt).toEqual(expect.any(Number));
  });

  it('respecte les destinataires, les évènements choisis et les comptes désactivés', async () => {
    const { create, users, services, push } = setup();
    const alice = create('alice');
    const bob = create('bob');
    const chef = create('chef', 'admin');
    const a = subscribe(push, alice);
    subscribe(push, bob);
    const c = subscribe(push, chef, fakeBrowser(), { events: ['updates'] });
    const message = () => ({ title: 't', body: 'b', url: '/', tag: 'x' });

    await push.notify({ username: 'alice' }, 'torrentCompleted', message);
    expect(services.sent.map((r) => r.url)).toEqual([a.endpoint]);

    services.sent.length = 0;
    await push.notify({ admins: true }, 'loginBlocked', message); // non choisi
    await push.notify({ admins: true }, 'updates', message);
    expect(services.sent.map((r) => r.url)).toEqual([c.endpoint]);

    services.sent.length = 0;
    users.update(alice.id, { disabled: 1 } as never);
    await push.notify({ username: 'alice' }, 'torrentCompleted', message);
    expect(services.sent).toHaveLength(0);
  });

  it('oublie un abonnement retiré (410) et garde les autres en cas d’erreur passagère', async () => {
    const { create, services, push } = setup();
    const alice = create('alice');
    const gone = subscribe(push, alice);
    const flaky = subscribe(push, alice);
    services.status.set(gone.endpoint, 410);
    services.status.set(flaky.endpoint, 503);
    const warnings: string[] = [];
    push.setLogger({ warn: (_o: unknown, m: string) => warnings.push(m) } as never);

    await push.notify({ username: 'alice' }, 'torrentCompleted', () => ({ title: 't', body: 'b', url: '/', tag: 'x' }));
    expect(push.device(alice.id, gone.endpoint)).toBeNull();
    expect(push.device(alice.id, flaky.endpoint)).not.toBeNull();
    expect(warnings).toEqual(['Notification push non envoyée']);
  });
});

describe('notifications vers les appareils', () => {
  it('envoie à chacun ses téléchargements terminés et les alertes aux administrateurs', async () => {
    const { create, services, push, db } = setup();
    const alice = create('alice');
    const chef = create('chef', 'admin');
    const a = subscribe(push, alice);
    const c = subscribe(push, chef, fakeBrowser(), { lang: 'en' });
    const notifications = new NotificationService(db as Database, box, 'Nimbus', push);

    vi.useFakeTimers();
    try {
      notifications.torrentCompleted('Sintel', 'alice');
      notifications.torrentCompleted('Big Buck Bunny', 'alice');
      notifications.torrentCompleted('Hors panneau', null);
      await vi.advanceTimersByTimeAsync(15_000);
    } finally {
      vi.useRealTimers();
    }
    await vi.waitFor(() => expect(services.sent).toHaveLength(1));
    const toAlice = JSON.parse(decryptPayload(services.sent[0]!.body, a.ecdh, a.keys.auth).toString());
    expect(toAlice).toEqual({
      title: '2 téléchargements terminés',
      body: '• Sintel\n• Big Buck Bunny',
      url: '/torrents',
    });

    // Aucun canal (ntfy, Discord…) configuré : le push part quand même.
    notifications.loginBlocked('203.0.113.7', null);
    await vi.waitFor(() => expect(services.sent).toHaveLength(2));
    const toChef = JSON.parse(decryptPayload(services.sent[1]!.body, c.ecdh, c.keys.auth).toString());
    expect(toChef).toMatchObject({ title: 'Sign-ins blocked', url: '/settings/audit', tag: 'loginBlocked' });
  });
});

describe('API des notifications push', () => {
  let t: TestApp;
  let services: FakePushServices;
  let alice: { id: number; call: SessionClient };
  let chef: { id: number; call: SessionClient };

  beforeAll(async () => {
    services = new FakePushServices();
    t = await createTestApp({}, (ctx) => {
      ctx.push = new PushService(ctx.db, ctx.box, {
        publicOrigin: 'https://seedbox.test',
        transport: services.transport,
      });
    });
    alice = await createUser(t, 'alice');
    chef = await createUser(t, 'chef', { role: 'admin' });
  });

  afterAll(() => t.close());

  beforeEach(() => {
    services.sent.length = 0;
    services.status.clear();
  });

  const body = (browser: ReturnType<typeof fakeBrowser>, events: string[] = ['torrentCompleted']) => ({
    endpoint: browser.endpoint,
    keys: browser.keys,
    events,
    device: 'Safari sur iOS',
  });

  it('donne la clé publique et les évènements permis', async () => {
    const forAlice = json(await alice.call('GET', '/api/push'));
    expect(forAlice).toEqual({ publicKey: t.ctx.push.publicKey(), events: ['torrentCompleted'], devices: 0 });
    expect(json(await chef.call('GET', '/api/push')).events).toHaveLength(5);
  });

  it('abonne cet appareil, le retrouve, le teste puis le désabonne', async () => {
    const browser = fakeBrowser();
    const created = await alice.call('POST', '/api/push/subscription', body(browser, ['torrentCompleted', 'updates']), {
      'x-nimbus-lang': 'en',
    });
    expect(created.statusCode).toBe(200);
    expect(json(created).device).toMatchObject({ device: 'Safari sur iOS', events: ['torrentCompleted'], lang: 'en' });

    const status = await alice.call('POST', '/api/push/subscription/status', { endpoint: browser.endpoint });
    expect(json(status).device).toMatchObject({ device: 'Safari sur iOS' });
    expect(
      json(await chef.call('POST', '/api/push/subscription/status', { endpoint: browser.endpoint })).device,
    ).toBeNull();

    expect((await alice.call('POST', '/api/push/subscription/test', { endpoint: browser.endpoint })).statusCode).toBe(
      200,
    );
    const message = JSON.parse(decryptPayload(services.sent[0]!.body, browser.ecdh, browser.keys.auth).toString());
    expect(message).toMatchObject({ title: 'Notification de test', url: '/settings/notifications' });

    services.status.set(browser.endpoint, 500);
    const failed = await alice.call('POST', '/api/push/subscription/test', { endpoint: browser.endpoint });
    expect(failed.statusCode).toBe(502);
    expect(json(failed).message).toBe('Envoi impossible : HTTP 500');

    const removed = await alice.call('POST', '/api/push/subscription/remove', { endpoint: browser.endpoint });
    expect(json(removed)).toEqual({ removed: true });
    expect((await alice.call('POST', '/api/push/subscription/test', { endpoint: browser.endpoint })).statusCode).toBe(
      404,
    );
  });

  it('signale un abonnement retiré par le navigateur', async () => {
    const browser = fakeBrowser();
    await alice.call('POST', '/api/push/subscription', body(browser));
    services.status.set(browser.endpoint, 410);
    const res = await alice.call('POST', '/api/push/subscription/test', { endpoint: browser.endpoint });
    expect(res.statusCode).toBe(409);
    expect(json(await alice.call('GET', '/api/push')).devices).toBe(0);
  });

  it('valide la requête', async () => {
    const browser = fakeBrowser();
    const insecure = await alice.call('POST', '/api/push/subscription', {
      ...body(browser),
      endpoint: 'http://x.test/a',
    });
    expect(insecure.statusCode).toBe(400);
    const unknown = await alice.call('POST', '/api/push/subscription', body(browser, ['inconnu']));
    expect(unknown.statusCode).toBe(400);
    expect((await t.app.inject({ method: 'GET', url: '/api/push' })).statusCode).toBe(401);
  });
});
