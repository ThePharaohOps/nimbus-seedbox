/**
 * Propriété des torrents. Chaque utilisateur a sa catégorie qBittorrent (`seedbox-<nom>`) ;
 * les applications connectées (Sonarr, Radarr…) y créent des sous-catégories
 * (`seedbox-<nom>/tv`). Un torrent appartient au propriétaire de sa catégorie racine.
 * Les noms d'utilisateur ne contiennent jamais « / » (USERNAME_RE).
 */

const PREFIX = 'seedbox-';

export const categoryFor = (username: string): string => `${PREFIX}${username}`;

/** Catégorie racine : `seedbox-alice/tv` → `seedbox-alice`. */
export const rootCategory = (category: string | undefined): string => (category ?? '').split('/', 1)[0]!;

export const ownsCategory = (username: string, category: string | undefined): boolean =>
  rootCategory(category) === categoryFor(username);

/** Propriétaire d'une catégorie : `seedbox-alice/tv` → `alice` (null hors des catégories du panneau). */
export function ownerOf(category: string | undefined): string | null {
  const root = rootCategory(category);
  return root.startsWith(PREFIX) && root.length > PREFIX.length ? root.slice(PREFIX.length) : null;
}

/** Nom d'une catégorie d'application, sans « / » ni caractère de contrôle. */
export const APP_CATEGORY_RE = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,63}$/u;

export const appCategoryFor = (username: string, name: string): string => `${categoryFor(username)}/${name}`;

/** Catégorie vue par l'application : `seedbox-alice/tv` → `tv`, `seedbox-alice` → ``. */
export function appCategoryOf(username: string, category: string | undefined): string {
  const prefix = `${categoryFor(username)}/`;
  return category?.startsWith(prefix) ? category.slice(prefix.length) : '';
}
