import {
  ArrowDown,
  ArrowUp,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  Clock,
  FolderInput,
  Hourglass,
  LoaderCircle,
  Pause,
  RefreshCw,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '../../lib/cn.ts';
import type { TorrentStatus } from '../../lib/types.ts';

type Tone = 'dl' | 'ul' | 'good' | 'warning' | 'critical' | 'neutral' | 'brand';

export const STATUS_META: Record<TorrentStatus, { label: string; icon: LucideIcon; tone: Tone; spin?: boolean }> = {
  downloading: { label: 'Téléchargement', icon: ArrowDown, tone: 'dl' },
  metadata: { label: 'Métadonnées', icon: LoaderCircle, tone: 'dl', spin: true },
  stalled: { label: 'En attente de pairs', icon: Hourglass, tone: 'warning' },
  queued: { label: 'En file d’attente', icon: Clock, tone: 'neutral' },
  seeding: { label: 'En partage', icon: ArrowUp, tone: 'ul' },
  completed: { label: 'Terminé', icon: CircleCheck, tone: 'good' },
  paused: { label: 'En pause', icon: Pause, tone: 'neutral' },
  checking: { label: 'Vérification', icon: RefreshCw, tone: 'brand', spin: true },
  moving: { label: 'Déplacement', icon: FolderInput, tone: 'brand' },
  error: { label: 'Erreur', icon: CircleAlert, tone: 'critical' },
  unknown: { label: 'Inconnu', icon: CircleHelp, tone: 'neutral' },
};

const iconTone: Record<Tone, string> = {
  dl: 'text-dl',
  ul: 'text-ul',
  good: 'text-good',
  warning: 'text-warning',
  critical: 'text-critical',
  neutral: 'text-ink-3',
  brand: 'text-brand-ink',
};

const chipTone: Record<Tone, string> = {
  dl: 'bg-dl/10 ring-dl/20',
  ul: 'bg-ul/10 ring-ul/20',
  good: 'bg-good/10 ring-good/20',
  warning: 'bg-warning/12 ring-warning/25',
  critical: 'bg-critical/10 ring-critical/20',
  neutral: 'bg-surface-2 ring-line',
  brand: 'bg-brand-soft ring-brand/20',
};

/** Pastille d'état : l'icône porte la couleur, le libellé reste en encre neutre. */
export function StatusBadge({ status, className }: { status: TorrentStatus; className?: string }) {
  const meta = STATUS_META[status];
  const Icon = meta.icon;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium text-ink-2 ring-1 ring-inset',
        chipTone[meta.tone],
        className,
      )}
    >
      <Icon
        className={cn('size-3.5', iconTone[meta.tone], meta.spin && 'animate-spin [animation-duration:2s]')}
        aria-hidden
      />
      {meta.label}
    </span>
  );
}

export function StatusIcon({ status, className }: { status: TorrentStatus; className?: string }) {
  const meta = STATUS_META[status];
  const Icon = meta.icon;
  return (
    <span
      className={cn(
        'flex size-9 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset',
        chipTone[meta.tone],
        className,
      )}
    >
      <Icon
        className={cn('size-4', iconTone[meta.tone], meta.spin && 'animate-spin [animation-duration:2s]')}
        aria-hidden
      />
    </span>
  );
}

/** Couleur de la barre de progression selon l'état. */
export function meterTone(status: TorrentStatus): 'dl' | 'ul' | 'good' | 'critical' | 'neutral' | 'brand' | 'warning' {
  switch (status) {
    case 'downloading':
    case 'metadata':
      return 'dl';
    case 'stalled':
      return 'warning';
    case 'seeding':
      return 'ul';
    case 'completed':
      return 'good';
    case 'error':
      return 'critical';
    case 'checking':
    case 'moving':
      return 'brand';
    default:
      return 'neutral';
  }
}

export const isActiveDownload = (status: TorrentStatus) => status === 'downloading' || status === 'metadata';
export const isStopped = (status: TorrentStatus) => status === 'paused' || status === 'completed' || status === 'error';
