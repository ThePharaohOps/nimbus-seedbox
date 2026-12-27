import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CircleAlert,
  HardDrive,
  Plus,
  Repeat,
  Server,
  Turtle,
  Wifi,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { PageHeader, useShell } from '../components/layout/AppShell.tsx';
import { ContinueWatching } from '../components/files/ContinueWatching.tsx';
import { PrivacyCard } from '../components/PrivacyStatus.tsx';
import { SpeedChart } from '../components/SpeedChart.tsx';
import { StatusBadge, meterTone } from '../components/torrents/status.tsx';
import { Button, buttonClasses } from '../components/ui/button.tsx';
import { Banner, EmptyState, Meter, Skeleton } from '../components/ui/feedback.tsx';
import { Switch } from '../components/ui/form.tsx';
import { Panel, StatTile } from '../components/ui/panel.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { ApiError, api } from '../lib/api.ts';
import { cn } from '../lib/cn.ts';
import { formatBytes, formatCount, formatPercent, formatRatio, formatSpeed, relativeTime } from '../lib/format.ts';
import { defineMessages, useMessages } from '../lib/i18n.tsx';
import { queryKeys, useMe, useStats, useTorrents } from '../lib/queries.ts';
import type { Stats } from '../lib/types.ts';

const messages = defineMessages({
  fr: {
    greeting: (hour: number): string => (hour < 6 ? 'Bonne nuit' : hour < 18 ? 'Bonjour' : 'Bonsoir'),
    parts: { downloading: 'Téléchargement', seeding: 'Partage', completed: 'Terminés', waiting: 'En attente' },
    activity: 'Activité',
    torrentCount: (n: number) => `${n} torrent${n > 1 ? 's' : ''}`,
    loading: 'Chargement…',
    seeAll: 'Tout voir',
    inError: (n: number) => `${n} torrent${n > 1 ? 's' : ''} en erreur`,
    recent: 'Ajouts récents',
    allTorrents: 'Tous les torrents',
    noTorrents: 'Aucun torrent pour l’instant',
    noTorrentsText: 'Ajoutez un lien magnet ou déposez un fichier .torrent n’importe où sur la page.',
    addTorrent: 'Ajouter un torrent',
    connection: {
      connected: 'Connecté',
      firewalled: 'Derrière un pare-feu',
      disconnected: 'Déconnecté',
    } as Record<string, string>,
    outboundOnly: 'Sortant uniquement',
    unknown: 'Inconnu',
    unreachable: 'Injoignable',
    altOn: 'Vitesse réduite activée',
    altOff: 'Vitesse normale rétablie',
    actionFailed: 'Action impossible',
    network: 'Réseau',
    outboundHint: 'Normal avec WARP : les pairs ne peuvent pas initier de connexion vers vous',
    dhtNodes: 'Nœuds DHT',
    connectedPeers: 'Pairs connectés',
    globalLimits: 'Limites globales',
    server: 'Serveur',
    serverText: 'État du moteur BitTorrent',
    settings: 'Réglages',
    altSpeed: 'Vitesse réduite',
    altSpeedText: 'Applique les limites alternatives.',
    yourSpace: 'Votre espace',
    yourSpaceText: 'Stockage et activité de votre compte',
    used: 'Espace utilisé',
    noQuota: 'Aucun quota n’est appliqué à votre compte.',
    torrents: 'Torrents',
    active: 'Actifs',
    activeNow: (n: number) => `${n} transfert${n > 1 ? 's actifs' : ' actif'} en ce moment`,
    engineDown: 'Le moteur BitTorrent est injoignable',
    loadingDashboard: 'Chargement de votre tableau de bord…',
    qbtDown: 'qBittorrent est injoignable',
    qbtDownText: 'Les données affichées peuvent être obsolètes. Le panneau se reconnectera automatiquement.',
    tunnelDown: 'Connexion protégée momentanément coupée',
    tunnelDownText:
      'Les transferts sont suspendus par le coupe-circuit jusqu’au retour du tunnel WARP (généralement en quelques secondes). L’adresse du serveur n’est jamais exposée.',
    reception: 'Réception',
    downloadsInProgress: (n: number) => `${n} téléchargement${n > 1 ? 's' : ''} en cours`,
    upload: 'Envoi',
    seedingCount: (n: number) => `${n} torrent${n > 1 ? 's' : ''} en partage`,
    globalRatio: 'Ratio global',
    ratio: 'Ratio',
    totals: (up: string, down: string) => `${up} envoyés · ${down} reçus`,
    storage: 'Stockage',
    free: (size: string) => `${size} libres`,
    ofQuota: (size: string) => `sur ${size} de quota`,
    ofTotal: (size: string) => `sur ${size} au total`,
    storageUsage: 'Occupation du stockage',
  },
  en: {
    // « Good night » est une formule d'au revoir : la nuit, on salue par « Good evening ».
    greeting: (hour: number) =>
      hour >= 6 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 18 ? 'Good afternoon' : 'Good evening',
    parts: { downloading: 'Downloading', seeding: 'Seeding', completed: 'Completed', waiting: 'Waiting' },
    activity: 'Activity',
    torrentCount: (n: number) => `${n} torrent${n === 1 ? '' : 's'}`,
    loading: 'Loading…',
    seeAll: 'See all',
    inError: (n: number) => `${n} torrent${n === 1 ? '' : 's'} with errors`,
    recent: 'Recently added',
    allTorrents: 'All torrents',
    noTorrents: 'No torrents yet',
    noTorrentsText: 'Add a magnet link or drop a .torrent file anywhere on the page.',
    addTorrent: 'Add a torrent',
    connection: { connected: 'Connected', firewalled: 'Firewalled', disconnected: 'Disconnected' },
    outboundOnly: 'Outbound only',
    unknown: 'Unknown',
    unreachable: 'Unreachable',
    altOn: 'Reduced speed enabled',
    altOff: 'Normal speed restored',
    actionFailed: 'Action failed',
    network: 'Network',
    outboundHint: 'Normal with WARP: peers cannot initiate connections to you',
    dhtNodes: 'DHT nodes',
    connectedPeers: 'Connected peers',
    globalLimits: 'Global limits',
    server: 'Server',
    serverText: 'BitTorrent engine status',
    settings: 'Settings',
    altSpeed: 'Reduced speed',
    altSpeedText: 'Applies the alternative limits.',
    yourSpace: 'Your space',
    yourSpaceText: 'Storage and activity of your account',
    used: 'Space used',
    noQuota: 'No quota applies to your account.',
    torrents: 'Torrents',
    active: 'Active',
    activeNow: (n: number) => `${n} active transfer${n === 1 ? '' : 's'} right now`,
    engineDown: 'The BitTorrent engine is unreachable',
    loadingDashboard: 'Loading your dashboard…',
    qbtDown: 'qBittorrent is unreachable',
    qbtDownText: 'The data shown may be out of date. The panel will reconnect automatically.',
    tunnelDown: 'Protected connection temporarily down',
    tunnelDownText:
      'Transfers are paused by the kill-switch until the WARP tunnel is back (usually within seconds). The server’s address is never exposed.',
    reception: 'Download',
    downloadsInProgress: (n: number) => `${n} download${n === 1 ? '' : 's'} in progress`,
    upload: 'Upload',
    seedingCount: (n: number) => `${n} torrent${n === 1 ? '' : 's'} seeding`,
    globalRatio: 'Global ratio',
    ratio: 'Ratio',
    totals: (up: string, down: string) => `${up} sent · ${down} received`,
    storage: 'Storage',
    free: (size: string) => `${size} free`,
    ofQuota: (size: string) => `of ${size} quota`,
    ofTotal: (size: string) => `of ${size} in total`,
    storageUsage: 'Storage usage',
  },
});

