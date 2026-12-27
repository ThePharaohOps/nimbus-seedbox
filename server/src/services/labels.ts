import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { QbtTorrent } from './qbittorrent.ts';

/**
 * Étiquettes des torrents, enregistrées comme « tags » de qBittorrent. Chacun ne voit que celles
 * de ses torrents ; une étiquette que plus aucun torrent ne porte disparaît.
 */

/** La virgule sépare les tags dans l'API de qBittorrent. */
export const LabelName = z
  .string()
  .trim()
  .regex(/^[^,\p{Cc}]{1,40}$/u, 'Étiquette invalide (1 à 40 caractères, sans virgule)');

export const labelsOf = (torrent: Pick<QbtTorrent, 'tags'>): string[] =>
  (torrent.tags ?? '')
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);

export async function updateLabels(
  ctx: AppContext,
  hashes: string[],
  changes: { add: string[]; remove: string[] },
): Promise<void> {
  const { qbt, sync } = ctx;
  if (changes.add.length) await qbt.addTags(hashes, changes.add);
  if (changes.remove.length) await qbt.removeTags(hashes, changes.remove);
  await sync.refresh();
  if (!sync.connected || changes.remove.length === 0) return;
  const used = new Set([...sync.torrents.values()].flatMap(labelsOf));
  const unused = changes.remove.filter((label) => !used.has(label));
  if (unused.length) await qbt.deleteTags(unused).catch(() => undefined);
}
