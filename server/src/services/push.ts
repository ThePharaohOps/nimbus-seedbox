import type { FastifyBaseLogger } from 'fastify';
import type { Database } from '../db.ts';
import { HttpError, badRequest, conflict, notFound } from '../errors.ts';
import type { SecretBox } from '../lib/crypto.ts';
import type { Lang } from '../lib/i18n.ts';
import { postToPublicUrl } from '../lib/safe-fetch.ts';
import {
  type SubscriptionKeys,
  type VapidKeys,
  encryptPayload,
  generateVapidKeys,
  validSubscriptionKeys,
  vapidAuthorization,
} from '../lib/web-push.ts';
import { readSetting, writeSetting } from './settings.ts';
import { EVENTS, type NotificationEvent } from './notifications.ts';

/**
 * Notifications push vers les navigateurs (ordinateur, Android, iPhone avec l'appli installée),
 * sans service tiers à configurer : chaque appareil s'abonne depuis Paramètres › Notifications.
 * Chacun reçoit la fin de ses propres téléchargements ; les administrateurs peuvent aussi
 * recevoir les alertes du serveur. Un abonnement que le navigateur a retiré est oublié au
 * premier envoi refusé.
 */

/** Évènements qu'un utilisateur peut recevoir ; les administrateurs les reçoivent tous. */
export const USER_PUSH_EVENTS: readonly NotificationEvent[] = ['torrentCompleted'];

export interface PushMessage {
  title: string;
  body: string;
  /** Page de l'interface ouverte au clic. */
  url: string;
  /** Une nouvelle notification de même étiquette remplace la précédente (alertes d'état). */
  tag?: string;
}

/** Destinataires : les administrateurs, ou le propriétaire d'un torrent. */
export type PushAudience = { admins: true } | { username: string };

export interface PushDevice {
  id: number;
  device: string | null;
  events: NotificationEvent[];
  lang: Lang;
  createdAt: number;
  lastSuccessAt: number | null;
}

export interface SubscriptionInput {
  endpoint: string;
  keys: SubscriptionKeys;
  events: NotificationEvent[];
  lang: Lang;
  /** Description courte de l'appareil (navigateur, système). */
  device: string | null;
}

/** Envoi HTTP vers un service push ; renvoie le code de réponse. */
export type PushTransport = (url: string, init: { headers: Record<string, string>; body: Buffer }) => Promise<number>;

interface SubscriptionRow {
  id: number;
  user_id: number;
  endpoint: string;
  p256dh: string;
  auth: string;
  events: string;
  lang: Lang;
  device: string | null;
  created_at: number;
  last_success_at: number | null;
}

interface StoredKeys {
  publicKey: string | null;
  /** Clé privée chiffrée (SecretBox). */
  privateKey: string | null;
}

const SETTINGS_KEY = 'push';
/** Délai de conservation par le service push d'un message pour un appareil éteint. */
const TTL_S = 24 * 3600;
const MAX_DEVICES = 10;

export const eventsFor = (role: string): readonly NotificationEvent[] => (role === 'admin' ? EVENTS : USER_PUSH_EVENTS);

const toDevice = (row: SubscriptionRow): PushDevice => ({
  id: row.id,
  device: row.device,
  events: row.events.split(',').filter(Boolean) as NotificationEvent[],
  lang: row.lang,
  createdAt: row.created_at,
  lastSuccessAt: row.last_success_at,
});

export class PushService {
  readonly #db: Database;
  readonly #box: SecretBox;
  readonly #subject: string;
  readonly #transport: PushTransport;
  #keys: VapidKeys | null = null;
  #log: FastifyBaseLogger | null = null;

  constructor(db: Database, box: SecretBox, options: { publicOrigin: string | null; transport?: PushTransport }) {
    this.#db = db;
    this.#box = box;
    // Contact exigé par certains services push (Apple) : l'adresse publique du panneau.
    this.#subject = options.publicOrigin?.startsWith('https://') ? options.publicOrigin : 'mailto:nimbus@localhost';
    this.#transport = options.transport ?? ((url, init) => postToPublicUrl(url, init));
  }

  setLogger(log: FastifyBaseLogger): void {
    this.#log = log;
  }

  /** Clé publique VAPID, passée au navigateur à l'abonnement (`applicationServerKey`). */
  publicKey(): string {
    return this.#vapid().publicKey;
  }

