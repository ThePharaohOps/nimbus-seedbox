import net from 'node:net';

/**
 * Validation des URL de trackers et de sources. qBittorrent contacte ces adresses depuis le
 * serveur : sans contrôle, un utilisateur pourrait lui faire interroger des services internes
 * (SSRF) — le panneau, l'hôte Docker, le réseau local… qBittorrent, lui, accepte n'importe
 * quelle chaîne : la validation doit se faire ici.
 */

const blocked = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(address, prefix, 'ipv4');
}
for (const [address, prefix] of [
  ['::', 96], // non spécifiée, bouclage et IPv4 « compatible » (::a.b.c.d)
  ['64:ff9b::', 96], // NAT64 : embarque une IPv4 (éventuellement privée)
  ['64:ff9b:1::', 48],
  ['2001::', 32], // Teredo
  ['2002::', 16], // 6to4
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  blocked.addSubnet(address, prefix, 'ipv6');
}

/** Adresse IP publique (ni locale, ni privée, ni réservée), IPv4 mappée en IPv6 comprise. */
export function isPublicAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  if (family !== 6) return false;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  if (mapped) return !blocked.check(mapped, 'ipv4');
  return !blocked.check(address, 'ipv6');
}

const TRACKER_SCHEMES = new Set(['http:', 'https:', 'udp:', 'ws:', 'wss:']);
const LOCAL_SUFFIXES = ['.localhost', '.local', '.localdomain', '.internal', '.lan', '.home.arpa'];

/** Raison du refus si l'hôte n'est pas une adresse publique, sinon null. */
function hostError(url: URL): string | null {
  let host: string;
  try {
    // Les schémas « non spéciaux » (udp:, ws:…) ne normalisent pas les IPv4 abrégées
    // (« 127.1 », « 0x7f.1 ») : on repasse par http:// pour obtenir la forme canonique.
    host = new URL(`http://${url.host}`).hostname.toLowerCase();
  } catch {
    return 'nom d’hôte invalide';
  }
  host = host.replace(/^\[|\]$/g, '');
  if (!host) return 'nom d’hôte manquant';
  const family = net.isIP(host);
  if (family === 4 && blocked.check(host, 'ipv4')) return 'adresse locale ou privée refusée';
  if (family === 6 && blocked.check(host, 'ipv6')) return 'adresse locale ou privée refusée';
  if (family === 0) {
    if (!host.includes('.')) return 'nom d’hôte non public refusé';
    if (host === 'localhost' || LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix)))
      return 'nom d’hôte local refusé';
  }
  return null;
}

/** Raison du refus d'une URL de tracker, ou null si elle est acceptable. */
export function trackerUrlError(raw: string): string | null {
  const value = raw.trim();
  if (!value) return 'URL vide';
  if (value.length > 2048) return 'URL trop longue (2048 caractères maximum)';
  if (/[\s|]/.test(value)) return 'l’URL ne doit contenir ni espace ni « | »';
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'URL invalide';
  }
  if (!TRACKER_SCHEMES.has(url.protocol)) return 'protocole non pris en charge (http, https, udp ou wss)';
  return hostError(url);
}

/**
 * Raison du refus d'une URL web (flux RSS, fichier .torrent d'un flux), ou null : http(s)
 * uniquement et hôte public, pour que qBittorrent ne soit jamais envoyé sur le réseau interne.
 */
export function publicHttpUrlError(raw: string): string | null {
  const value = raw.trim();
  if (!value) return 'URL vide';
  if (value.length > 2048) return 'URL trop longue (2048 caractères maximum)';
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'URL invalide';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'seules les adresses http(s) sont acceptées';
  return hostError(url);
}

/**
 * Vérifie les adresses contenues dans un lien magnet (trackers « tr », sources « ws », « as »,
 * « xs »). Seules les URL réseau sont contrôlées : les autres valeurs (URN…) sont ignorées
 * par qBittorrent comme par nous.
 */
export function magnetSourcesError(magnet: string): string | null {
  const query = magnet.slice(magnet.indexOf('?') + 1);
  const params = new URLSearchParams(query);
  for (const key of ['tr', 'ws', 'as', 'xs']) {
    for (const value of params.getAll(key)) {
      let url: URL;
      try {
        url = new URL(value);
      } catch {
        continue;
      }
      if (!TRACKER_SCHEMES.has(url.protocol)) continue;
      const error = hostError(url);
      if (error) return `${key === 'tr' ? 'tracker' : 'source'} « ${value.slice(0, 80)} » : ${error}`;
    }
  }
  return null;
}