type Messages = (typeof messages)['fr'];

/** Répartition des torrents : barre segmentée fine + liste nommée (étiquettes directes). */
function ActivityPanel({ stats }: { stats: Stats | undefined }) {
  const t = useMessages(messages);
  const counts = stats?.counts;
  const parts = [
    { key: 'downloading', label: t.parts.downloading, value: counts?.downloading ?? 0, color: 'bg-dl' },
    { key: 'seeding', label: t.parts.seeding, value: counts?.seeding ?? 0, color: 'bg-ul' },
    { key: 'completed', label: t.parts.completed, value: counts?.completed ?? 0, color: 'bg-s3' },
    {
      key: 'waiting',
      label: t.parts.waiting,
      value: (counts?.paused ?? 0) + (counts?.queued ?? 0) + (counts?.checking ?? 0),
      color: 'bg-s4',
    },
  ];
  const total = parts.reduce((sum, p) => sum + p.value, 0);

  return (
    <Panel
      title={t.activity}
      description={counts ? t.torrentCount(counts.total) : t.loading}
      action={
        <Link
          to="/torrents"
          className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-ink hover:underline"
        >
          {t.seeAll} <ArrowRight className="size-3.5" />
        </Link>
      }
    >
      <div
        className="flex h-2 w-full gap-0.5"
        role="img"
        aria-label={parts.map((p) => `${p.label} : ${p.value}`).join(', ')}
      >
        {total === 0 ? (
          <span className="h-full w-full rounded-full bg-surface-3" />
        ) : (
          parts
            .filter((p) => p.value > 0)
            .map((p) => (
              <span
                key={p.key}
                className={cn('h-full rounded-full', p.color)}
                style={{ flexGrow: p.value, flexBasis: 0 }}
                title={`${p.label} : ${p.value}`}
              />
            ))
        )}
      </div>
      <ul className="mt-5 space-y-3">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-3 text-sm">
            <span className={cn('size-2.5 shrink-0 rounded-[3px]', p.color)} aria-hidden />
            <span className="flex-1 text-ink-2">{p.label}</span>
            <span className="font-semibold tabular-nums text-ink">{formatCount(p.value)}</span>
            <span className="w-12 text-right text-xs tabular-nums text-ink-3">
              {total ? formatPercent(p.value / total, 0) : '—'}
            </span>
          </li>
        ))}
      </ul>
      {(counts?.error ?? 0) > 0 && (
        <Link
          to="/torrents?filter=error"
          className="mt-5 flex items-center gap-2.5 rounded-xl border border-critical/25 bg-critical/8 px-3.5 py-2.5 text-sm text-ink transition-colors hover:bg-critical/12"
        >
          <CircleAlert className="size-4 shrink-0 text-critical" />
          <span className="flex-1">{t.inError(counts!.error)}</span>
          <ArrowRight className="size-4 text-ink-3" />
        </Link>
      )}
    </Panel>
  );
}

