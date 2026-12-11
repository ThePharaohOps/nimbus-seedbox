import type { FastifyBaseLogger } from 'fastify';
import type { Database } from '../db.ts';
import { badRequest } from '../errors.ts';
import type { SecretBox } from '../lib/crypto.ts';
import type { Lang } from '../lib/i18n.ts';
import type { PushAudience, PushService } from './push.ts';

/**
 * Notifications envoyées par le serveur (ntfy, Discord, Telegram ou webhook JSON) :
 * téléchargement terminé, tunnel WARP/VPN coupé puis rétabli, espace disque faible,
 * connexions bloquées après trop d'échecs, nouvelle version et résultat d'une mise à jour.
 * Chaque évènement part aussi en notification push vers les appareils abonnés (PushService) :
 * la fin d'un téléchargement à son propriétaire, les alertes du serveur aux administrateurs.
 *
 * Les réglages (qui contiennent des jetons : URL de webhook Discord, jeton de bot Telegram…)
 * sont chiffrés en base avec la clé dérivée d'APP_SECRET. Un envoi qui échoue est journalisé
 * mais n'interrompt jamais l'action qui l'a déclenché.
 */

export const CHANNELS = ['ntfy', 'discord', 'telegram', 'webhook'] as const;
export type Channel = (typeof CHANNELS)[number];

export const EVENTS = ['torrentCompleted', 'tunnel', 'diskLow', 'loginBlocked', 'updates'] as const;

/** État du tunnel WARP : actif, coupé, ou inconnu (le conteneur ne donne plus de nouvelles). */
export type TunnelState = 'up' | 'down' | 'unknown';
export type NotificationEvent = (typeof EVENTS)[number];

export interface NotificationSettings {
  channel: Channel | null;
  /** ntfy : URL du sujet ; Discord et webhook : URL d'envoi. */
  url: string;
  /** ntfy : jeton d'accès (facultatif) ; Telegram : jeton du bot. */
  token: string;
  /** Telegram : identifiant de la conversation. */
  chatId: string;
  events: Record<NotificationEvent, boolean>;
  /** Seuil d'alerte d'espace libre, en pourcentage du disque. */
  diskThreshold: number;
  /** Langue des messages (celle de l'administrateur qui a enregistré les réglages). */
  lang: Lang;
}

/** Vue sans secret, renvoyée à l'interface. */
export interface PublicNotificationSettings {
  channel: Channel | null;
  urlHint: string | null;
  hasToken: boolean;
  chatId: string;
  events: Record<NotificationEvent, boolean>;
  diskThreshold: number;
}

export interface SettingsInput {
  channel: Channel | null;
  /** Absent ou vide : conserver la valeur enregistrée. */
  url?: string;
  /** Absent : conserver ; chaîne vide : effacer. */
  token?: string;
  chatId?: string;
  events: Record<NotificationEvent, boolean>;
  diskThreshold: number;
}

interface Message {
  title: string;
  body: string;
}

/** Page de l'interface ouverte depuis une notification push. */
const LINKS: Record<NotificationEvent, string> = {
  torrentCompleted: '/torrents',
  tunnel: '/',
  diskLow: '/files',
  loginBlocked: '/settings/audit',
  updates: '/settings/updates',
};

const SETTINGS_KEY = 'notifications';
const SEND_TIMEOUT_MS = 10_000;
const COMPLETED_BATCH_MS = 15_000;
const MONITOR_INTERVAL_MS = 30_000;
const DISK_EVERY_TICKS = 10; // espace disque vérifié toutes les 5 minutes
const DISK_HYSTERESIS = 2; // points de pourcentage avant de réarmer l'alerte

const DEFAULTS: NotificationSettings = {
  channel: null,
  url: '',
  token: '',
  chatId: '',
  events: { torrentCompleted: true, tunnel: true, diskLow: true, loginBlocked: true, updates: true },
  diskThreshold: 10,
  lang: 'fr',
};

