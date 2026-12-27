import fs from 'node:fs';
import path from 'node:path';
import type { AppContext } from '../context.ts';
import { fileKind, type FileKind } from '../lib/http-file.ts';
import { isWithin, torrentContents } from './torrent-contents.ts';

/**
 * Analyse de l'espace disque d'un utilisateur (ou de tout le serveur) : répartition par type,
 * plus gros fichiers, et restes, c'est-à-dire les fichiers qui n'appartiennent à aucun torrent.
 * Rien n'est supprimé ici : l'interface propose, l'utilisateur choisit.
 */

export interface StorageItem {
  /** Chemin relatif à l'espace analysé. */
  path: string;
  name: string;
  isDir: boolean;
  kind: FileKind | 'folder';
  size: number;
  mtime: number;
}

export interface StorageReport {
  totalBytes: number;
  files: number;
  byKind: { kind: FileKind; bytes: number; files: number }[];
  largest: StorageItem[];
  orphans: StorageItem[];
  /** Arborescence trop grande : l'analyse s'est arrêtée en route. */
  truncated: boolean;
}

const LARGEST = 20;
const MAX_ORPHANS = 500;
const MAX_FILES = 200_000;

interface FolderTotal {
  size: number;
  mtime: number;
}

export async function analyzeStorage(ctx: AppContext, base: string): Promise<StorageReport> {
  const contents = await torrentContents(ctx);
  const kept = contents.flatMap((content) => content.paths);
  // Ce qui a été extrait d'un torrent encore présent sert toujours.
  for (const { source, destination } of ctx.extractor.outputs()) {
    if (fs.existsSync(source) && kept.some((p) => isWithin(p, source))) kept.push(destination);
  }
  const root = await fs.promises.realpath(base);
  const kinds = new Map<FileKind, { bytes: number; files: number }>();
  const report: StorageReport = {
    totalBytes: 0,
    files: 0,
    byKind: [],
    largest: [],
    orphans: [],
    truncated: false,
  };

  const item = (absolute: string, isDir: boolean, total: FolderTotal): StorageItem => ({
    path: path.relative(root, absolute).split(path.sep).join('/'),
    name: path.basename(absolute),
    isDir,
    kind: isDir ? 'folder' : fileKind(path.basename(absolute)),
    ...total,
  });

  const keepLargest = (entry: StorageItem) => {
    if (report.largest.length === LARGEST && entry.size <= report.largest.at(-1)!.size) return;
    report.largest.push(entry);
    report.largest.sort((a, b) => b.size - a.size);
    report.largest.length = Math.min(report.largest.length, LARGEST);
  };

  /** Parcourt un dossier. `candidate` : cherche des restes (faux dans un torrent ou un reste). */
  const walk = async (dir: string, candidate: boolean): Promise<FolderTotal> => {
    const total: FolderTotal = { size: 0, mtime: 0 };
    const entries = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (report.files >= MAX_FILES) {
        report.truncated = true;
        break;
      }
      // Les liens symboliques n'occupent rien ; les fichiers cachés sont ceux des outils.
      if (entry.isSymbolicLink() || entry.name.startsWith('.')) continue;
      const absolute = path.join(dir, entry.name);
      const isDir = entry.isDirectory();
      if (!isDir && !entry.isFile()) continue;

      const belongs = candidate && kept.some((p) => isWithin(p, absolute));
      // Dossier du panneau, ou qui contient des torrents parmi d'autres fichiers : à fouiller.
      const mixed =
        candidate && !belongs && isDir && (ctx.files.isStructural(absolute) || kept.some((p) => isWithin(absolute, p)));
      const orphan = candidate && !belongs && !mixed;
      let size: FolderTotal;
      if (isDir) {
        size = await walk(absolute, mixed);
        // Dossier vide : sa propre date.
        if (size.mtime === 0) size.mtime = Math.floor((await fs.promises.stat(absolute)).mtimeMs);
      } else {
        const stat = await fs.promises.stat(absolute).catch(() => null);
        if (!stat) continue;
        size = { size: stat.size, mtime: Math.floor(stat.mtimeMs) };
        const kind = fileKind(entry.name);
        const sum = kinds.get(kind) ?? { bytes: 0, files: 0 };
        kinds.set(kind, { bytes: sum.bytes + stat.size, files: sum.files + 1 });
        report.files++;
        report.totalBytes += stat.size;
        keepLargest(item(absolute, false, size));
      }
      if (orphan) report.orphans.push(item(absolute, isDir, size));
      total.size += size.size;
      total.mtime = Math.max(total.mtime, size.mtime);
    }
    return total;
  };

  await walk(root, true);
  report.byKind = [...kinds].map(([kind, sum]) => ({ kind, ...sum })).sort((a, b) => b.bytes - a.bytes);
  report.orphans.sort((a, b) => b.size - a.size);
  report.orphans.length = Math.min(report.orphans.length, MAX_ORPHANS);
  return report;
}
