import type { AppContext } from '../context.ts';
import { HttpError, badRequest } from '../errors.ts';
import { PermanentFetchError, UnsafeUrlError, assertPublicUrl, fetchTorrentFile } from '../lib/safe-fetch.ts';
import { magnetSourcesError } from '../lib/trackers.ts';
import type { AuthUser } from '../plugins/auth.ts';
import { QbtError } from './qbittorrent.ts';
import { categoryFor } from './users.ts';

/**
 * Ajout de torrents pour un utilisateur, commun à la page Torrents et au RSS : quota,
 * catégorie et dossier de l'utilisateur, journal d'audit.
 */

export const MAGNET_RE = /^magnet:\?(?:.*&)?xt=urn:bt(?:ih|mh):[a-z0-9]+/i;

/** Lève une erreur 400 lisible si `value` n'est pas un lien magnet acceptable. */
export function assertMagnet(value: string): void {
  // Seuls les liens magnet sont acceptés depuis l'interface : une URL http(s) ferait
  // télécharger à qBittorrent une ressource arbitraire depuis le réseau interne (SSRF).
  if (value.length > 8192 || !MAGNET_RE.test(value)) {
    throw badRequest('Lien invalide : seuls les liens magnet (magnet:?xt=urn:btih:…) sont acceptés', 'INVALID_MAGNET');
  }
  // Les trackers et sources contenus dans le lien ne doivent pas viser le réseau interne.
  const sourceError = magnetSourcesError(value);
  if (sourceError) throw badRequest(`Lien magnet refusé, ${sourceError}`, 'INVALID_MAGNET');
}

/** Espace occupé par les torrents d'un utilisateur. */
export function usedBytes(ctx: AppContext, username: string): number {
  return ctx.sync.list(categoryFor(username)).reduce((sum, t) => sum + (t.size ?? 0), 0);
}

export function quotaReached(ctx: AppContext, user: Pick<AuthUser, 'username' | 'quotaBytes'>): boolean {
  return user.quotaBytes !== null && usedBytes(ctx, user.username) >= user.quotaBytes;
}

export function assertQuota(ctx: AppContext, user: Pick<AuthUser, 'username' | 'quotaBytes'>): void {
  if (quotaReached(ctx, user)) {
    throw new HttpError(
      403,
      'Quota de stockage atteint : supprimez des torrents pour en ajouter de nouveaux',
      'QUOTA_EXCEEDED',
    );
  }
}

/** Catégorie qBittorrent et dossier (vu par qBittorrent) de l'utilisateur, créés au besoin. */
export async function userTarget(ctx: AppContext, username: string): Promise<{ category: string; savePath: string }> {
  const category = categoryFor(username);
  const savePath = ctx.files.toQbtPath(await ctx.files.ensureUserDir(username));
  await ctx.qbt.ensureCategory(category, savePath);
  return { category, savePath };
}

/**
 * Ajoute des torrents dans l'espace de l'utilisateur. Les URL doivent avoir été validées
 * par l'appelant (liens magnet, ou adresses http(s) publiques pour le RSS).
 */
export async function addTorrentsForUser(
  ctx: AppContext,
  user: AuthUser,
  input: { urls: string[]; files: { name: string; data: Buffer }[]; stopped: boolean; sequential: boolean },
  meta: { ip: string | null; source?: 'rss' },
): Promise<{ added: number; failed: number }> {
  const count = input.urls.length + input.files.length;
  if (count === 0) throw badRequest('Ajoutez au moins un lien magnet ou un fichier .torrent');
  if (count > 50) throw badRequest('50 torrents maximum par ajout');
  assertQuota(ctx, user);

  const { category, savePath } = await userTarget(ctx, user.username);
  let result: { added: number; failed: number };
  try {
    result = await ctx.qbt.addTorrents({
      urls: input.urls,
      files: input.files,
      savePath,
      category,
      stopped: input.stopped,
      sequential: input.sequential,
      firstLastPiecePrio: input.sequential,
    });
  } catch (error) {
    if (error instanceof QbtError && error.status === 415) {
      throw badRequest('Ce fichier .torrent est invalide ou corrompu', 'INVALID_TORRENT');
    }
    throw error;
  }
  if (result.added === 0) {
    throw badRequest('qBittorrent a refusé ces torrents (déjà présents ou invalides)', 'ADD_FAILED');
  }
  ctx.audit.record({
    action: 'torrent.added',
    userId: user.id,
    username: user.username,
    ip: meta.ip,
    details: { count: result.added, failed: result.failed, ...(meta.source ? { source: meta.source } : {}) },
  });
  await ctx.sync.refresh();
  return result;
}

/**
 * Ajoute un torrent à partir d'un lien venu d'un flux RSS (lien magnet ou fichier .torrent),
 * sans jamais laisser qBittorrent contacter le réseau interne :
 * - lien magnet : format et sources (trackers) vérifiés ;
 * - .torrent avec WARP ou un VPN : adresse vérifiée (DNS compris), puis téléchargée par
 *   qBittorrent à travers le tunnel, pour que l'IP du serveur reste masquée (avec WARP, son
 *   pare-feu interdit en outre à qBittorrent de joindre les réseaux locaux) ;
 * - .torrent sans tunnel : téléchargé par le panneau lui-même (adresses publiques
 *   uniquement, DNS contrôlé à la connexion, redirections revalidées), puis transmis à
 *   qBittorrent sous forme de fichier.
 *
 * Erreurs : INVALID_URL (lien refusé), FETCH_REJECTED (échec définitif : 4xx, pas un
 * .torrent…), FETCH_FAILED (échec passager : réseau, délai, 5xx).
 */
export async function addTorrentFromUrl(
  ctx: AppContext,
  user: AuthUser,
  url: string,
  options: { stopped: boolean },
  meta: { ip: string | null; source?: 'rss' },
): Promise<{ added: number; failed: number }> {
  const input = { urls: [] as string[], files: [] as { name: string; data: Buffer }[], ...options, sequential: false };
  if (url.toLowerCase().startsWith('magnet:')) {
    assertMagnet(url);
    input.urls.push(url);
  } else {
    assertQuota(ctx, user); // inutile de télécharger le fichier si l'ajout sera refusé
    try {
      if (ctx.config.privacy.mode !== 'none') {
        await assertPublicUrl(url);
        input.urls.push(url);
      } else {
        input.files.push(await fetchTorrentFile(url));
      }
    } catch (error) {
      const reason = (error as Error).message;
      if (error instanceof UnsafeUrlError) throw badRequest(`Lien refusé : ${reason}`, 'INVALID_URL');
      const code = error instanceof PermanentFetchError ? 'FETCH_REJECTED' : 'FETCH_FAILED';
      throw new HttpError(502, `Téléchargement du fichier .torrent impossible : ${reason}`, code);
    }
  }
  return addTorrentsForUser(ctx, user, input, meta);
}