const TEXT = {
  fr: {
    completedOne: 'Téléchargement terminé',
    completedMany: (n: number) => `${n} téléchargements terminés`,
    more: (n: number) => `… et ${n} autre(s)`,
    tunnelDown: 'Tunnel coupé',
    tunnelDownBody:
      'Le coupe-circuit bloque qBittorrent : l’adresse du serveur reste masquée. Les transferts reprendront au retour du tunnel.',
    tunnelUp: 'Tunnel rétabli',
    tunnelUpBody: 'La connexion protégée est revenue : les transferts reprennent.',
    tunnelUnknown: 'Tunnel non vérifié',
    tunnelUnknownBody:
      'Le conteneur WARP ne donne plus de nouvelles depuis plus de 3 minutes : les transferts sont probablement interrompus. Le coupe-circuit reste actif.',
    diskLow: 'Espace disque faible',
    diskLowBody: (free: string, pct: number, total: string) => `Il reste ${free} (${pct} %) sur ${total}.`,
    loginBlocked: 'Connexions bloquées',
    loginBlockedBody: (ip: string, user: string | null) =>
      `Trop d’échecs de connexion depuis ${ip}${user ? ` (compte « ${user} »)` : ''} : nouvelles tentatives bloquées 15 minutes.`,
    updateAvailable: (version: string) => `Version ${version} disponible`,
    updateAvailableBody: (url: string) =>
      `Une nouvelle version est publiée. Notes de version et installation : Paramètres › Mises à jour.${url ? `\n${url}` : ''}`,
    updateInstalled: (version: string) => `Mis à jour vers la version ${version}`,
    updateInstalledBody: (from: string) => `La mise à jour depuis la version ${from} s’est bien passée.`,
    updateFailed: 'Échec de la mise à jour',
    updateFailedBody: (to: string, from: string, rolledBack: boolean) =>
      rolledBack
        ? `La version ${to} n’a pas démarré correctement : retour automatique à la version ${from}. Détails : Paramètres › Mises à jour.`
        : `L’installation de la version ${to} a échoué. Détails : Paramètres › Mises à jour.`,
    test: 'Notification de test',
    testBody: (app: string) => `Les notifications de ${app} fonctionnent.`,
    units: ['o', 'Ko', 'Mo', 'Go', 'To', 'Po'],
  },
  en: {
    completedOne: 'Download complete',
    completedMany: (n: number) => `${n} downloads complete`,
    more: (n: number) => `… and ${n} more`,
    tunnelDown: 'Tunnel down',
    tunnelDownBody:
      'The kill-switch blocks qBittorrent: the server’s address stays hidden. Transfers will resume when the tunnel is back.',
    tunnelUp: 'Tunnel restored',
    tunnelUpBody: 'The protected connection is back: transfers are resuming.',
    tunnelUnknown: 'Tunnel not verified',
    tunnelUnknownBody:
      'The WARP container has not reported for more than 3 minutes: transfers are probably stopped. The kill-switch stays active.',
    diskLow: 'Low disk space',
    diskLowBody: (free: string, pct: number, total: string) => `${free} (${pct}%) left out of ${total}.`,
    loginBlocked: 'Sign-ins blocked',
    loginBlockedBody: (ip: string, user: string | null) =>
      `Too many failed sign-ins from ${ip}${user ? ` (account “${user}”)` : ''}: new attempts are blocked for 15 minutes.`,
    updateAvailable: (version: string) => `Version ${version} available`,
    updateAvailableBody: (url: string) =>
      `A new version has been released. Release notes and installation: Settings › Updates.${url ? `\n${url}` : ''}`,
    updateInstalled: (version: string) => `Updated to version ${version}`,
    updateInstalledBody: (from: string) => `The update from version ${from} went fine.`,
    updateFailed: 'Update failed',
    updateFailedBody: (to: string, from: string, rolledBack: boolean) =>
      rolledBack
        ? `Version ${to} did not start properly: automatically rolled back to version ${from}. Details: Settings › Updates.`
        : `Installing version ${to} failed. Details: Settings › Updates.`,
    test: 'Test notification',
    testBody: (app: string) => `${app} notifications are working.`,
    units: ['B', 'KB', 'MB', 'GB', 'TB', 'PB'],
  },
} satisfies Record<Lang, unknown>;

type Text = (typeof TEXT)[Lang];

function formatBytes(bytes: number, lang: Lang): string {
  const units = TEXT[lang].units;
  if (!Number.isFinite(bytes) || bytes <= 0) return `0 ${units[0]}`;
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** exp;
  return `${value.toLocaleString(lang === 'fr' ? 'fr-FR' : 'en-GB', { maximumFractionDigits: exp === 0 ? 0 : 1 })} ${units[exp]}`;
}

