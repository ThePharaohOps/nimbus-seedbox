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
import {
  formatBytes,
  formatCount,
  formatPercent,
  formatRatio,
  formatSpeed,
  plural,
  relativeTime,
} from '../lib/format.ts';
import { queryKeys, useMe, useStats, useTorrents } from '../lib/queries.ts';
import type { Stats } from '../lib/types.ts';

function greeting(): string {
  const hour = new Date().getHours();
  return hour < 6 ? 'Bonne nuit' : hour < 18 ? 'Bonjour' : 'Bonsoir';
}

/** Répartition des torrents : barre segmentée fine + liste nommée (étiquettes directes). */
function ActivityPanel({ stats }: { stats: Stats | undefined }) {
  const counts = stats?.counts;
  const parts = [
    { key: 'downloading', label: 'Téléchargement', value: counts?.downloading ?? 0, color: 'bg-dl' },
    { key: 'seeding', label: 'Partage', value: counts?.seeding ?? 0, color: 'bg-ul' },
    { key: 'completed', label: 'Terminés', value: counts?.completed ?? 0, color: 'bg-s3' },
    {
      key: 'waiting',
      label: 'En attente',
      value: (counts?.paused ?? 0) + (counts?.queued ?? 0) + (counts?.checking ?? 0),
      color: 'bg-s4',
    },
  ];
  const total = parts.reduce((sum, p) => sum + p.value, 0);

  return (
    <Panel
      title="Activité"
      description={counts ? plural(counts.total, 'torrent') : 'Chargement…'}
      action={
        <Link
          to="/torrents"
          className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-ink hover:underline"
        >
          Tout voir <ArrowRight className="size-3.5" />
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
          <span className="flex-1">{plural(counts!.error, 'torrent en erreur', 'torrents en erreur')}</span>
          <ArrowRight className="size-4 text-ink-3" />
        </Link>
      )}
    </Panel>
  );
}

