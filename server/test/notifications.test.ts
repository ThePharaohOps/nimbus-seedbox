import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase } from '../src/db.ts';
import { SecretBox } from '../src/lib/crypto.ts';
import { NotificationService, type SettingsInput } from '../src/services/notifications.ts';
import { TorrentSync } from '../src/services/torrent-sync.ts';
import type { QBittorrentClient } from '../src/services/qbittorrent.ts';

interface Received {
  path: string;
  headers: http.IncomingHttpHeaders;
  body: Record<string, unknown>;
}

let server: http.Server;
let base: string;
const received: Received[] = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => (raw += chunk.toString('utf8')));
    req.on('end', () => {
      received.push({ path: req.url ?? '', headers: req.headers, body: JSON.parse(raw || '{}') });
      res.writeHead(req.url?.includes('fail') ? 500 : 200).end('{}');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => {
  received.length = 0;
});

const events = { torrentCompleted: true, tunnel: true, diskLow: true, loginBlocked: true, updates: true };
const service = () => new NotificationService(openDatabase(':memory:'), new SecretBox('x'.repeat(48)), 'Nimbus');
const input = (overrides: Partial<SettingsInput>): SettingsInput => ({
  channel: 'webhook',
  url: `${base}/hook`,
  events,
  diskThreshold: 10,
  ...overrides,
});

describe('notifications : réglages', () => {
  it('chiffre les secrets en base et ne les renvoie jamais à l’interface', () => {
    const db = openDatabase(':memory:');
    const notifications = new NotificationService(db, new SecretBox('x'.repeat(48)), 'Nimbus');
    const url = 'https://discord.com/api/webhooks/123/jeton-secret';
    notifications.save(notifications.resolve(input({ channel: 'discord', url }), 'fr'));
    const stored = db.prepare("SELECT value FROM settings WHERE key = 'notifications'").get() as { value: string };
    expect(stored.value).not.toContain('jeton-secret');
    const view = notifications.publicSettings();
    expect(view).toMatchObject({ channel: 'discord', urlHint: 'https://discord.com' });
    expect(JSON.stringify(view)).not.toContain('jeton-secret');
    // Rechargé depuis la base (redémarrage) : réglages identiques.
    expect(new NotificationService(db, new SecretBox('x'.repeat(48)), 'Nimbus').publicSettings()).toEqual(view);
  });

  it('conserve les secrets enregistrés quand la saisie les laisse vides', () => {
    const notifications = service();
    notifications.save(notifications.resolve(input({ channel: 'ntfy', url: `${base}/sujet`, token: 'tk_123' }), 'fr'));
    const kept = notifications.resolve(input({ channel: 'ntfy', url: '', token: undefined }), 'fr');
    expect(kept).toMatchObject({ url: `${base}/sujet`, token: 'tk_123' });
    // Un autre serveur ntfy ne reçoit pas le jeton de l'ancien ; une chaîne vide l'efface.
    expect(notifications.resolve(input({ channel: 'ntfy', url: 'https://ntfy.sh/sujet' }), 'fr').token).toBe('');
    expect(notifications.resolve(input({ channel: 'ntfy', url: '', token: '' }), 'fr').token).toBe('');
    // Changer de canal ne réutilise pas les secrets de l'ancien.
    expect(() => notifications.resolve(input({ channel: 'discord', url: '' }), 'fr')).toThrow();
  });

  it.each([
    [{ channel: 'discord', url: 'https://exemple.org/api/webhooks/1/x' }, 'Discord'],
    [{ channel: 'webhook', url: 'ftp://exemple.org/hook' }, 'http(s)'],
    [{ channel: 'ntfy', url: 'https://ntfy.sh/' }, 'ntfy'],
    [{ channel: 'telegram', token: 'pas-un-jeton', chatId: '123456' }, 'Telegram'],
    [{ channel: 'telegram', token: `123456:${'a'.repeat(35)}`, chatId: 'abc' }, 'Telegram'],
  ] as const)('refuse des réglages incohérents (%o)', (overrides, expected) => {
    expect(() => service().resolve(input(overrides as Partial<SettingsInput>), 'fr')).toThrow(expected);
  });
});

describe('notifications : envoi', () => {
  it('publie sur ntfy en JSON (sujet, titre, jeton)', async () => {
    const notifications = service();
    await notifications.test(
      notifications.resolve(input({ channel: 'ntfy', url: `${base}/mon-sujet`, token: 'tk' }), 'fr'),
    );
    expect(received).toHaveLength(1);
    expect(received[0]!.path).toBe('/');
    expect(received[0]!.headers.authorization).toBe('Bearer tk');
    expect(received[0]!.body).toMatchObject({ topic: 'mon-sujet', title: 'Nimbus · Notification de test' });
  });

  it('désactive les mentions Discord et traduit les messages', async () => {
    const notifications = service();
    // Le domaine est contrôlé à l'enregistrement : on teste l'envoi avec un réglage forgé.
    const settings = { ...notifications.resolve(input({}), 'en'), channel: 'discord' as const };
    await notifications.test(settings);
    expect(received[0]!.body).toMatchObject({ allowed_mentions: { parse: [] }, username: 'Nimbus' });
    expect(String(received[0]!.body.content)).toContain('Test notification');
  });

  it('signale un échec d’envoi', async () => {
    const notifications = service();
    await expect(notifications.test(notifications.resolve(input({ url: `${base}/fail` }), 'fr'))).rejects.toThrow(
      'HTTP 500',
    );
  });

  it('regroupe les téléchargements terminés en un seul message', async () => {
    vi.useFakeTimers();
    try {
      const notifications = service();
      notifications.save(notifications.resolve(input({}), 'fr'));
      notifications.torrentCompleted('Sintel');
      notifications.torrentCompleted('Big Buck Bunny');
      expect(received).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(15_000);
    } finally {
      vi.useRealTimers();
    }
    await vi.waitFor(() => expect(received).toHaveLength(1));
    expect(received[0]!.body).toMatchObject({
      title: '2 téléchargements terminés',
      message: '• Sintel\n• Big Buck Bunny',
    });
  });

  it('n’envoie rien quand l’évènement est désactivé', async () => {
    const notifications = service();
    notifications.save(notifications.resolve(input({ events: { ...events, loginBlocked: false } }), 'fr'));
    notifications.loginBlocked('203.0.113.7', 'alice');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(received).toHaveLength(0);
  });
});

describe('notifications : surveillance du tunnel', () => {
  it('distingue tunnel coupé, état inconnu et retour', async () => {
    vi.useFakeTimers();
    const states = ['up', 'up', 'unknown', 'down', 'up'] as const;
    let i = 0;
    const notifications = service();
    try {
      notifications.save(notifications.resolve(input({}), 'fr'));
      notifications.startMonitoring({ warn() {}, info() {} } as never, {
        tunnel: async () => states[Math.min(i++, states.length - 1)]!,
        disk: async () => ({ total: 100, free: 50 }),
      });
      for (let step = 0; step < states.length; step++) await vi.advanceTimersByTimeAsync(30_000);
    } finally {
      notifications.stop();
      vi.useRealTimers();
    }
    await vi.waitFor(() => expect(received).toHaveLength(3));
    expect(received.map((r) => r.body.title)).toEqual(['Tunnel non vérifié', 'Tunnel coupé', 'Tunnel rétabli']);
  });
});

describe('synchronisation : fin de téléchargement', () => {
  it('signale un torrent qui atteint 100 %, jamais au démarrage', async () => {
    const states = [
      {
        rid: 1,
        full_update: true,
        torrents: { a: { name: 'Déjà fini', progress: 1 }, b: { name: 'Sintel', progress: 0.4 } },
      },
      { rid: 2, torrents: { b: { progress: 0.9 } } },
      { rid: 3, torrents: { b: { progress: 1 } } },
    ];
    const client = {
      mainData: async () => states.shift(),
      appVersion: async () => 'v5.3.1',
      apiVersion: async () => '2.11',
    } as unknown as QBittorrentClient;
    const sync = new TorrentSync(client, { intervalMs: 1000 });
    const done: string[] = [];
    sync.onTorrentCompleted((torrent) => done.push(torrent.name));
    await sync.refresh();
    await sync.refresh();
    expect(done).toEqual([]);
    await sync.refresh();
    expect(done).toEqual(['Sintel']);
    // Une vérification (recheck) fait redescendre puis remonter la progression : pas de second message.
    states.push({ rid: 4, torrents: { b: { progress: 0.2 } } }, { rid: 5, torrents: { b: { progress: 1 } } });
    await sync.refresh();
    await sync.refresh();
    expect(done).toEqual(['Sintel']);
  });
});