/** Origine d'une URL (schéma, hôte, port), ou null. */
function origin(value: string): string | null {
  try {
    return value ? new URL(value).origin : null;
  } catch {
    return null;
  }
}

function httpUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw badRequest('URL de notification invalide', 'INVALID_NOTIFICATION');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw badRequest('Seules les adresses http(s) sont acceptées', 'INVALID_NOTIFICATION');
  }
  return url;
}

/** Vérifie la cohérence des réglages avant de les enregistrer (messages traduisibles). */
function validate(settings: NotificationSettings): void {
  const { channel } = settings;
  if (channel === null) return;
  if (channel === 'telegram') {
    if (!/^\d{5,}:[\w-]{30,}$/.test(settings.token)) {
      throw badRequest('Jeton du bot Telegram invalide', 'INVALID_NOTIFICATION');
    }
    if (!/^-?\d{3,}$|^@\w{5,}$/.test(settings.chatId)) {
      throw badRequest('Identifiant de conversation Telegram invalide', 'INVALID_NOTIFICATION');
    }
    return;
  }
  if (!settings.url) throw badRequest('Adresse de notification requise', 'INVALID_NOTIFICATION');
  const url = httpUrl(settings.url);
  if (channel === 'ntfy' && url.pathname.replace(/\/+$/, '').split('/').at(-1) === '') {
    throw badRequest('Indiquez l’URL complète du sujet ntfy (ex. https://ntfy.sh/mon-sujet)', 'INVALID_NOTIFICATION');
  }
  if (
    channel === 'discord' &&
    (!/(^|\.)discord(app)?\.com$/.test(url.hostname) || !url.pathname.startsWith('/api/webhooks/'))
  ) {
    throw badRequest('URL de webhook Discord invalide', 'INVALID_NOTIFICATION');
  }
}

export class NotificationService {
  readonly #db: Database;
  readonly #box: SecretBox;
  readonly #appName: string;
  readonly #push: PushService | null;
  #settings: NotificationSettings;
  #log: FastifyBaseLogger | null = null;
  /** Torrents terminés en attente d'envoi groupé, avec leur propriétaire. */
  #completed: { name: string; owner: string | null }[] = [];
  #completedTimer: NodeJS.Timeout | null = null;
  #monitor: NodeJS.Timeout | null = null;
  #tunnel: TunnelState | null = null;
  #diskAlerted = false;
  #ticks = 0;

  constructor(db: Database, box: SecretBox, appName: string, push: PushService | null = null) {
    this.#db = db;
    this.#box = box;
    this.#appName = appName;
    this.#push = push;
    this.#settings = this.#load();
  }

  // --- Réglages ------------------------------------------------------------------------

  #load(): NotificationSettings {
    const row = this.#db.prepare('SELECT value FROM settings WHERE key = ?').get(SETTINGS_KEY) as
      { value: string } | undefined;
    if (!row) return { ...DEFAULTS, events: { ...DEFAULTS.events } };
    try {
      const stored = JSON.parse(this.#box.open(row.value)) as Partial<NotificationSettings>;
      return { ...DEFAULTS, ...stored, events: { ...DEFAULTS.events, ...stored.events } };
    } catch {
      // APP_SECRET changé : les secrets sont illisibles, les notifications repartent à zéro.
      return { ...DEFAULTS, events: { ...DEFAULTS.events } };
    }
  }

  get enabled(): boolean {
    return this.#settings.channel !== null;
  }

  publicSettings(): PublicNotificationSettings {
    const s = this.#settings;
    return {
      channel: s.channel,
      // Origine seule (schéma, hôte, port) : le chemin d'un webhook contient souvent son jeton.
      urlHint: origin(s.url),
      hasToken: s.token !== '',
      chatId: s.chatId,
      events: { ...s.events },
      diskThreshold: s.diskThreshold,
    };
  }

  /** Fusionne la saisie avec les secrets déjà enregistrés (non renvoyés à l'interface). */
  resolve(input: SettingsInput, lang: Lang): NotificationSettings {
    const current = this.#settings;
    const sameChannel = input.channel === current.channel;
    const url = input.url?.trim() || (sameChannel ? current.url : '');
    // Le jeton enregistré n'est réutilisé que vers le même serveur : changer l'URL de ntfy
    // pour un autre hôte ne doit pas lui envoyer le jeton de l'ancien.
    const sameTarget = sameChannel && origin(url) === origin(current.url);
    const settings: NotificationSettings = {
      channel: input.channel,
      url,
      token: input.token === undefined ? (sameTarget ? current.token : '') : input.token.trim(),
      chatId: (input.chatId ?? (sameChannel ? current.chatId : '')).trim(),
      events: { ...input.events },
      diskThreshold: input.diskThreshold,
      lang,
    };
    validate(settings);
    return settings;
  }