function RecentPanel() {
  const m = useMessages(messages);
  const { data, isLoading } = useTorrents();
  const navigate = useNavigate();
  const { openAddTorrent } = useShell();
  const recent = (data?.torrents ?? []).slice(0, 6);

  return (
    <Panel
      title={m.recent}
      padded={false}
      action={
        <Link
          to="/torrents"
          className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-ink hover:underline"
        >
          {m.allTorrents} <ArrowRight className="size-3.5" />
        </Link>
      }
    >
      {isLoading ? (
        <div className="space-y-2 px-5 pb-5 sm:px-6">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
      ) : recent.length === 0 ? (
        <EmptyState
          className="py-10"
          icon={<ArrowDown />}
          title={m.noTorrents}
          description={m.noTorrentsText}
          action={
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openAddTorrent()}>
              {m.addTorrent}
            </Button>
          }
        />
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {recent.map((t) => (
            <li key={t.hash}>
              <button
                type="button"
                onClick={() => navigate(`/torrents?open=${t.hash}`)}
                className="flex w-full items-center gap-4 px-5 py-3.5 text-left transition-colors hover:bg-surface-2/60 sm:px-6"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink" title={t.name}>
                    {t.name}
                  </p>
                  <div className="mt-2 flex items-center gap-3">
                    <Meter
                      value={t.progress}
                      tone={meterTone(t.status)}
                      size="xs"
                      live={t.status === 'downloading'}
                      className="max-w-56"
                    />
                    <span className="text-xs tabular-nums text-ink-3">{formatPercent(t.progress)}</span>
                  </div>
                </div>
                <div className="hidden shrink-0 flex-col items-end gap-1 sm:flex">
                  <StatusBadge status={t.status} />
                  <span className="text-xs text-ink-3">
                    {formatBytes(t.size)} · {relativeTime(t.addedOn)}
                  </span>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

const CONNECTION_TONE: Record<string, string> = {
  connected: 'text-good',
  firewalled: 'text-warning',
  disconnected: 'text-critical',
};

function connectionView(t: Messages, stats: Stats | undefined, outboundOnly: boolean) {
  const status = stats?.server?.connectionStatus ?? '';
  if (outboundOnly) return { label: t.outboundOnly, className: 'text-ink-3' };
  if (t.connection[status]) return { label: t.connection[status], className: CONNECTION_TONE[status] ?? '' };
  return { label: stats?.connected ? t.unknown : t.unreachable, className: 'text-critical' };
}

function ServerPanel({ stats }: { stats: Stats | undefined }) {
  const t = useMessages(messages);
  const queryClient = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const server = stats?.server;
  // Avec WARP, aucune connexion entrante n'est possible : « pare-feu » est alors normal.
  const outboundOnly = stats?.privacy.mode === 'warp' && server?.connectionStatus === 'firewalled';
  const connection = connectionView(t, stats, outboundOnly);

  const toggleAlt = async (enabled: boolean) => {
    setBusy(true);
    try {
      await api.setAltSpeed(enabled);
      toast.success(enabled ? t.altOn : t.altOff);
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats });
    } catch (error) {
      toast.error(t.actionFailed, error instanceof ApiError ? error.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const rows = [
    { label: 'qBittorrent', value: server?.appVersion ?? '—' },
    {
      label: t.network,
      value: (
        <span className="inline-flex items-center gap-1.5" title={outboundOnly ? t.outboundHint : undefined}>
          <Wifi className={cn('size-3.5', connection.className)} aria-hidden />
          {connection.label}
        </span>
      ),
    },
    { label: t.dhtNodes, value: formatCount(server?.dhtNodes ?? 0) },
    { label: t.connectedPeers, value: formatCount(server?.peers ?? 0) },
    {
      label: t.globalLimits,
      value: `↓ ${server?.dlLimit ? formatSpeed(server.dlLimit) : '∞'} · ↑ ${server?.ulLimit ? formatSpeed(server.ulLimit) : '∞'}`,
    },
  ];

  return (
    <Panel
      title={t.server}
      description={t.serverText}
      action={
        <Link to="/settings/server" className={buttonClasses('ghost', 'sm')}>
          <Server className="size-4" /> {t.settings}
        </Link>
      }
    >
      <PrivacyCard privacy={stats?.privacy} className="mb-5" />
      <dl className="space-y-3">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-4 text-sm">
            <dt className="text-ink-3">{row.label}</dt>
            <dd className="truncate text-right font-medium tabular-nums text-ink">{row.value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-5 rounded-xl border border-line bg-surface-2/50 p-3.5">
        <div className="flex items-center gap-3">
          <Turtle className={cn('size-5 shrink-0', server?.altSpeed ? 'text-warning' : 'text-ink-3')} aria-hidden />
          <div className="min-w-0 flex-1">
            <Switch
              checked={server?.altSpeed ?? false}
              onChange={toggleAlt}
              disabled={busy || !stats?.connected}
              label={t.altSpeed}
              description={t.altSpeedText}
            />
          </div>
        </div>
      </div>
    </Panel>
  );
}

function SpacePanel({ stats }: { stats: Stats | undefined }) {
  const t = useMessages(messages);
  const usage = stats?.usage;
  return (
    <Panel title={t.yourSpace} description={t.yourSpaceText}>
      <div className="space-y-5">
        <div>
          <div className="mb-2 flex items-baseline justify-between text-sm">
            <span className="text-ink-3">{t.used}</span>
            <span className="font-medium tabular-nums text-ink">
              {formatBytes(usage?.bytes ?? 0)}
              {usage?.quotaBytes ? <span className="text-ink-3"> / {formatBytes(usage.quotaBytes)}</span> : null}
            </span>
          </div>
          <Meter value={usage?.quotaBytes ? usage.bytes / usage.quotaBytes : 0} tone="severity" label={t.used} />
          {!usage?.quotaBytes && <p className="mt-2 text-xs text-ink-3">{t.noQuota}</p>}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-line bg-surface-2/50 p-3.5">
            <p className="text-xs text-ink-3">{t.torrents}</p>
            <p className="mt-1 text-lg font-semibold text-ink">{formatCount(usage?.torrents ?? 0)}</p>
          </div>
          <div className="rounded-xl border border-line bg-surface-2/50 p-3.5">
            <p className="text-xs text-ink-3">{t.active}</p>
            <p className="mt-1 text-lg font-semibold text-ink">{formatCount(stats?.counts.active ?? 0)}</p>
          </div>
        </div>
      </div>
    </Panel>
  );
}

export function DashboardPage() {
  const { data: me } = useMe();
  const t = useMessages(messages);
  const { data: stats, isLoading } = useStats();
  const { openAddTorrent } = useShell();
  const isAdmin = me?.user.role === 'admin';

  const quota = stats?.usage.quotaBytes ?? null;
  const diskUsed = stats ? stats.disk.total - stats.disk.free : 0;
  const storageRatio = quota ? (stats?.usage.bytes ?? 0) / quota : stats?.disk.total ? diskUsed / stats.disk.total : 0;

  return (
    <>
      <PageHeader
        title={`${t.greeting(new Date().getHours())}, ${me?.user.username ?? ''}`}
        description={
          stats ? (
            <span className="inline-flex items-center gap-2">
              <span className={cn('size-2 rounded-full', stats.connected ? 'bg-good' : 'bg-critical')} aria-hidden />
              {stats.connected ? t.activeNow(stats.counts.active) : t.engineDown}
            </span>
          ) : (
            t.loadingDashboard
          )
        }
        actions={
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openAddTorrent()}>
            {t.addTorrent}
          </Button>
        }
      />

      {stats && !stats.connected && (
        <Banner tone="critical" title={t.qbtDown} className="mb-6">
          {t.qbtDownText}
          {isAdmin && stats.server?.lastError && (
            <span className="mt-1 block font-mono text-xs">{stats.server.lastError}</span>
          )}
        </Banner>
      )}

      {stats?.privacy.state === 'down' && (
        <Banner tone="warning" title={t.tunnelDown} className="mb-6">
          {t.tunnelDownText}
        </Banner>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {isLoading ? (
          [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[132px] rounded-2xl" />)
        ) : (
          <>
            <StatTile
              label={t.reception}
              value={formatSpeed(stats?.speeds.dl ?? 0)}
              detail={t.downloadsInProgress(stats?.counts.downloading ?? 0)}
              icon={<ArrowDown />}
              iconClassName="bg-dl/10 text-dl ring-dl/20"
            />
            <StatTile
              label={t.upload}
              value={formatSpeed(stats?.speeds.ul ?? 0)}
              detail={t.seedingCount(stats?.counts.seeding ?? 0)}
              icon={<ArrowUp />}
              iconClassName="bg-ul/10 text-ul ring-ul/20"
            />
            <StatTile
              label={isAdmin ? t.globalRatio : t.ratio}
              value={formatRatio(stats?.totals.ratio ?? 0)}
              detail={t.totals(formatBytes(stats?.totals.uploaded ?? 0), formatBytes(stats?.totals.downloaded ?? 0))}
              icon={<Repeat />}
              iconClassName="bg-brand-soft text-brand-ink ring-brand/20"
            />
            <StatTile
              label={t.storage}
              value={quota ? formatBytes(stats?.usage.bytes ?? 0) : t.free(formatBytes(stats?.disk.free ?? 0))}
              detail={quota ? t.ofQuota(formatBytes(quota)) : t.ofTotal(formatBytes(stats?.disk.total ?? 0))}
              icon={<HardDrive />}
              footer={<Meter value={storageRatio} tone="severity" size="sm" label={t.storageUsage} />}
            />
          </>
        )}
      </div>

      <ContinueWatching />

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section className="card p-5 sm:p-6 lg:col-span-2">
          <SpeedChart samples={stats?.history ?? []} current={stats?.speeds ?? { dl: 0, ul: 0 }} />
        </section>
        <ActivityPanel stats={stats} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <RecentPanel />
        </div>
        {isAdmin ? <ServerPanel stats={stats} /> : <SpacePanel stats={stats} />}
      </div>
    </>
  );
}