  /**
   * Enregistre (ou met à jour) l'abonnement d'un appareil. Un même navigateur garde son
   * abonnement d'un compte à l'autre : il passe au compte connecté, à condition de présenter
   * les mêmes clés.
   */
  subscribe(user: { id: number; role: string }, input: SubscriptionInput): PushDevice {
    if (!input.endpoint.startsWith('https://') || !validSubscriptionKeys(input.keys)) {
      throw badRequest('Abonnement push invalide');
    }
    this.#vapid(); // un abonnement est lié aux clés du serveur : elles doivent exister
    const existing = this.#find(input.endpoint);
    if (
      existing &&
      existing.user_id !== user.id &&
      (existing.p256dh !== input.keys.p256dh || existing.auth !== input.keys.auth)
    ) {
      throw conflict('Abonnement push déjà utilisé');
    }
    const events = eventsFor(user.role).filter((event) => input.events.includes(event));
    const now = Date.now();
    this.#db
      .prepare(
        `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, events, lang, device, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(endpoint) DO UPDATE SET
           created_at = CASE WHEN user_id = excluded.user_id THEN created_at ELSE excluded.created_at END,
           user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
           events = excluded.events, lang = excluded.lang, device = excluded.device`,
      )
      .run(
        user.id,
        input.endpoint,
        input.keys.p256dh,
        input.keys.auth,
        events.join(','),
        input.lang,
        input.device,
        now,
      );
    // Au-delà de 10 appareils, les plus anciens sont oubliés.
    this.#db
      .prepare(
        `DELETE FROM push_subscriptions WHERE user_id = ?1 AND id NOT IN (
           SELECT id FROM push_subscriptions WHERE user_id = ?1
           ORDER BY COALESCE(last_success_at, created_at) DESC, id DESC LIMIT ${MAX_DEVICES})`,
      )
      .run(user.id);
    return toDevice(this.#find(input.endpoint)!);
  }

  /** Abonnement de cet appareil pour l'utilisateur, ou null. */
  device(userId: number, endpoint: string): PushDevice | null {
    const row = this.#find(endpoint);
    return row && row.user_id === userId ? toDevice(row) : null;
  }

  /** Nombre d'appareils abonnés de l'utilisateur. */
  countDevices(userId: number): number {
    const { n } = this.#db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?').get(userId) as {
      n: number;
    };
    return n;
  }

  unsubscribe(userId: number, endpoint: string): boolean {
    return (
      this.#db.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').run(userId, endpoint)
        .changes > 0
    );
  }

  /** Envoie un message aux appareils abonnés à l'évènement. Ne lève jamais. */
  async notify(audience: PushAudience, event: NotificationEvent, build: (lang: Lang) => PushMessage): Promise<void> {
    const rows = ('admins' in audience
      ? this.#db
          .prepare(
            `SELECT s.* FROM push_subscriptions s JOIN users u ON u.id = s.user_id
               WHERE u.role = 'admin' AND u.disabled = 0`,
          )
          .all()
      : this.#db
          .prepare(
            `SELECT s.* FROM push_subscriptions s JOIN users u ON u.id = s.user_id
               WHERE u.username = ? AND u.disabled = 0`,
          )
          .all(audience.username)) as unknown as SubscriptionRow[];
    const targets = rows.filter((row) => row.events.split(',').includes(event));
    await Promise.all(
      targets.map((row) =>
        this.#deliver(row, build(row.lang)).catch((error: unknown) => {
          this.#log?.warn(
            { reason: error instanceof Error ? error.message : String(error) },
            'Notification push non envoyée',
          );
        }),
      ),
    );
  }

  /** Message de test vers un appareil de l'utilisateur ; lève en cas d'échec. */
  async test(userId: number, endpoint: string, message: PushMessage): Promise<void> {
    const row = this.#find(endpoint);
    if (!row || row.user_id !== userId) throw notFound("Cet appareil n'est pas abonné");
    let result: 'sent' | 'gone';
    try {
      result = await this.#deliver(row, message);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new HttpError(502, `Envoi impossible : ${reason}`, 'PUSH_FAILED');
    }
    if (result === 'gone') throw conflict("Le navigateur a retiré l'abonnement : réactivez les notifications");
  }

  async #deliver(row: SubscriptionRow, message: PushMessage): Promise<'sent' | 'gone'> {
    const payload = Buffer.from(
      JSON.stringify({ ...message, title: message.title.slice(0, 200), body: message.body.slice(0, 1500) }),
    );
    const status = await this.#transport(row.endpoint, {
      headers: {
        Authorization: vapidAuthorization(row.endpoint, this.#vapid(), this.#subject),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(TTL_S),
      },
      body: encryptPayload(payload, { p256dh: row.p256dh, auth: row.auth }),
    });
    // 404 / 410 : abonnement expiré ou retiré par l'utilisateur.
    if (status === 404 || status === 410) {
      this.#db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(row.id);
      return 'gone';
    }
    if (status < 200 || status >= 300) throw new Error(`HTTP ${status}`);
    this.#db.prepare('UPDATE push_subscriptions SET last_success_at = ? WHERE id = ?').run(Date.now(), row.id);
    return 'sent';
  }

  #find(endpoint: string): SubscriptionRow | undefined {
    return this.#db.prepare('SELECT * FROM push_subscriptions WHERE endpoint = ?').get(endpoint) as
      SubscriptionRow | undefined;
  }

  /**
   * Clés VAPID du serveur, créées au premier usage. Illisibles (APP_SECRET changé) : nouvelles
   * clés, et les abonnements liés aux anciennes sont oubliés (les services push les refuseraient).
   */
  #vapid(): VapidKeys {
    if (this.#keys) return this.#keys;
    const stored = readSetting<StoredKeys>(this.#db, SETTINGS_KEY, { publicKey: null, privateKey: null });
    try {
      if (stored.publicKey && stored.privateKey) {
        this.#keys = { publicKey: stored.publicKey, privateKey: this.#box.open(stored.privateKey) };
        return this.#keys;
      }
    } catch {
      /* clés illisibles : remplacées ci-dessous */
    }
    const keys = generateVapidKeys();
    if (stored.publicKey) this.#db.prepare('DELETE FROM push_subscriptions').run();
    writeSetting(this.#db, SETTINGS_KEY, { publicKey: keys.publicKey, privateKey: this.#box.seal(keys.privateKey) });
    this.#keys = keys;
    return keys;
  }
}
