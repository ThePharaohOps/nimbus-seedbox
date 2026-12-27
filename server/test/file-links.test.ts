import { describe, expect, it } from 'vitest';
import { torrentFilesUrl } from '../../web/src/lib/file-links.ts';
import type { QbtTorrent } from '../src/services/qbittorrent.ts';
import { toTorrentDto } from '../src/services/torrent-view.ts';

/** Lien « Fichiers » d'un torrent, à partir des chemins donnés par qBittorrent. */
function link(paths: Pick<QbtTorrent, 'content_path' | 'root_path' | 'save_path'>, base = '/downloads/users/alice') {
  const relativePath = (absolute: string) =>
    absolute === base ? '' : absolute.startsWith(`${base}/`) ? absolute.slice(base.length + 1) : null;
  return torrentFilesUrl(toTorrentDto({ hash: 'a', ...paths } as QbtTorrent, { owners: new Map(), relativePath }));
}

const save_path = '/downloads/users/alice';

describe('lien d’un torrent vers la page Fichiers', () => {
  it('désigne le fichier d’un torrent sans dossier', () => {
    const paths = { content_path: `${save_path}/Film & bonus.mkv`, root_path: '', save_path };
    expect(link(paths)).toBe('/files?path=&file=Film+%26+bonus.mkv');
    expect(link(paths, '/downloads')).toBe('/files?path=users%2Falice&file=Film+%26+bonus.mkv');
  });

  it('ouvre le dossier d’un torrent qui en a un', () => {
    const root = `${save_path}/Ma Série`;
    expect(link({ content_path: root, root_path: root, save_path })).toBe('/files?path=Ma+S%C3%A9rie');
  });

  it('ouvre le dossier d’arrivée tant que le fichier se télécharge ailleurs', () => {
    expect(link({ content_path: '/downloads/.incomplete/Film.mkv', root_path: '', save_path })).toBe('/files?path=');
  });

  it('n’existe pas hors de l’espace de l’utilisateur', () => {
    expect(link({ content_path: '/downloads/Film.mkv', root_path: '', save_path: '/downloads' })).toBeNull();
  });
});
