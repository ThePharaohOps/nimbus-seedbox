import path from 'node:path';
import type { AppContext } from '../context.ts';
import { HttpError } from '../errors.ts';
import type { QbtTorrent } from './qbittorrent.ts';

/**
 * Correspondance entre les torrents et les fichiers du disque, pour ne jamais casser un partage
 * en rangeant des fichiers, ni prendre pour un reste ce qui appartient à un torrent.
 */

export interface TorrentContents {
  torrent: QbtTorrent;
  /** Chemins locaux du torrent : son dossier, son fichier, ou plusieurs s'il n'a pas de dossier. */
  paths: string[];
}

/** `target` est-il `parent`, ou quelque part dedans ? */
export const isWithin = (parent: string, target: string): boolean =>
  target === parent || target.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);

/** Fichiers d'un torrent, en chemins locaux. */
export async function torrentFilePaths(ctx: AppContext, torrent: QbtTorrent): Promise<string[]> {
  const base = ctx.files.fromQbtPath(torrent.save_path);
  if (base === null) return [];
  return (await ctx.qbt.files(torrent.hash)).map((file) => path.join(base, ...file.name.split('/')));
}

/** Contenu de tous les torrents. Exige un état à jour de qBittorrent : sans lui, on ne range rien. */
export async function torrentContents(ctx: AppContext): Promise<TorrentContents[]> {
  await ctx.sync.refresh();
  if (!ctx.sync.connected) {
    throw new HttpError(503, 'qBittorrent est momentanément indisponible', 'QBITTORRENT_DOWN');
  }
  const contents: TorrentContents[] = [];
  for (const torrent of ctx.sync.torrents.values()) {
    const base = ctx.files.fromQbtPath(torrent.save_path);
    const main = ctx.files.fromQbtPath(torrent.root_path || torrent.content_path || torrent.save_path);
    if (base === null || main === null) continue;
    if (main !== base) {
      contents.push({ torrent, paths: [main] });
      continue;
    }
    // Plusieurs fichiers sans dossier commun : ils sont posés directement dans `save_path`.
    const top = (await torrentFilePaths(ctx, torrent)).map((file) =>
      path.join(base, path.relative(base, file).split(path.sep)[0]!),
    );
    contents.push({ torrent, paths: [...new Set(top)] });
  }
  return contents;
}
