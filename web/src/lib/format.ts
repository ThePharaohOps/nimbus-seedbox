import { defineMessages, getLang, getLocale, messagesFor } from './i18n.tsx';

// Typographie : espace insécable avant les unités ; en français, espace fine avant « % ».
const NBSP = '\u00a0';
const NNBSP = '\u202f';
const UNITS = { fr: ['o', 'Ko', 'Mo', 'Go', 'To', 'Po'], en: ['B', 'KB', 'MB', 'GB', 'TB', 'PB'] };

const messages = defineMessages({
  fr: {
    days: 'j',
    justNow: 'à l’instant',
    inAMoment: 'dans un instant',
    unknownBrowser: 'Navigateur inconnu',
    cliClient: 'Client en ligne de commande',
    browser: 'Navigateur',
  },
  en: {
    days: 'd',
    justNow: 'just now',
    inAMoment: 'in a moment',
    unknownBrowser: 'Unknown browser',
    cliClient: 'Command-line client',
    browser: 'Browser',
  },
});

export function formatBytes(bytes: number, digits = 1): string {
  const units = UNITS[getLang()];
  if (!Number.isFinite(bytes) || bytes <= 0) return `0${NBSP}${units[0]}`;
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** exp;
  const fraction = exp === 0 || value >= 100 ? 0 : digits;
  return `${value.toLocaleString(getLocale(), { maximumFractionDigits: fraction })}${NBSP}${units[exp]}`;
}

export function formatSpeed(bytesPerSecond: number): string {
  return bytesPerSecond > 0 ? `${formatBytes(bytesPerSecond)}/s` : `0${NBSP}${UNITS[getLang()][0]}/s`;
}

/** Valeur compacte pour les graduations d'axe (sans décimales superflues). */
export function formatSpeedTick(bytesPerSecond: number): string {
  if (bytesPerSecond <= 0) return '0';
  return `${formatBytes(bytesPerSecond, 0)}/s`;
}

export function formatPercent(ratio: number, digits = 1): string {
  const value = Math.max(0, Math.min(1, ratio)) * 100;
  let shown = value >= 100 || value === 0 ? Math.round(value) : Number(value.toFixed(digits));
  // Jamais « 100 % » tant que ce n'est pas réellement fini (99,96 % → 99,9 %).
  if (shown >= 100 && value < 100) shown = Number((100 - 10 ** -digits).toFixed(digits));
  return `${shown.toLocaleString(getLocale())}${getLang() === 'fr' ? NNBSP : ''}%`;
}

export function formatRatio(ratio: number): string {
  if (!Number.isFinite(ratio)) return '∞';
  return ratio.toLocaleString(getLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return '∞';
  if (seconds < 60) return '< 1 min';
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}${NBSP}${messagesFor(messages).days}${hours ? ` ${hours}${NBSP}h` : ''}`;
  if (hours > 0) return `${hours}${NBSP}h${minutes ? ` ${minutes}${NBSP}min` : ''}`;
  return `${minutes}${NBSP}min`;
}

/** Position dans une vidéo : « 12:05 », « 1:02:45 ». */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const pad = (n: number) => String(n).padStart(2, '0');
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return `${hours ? `${hours}:${pad(minutes)}` : minutes}:${pad(total % 60)}`;
}

// Formateurs Intl, créés une fois par locale.
const cache = new Map<string, Intl.DateTimeFormat | Intl.RelativeTimeFormat>();
function cached<T extends Intl.DateTimeFormat | Intl.RelativeTimeFormat>(
  key: string,
  create: (locale: string) => T,
): T {
  const locale = getLocale();
  const id = `${key}:${locale}`;
  let formatter = cache.get(id) as T | undefined;
  if (!formatter) {
    formatter = create(locale);
    cache.set(id, formatter);
  }
  return formatter;
}

const dateFormatter = () =>
  cached('date', (l) => new Intl.DateTimeFormat(l, { dateStyle: 'medium', timeStyle: 'short' }));
const dayFormatter = () =>
  cached('day', (l) => new Intl.DateTimeFormat(l, { day: 'numeric', month: 'short', year: 'numeric' }));
const timeFormatter = () => cached('time', (l) => new Intl.DateTimeFormat(l, { hour: '2-digit', minute: '2-digit' }));
const timeSecondsFormatter = () =>
  cached('time-s', (l) => new Intl.DateTimeFormat(l, { hour: '2-digit', minute: '2-digit', second: '2-digit' }));

export const formatDate = (ms: number) => dateFormatter().format(ms);
export const formatDay = (ms: number) => dayFormatter().format(ms);
export const formatTime = (ms: number, seconds = false) =>
  (seconds ? timeSecondsFormatter() : timeFormatter()).format(ms);

export function relativeTime(ms: number, now = Date.now()): string {
  const relative = cached('relative', (l) => new Intl.RelativeTimeFormat(l, { numeric: 'auto' }));
  const diff = (ms - now) / 1000;
  const abs = Math.abs(diff);
  if (abs < 45) return diff < 0 ? messagesFor(messages).justNow : messagesFor(messages).inAMoment;
  if (abs < 3600) return relative.format(Math.round(diff / 60), 'minute');
  if (abs < 86_400) return relative.format(Math.round(diff / 3600), 'hour');
  if (abs < 30 * 86_400) return relative.format(Math.round(diff / 86_400), 'day');
  if (abs < 365 * 86_400) return relative.format(Math.round(diff / (30 * 86_400)), 'month');
  return relative.format(Math.round(diff / (365 * 86_400)), 'year');
}

export function formatCount(n: number): string {
  return n.toLocaleString(getLocale());
}

/**
 * « n mot(s) » avec la règle de pluriel de la langue courante (en français, 0 et 1 sont
 * au singulier ; en anglais, seul 1 l'est). Les mots sont fournis dans la bonne langue.
 */
export function plural(n: number, singular: string, pluralForm = `${singular}s`): string {
  const many = getLang() === 'fr' ? n > 1 : n !== 1;
  return `${formatCount(n)} ${many ? pluralForm : singular}`;
}

/** Description lisible d'un navigateur à partir de son User-Agent. */
export function describeUserAgent(ua: string | null): { browser: string; os: string; mobile: boolean } {
  const t = messagesFor(messages);
  if (!ua) return { browser: t.unknownBrowser, os: '', mobile: false };
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : /curl|wget|python|node/i.test(ua)
              ? t.cliClient
              : t.browser;
  const os = /iPhone|iPad/.test(ua)
    ? 'iOS'
    : /Android/.test(ua)
      ? 'Android'
      : /Mac OS X/.test(ua)
        ? 'macOS'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Linux/.test(ua)
            ? 'Linux'
            : '';
  return { browser, os, mobile: /Mobile|Android|iPhone/.test(ua) };
}

/**
 * Masque les secrets d'une URL d'annonce (passkeys) pour l'affichage : toute suite de 16
 * caractères alphanumériques ou plus, hors nom d'hôte, devient « •••• » + ses 4 derniers
 * caractères.
 */
export function maskTrackerUrl(url: string): string {
  const match = /^([a-z][a-z0-9+.-]*:\/\/[^/?#]*)(.*)$/i.exec(url);
  if (!match) return url;
  const [, origin = '', rest = ''] = match;
  return origin + rest.replace(/[A-Za-z0-9]{16,}/g, (secret) => `••••${secret.slice(-4)}`);
}

/** Drapeau emoji à partir d'un code pays ISO 3166-1 alpha-2. */
export function countryFlag(code: string): string {
  if (!/^[a-z]{2}$/i.test(code)) return '';
  return String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}
