import type { Torrent } from './types.ts';

/**
 * Page Fichiers d'un torrent : son dossier s'il en a un, sinon le dossier qui contient son
 * unique fichier, avec le nom de ce fichier pour n'afficher que lui. Null si le torrent est
 * hors de l'espace de l'utilisateur.
 */
export function torrentFilesUrl({ path, folder }: Pick<Torrent, 'path' | 'folder'>): string | null {
  if (folder === null) return null;
  const params = new URLSearchParams({ path: folder });
  const prefix = folder ? `${folder}/` : '';
  if (path?.startsWith(prefix)) {
    const name = path.slice(prefix.length);
    if (name && !name.includes('/')) params.set('file', name);
  }
  return `/files?${params}`;
}

/** Page Fichiers ouverte sur le dossier d'un fichier, qui y est affiché seul ou lu aussitôt. */
export function fileUrlInFolder(path: string, param: 'file' | 'play'): string {
  const cut = path.lastIndexOf('/');
  return `/files?${new URLSearchParams({ path: path.slice(0, Math.max(0, cut)), [param]: path.slice(cut + 1) })}`;
}
