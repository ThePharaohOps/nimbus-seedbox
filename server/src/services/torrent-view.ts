import { labelsOf } from './labels.ts';
import { rootCategory } from './ownership.ts';
import type { QbtTorrent } from './qbittorrent.ts';

export const TORRENT_STATUSES = [
  'downloading',
  'metadata',
  'stalled',
  'queued',
  'seeding',
  'completed',
  'paused',
  'checking',
  'moving',
  'error',
  'unknown',
] as const;

export type TorrentStatus = (typeof TORRENT_STATUSES)[number];

/** Identifiant d'un torrent : empreinte v1 (SHA-1) ou v2 (SHA-256), en minuscules. */
export const HASH_RE = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;

/** Torrent arrêté par l'utilisateur (« stopped » depuis qBittorrent 5, « paused » avant). */
export const isStopped = (state: string): boolean => state.startsWith('stopped') || state.startsWith('paused');

/** Regroupe les ~20 états de qBittorrent (v4 et v5) en statuts lisibles. */
export function statusOf(state: string): TorrentStatus {
  switch (state) {
    case 'downloading':
    case 'forcedDL':
    case 'allocating':
      return 'downloading';
    case 'metaDL':
    case 'forcedMetaDL':
      return 'metadata';
    case 'stalledDL':
      return 'stalled';
    case 'queuedDL':
    case 'queuedUP':
      return 'queued';
    case 'uploading':
    case 'forcedUP':
    case 'stalledUP':
      return 'seeding';
    case 'stoppedUP':
    case 'pausedUP':
      return 'completed';
    case 'stoppedDL':
    case 'pausedDL':
      return 'paused';
    case 'checkingUP':
    case 'checkingDL':
    case 'checkingResumeData':
      return 'checking';
    case 'moving':
      return 'moving';
    case 'error':
    case 'missingFiles':
      return 'error';
    default:
      return 'unknown';
  }
}

export interface TorrentDto {
  hash: string;
  name: string;
  size: number;
  totalSize: number;
  progress: number;
  dlSpeed: number;
  upSpeed: number;
  eta: number | null;
  state: string;
  status: TorrentStatus;
  ratio: number;
  uploaded: number;
  downloaded: number;
  amountLeft: number;
  seeds: number;
  seedsTotal: number;
  peers: number;
  peersTotal: number;
  addedOn: number;
  completedOn: number | null;
  owner: string | null;
  /** Chemin du contenu, relatif à l'espace de fichiers de l'utilisateur courant. */
  path: string | null;
  /** Dossier à ouvrir dans l'explorateur (racine du torrent ou dossier parent du fichier). */
  folder: string | null;
  tracker: string | null;
  labels: string[];
  sequential: boolean;
  isPrivate: boolean | null;
  availability: number;
}

function trackerHost(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname || null;
  } catch {
    return null;
  }
}

const ETA_INFINITY = 8_640_000;

export function toTorrentDto(
  t: QbtTorrent,
  options: { owners: Map<string, string>; relativePath: (absolute: string) => string | null },
): TorrentDto {
  return {
    hash: t.hash,
    name: t.name ?? t.hash,
    size: t.size ?? 0,
    totalSize: t.total_size ?? t.size ?? 0,
    progress: t.progress ?? 0,
    dlSpeed: t.dlspeed ?? 0,
    upSpeed: t.upspeed ?? 0,
    eta: t.eta && t.eta > 0 && t.eta < ETA_INFINITY ? t.eta : null,
    state: t.state ?? 'unknown',
    status: statusOf(t.state ?? ''),
    ratio: t.ratio ?? 0,
    uploaded: t.uploaded ?? 0,
    downloaded: t.downloaded ?? 0,
    amountLeft: t.amount_left ?? 0,
    seeds: t.num_seeds ?? 0,
    seedsTotal: t.num_complete ?? 0,
    peers: t.num_leechs ?? 0,
    peersTotal: t.num_incomplete ?? 0,
    addedOn: (t.added_on ?? 0) * 1000,
    completedOn: t.completion_on && t.completion_on > 0 ? t.completion_on * 1000 : null,
    owner: options.owners.get(rootCategory(t.category)) ?? null,
    path: t.content_path ? options.relativePath(t.content_path) : null,
    folder: t.root_path || t.save_path ? options.relativePath(t.root_path || t.save_path) : null,
    tracker: trackerHost(t.tracker),
    labels: labelsOf(t),
    sequential: Boolean(t.seq_dl),
    isPrivate: t.private ?? null,
    availability: t.availability ?? 0,
  };
}
