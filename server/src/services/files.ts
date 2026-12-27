import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { forbidden, notFound, badRequest } from '../errors.ts';
import { fileKind, type FileKind } from '../lib/http-file.ts';
import type { ZipEntry } from '../lib/zip.ts';

export interface FileEntry {
  name: string;
  path: string;
  type: 'file' | 'dir';
  kind: FileKind | 'folder';
  size: number;
  mtime: number;
}

const execFileAsync = promisify(execFile);
const DISK_CACHE_MS = 15_000;

/**
 * Chemin absolu sans lien symbolique, même s'il n'existe pas encore : le plus proche
 * ancêtre existant est résolu, puis la fin du chemin y est rattachée telle quelle.
 */
function realpathDeep(target: string): string {
  const absolute = path.resolve(target);
  let existing = absolute;
  for (;;) {
    try {
      return path.join(fs.realpathSync(existing), path.relative(existing, absolute));
    } catch {
      const parent = path.dirname(existing);
      if (parent === existing) return absolute;
      existing = parent;
    }
  }
}

const isInside = (root: string, target: string) => target === root || target.startsWith(root + path.sep);

/**
 * Accès au système de fichiers, confiné. Chaque utilisateur ne voit que son dossier
 * (`<téléchargements>/users/<nom>`) ; un administrateur voit toute l'arborescence.
 * Toute résolution de chemin est vérifiée lexicalement PUIS après résolution des liens
 * symboliques, pour empêcher toute sortie du dossier autorisé.
 */
export class FileService {
  readonly root: string;
  /** Racine des téléchargements vue par qBittorrent (identique en production). */
  readonly qbtRoot: string;

  constructor(root: string, qbtRoot?: string) {
    // La racine est résolue comme les chemins qu'on y vérifie (liens symboliques compris) :
    // sinon, un dossier de téléchargements atteint par un lien (montage, /var → /private/var
    // sur macOS) ferait échouer les comparaisons et fausserait les chemins envoyés à qBittorrent.
    this.root = realpathDeep(root);
    this.qbtRoot = qbtRoot ? path.posix.resolve(qbtRoot) : this.root;
  }

  /** Chemin local → chemin vu par qBittorrent. */
  toQbtPath(local: string): string {
    const rel = path.relative(this.root, path.resolve(local));
    return rel ? path.posix.join(this.qbtRoot, ...rel.split(path.sep)) : this.qbtRoot;
  }

  /** Chemin rapporté par qBittorrent → chemin local (null s'il est hors des téléchargements). */
  fromQbtPath(remote: string): string | null {
    const normalized = path.posix.resolve(remote);
    if (normalized !== this.qbtRoot && !normalized.startsWith(`${this.qbtRoot}/`)) return null;
    return path.join(this.root, ...path.posix.relative(this.qbtRoot, normalized).split('/'));
  }

  userDir(username: string): string {
    return path.join(this.root, 'users', username);
  }

  baseFor(user: { username: string; role: string }): string {
    return user.role === 'admin' ? this.root : this.userDir(user.username);
  }

  async ensureUserDir(username: string): Promise<string> {
    const dir = this.userDir(username);
    await fs.promises.mkdir(dir, { recursive: true });
    return dir;
  }

  /** Convertit un chemin relatif fourni par le client en chemin absolu sûr (doit exister). */
  async resolve(base: string, relative: string): Promise<string> {
    if (relative.includes('\0')) throw badRequest('Chemin invalide');
    const normalized = path.posix.normalize(`/${relative.replace(/\\/g, '/')}`);
    const candidate = path.join(base, normalized);
    if (!isInside(base, candidate)) throw forbidden('Chemin hors de votre espace');
    let real: string;
    let realBase: string;
    try {
      [real, realBase] = await Promise.all([fs.promises.realpath(candidate), fs.promises.realpath(base)]);
    } catch {
      throw notFound('Fichier ou dossier introuvable');
    }
    if (!isInside(realBase, real)) throw forbidden('Chemin hors de votre espace');
    return real;
  }

  /** Chemin relatif (style POSIX) d'un chemin absolu, ou null s'il est hors de `base`. */
  relative(base: string, absolute: string): string | null {
    const resolved = path.resolve(absolute);
    if (!isInside(base, resolved)) return null;
    return path.relative(base, resolved).split(path.sep).join('/');
  }

  /** Chemin relatif au dossier des téléchargements : le même pour tous, quel que soit l'espace affiché. */
  toRootPath(absolute: string): string {
    return path.relative(this.root, absolute).split(path.sep).join('/');
  }

  /** Racine, dossier `users` ou espace d'un utilisateur : ni renommés ni déplacés. */
  isStructural(absolute: string): boolean {
    const users = path.join(this.root, 'users');
    return absolute === this.root || absolute === users || path.dirname(absolute) === users;
  }

  /** Compte à qui appartient un chemin (`<téléchargements>/users/<nom>/…`), ou null. */
  ownerOf(absolute: string): string | null {
    const [users, name] = this.toRootPath(absolute).split('/');
    return users === 'users' && name ? name : null;
  }

