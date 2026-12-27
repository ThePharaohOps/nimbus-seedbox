import {
  ArrowDown,
  ArrowUp,
  Clock,
  CloudUpload,
  Copy,
  Ellipsis,
  FolderOpen,
  Info,
  Megaphone,
  Pause,
  Play,
  RadioTower,
  RefreshCw,
  Tag,
  Trash2,
  Users,
} from 'lucide-react';
import { memo } from 'react';
import { useNavigate } from 'react-router';
import { cn } from '../../lib/cn.ts';
import { torrentFilesUrl } from '../../lib/file-links.ts';
import { formatBytes, formatDuration, formatPercent, formatRatio, formatSpeed } from '../../lib/format.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import type { Torrent } from '../../lib/types.ts';
import { IconButton } from '../ui/button.tsx';
import { copyText } from '../ui/copy.tsx';
import { Checkbox } from '../ui/form.tsx';
import { Badge, Meter } from '../ui/feedback.tsx';
import { Menu } from '../ui/menu.tsx';
import { StatusBadge, StatusIcon, isActiveDownload, isStopped, meterTone } from './status.tsx';
import type { useTorrentActions } from './useTorrentActions.ts';

const messages = defineMessages({
  fr: {
    select: (name: string) => `Sélectionner ${name}`,
    start: 'Démarrer',
    pause: 'Mettre en pause',
    details: 'Détails',
    trackers: 'Trackers…',
    labels: 'Étiquettes…',
    openInFiles: 'Ouvrir dans Fichiers',
    recheck: 'Revérifier les données',
    reannounce: 'Réannoncer aux trackers',
    toCloud: 'Envoyer vers le cloud',
    copyHash: 'Copier le hash',
    delete: 'Supprimer…',
    moreActions: 'Plus d’actions',
    dlSpeed: 'Vitesse de réception',
    dl: 'Réception',
    ulSpeed: 'Vitesse d’envoi',
    ul: 'Envoi',
    eta: 'Temps restant estimé',
    sources: 'Sources connectées / disponibles',
    shareRatio: 'Ratio de partage',
    ratio: 'Ratio',
    progress: (name: string) => `Progression de ${name}`,
  },
  en: {
    select: (name: string) => `Select ${name}`,
    start: 'Start',
    pause: 'Pause',
    details: 'Details',
    trackers: 'Trackers…',
    labels: 'Labels…',
    openInFiles: 'Open in Files',
    recheck: 'Recheck data',
    reannounce: 'Reannounce to trackers',
    toCloud: 'Upload to cloud',
    copyHash: 'Copy hash',
    delete: 'Delete…',
    moreActions: 'More actions',
    dlSpeed: 'Download speed',
    dl: 'Download',
    ulSpeed: 'Upload speed',
    ul: 'Upload',
    eta: 'Estimated time remaining',
    sources: 'Connected / available sources',
    shareRatio: 'Share ratio',
    ratio: 'Ratio',
    progress: (name: string) => `Progress of ${name}`,
  },
});

interface RowProps {
  torrent: Torrent;
  selected: boolean;
  onSelect: (hash: string, selected: boolean) => void;
  onOpen: (hash: string, tab?: 'trackers') => void;
  onEditLabels: (torrent: Torrent) => void;
  actions: ReturnType<typeof useTorrentActions>;
  showOwner: boolean;
}

