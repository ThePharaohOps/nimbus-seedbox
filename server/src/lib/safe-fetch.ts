import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { isPublicAddress, publicHttpUrlError } from './trackers.ts';

/**
 * Accès réseau sortant sûr pour les adresses fournies par les utilisateurs (flux RSS,
 * fichiers .torrent) : seules des adresses IP publiques sont jamais contactées.
 *
 * Un contrôle du seul nom d'hôte ne suffit pas : `127.0.0.1.nip.io` se résout en adresse
 * locale, et une redirection peut mener au réseau interne. Ici, la résolution DNS est
 * vérifiée au moment même de la connexion (pas de changement d'adresse possible entre le
 * contrôle et la connexion) et chaque redirection est revalidée.
 */

export class UnsafeUrlError extends Error {}

type LookupCallback = (
  error: NodeJS.ErrnoException | null,
  address: string | dns.LookupAddress[],
  family?: number,
) => void;

/** `lookup` pour http(s).request : refuse un nom dont une adresse au moins n'est pas publique. */
export function publicLookup(hostname: string, options: dns.LookupOptions, callback: LookupCallback): void {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, []);
    const list = addresses as dns.LookupAddress[];
    if (list.length === 0 || list.some((entry) => !isPublicAddress(entry.address))) {
      return callback(new UnsafeUrlError('adresse locale ou privée refusée'), []);
    }
    if (options.all) return callback(null, list);
    return callback(null, list[0]!.address, list[0]!.family);
  });
}

/** Vérifie qu'une URL http(s) désigne un hôte public, résolution DNS comprise. */
export async function assertPublicUrl(raw: string): Promise<void> {
  const error = publicHttpUrlError(raw);
  if (error) throw new UnsafeUrlError(error);
  const { hostname } = new URL(raw.trim());
  const host = hostname.replace(/^\[|\]$/g, '');
  const addresses = await dns.promises.lookup(host, { all: true }).catch(() => {
    throw new UnsafeUrlError('nom d’hôte introuvable');
  });
  if (addresses.length === 0 || addresses.some((entry) => !isPublicAddress(entry.address))) {
    throw new UnsafeUrlError('adresse locale ou privée refusée');
  }
}

function fileName(url: URL, disposition: string | undefined): string {
  const fromHeader =
    /filename\*=UTF-8''([^;]+)/i.exec(disposition ?? '')?.[1] ?? /filename="?([^";]+)"?/i.exec(disposition ?? '')?.[1];
  let name = 'rss.torrent';
  try {
    name = decodeURIComponent(fromHeader ?? path.posix.basename(url.pathname)) || name;
  } catch {
    /* nom mal encodé : nom par défaut */
  }
  name = name.replace(/[^\w.\- ]+/g, '_').slice(0, 200);
  return name.toLowerCase().endsWith('.torrent') ? name : `${name || 'rss'}.torrent`;
}

/**
 * Échec définitif (réponse 4xx, contenu qui n'est pas un .torrent, fichier trop gros…) :
 * inutile de réessayer. Les autres erreurs (réseau, délai, 5xx) sont passagères.
 */
export class PermanentFetchError extends Error {}

/**
 * Télécharge un fichier .torrent depuis une adresse publique : redirections revalidées
 * (3 au plus), 10 Mo au plus, 20 s au plus pour l'ensemble (connexions, redirections et
 * lecture comprises : un serveur qui envoie un octet de temps en temps est coupé),
 * contenu bencode vérifié.
 */
export async function fetchTorrentFile(
  raw: string,
  options: { maxBytes?: number; timeoutMs?: number; maxRedirects?: number } = {},
): Promise<{ name: string; data: Buffer }> {
  const maxBytes = options.maxBytes ?? 10 * 1024 * 1024;
  const signal = AbortSignal.timeout(options.timeoutMs ?? 20_000);
  let url = raw.trim();
  try {
    for (let hop = 0; hop <= (options.maxRedirects ?? 3); hop++) {
      const error = publicHttpUrlError(url);
      if (error) throw new UnsafeUrlError(error);
      const target = new URL(url);
      const response = await new Promise<http.IncomingMessage>((resolve, reject) => {
        const client = target.protocol === 'https:' ? https : http;
        const request = client.get(target, {
          lookup: publicLookup as never,
          signal,
          headers: { 'User-Agent': 'Nimbus', Accept: 'application/x-bittorrent, */*;q=0.5' },
        });
        request.on('response', resolve);
        request.on('error', reject);
      });
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400 && response.headers.location) {
        response.resume();
        url = new URL(response.headers.location, target).toString();
        continue;
      }
      if (status !== 200) {
        response.resume();
        // 4xx (hors 408 et 429) : le lien est mauvais ; le reste peut se résoudre seul.
        const permanent = status >= 400 && status < 500 && status !== 408 && status !== 429;
        throw permanent ? new PermanentFetchError(`HTTP ${status}`) : new Error(`HTTP ${status}`);
      }
      if (Number(response.headers['content-length'] ?? 0) > maxBytes) {
        response.destroy();
        throw new PermanentFetchError('fichier trop volumineux');
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of response) {
        size += (chunk as Buffer).length;
        if (size > maxBytes) {
          response.destroy();
          throw new PermanentFetchError('fichier trop volumineux');
        }
        chunks.push(chunk as Buffer);
      }
      const data = Buffer.concat(chunks);
      // Un .torrent est un dictionnaire bencode : il commence par « d ».
      if (data[0] !== 0x64) throw new PermanentFetchError('ce n’est pas un fichier .torrent');
      return { name: fileName(target, response.headers['content-disposition']), data };
    }
  } catch (error) {
    if (signal.aborted && !(error instanceof UnsafeUrlError) && !(error instanceof PermanentFetchError)) {
      throw new Error('délai dépassé');
    }
    throw error;
  }
  throw new PermanentFetchError('trop de redirections');
}

/**
 * POST vers une adresse https publique (service push d'un navigateur), sans suivre de
 * redirection. Renvoie le code de réponse ; le corps de la réponse est ignoré.
 */
export async function postToPublicUrl(
  raw: string,
  options: { headers: Record<string, string>; body: Buffer; timeoutMs?: number },
): Promise<number> {
  const error = publicHttpUrlError(raw);
  if (error) throw new UnsafeUrlError(error);
  const target = new URL(raw);
  if (target.protocol !== 'https:') throw new UnsafeUrlError('adresse https attendue');
  return new Promise<number>((resolve, reject) => {
    const request = https.request(target, {
      method: 'POST',
      lookup: publicLookup as never,
      signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
      headers: { 'User-Agent': 'Nimbus', 'Content-Length': String(options.body.length), ...options.headers },
    });
    request.on('response', (response) => {
      response.resume();
      resolve(response.statusCode ?? 0);
    });
    request.on('error', reject);
    request.end(options.body);
  });
}