  save(settings: NotificationSettings): void {
    validate(settings);
    this.#db
      .prepare(
        `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
      .run(SETTINGS_KEY, this.#box.seal(JSON.stringify(settings)), Date.now());
    this.#settings = settings;
    this.#diskAlerted = false;
  }

  // --- Évènements ----------------------------------------------------------------------

  /**
   * Torrent terminé : regroupés sur quelques secondes pour éviter une rafale de messages.
   * `owner` : utilisateur du panneau à qui il appartient (notification push).
   */
  torrentCompleted(name: string, owner: string | null = null): void {
    this.#completed.push({ name, owner });
    this.#completedTimer ??= setTimeout(() => this.#flushCompleted(), COMPLETED_BATCH_MS);
    this.#completedTimer.unref();
  }

  #flushCompleted(): void {
    const completed = this.#completed;
    this.#completed = [];
    this.#completedTimer = null;
    if (completed.length === 0) return;
    const message = (t: Text, names: string[]): Message => {
      const shown = names.slice(0, 10).map((name) => (names.length > 1 ? `• ${name}` : name));
      if (names.length > shown.length) shown.push(t.more(names.length - shown.length));
      return { title: names.length > 1 ? t.completedMany(names.length) : t.completedOne, body: shown.join('\n') };
    };
    if (this.enabled && this.#settings.events.torrentCompleted) {
      this.#dispatch(
        message(
          TEXT[this.#settings.lang],
          completed.map((c) => c.name),
        ),
      );
    }
    // Push : chacun ne reçoit que ses propres torrents.
    for (const [owner, items] of Map.groupBy(completed, (c) => c.owner)) {
      if (owner === null) continue;
      const names = items.map((c) => c.name);
      this.#pushTo({ username: owner }, 'torrentCompleted', (t) => message(t, names));
    }
  }

  loginBlocked(ip: string, username: string | null): void {
    this.#emit('loginBlocked', (t) => ({ title: t.loginBlocked, body: t.loginBlockedBody(ip, username) }));
  }

  updateAvailable(version: string, url: string): void {
    this.#emit('updates', (t) => ({ title: t.updateAvailable(version), body: t.updateAvailableBody(url) }));
  }

  updateFinished(run: { state: string; from: string | null; to: string | null }): void {
    const from = run.from ?? '?';
    const to = run.to ?? '?';
    this.#emit('updates', (t) =>
      run.state === 'success'
        ? { title: t.updateInstalled(to), body: t.updateInstalledBody(from) }
        : { title: t.updateFailed, body: t.updateFailedBody(to, from, run.state === 'rolled-back') },
    );
  }

  /**
   * Surveillance périodique : état du tunnel (toutes les 30 s) et espace disque (toutes les
   * 5 min). Les alertes ne partent qu'aux changements d'état.
   */
  startMonitoring(
    log: FastifyBaseLogger,
    sources: {
      tunnel: () => Promise<TunnelState | null>;
      disk: () => Promise<{ total: number; free: number }>;
    },
  ): void {
    this.#log = log;
    const tick = async () => {
      this.#ticks += 1;
      await this.#checkTunnel(await sources.tunnel());
      if (this.#ticks % DISK_EVERY_TICKS === 1) await this.#checkDisk(await sources.disk());
    };
    this.#monitor = setInterval(
      () => void tick().catch((error) => log.warn({ err: error }, 'Surveillance')),
      MONITOR_INTERVAL_MS,
    );
    this.#monitor.unref();
    void tick().catch(() => undefined);
  }

  stop(): void {
    if (this.#monitor) clearInterval(this.#monitor);
    this.#monitor = null;
    if (this.#completedTimer) {
      clearTimeout(this.#completedTimer);
      this.#flushCompleted();
    }
  }

  async #checkTunnel(state: TunnelState | null): Promise<void> {
    // null : rien à surveiller (pas de WARP) ou pas encore d'état.
    if (state === null) return;
    const previous = this.#tunnel;
    this.#tunnel = state;
    if (previous === null || previous === state) return;
    if (state === 'up') this.#emit('tunnel', (t) => ({ title: t.tunnelUp, body: t.tunnelUpBody }));
    else if (state === 'down') this.#emit('tunnel', (t) => ({ title: t.tunnelDown, body: t.tunnelDownBody }));
    // Inconnu : signalé seulement s'il était actif (après « coupé », rien de nouveau à dire).
    else if (previous === 'up') this.#emit('tunnel', (t) => ({ title: t.tunnelUnknown, body: t.tunnelUnknownBody }));
  }

  async #checkDisk(disk: { total: number; free: number }): Promise<void> {
    if (disk.total <= 0) return;
    const pct = (disk.free / disk.total) * 100;
    const threshold = this.#settings.diskThreshold;
    if (pct >= threshold + DISK_HYSTERESIS) this.#diskAlerted = false;
    if (pct >= threshold || this.#diskAlerted) return;
    this.#diskAlerted = true;
    this.#emit('diskLow', (t, lang) => ({
      title: t.diskLow,
      body: t.diskLowBody(formatBytes(disk.free, lang), Math.round(pct * 10) / 10, formatBytes(disk.total, lang)),
    }));
  }

  /** Envoie un message de test avec des réglages donnés (enregistrés ou non) ; lève en cas d'échec. */
  async test(settings: NotificationSettings): Promise<void> {
    const t = TEXT[settings.lang];
    await this.#send(settings, { title: t.test, body: t.testBody(this.#appName) });
  }

  /** Alerte du serveur : canal configuré (si l'évènement y est coché) et push aux administrateurs. */
  #emit(event: NotificationEvent, build: (t: Text, lang: Lang) => Message): void {
    if (this.enabled && this.#settings.events[event]) {
      this.#dispatch(build(TEXT[this.#settings.lang], this.#settings.lang));
    }
    this.#pushTo({ admins: true }, event, build);
  }

  #pushTo(audience: PushAudience, event: NotificationEvent, build: (t: Text, lang: Lang) => Message): void {
    void this.#push?.notify(audience, event, (lang) => ({
      ...build(TEXT[lang], lang),
      url: LINKS[event],
      // Les alertes d'état se remplacent ; chaque fin de téléchargement reste affichée.
      tag: event === 'torrentCompleted' ? undefined : event,
    }));
  }

  #dispatch(message: Message): void {
    const settings = this.#settings;
    this.#send(settings, message).catch((error: unknown) => {
      this.#log?.warn({ channel: settings.channel, reason: (error as Error).message }, 'Notification non envoyée');
    });
  }

  // --- Envoi ---------------------------------------------------------------------------

  async #send(settings: NotificationSettings, message: Message): Promise<void> {
    const title = `${this.#appName} · ${message.title}`;
    let url: string;
    let init: RequestInit;
    switch (settings.channel) {
      case 'ntfy': {
        // Publication JSON (UTF-8 sûr) : POST sur la racine du serveur avec le sujet.
        const target = new URL(settings.url);
        const segments = target.pathname.replace(/\/+$/, '').split('/');
        const topic = segments.pop()!;
        target.pathname = `${segments.join('/')}/`;
        url = target.toString();
        init = {
          headers: {
            'Content-Type': 'application/json',
            ...(settings.token ? { Authorization: `Bearer ${settings.token}` } : {}),
          },
          body: JSON.stringify({ topic, title, message: message.body, tags: ['cloud'] }),
        };
        break;
      }
      case 'discord':
        url = settings.url;
        init = {
          headers: { 'Content-Type': 'application/json' },
          // allowed_mentions vide : un nom de torrent contenant « @everyone » ne notifie personne.
          body: JSON.stringify({
            username: this.#appName,
            content: `**${message.title}**\n${message.body}`.slice(0, 2000),
            allowed_mentions: { parse: [] },
          }),
        };
        break;
      case 'telegram':
        url = `https://api.telegram.org/bot${settings.token}/sendMessage`;
        init = {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: settings.chatId,
            text: `${title}\n\n${message.body}`,
            disable_web_page_preview: true,
          }),
        };
        break;
      case 'webhook':
        url = settings.url;
        init = {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            app: this.#appName,
            title: message.title,
            message: message.body,
            timestamp: Date.now(),
          }),
        };
        break;
      default:
        return;
    }
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      ...init,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  }
}
