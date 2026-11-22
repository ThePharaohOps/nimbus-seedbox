import crypto from 'node:crypto';

/**
 * Gestion du fichier qBittorrent.conf (format QSettings / INI) avant le démarrage de
 * qBittorrent : identifiants de la WebUI (PBKDF2-SHA512, format natif de qBittorrent) et
 * réglages de base sûrs.
 */

const PBKDF2_ITERATIONS = 100_000;

export function qbtPasswordHash(password: string, salt: Buffer = crypto.randomBytes(16)): string {
  const hash = crypto.pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, 64, 'sha512');
  return `@ByteArray(${salt.toString('base64')}:${hash.toString('base64')})`;
}

export function qbtVerifyPassword(password: string, stored: string): boolean {
  const match = /^"?@ByteArray\(([A-Za-z0-9+/=]+):([A-Za-z0-9+/=]+)\)"?$/.exec(stored.trim());
  if (!match) return false;
  const salt = Buffer.from(match[1]!, 'base64');
  const expected = Buffer.from(match[2]!, 'base64');
  const actual = crypto.pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, expected.length, 'sha512');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

function sectionBounds(lines: string[], section: string): [number, number] | null {
  const start = lines.findIndex((line) => line.trim() === `[${section}]`);
  if (start === -1) return null;
  let end = lines.findIndex((line, i) => i > start && /^\[.+\]$/.test(line.trim()));
  if (end === -1) end = lines.length;
  return [start, end];
}

export function readIniValue(content: string, section: string, key: string): string | undefined {
  const lines = content.split(/\r?\n/);
  const bounds = sectionBounds(lines, section);
  if (!bounds) return undefined;
  for (let i = bounds[0] + 1; i < bounds[1]; i++) {
    const line = lines[i]!;
    const eq = line.indexOf('=');
    if (eq > 0 && line.slice(0, eq).trim() === key) return line.slice(eq + 1).trim();
  }
  return undefined;
}

/** Insère ou remplace des clés dans une section, sans toucher au reste du fichier. */
export function upsertIniValues(content: string, section: string, values: Record<string, string>): string {
  const lines = content.split(/\r?\n/);
  const bounds = sectionBounds(lines, section);
  const entries = Object.entries(values);
  if (!bounds) {
    const body = entries.map(([k, v]) => `${k}=${v}`).join('\n');
    return `${content.replace(/\s*$/, '')}\n\n[${section}]\n${body}\n`;
  }
  const remaining = new Map(entries);
  for (let i = bounds[0] + 1; i < bounds[1]; i++) {
    const line = lines[i]!;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (remaining.has(key)) {
      lines[i] = `${key}=${remaining.get(key)}`;
      remaining.delete(key);
    }
  }
  let insertAt = bounds[1];
  while (insertAt > bounds[0] + 1 && lines[insertAt - 1]!.trim() === '') insertAt--;
  lines.splice(insertAt, 0, ...[...remaining].map(([k, v]) => `${k}=${v}`));
  return lines.join('\n');
}

/**
 * Lie (ou délie, avec une chaîne vide) qBittorrent à une interface réseau. Avec l'option
 * WARP, qBittorrent est lié à « CloudflareWARP » : libtorrent n'ouvre alors ses sockets que
 * sur le tunnel (protection supplémentaire contre les fuites, et DHT fonctionnel).
 */
export function applyNetworkInterface(content: string, iface: string): string {
  return upsertIniValues(content, 'BitTorrent', {
    'Session\\Interface': iface,
    'Session\\InterfaceName': iface,
  });
}

export function initialQbtConfig(options: { username: string; password: string; torrentPort: number }): string {
  return `[BitTorrent]
Session\\DefaultSavePath=/downloads/
Session\\Port=${options.torrentPort}
Session\\QueueingSystemEnabled=true
Session\\TempPath=/downloads/.incomplete/
Session\\TempPathEnabled=false

[LegalNotice]
Accepted=true

[Network]
PortForwardingEnabled=false

[WebUI]
Address=*
ServerDomains=*
Username=${options.username}
Password_PBKDF2="${qbtPasswordHash(options.password)}"
`;
}
