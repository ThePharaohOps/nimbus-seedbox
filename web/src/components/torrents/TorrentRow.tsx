import {
  ArrowDown,
  ArrowUp,
  Clock,
  Copy,
  Ellipsis,
  FolderOpen,
  Info,
  Megaphone,
  Pause,
  Play,
  RadioTower,
  RefreshCw,
  Trash2,
  Users,
} from 'lucide-react';
import { memo } from 'react';
import { useNavigate } from 'react-router';
import { cn } from '../../lib/cn.ts';
import { formatBytes, formatDuration, formatPercent, formatRatio, formatSpeed } from '../../lib/format.ts';
import type { Torrent } from '../../lib/types.ts';
import { IconButton } from '../ui/button.tsx';
import { copyText } from '../ui/copy.tsx';
import { Checkbox } from '../ui/form.tsx';
import { Meter } from '../ui/feedback.tsx';
import { Menu } from '../ui/menu.tsx';
import { StatusBadge, StatusIcon, isActiveDownload, isStopped, meterTone } from './status.tsx';
import type { useTorrentActions } from './useTorrentActions.ts';

/** Dossier à ouvrir dans l'explorateur de fichiers pour ce torrent. */
export const folderOf = (torrent: Torrent): string | null => torrent.folder;

interface RowProps {
  torrent: Torrent;
  selected: boolean;
  onSelect: (hash: string, selected: boolean) => void;
  onOpen: (hash: string, tab?: 'trackers') => void;
  actions: ReturnType<typeof useTorrentActions>;
  showOwner: boolean;
}

export const TorrentRow = memo(function TorrentRow({
  torrent: t,
  selected,
  onSelect,
  onOpen,
  actions,
  showOwner,
}: RowProps) {
  const navigate = useNavigate();
  const stopped = isStopped(t.status);
  const done = t.progress >= 1;
  const folder = folderOf(t);

  return (
    <div
      className={cn(
        'group relative flex gap-3 rounded-2xl border bg-surface p-3.5 transition-[border-color,box-shadow,background-color] sm:gap-4 sm:p-4',
        selected
          ? 'border-brand/50 bg-brand-soft/40 ring-1 ring-brand/30'
          : 'border-line hover:border-line-strong hover:shadow-card',
      )}
    >
      <div className="flex shrink-0 items-start gap-3 pt-2">
        <Checkbox
          checked={selected}
          onChange={(e) => onSelect(t.hash, e.target.checked)}
          aria-label={`Sélectionner ${t.name}`}
        />
      </div>
      <StatusIcon status={t.status} className="mt-0.5 hidden sm:flex" />

      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-3">
          <button type="button" onClick={() => onOpen(t.hash)} className="min-w-0 flex-1 text-left" title={t.name}>
            <span className="line-clamp-2 break-all text-[15px] font-medium leading-snug text-ink transition-colors group-hover:text-brand-ink sm:line-clamp-1">
              {t.name}
            </span>
          </button>
          <div className="flex shrink-0 items-center gap-0.5">
            <StatusBadge status={t.status} className="mr-1.5 hidden md:inline-flex" />
            {stopped ? (
              <IconButton label="Démarrer" size="sm" onClick={() => actions.start([t])}>
                <Play className="size-4" />
              </IconButton>
            ) : (
              <IconButton label="Mettre en pause" size="sm" onClick={() => actions.stop([t])}>
                <Pause className="size-4" />
              </IconButton>
            )}
            <Menu
              items={[
                { label: 'Détails', icon: <Info />, onSelect: () => onOpen(t.hash) },
                { label: 'Trackers…', icon: <RadioTower />, onSelect: () => onOpen(t.hash, 'trackers') },
                folder !== null && {
                  label: 'Ouvrir dans Fichiers',
                  icon: <FolderOpen />,
                  onSelect: () => navigate(`/files?path=${encodeURIComponent(folder)}`),
                },
                'separator',
                { label: 'Revérifier les données', icon: <RefreshCw />, onSelect: () => actions.recheck([t]) },
                { label: 'Réannoncer aux trackers', icon: <Megaphone />, onSelect: () => actions.reannounce([t]) },
                { label: 'Copier le hash', icon: <Copy />, onSelect: () => void copyText(t.hash) },
                'separator',
                { label: 'Supprimer…', icon: <Trash2 />, onSelect: () => void actions.remove([t]), danger: true },
              ]}
              trigger={(props) => (
                <IconButton label="Plus d’actions" size="sm" {...props}>
                  <Ellipsis className="size-4" />
                </IconButton>
              )}
            />
          </div>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-3">
          <StatusBadge status={t.status} className="md:hidden" />
          <span className="tabular-nums">
            {done ? formatBytes(t.size) : `${formatBytes(t.size - t.amountLeft)} / ${formatBytes(t.size)}`}
          </span>
          {(t.dlSpeed > 0 || isActiveDownload(t.status)) && (
            <span className="inline-flex items-center gap-1 tabular-nums" title="Vitesse de réception">
              <ArrowDown className="size-3.5 text-dl" aria-label="Réception" />
              {formatSpeed(t.dlSpeed)}
            </span>
          )}
          {(t.upSpeed > 0 || t.status === 'seeding') && (
            <span className="inline-flex items-center gap-1 tabular-nums" title="Vitesse d’envoi">
              <ArrowUp className="size-3.5 text-ul" aria-label="Envoi" />
              {formatSpeed(t.upSpeed)}
            </span>
          )}
          {!done && t.eta !== null && (
            <span className="inline-flex items-center gap-1 tabular-nums" title="Temps restant estimé">
              <Clock className="size-3.5" aria-hidden />
              {formatDuration(t.eta)}
            </span>
          )}
          <span className="inline-flex items-center gap-1 tabular-nums" title="Sources connectées / disponibles">
            <Users className="size-3.5" aria-hidden />
            {t.seeds}/{t.seedsTotal} · {t.peers}/{t.peersTotal}
          </span>
          <span className="tabular-nums" title="Ratio de partage">
            Ratio {formatRatio(t.ratio)}
          </span>
          {showOwner && t.owner && (
            <span className="rounded-md bg-surface-2 px-1.5 py-px text-xs font-medium text-ink-2 ring-1 ring-inset ring-line">
              @{t.owner}
            </span>
          )}
        </div>

        <div className="mt-3 flex items-center gap-3">
          <Meter
            value={t.progress}
            tone={meterTone(t.status)}
            live={t.status === 'downloading'}
            size="sm"
            label={`Progression de ${t.name}`}
          />
          <span className="w-14 shrink-0 text-right text-xs font-medium tabular-nums text-ink-2">
            {formatPercent(t.progress)}
          </span>
        </div>
      </div>
    </div>
  );
});
