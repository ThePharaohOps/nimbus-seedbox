// Typographie française : espace insécable avant les unités, espace fine avant « % ».
const NBSP = ' ';
const NNBSP = ' ';
const UNITS = ['o', 'Ko', 'Mo', 'Go', 'To', 'Po'];

export function formatBytes(bytes: number, digits = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return `0${NBSP}o`;
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), UNITS.length - 1);
  const value = bytes / 1024 ** exp;
  const fraction = exp === 0 || value >= 100 ? 0 : digits;
  return `${value.toLocaleString('fr-FR', { maximumFractionDigits: fraction })}${NBSP}${UNITS[exp]}`;
}

export function formatSpeed(bytesPerSecond: number): string {
  return bytesPerSecond > 0 ? `${formatBytes(bytesPerSecond)}/s` : `0${NBSP}o/s`;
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
  return `${shown.toLocaleString('fr-FR')}${NNBSP}%`;
}

export function formatRatio(ratio: number): string {
  if (!Number.isFinite(ratio)) return '∞';
  return ratio.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return '∞';
  if (seconds < 60) return '< 1 min';
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}${NBSP}j${hours ? ` ${hours}${NBSP}h` : ''}`;
  if (hours > 0) return `${hours}${NBSP}h${minutes ? ` ${minutes}${NBSP}min` : ''}`;
  return `${minutes}${NBSP}min`;
}

const dateFormatter = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
const dayFormatter = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const timeFormatter = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const timeSecondsFormatter = new Intl.DateTimeFormat('fr-FR', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

export const formatDate = (ms: number) => dateFormatter.format(ms);
export const formatDay = (ms: number) => dayFormatter.format(ms);
export const formatTime = (ms: number, seconds = false) => (seconds ? timeSecondsFormatter : timeFormatter).format(ms);

const relative = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' });

export function relativeTime(ms: number, now = Date.now()): string {
  const diff = (ms - now) / 1000;
  const abs = Math.abs(diff);
  if (abs < 45) return diff < 0 ? 'à l’instant' : 'dans un instant';
  if (abs < 3600) return relative.format(Math.round(diff / 60), 'minute');
  if (abs < 86_400) return relative.format(Math.round(diff / 3600), 'hour');
  if (abs < 30 * 86_400) return relative.format(Math.round(diff / 86_400), 'day');
  if (abs < 365 * 86_400) return relative.format(Math.round(diff / (30 * 86_400)), 'month');
  return relative.format(Math.round(diff / (365 * 86_400)), 'year');
}

export function formatCount(n: number): string {
  return n.toLocaleString('fr-FR');
}

export function plural(n: number, singular: string, pluralForm = `${singular}s`): string {
  return `${formatCount(n)} ${n > 1 ? pluralForm : singular}`;
}

/** Description lisible d'un navigateur à partir de son User-Agent. */
export function describeUserAgent(ua: string | null): { browser: string; os: string; mobile: boolean } {
  if (!ua) return { browser: 'Navigateur inconnu', os: '', mobile: false };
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
              ? 'Client en ligne de commande'
              : 'Navigateur';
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
