import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { AppContext } from '../context.ts';
import { transaction } from '../db.ts';
import { badRequest, conflict, forbidden } from '../errors.ts';
import type { QbtTorrent } from './qbittorrent.ts';
import { isWithin, torrentContents, torrentFilePaths } from './torrent-contents.ts';

/**
 * Rangement des fichiers : créer un dossier, renommer, déplacer. Ce qui appartient à un torrent
 * passe par qBittorrent, qui déplace lui-même les fichiers et continue de les partager ; le reste
 * est renommé directement. Les liens de partage et les positions de lecture suivent.
 */

/** qBittorrent travaille en arrière-plan : délai laissé pour voir le résultat sur le disque. */
const SETTLE_MS = 5_000;
const POLL_MS = 100;

const exists = (target: string) =>
  fs.promises.lstat(target).then(
    () => true,
    () => false,
  );

/** Vérifie un nom de fichier ou de dossier choisi par l'utilisateur. */
export function assertFileName(name: string): void {
  const valid =
    name === name.trim() &&
    name !== '' &&
    !name.startsWith('.') && // les fichiers cachés n'apparaissent pas dans l'explorateur
    !/[/\\\p{Cc}]/u.test(name) &&
    Buffer.byteLength(name) <= 255;
  if (!valid) throw badRequest('Nom invalide', 'INVALID_NAME');
}

async function assertFree(target: string): Promise<void> {
  if (await exists(target)) throw conflict('Un fichier ou un dossier porte déjà ce nom', 'ALREADY_EXISTS');
}

/** Attend qu'un déplacement confié à qBittorrent soit visible ; faux au bout du délai. */
async function waitFor(target: string): Promise<boolean> {
  for (const deadline = Date.now() + SETTLE_MS; Date.now() < deadline; await sleep(POLL_MS)) {
    if (await exists(target)) return true;
  }
  return exists(target);
}

/**
 * Déplace ce que qBittorrent a laissé derrière lui : des fichiers posés dans le dossier du
 * torrent sans en faire partie (archive extraite, sous-titres ajoutés…).
 */
async function moveLeftovers(from: string, to: string): Promise<void> {
  const entries = await fs.promises.readdir(from, { withFileTypes: true }).catch(() => null);
  if (!entries) return;
  await fs.promises.mkdir(to, { recursive: true });
  for (const entry of entries) {
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (!(await exists(target))) await fs.promises.rename(source, target);
    else if (entry.isDirectory()) await moveLeftovers(source, target);
  }
  // Reste non vide (même nom des deux côtés) : laissé en place plutôt qu'écrasé.
  await fs.promises.rmdir(from).catch(() => undefined);
}

/** Met à jour ce qui désigne un chemin : liens de partage, positions de lecture, extractions. */
export function relocateReferences(ctx: AppContext, from: string, to: string): void {
  const source = ctx.files.toRootPath(from);
  const target = ctx.files.toRootPath(to);
  const columns = [
    ['shares', 'path'],
    ['playback', 'path'],
    ['extractions', 'source'],
    ['extractions', 'destination'],
  ] as const;
  transaction(ctx.db, () => {
    for (const [table, column] of columns) {
      ctx.db
        .prepare(
          `UPDATE OR REPLACE ${table} SET ${column} = ?1 || substr(${column}, length(?2) + 1)
           WHERE ${column} = ?2 OR substr(${column}, 1, length(?2) + 1) = ?2 || '/'`,
        )
        .run(target, source);
    }
    ctx.db.prepare('UPDATE shares SET name = ? WHERE path = ?').run(path.basename(to), target);
  });
}

interface TorrentLink {
  torrent: QbtTorrent;
  /** `whole` : tout le contenu du torrent ; `part` : un fichier ou un sous-dossier. */
  scope: 'whole' | 'part';
}

