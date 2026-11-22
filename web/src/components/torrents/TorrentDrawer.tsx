import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, FolderOpen, Magnet, Pause, Play, RefreshCw, Trash2, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { ApiError, api } from '../../lib/api.ts';
import { cn } from '../../lib/cn.ts';
import {
  countryFlag,
  formatBytes,
  formatDate,
  formatDuration,
  formatPercent,
  formatRatio,
  formatSpeed,
} from '../../lib/format.ts';
import { queryKeys } from '../../lib/queries.ts';
import type { TorrentFile } from '../../lib/types.ts';
import { Button, IconButton } from '../ui/button.tsx';
import { CopyButton } from '../ui/copy.tsx';
import { Badge, EmptyState, Meter, Skeleton, Spinner } from '../ui/feedback.tsx';
import { Drawer } from '../ui/modal.tsx';
import { Tabs } from '../ui/tabs.tsx';
import { useToast } from '../ui/toast.tsx';
import { StatusBadge, isStopped, meterTone } from './status.tsx';
import { folderOf } from './TorrentRow.tsx';
import { TrackersPanel } from './TrackersPanel.tsx';
import { useTorrentActions } from './useTorrentActions.ts';

export type DrawerTab = 'overview' | 'files' | 'trackers' | 'peers';

function Stat({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-surface-2/40 px-3.5 py-3">
      <dt className="text-xs text-ink-3">{label}</dt>
      <dd className={cn('mt-1 truncate text-sm font-medium text-ink', mono && 'font-mono text-[13px]')}>{children}</dd>
    </div>
  );
}

const PRIORITIES = [
  { value: 0, label: 'Ignorer' },
  { value: 1, label: 'Normale' },
  { value: 6, label: 'Haute' },
  { value: 7, label: 'Maximale' },
];

function FilesTab({ hash }: { hash: string }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data, isLoading } = useQuery({
    queryKey: [...queryKeys.torrent(hash), 'files'],
    queryFn: () => api.torrentFiles(hash),
    refetchInterval: 4000,
  });

  const setPriority = async (file: TorrentFile, priority: number) => {
    try {
      await api.setFilePriority(hash, [file.index], priority);
      void queryClient.invalidateQueries({ queryKey: [...queryKeys.torrent(hash), 'files'] });
    } catch (error) {
      toast.error('Modification impossible', error instanceof ApiError ? error.message : undefined);
    }
  };

  if (isLoading) return <ListSkeleton />;
  const files = data?.files ?? [];
  if (files.length === 0) {
    return (
      <EmptyState
        icon={<Magnet />}
        title="Métadonnées en attente"
        description="La liste des fichiers apparaîtra dès que le torrent aura été résolu."
      />
    );
  }
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
      {files.map((file) => {
        const slash = file.name.lastIndexOf('/');
        const dir = slash >= 0 ? file.name.slice(0, slash + 1) : '';
        const base = slash >= 0 ? file.name.slice(slash + 1) : file.name;
        return (
          <li
            key={file.index}
            className={cn(
              'flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4',
              file.priority === 0 && 'opacity-55',
            )}
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-ink" title={file.name}>
                {dir && <span className="text-ink-3">{dir}</span>}
                {base}
              </p>
              <div className="mt-2 flex items-center gap-3">
                <Meter value={file.progress} tone={file.progress >= 1 ? 'good' : 'dl'} size="xs" />
                <span className="w-24 shrink-0 text-right text-xs tabular-nums text-ink-3">
                  {formatPercent(file.progress)} · {formatBytes(file.size)}
                </span>
              </div>
            </div>
            <select
              value={file.priority}
              onChange={(e) => setPriority(file, Number(e.target.value))}
              className="h-8 shrink-0 rounded-lg border border-line-strong bg-surface px-2 text-[13px] text-ink-2 outline-none focus:border-brand"
              aria-label={`Priorité de ${base}`}
            >
              {PRIORITIES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </li>
        );
      })}
    </ul>
  );
}