export const TorrentRow = memo(function TorrentRow({
  torrent: t,
  selected,
  onSelect,
  onOpen,
  onEditLabels,
  actions,
  showOwner,
}: RowProps) {
  const navigate = useNavigate();
  const m = useMessages(messages);
  const stopped = isStopped(t.status);
  const done = t.progress >= 1;
  const filesUrl = torrentFilesUrl(t);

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
          aria-label={m.select(t.name)}
        />
      </div>
      <StatusIcon status={t.status} className="mt-0.5 max-sm:hidden" />

      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-3">
          <button type="button" onClick={() => onOpen(t.hash)} className="min-w-0 flex-1 text-left" title={t.name}>
            <span className="line-clamp-2 wrap-anywhere text-[15px] font-medium leading-snug text-ink transition-colors group-hover:text-brand-ink sm:line-clamp-1">
              {t.name}
            </span>
          </button>
          <div className="flex shrink-0 items-center gap-0.5">
            <StatusBadge status={t.status} className="mr-1.5 max-md:hidden" />
            {stopped ? (
              <IconButton label={m.start} size="sm" onClick={() => actions.start([t])}>
                <Play className="size-4" />
              </IconButton>
            ) : (
              <IconButton label={m.pause} size="sm" onClick={() => actions.stop([t])}>
                <Pause className="size-4" />
              </IconButton>
            )}
            <Menu
              items={[
                { label: m.details, icon: <Info />, onSelect: () => onOpen(t.hash) },
                { label: m.trackers, icon: <RadioTower />, onSelect: () => onOpen(t.hash, 'trackers') },
                { label: m.labels, icon: <Tag />, onSelect: () => onEditLabels(t) },
                filesUrl !== null && {
                  label: m.openInFiles,
                  icon: <FolderOpen />,
                  onSelect: () => navigate(filesUrl),
                },
                done &&
                  actions.toCloud && {
                    label: m.toCloud,
                    icon: <CloudUpload />,
                    onSelect: () => void actions.toCloud?.([t]),
                  },
                'separator',
                { label: m.recheck, icon: <RefreshCw />, onSelect: () => actions.recheck([t]) },
                { label: m.reannounce, icon: <Megaphone />, onSelect: () => actions.reannounce([t]) },
                { label: m.copyHash, icon: <Copy />, onSelect: () => void copyText(t.hash) },
                'separator',
                { label: m.delete, icon: <Trash2 />, onSelect: () => void actions.remove([t]), danger: true },
              ]}
              trigger={(props) => (
                <IconButton label={m.moreActions} size="sm" {...props}>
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
            <span className="inline-flex items-center gap-1 tabular-nums" title={m.dlSpeed}>
              <ArrowDown className="size-3.5 text-dl" aria-label={m.dl} />
              {formatSpeed(t.dlSpeed)}
            </span>
          )}
          {(t.upSpeed > 0 || t.status === 'seeding') && (
            <span className="inline-flex items-center gap-1 tabular-nums" title={m.ulSpeed}>
              <ArrowUp className="size-3.5 text-ul" aria-label={m.ul} />
              {formatSpeed(t.upSpeed)}
            </span>
          )}
          {!done && t.eta !== null && (
            <span className="inline-flex items-center gap-1 tabular-nums" title={m.eta}>
              <Clock className="size-3.5" aria-hidden />
              {formatDuration(t.eta)}
            </span>
          )}
          <span className="inline-flex items-center gap-1 tabular-nums" title={m.sources}>
            <Users className="size-3.5" aria-hidden />
            {t.seeds}/{t.seedsTotal} · {t.peers}/{t.peersTotal}
          </span>
          <span className="tabular-nums" title={m.shareRatio}>
            {m.ratio} {formatRatio(t.ratio)}
          </span>
          {showOwner && t.owner && (
            <span className="rounded-md bg-surface-2 px-1.5 py-px text-xs font-medium text-ink-2 ring-1 ring-inset ring-line">
              @{t.owner}
            </span>
          )}
          {t.labels.map((label) => (
            <Badge key={label} tone="brand" className="max-w-40">
              <span className="truncate">{label}</span>
            </Badge>
          ))}
        </div>

        <div className="mt-3 flex items-center gap-3">
          <Meter
            value={t.progress}
            tone={meterTone(t.status)}
            live={t.status === 'downloading'}
            size="sm"
            label={m.progress(t.name)}
          />
          <span className="w-14 shrink-0 text-right text-xs font-medium tabular-nums text-ink-2">
            {formatPercent(t.progress)}
          </span>
        </div>
      </div>
    </div>
  );
});
