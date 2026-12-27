import fs from 'node:fs';
import path from 'node:path';
import { runTool, ToolError } from './process.ts';

/** Lecture et extraction d'archives RAR, ZIP, 7z et TAR avec 7-Zip. */

/**
 * Nom du contenu d'une archive (`Film.part1.rar` → `Film`), ou null si le fichier n'est pas une
 * archive prise en charge. Seul le premier volume d'une archive découpée compte : 7-Zip trouve
 * les suivants.
 */
export function archiveBaseName(name: string): string | null {
  const volume = /^(.+)\.part(\d+)\.rar$/i.exec(name);
  if (volume) return Number(volume[2]) === 1 ? volume[1]! : null;
  return /^(.+?)\.(?:rar|(?:zip|7z)(?:\.001)?|tar)$/i.exec(name)?.[1] ?? null;
}

/** Erreur dont le message peut être montré à l'utilisateur. */
export class ArchiveError extends Error {}

const LIST_TIMEOUT_MS = 60_000;
const EXTRACT_TIMEOUT_MS = 6 * 3_600_000;
/** Mot de passe vide : 7-Zip échoue au lieu d'attendre une saisie. */
const NO_PASSWORD = '-p';

function explain(error: unknown): never {
  if (!(error instanceof ToolError)) throw error;
  if (/password|encrypted/i.test(error.message)) throw new ArchiveError('Archive protégée par un mot de passe');
  if (/missing volume|unexpected end/i.test(error.message)) throw new ArchiveError('Archive incomplète');
  throw new ArchiveError('Archive illisible ou endommagée');
}

/** Taille du contenu une fois extrait. Refuse une archive chiffrée. */
export async function archiveSize(sevenZip: string, archive: string): Promise<number> {
  const listing = await runTool(sevenZip, ['l', '-slt', '-ba', NO_PASSWORD, '--', archive], {
    timeoutMs: LIST_TIMEOUT_MS,
  }).catch(explain);
  if (/^Encrypted = \+/m.test(listing)) throw new ArchiveError('Archive protégée par un mot de passe');
  let bytes = 0;
  for (const match of listing.matchAll(/^Size = (\d+)$/gm)) bytes += Number(match[1]);
  return bytes;
}

/**
 * Retire tout ce qui n'est ni un dossier ni un fichier ordinaire. Un lien symbolique placé dans
 * une archive pourrait sinon mener hors de l'espace de l'utilisateur.
 */
async function removeSpecialFiles(dir: string): Promise<void> {
  for (const entry of await fs.promises.readdir(dir, { withFileTypes: true })) {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) await removeSpecialFiles(target);
    else if (!entry.isFile()) await fs.promises.unlink(target);
  }
}

/** Extrait une archive dans `destination` (créé) ; `onProgress` reçoit un pourcentage. */
export async function extractArchive(
  sevenZip: string,
  archive: string,
  destination: string,
  options: { signal?: AbortSignal; onProgress?: (percent: number) => void } = {},
): Promise<void> {
  await fs.promises.mkdir(destination, { recursive: true });
  await runTool(sevenZip, ['x', '-y', '-bso0', '-bsp1', NO_PASSWORD, `-o${destination}`, '--', archive], {
    timeoutMs: EXTRACT_TIMEOUT_MS,
    signal: options.signal,
    onOutput: (chunk) => {
      const percent = [...chunk.matchAll(/(\d{1,3})%/g)].at(-1)?.[1];
      if (percent) options.onProgress?.(Number(percent));
    },
  }).catch(explain);
  await removeSpecialFiles(destination);
}