function PeersTab({ hash }: { hash: string }) {
  const { data, isLoading } = useQuery({
    queryKey: [...queryKeys.torrent(hash), 'peers'],
    queryFn: () => api.torrentPeers(hash),
    refetchInterval: 3000,
  });
  if (isLoading) return <ListSkeleton />;
  const peers = data?.peers ?? [];
  if (peers.length === 0)
    return (
      <EmptyState
        icon={<ArrowDown />}
        title="Aucun pair connecté"
        description="Les pairs apparaissent ici dès qu’une connexion est établie."
      />
    );
  return (
    <div className="overflow-x-auto rounded-xl border border-line">
      <table className="w-full min-w-[34rem] text-sm">
        <thead className="bg-surface-2/60 text-left text-xs text-ink-3">
          <tr>
            <th className="px-4 py-2.5 font-medium">Adresse</th>
            <th className="px-4 py-2.5 font-medium">Client</th>
            <th className="px-4 py-2.5 text-right font-medium">Progression</th>
            <th className="px-4 py-2.5 text-right font-medium">Réception</th>
            <th className="px-4 py-2.5 text-right font-medium">Envoi</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {peers.map((peer) => (
            <tr key={`${peer.ip}:${peer.port}`}>
              <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[13px] text-ink">
                <span className="mr-2 font-sans" title={peer.country} aria-label={peer.country}>
                  {countryFlag(peer.countryCode)}
                </span>
                {peer.ip.includes(':') ? `[${peer.ip}]` : peer.ip}:{peer.port}
              </td>
              <td className="max-w-40 truncate px-4 py-2.5 text-ink-2" title={peer.client}>
                {peer.client || '—'}
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums text-ink-2">{formatPercent(peer.progress, 0)}</td>
              <td className="px-4 py-2.5 text-right tabular-nums text-ink-2">{formatSpeed(peer.dlSpeed)}</td>
              <td className="px-4 py-2.5 text-right tabular-nums text-ink-2">{formatSpeed(peer.upSpeed)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-2">
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-14 w-full" />
      ))}
    </div>
  );
}

export function TorrentDrawer({
  hash,
  initialTab = 'overview',
  onClose,
}: {
  hash: string | null;
  initialTab?: DrawerTab;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<DrawerTab>(initialTab);
  useEffect(() => {
    if (hash) setTab(initialTab);
  }, [hash, initialTab]);
  const navigate = useNavigate();
  const actions = useTorrentActions();
  const { data, isLoading, error } = useQuery({
    queryKey: queryKeys.torrent(hash ?? ''),
    queryFn: () => api.torrent(hash!),
    enabled: hash !== null,
    refetchInterval: 2500,
  });

  const t = data?.torrent;
  const d = data?.details;
  const close = () => {
    setTab('overview');
    onClose();
  };

  return (
    <Drawer open={hash !== null} onClose={close} label="Détails du torrent">
      <div className="flex items-start gap-3 border-b border-line px-6 pb-5 pt-5">
        <div className="min-w-0 flex-1">
          {t ? (
            <>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <StatusBadge status={t.status} />
                {t.isPrivate && <Badge>Privé</Badge>}
                {t.sequential && <Badge tone="brand">Séquentiel</Badge>}
                {t.owner && <Badge>@{t.owner}</Badge>}
              </div>
              <h2 className="break-all text-lg font-semibold leading-snug text-ink">{t.name}</h2>
            </>
          ) : (
            <Skeleton className="h-12 w-3/4" />
          )}
        </div>
        <IconButton label="Fermer" onClick={close}>
          <X className="size-5" />
        </IconButton>
      </div>

      {error ? (
        <EmptyState
          icon={<X />}
          title="Torrent introuvable"
          description={error instanceof ApiError ? error.message : undefined}
        />
      ) : isLoading || !t || !d ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="space-y-4 px-6 py-5">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="text-3xl font-semibold tracking-tight text-ink">{formatPercent(t.progress)}</p>
                <p className="mt-1 text-sm text-ink-3">
                  {formatBytes(t.size - t.amountLeft)} sur {formatBytes(t.size)}
                  {t.progress < 1 && t.eta !== null && <> · reste {formatDuration(t.eta)}</>}
                </p>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                {isStopped(t.status) ? (
                  <Button
                    size="sm"
                    variant="primary"
                    icon={<Play className="size-4" />}
                    onClick={() => actions.start([t])}
                  >
                    Démarrer
                  </Button>
                ) : (
                  <Button size="sm" icon={<Pause className="size-4" />} onClick={() => actions.stop([t])}>
                    Pause
                  </Button>
                )}
                {folderOf(t) !== null && (
                  <Button
                    size="sm"
                    icon={<FolderOpen className="size-4" />}
                    onClick={() => {
                      close();
                      navigate(`/files?path=${encodeURIComponent(folderOf(t)!)}`);
                    }}
                  >
                    Fichiers
                  </Button>
                )}
                <IconButton label="Revérifier" size="sm" onClick={() => actions.recheck([t])}>
                  <RefreshCw className="size-4" />
                </IconButton>
                <IconButton
                  label="Supprimer"
                  size="sm"
                  tone="danger"
                  onClick={async () => {
                    if (await actions.remove([t])) close();
                  }}
                >
                  <Trash2 className="size-4" />
                </IconButton>
              </div>
            </div>
            <Meter
              value={t.progress}
              tone={meterTone(t.status)}
              live={t.status === 'downloading'}
              label="Progression"
            />
          </div>

          <Tabs
            className="px-6"
            value={tab}
            onChange={setTab}
            items={[
              { value: 'overview', label: 'Aperçu' },
              { value: 'files', label: 'Fichiers' },
              { value: 'trackers', label: 'Trackers' },
              { value: 'peers', label: 'Pairs', count: t.seeds + t.peers },
            ]}
          />

          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            {tab === 'overview' && (
              <div className="space-y-6">
                <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  <Stat label="Réception">
                    <span className="inline-flex items-center gap-1.5">
                      <ArrowDown className="size-3.5 text-dl" aria-hidden />
                      {formatSpeed(t.dlSpeed)}
                    </span>
                  </Stat>
                  <Stat label="Envoi">
                    <span className="inline-flex items-center gap-1.5">
                      <ArrowUp className="size-3.5 text-ul" aria-hidden />
                      {formatSpeed(t.upSpeed)}
                    </span>
                  </Stat>
                  <Stat label="Ratio">{formatRatio(t.ratio)}</Stat>
                  <Stat label="Téléchargé">{formatBytes(t.downloaded)}</Stat>
                  <Stat label="Envoyé">{formatBytes(t.uploaded)}</Stat>
                  <Stat label="Disponibilité">{t.availability >= 0 ? formatRatio(t.availability) : '—'}</Stat>
                  <Stat label="Seeds">
                    {t.seeds} <span className="text-ink-3">/ {t.seedsTotal}</span>
                  </Stat>
                  <Stat label="Pairs">
                    {t.peers} <span className="text-ink-3">/ {t.peersTotal}</span>
                  </Stat>
                  <Stat label="Connexions">{d.connections ?? '—'}</Stat>
                  <Stat label="Moy. réception">
                    {d.dlSpeedAvg !== null && d.dlSpeedAvg >= 0 ? formatSpeed(d.dlSpeedAvg) : '—'}
                  </Stat>
                  <Stat label="Moy. envoi">
                    {d.upSpeedAvg !== null && d.upSpeedAvg >= 0 ? formatSpeed(d.upSpeedAvg) : '—'}
                  </Stat>
                  <Stat label="Temps actif">{formatDuration(d.timeElapsed)}</Stat>
                  <Stat label="Ajouté le">{formatDate(t.addedOn)}</Stat>
                  <Stat label="Terminé le">{t.completedOn ? formatDate(t.completedOn) : '—'}</Stat>
                  <Stat label="Pièces">
                    {d.piecesHave ?? 0} / {d.piecesNum ?? 0}
                    {d.pieceSize ? <span className="text-ink-3"> × {formatBytes(d.pieceSize)}</span> : null}
                  </Stat>
                </dl>

                <div className="space-y-2.5">
                  {d.infohashV1 && <HashRow label="Hash v1" value={d.infohashV1} />}
                  {d.infohashV2 && <HashRow label="Hash v2" value={d.infohashV2} />}
                  {d.magnet && <HashRow label="Lien magnet" value={d.magnet} />}
                  {t.tracker && <InfoRow label="Tracker actif" value={t.tracker} />}
                  {d.createdBy && <InfoRow label="Créé avec" value={d.createdBy} />}
                  {d.creationDate && <InfoRow label="Créé le" value={formatDate(d.creationDate)} />}
                  {d.comment && <InfoRow label="Commentaire" value={d.comment} />}
                </div>
              </div>
            )}
            {tab === 'files' && <FilesTab hash={t.hash} />}
            {tab === 'trackers' && <TrackersPanel torrent={t} />}
            {tab === 'peers' && <PeersTab hash={t.hash} />}
          </div>
        </div>
      )}
    </Drawer>
  );
}

function HashRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line px-3.5 py-2.5">
      <span className="w-24 shrink-0 text-xs text-ink-3">{label}</span>
      <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-ink-2" title={value}>
        {value}
      </span>
      <CopyButton value={value} compact label={`Copier : ${label}`} />
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start gap-3 px-3.5 py-1">
      <span className="w-24 shrink-0 text-xs text-ink-3">{label}</span>
      <span className="min-w-0 flex-1 break-words text-sm text-ink-2">{value}</span>
    </div>
  );
}