/** Torrent auquel appartient un chemin (null : aucun), ou refus s'il est impossible de le ranger. */
async function linkedTorrent(ctx: AppContext, target: string): Promise<TorrentLink | null> {
  const links: TorrentLink[] = [];
  for (const { torrent, paths } of await torrentContents(ctx)) {
    if (paths.some((p) => p !== target && isWithin(target, p))) {
      throw conflict(`Ce dossier contient des torrents (${torrent.name}) : rangez-les un par un`, 'CONTAINS_TORRENTS');
    }
    if (paths.includes(target)) {
      links.push({ torrent, scope: paths.length === 1 ? 'whole' : 'part' });
    } else if (paths.some((p) => isWithin(p, target))) {
      // Dans le dossier du torrent, mais peut-être ajouté après coup (archive extraite…).
      const files = await torrentFilePaths(ctx, torrent);
      if (files.some((file) => isWithin(target, file))) links.push({ torrent, scope: 'part' });
    }
  }
  if (links.length > 1) throw conflict('Plusieurs torrents partagent ces fichiers', 'SHARED_BY_TORRENTS');
  const [link] = links;
  if (link && link.torrent.progress < 1) throw conflict("Le téléchargement n'est pas terminé");
  return link ?? null;
}

export async function createFolder(ctx: AppContext, base: string, parent: string, name: string): Promise<string> {
  assertFileName(name);
  const target = path.join(await ctx.files.resolve(base, parent), name);
  await assertFree(target);
  await fs.promises.mkdir(target);
  return target;
}

export async function renameEntry(ctx: AppContext, base: string, relative: string, name: string): Promise<string> {
  assertFileName(name);
  const source = await ctx.files.resolve(base, relative);
  if (ctx.files.isStructural(source)) throw forbidden('Ce dossier ne peut pas être renommé');
  const target = path.join(path.dirname(source), name);
  if (target === source) return target;
  await assertFree(target);

  const link = await linkedTorrent(ctx, source);
  if (link) {
    const { torrent } = link;
    const root = ctx.files.fromQbtPath(torrent.save_path)!;
    const inTorrent = (absolute: string) => path.relative(root, absolute).split(path.sep).join('/');
    const isDir = (await fs.promises.stat(source)).isDirectory();
    await ctx.qbt.renamePath(torrent.hash, isDir ? 'folder' : 'file', inTorrent(source), inTorrent(target));
    if (!(await waitFor(target))) throw conflict('qBittorrent n’a pas pu renommer ces fichiers', 'MOVE_FAILED');
    if (isDir) await moveLeftovers(source, target);
    await ctx.sync.refresh();
  } else {
    await fs.promises.rename(source, target);
  }
  relocateReferences(ctx, source, target);
  return target;
}

export async function moveEntry(ctx: AppContext, base: string, relative: string, folder: string): Promise<string> {
  const source = await ctx.files.resolve(base, relative);
  const destination = await ctx.files.resolve(base, folder);
  if (ctx.files.isStructural(source)) throw forbidden('Ce dossier ne peut pas être déplacé');
  if (!(await fs.promises.stat(destination)).isDirectory()) throw badRequest('Ce chemin n’est pas un dossier');
  if (isWithin(source, destination)) throw badRequest('Un dossier ne peut pas être déplacé dans lui-même');
  const target = path.join(destination, path.basename(source));
  if (target === source) return target;
  await assertFree(target);

  const link = await linkedTorrent(ctx, source);
  if (link) {
    const { torrent, scope } = link;
    if (scope === 'part') {
      throw conflict('Ce fichier fait partie d’un torrent : déplacez le torrent entier', 'PART_OF_TORRENT');
    }
    // Un torrent reste dans l'espace de son propriétaire, qui sinon n'y aurait plus accès.
    if (ctx.files.ownerOf(target) !== ctx.files.ownerOf(source)) {
      throw conflict('Un torrent ne peut pas changer de propriétaire', 'OWNER_CHANGE');
    }
    await ctx.qbt.setLocation([torrent.hash], ctx.files.toQbtPath(destination));
    if (!(await waitFor(target))) throw conflict('qBittorrent n’a pas pu déplacer ces fichiers', 'MOVE_FAILED');
    if ((await fs.promises.stat(target)).isDirectory()) await moveLeftovers(source, target);
    await ctx.sync.refresh();
  } else {
    await fs.promises.rename(source, target);
  }
  relocateReferences(ctx, source, target);
  return target;
}