function RecentPanel() {
  const { data, isLoading } = useTorrents();
  const navigate = useNavigate();
  const { openAddTorrent } = useShell();
  const recent = (data?.torrents ?? []).slice(0, 6);

  return (
    <Panel
      title="Ajouts récents"
      padded={false}
      action={
        <Link
          to="/torrents"
          className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-ink hover:underline"
        >
          Tous les torrents <ArrowRight className="size-3.5" />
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
          title="Aucun torrent pour l’instant"
          description="Ajoutez un lien magnet ou déposez un fichier .torrent n’importe où sur la page."
          action={
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openAddTorrent()}>
              Ajouter un torrent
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

const CONNECTION = {
  connected: { label: 'Connecté', className: 'text-good' },
  firewalled: { label: 'Derrière un pare-feu', className: 'text-warning' },
  disconnected: { label: 'Déconnecté', className: 'text-critical' },
} as Record<string, { label: string; className: string }>;

function ServerPanel({ stats }: { stats: Stats | undefined }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const server = stats?.server;
  // Avec WARP, aucune connexion entrante n'est possible : « pare-feu » est alors normal.
  const outboundOnly = stats?.privacy.mode === 'warp' && server?.connectionStatus === 'firewalled';
  const connection = outboundOnly
    ? { label: 'Sortant uniquement', className: 'text-ink-3' }
    : (CONNECTION[server?.connectionStatus ?? ''] ?? {
        label: stats?.connected ? 'Inconnu' : 'Injoignable',
        className: 'text-critical',
      });

  const toggleAlt = async (enabled: boolean) => {
    setBusy(true);
    try {
      await api.setAltSpeed(enabled);
      toast.success(enabled ? 'Vitesse réduite activée' : 'Vitesse normale rétablie');
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats });
    } catch (error) {
      toast.error('Action impossible', error instanceof ApiError ? error.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const rows = [
    { label: 'qBittorrent', value: server?.appVersion ?? '—' },
    {
      label: 'Réseau',
      value: (
        <span
          className="inline-flex items-center gap-1.5"
          title={
            outboundOnly ? 'Normal avec WARP : les pairs ne peuvent pas initier de connexion vers vous' : undefined
          }
        >
          <Wifi className={cn('size-3.5', connection.className)} aria-hidden />
          {connection.label}
        </span>
      ),
    },
    { label: 'Nœuds DHT', value: formatCount(server?.dhtNodes ?? 0) },
    { label: 'Pairs connectés', value: formatCount(server?.peers ?? 0) },
    {
      label: 'Limites globales',
      value: `↓ ${server?.dlLimit ? formatSpeed(server.dlLimit) : '∞'} · ↑ ${server?.ulLimit ? formatSpeed(server.ulLimit) : '∞'}`,
    },
  ];

  return (
    <Panel
      title="Serveur"
      description="État du moteur BitTorrent"
      action={
        <Link to="/settings/server" className={buttonClasses('ghost', 'sm')}>
          <Server className="size-4" /> Réglages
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
              label="Vitesse réduite"
              description="Applique les limites alternatives."
            />
          </div>
        </div>
      </div>
    </Panel>
  );
}

function SpacePanel({ stats }: { stats: Stats | undefined }) {
  const usage = stats?.usage;
  return (
    <Panel title="Votre espace" description="Stockage et activité de votre compte">
      <div className="space-y-5">
        <div>
          <div className="mb-2 flex items-baseline justify-between text-sm">
            <span className="text-ink-3">Espace utilisé</span>
            <span className="font-medium tabular-nums text-ink">
              {formatBytes(usage?.bytes ?? 0)}
              {usage?.quotaBytes ? <span className="text-ink-3"> / {formatBytes(usage.quotaBytes)}</span> : null}
            </span>
          </div>
          <Meter
            value={usage?.quotaBytes ? usage.bytes / usage.quotaBytes : 0}
            tone="severity"
            label="Espace utilisé"
          />
          {!usage?.quotaBytes && <p className="mt-2 text-xs text-ink-3">Aucun quota n’est appliqué à votre compte.</p>}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-line bg-surface-2/50 p-3.5">
            <p className="text-xs text-ink-3">Torrents</p>
            <p className="mt-1 text-lg font-semibold text-ink">{formatCount(usage?.torrents ?? 0)}</p>
          </div>
          <div className="rounded-xl border border-line bg-surface-2/50 p-3.5">
            <p className="text-xs text-ink-3">Actifs</p>
            <p className="mt-1 text-lg font-semibold text-ink">{formatCount(stats?.counts.active ?? 0)}</p>
          </div>
        </div>
      </div>
    </Panel>
  );
}

export function DashboardPage() {
  const { data: me } = useMe();
  const { data: stats, isLoading } = useStats();
  const { openAddTorrent } = useShell();
  const isAdmin = me?.user.role === 'admin';

  const quota = stats?.usage.quotaBytes ?? null;
  const diskUsed = stats ? stats.disk.total - stats.disk.free : 0;
  const storageRatio = quota ? (stats?.usage.bytes ?? 0) / quota : stats?.disk.total ? diskUsed / stats.disk.total : 0;

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${me?.user.username ?? ''}`}
        description={
          stats ? (
            <span className="inline-flex items-center gap-2">
              <span className={cn('size-2 rounded-full', stats.connected ? 'bg-good' : 'bg-critical')} aria-hidden />
              {stats.connected
                ? `${plural(stats.counts.active, 'transfert actif', 'transferts actifs')} en ce moment`
                : 'Le moteur BitTorrent est injoignable'}
            </span>
          ) : (
            'Chargement de votre tableau de bord…'
          )
        }
        actions={
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openAddTorrent()}>
            Ajouter un torrent
          </Button>
        }
      />

      {stats && !stats.connected && (
        <Banner tone="critical" title="qBittorrent est injoignable" className="mb-6">
          Les données affichées peuvent être obsolètes. Le panneau se reconnectera automatiquement.
          {isAdmin && stats.server?.lastError && (
            <span className="mt-1 block font-mono text-xs">{stats.server.lastError}</span>
          )}
        </Banner>
      )}

      {stats?.privacy.state === 'down' && (
        <Banner tone="warning" title="Connexion protégée momentanément coupée" className="mb-6">
          Les transferts sont suspendus par le coupe-circuit jusqu’au retour du tunnel WARP (généralement en quelques
          secondes). L’adresse du serveur n’est jamais exposée.
        </Banner>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {isLoading ? (
          [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[132px] rounded-2xl" />)
        ) : (
          <>
            <StatTile
              label="Réception"
              value={formatSpeed(stats?.speeds.dl ?? 0)}
              detail={plural(stats?.counts.downloading ?? 0, 'téléchargement en cours', 'téléchargements en cours')}
              icon={<ArrowDown />}
              iconClassName="bg-dl/10 text-dl ring-dl/20"
            />
            <StatTile
              label="Envoi"
              value={formatSpeed(stats?.speeds.ul ?? 0)}
              detail={plural(stats?.counts.seeding ?? 0, 'torrent en partage', 'torrents en partage')}
              icon={<ArrowUp />}
              iconClassName="bg-ul/10 text-ul ring-ul/20"
            />
            <StatTile
              label={isAdmin ? 'Ratio global' : 'Ratio'}
              value={formatRatio(stats?.totals.ratio ?? 0)}
              detail={`${formatBytes(stats?.totals.uploaded ?? 0)} envoyés · ${formatBytes(stats?.totals.downloaded ?? 0)} reçus`}
              icon={<Repeat />}
              iconClassName="bg-brand-soft text-brand-ink ring-brand/20"
            />
            <StatTile
              label="Stockage"
              value={quota ? formatBytes(stats?.usage.bytes ?? 0) : `${formatBytes(stats?.disk.free ?? 0)} libres`}
              detail={
                quota ? `sur ${formatBytes(quota)} de quota` : `sur ${formatBytes(stats?.disk.total ?? 0)} au total`
              }
              icon={<HardDrive />}
              footer={<Meter value={storageRatio} tone="severity" size="sm" label="Occupation du stockage" />}
            />
          </>
        )}
      </div>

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