  async list(base: string, relative: string, showHidden = false): Promise<{ path: string; entries: FileEntry[] }> {
    await fs.promises.mkdir(base, { recursive: true });
    const dir = await this.resolve(base, relative);
    const stat = await fs.promises.stat(dir);
    if (!stat.isDirectory()) throw badRequest('Ce chemin n’est pas un dossier');
    const realBase = await fs.promises.realpath(base);
    const dirents = await fs.promises.readdir(dir, { withFileTypes: true });
    const entries: FileEntry[] = [];
    await Promise.all(
      dirents.map(async (dirent) => {
        if (!showHidden && dirent.name.startsWith('.')) return;
        const abs = path.join(dir, dirent.name);
        try {
          const real = dirent.isSymbolicLink() ? await fs.promises.realpath(abs) : abs;
          if (!isInside(realBase, real)) return;
          const st = await fs.promises.stat(real);
          const isDir = st.isDirectory();
          if (!isDir && !st.isFile()) return;
          entries.push({
            name: dirent.name,
            path: path.relative(realBase, abs).split(path.sep).join('/'),
            type: isDir ? 'dir' : 'file',
            kind: isDir ? 'folder' : fileKind(dirent.name),
            size: isDir ? 0 : st.size,
            mtime: Math.floor(st.mtimeMs),
          });
        } catch {
          /* lien cassé ou fichier supprimé pendant la lecture */
        }
      }),
    );
    const collator = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });
    entries.sort((a, b) => (a.type === b.type ? collator.compare(a.name, b.name) : a.type === 'dir' ? -1 : 1));
    return { path: path.relative(realBase, dir).split(path.sep).join('/'), entries };
  }

  /** Parcourt récursivement un dossier pour l'archivage ZIP (liens symboliques sortants ignorés). */
  async *walk(base: string, dir: string, prefix: string, limit = 200_000): AsyncGenerator<ZipEntry> {
    const realBase = await fs.promises.realpath(base);
    let count = 0;
    const stack: { abs: string; name: string }[] = [{ abs: dir, name: prefix }];
    while (stack.length) {
      const current = stack.pop()!;
      const stat = await fs.promises.stat(current.abs);
      yield { name: current.name, isDir: true, size: 0, mtime: stat.mtime };
      let dirents: fs.Dirent[];
      try {
        dirents = await fs.promises.readdir(current.abs, { withFileTypes: true });
      } catch {
        continue;
      }
      dirents.sort((a, b) => a.name.localeCompare(b.name));
      for (const dirent of dirents) {
        if (++count > limit) throw badRequest('Dossier trop volumineux pour une archive');
        const abs = path.join(current.abs, dirent.name);
        try {
          const real = dirent.isSymbolicLink() ? await fs.promises.realpath(abs) : abs;
          if (!isInside(realBase, real)) continue;
          const st = await fs.promises.stat(real);
          const name = `${current.name}/${dirent.name}`;
          if (st.isDirectory()) {
            if (dirent.isSymbolicLink()) continue; // évite les boucles
            stack.push({ abs: real, name });
          } else if (st.isFile()) {
            yield { name, absPath: real, isDir: false, size: st.size, mtime: st.mtime };
          }
        } catch {
          /* ignoré */
        }
      }
    }
  }

  async remove(base: string, relative: string): Promise<string> {
    const target = await this.resolve(base, relative);
    const realBase = await fs.promises.realpath(base);
    const protectedPaths = new Set([realBase, this.root, path.join(this.root, 'users')]);
    if (protectedPaths.has(target)) throw forbidden('Ce dossier ne peut pas être supprimé');
    await fs.promises.rm(target, { recursive: true, force: false });
    return target;
  }

  #diskCache: { at: number; value: { total: number; free: number } } | null = null;

  /**
   * Espace disque du dossier des téléchargements (mis en cache quelques secondes).
   *
   * `fs.statfs` multiplie les blocs par `f_bsize` (taille de transfert optimale), alors que
   * le noyau les compte en `f_frsize`. Les deux sont égaux sur ext4 ou XFS, mais pas sur
   * les systèmes FUSE et virtiofs (mergerfs, rclone, Docker Desktop…) : le total peut y
   * être gonflé d'un facteur 256. `df -P`, qui s'appuie sur statvfs, donne la bonne valeur ;
   * statfs ne sert qu'en repli.
   */
  async disk(): Promise<{ total: number; free: number }> {
    const now = Date.now();
    if (this.#diskCache && now - this.#diskCache.at < DISK_CACHE_MS) return this.#diskCache.value;
    const value = (await this.#diskFromDf().catch(() => null)) ?? (await this.#diskFromStatfs());
    this.#diskCache = { at: now, value };
    return value;
  }

  async #diskFromDf(): Promise<{ total: number; free: number } | null> {
    const { stdout } = await execFileAsync('df', ['-Pk', this.root], { timeout: 5000 });
    // Seconde ligne : système de fichiers, blocs de 1 Kio, utilisés, disponibles, capacité, montage.
    const match = /\s(\d+)\s+(\d+)\s+(\d+)\s+\d+%\s/.exec(stdout.split('\n')[1] ?? '');
    if (!match) return null;
    return { total: Number(match[1]) * 1024, free: Number(match[3]) * 1024 };
  }

  async #diskFromStatfs(): Promise<{ total: number; free: number }> {
    try {
      const stat = await fs.promises.statfs(this.root);
      return { total: stat.blocks * stat.bsize, free: stat.bavail * stat.bsize };
    } catch {
      return { total: 0, free: 0 };
    }
  }
}
