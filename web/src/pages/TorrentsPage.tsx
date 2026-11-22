import { ArrowDownUp, Pause, Play, Plus, RadioTower, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { PageHeader, useShell } from '../components/layout/AppShell.tsx';
import { ReplaceTrackersDialog } from '../components/torrents/ReplaceTrackersDialog.tsx';
import { TorrentDrawer } from '../components/torrents/TorrentDrawer.tsx';
import { TorrentRow } from '../components/torrents/TorrentRow.tsx';
import { useTorrentActions } from '../components/torrents/useTorrentActions.ts';
import { Button } from '../components/ui/button.tsx';
import { Banner, EmptyState, Skeleton } from '../components/ui/feedback.tsx';
import { Checkbox, Input, Select } from '../components/ui/form.tsx';
import { Segmented } from '../components/ui/tabs.tsx';
import { cn } from '../lib/cn.ts';
import { formatBytes, formatSpeed, plural } from '../lib/format.ts';
import { useMe, useTorrents } from '../lib/queries.ts';
import type { Torrent } from '../lib/types.ts';

type Filter = 'all' | 'active' | 'seeding' | 'completed' | 'paused' | 'error';

const ACTIVE = new Set(['downloading', 'metadata', 'stalled', 'queued', 'checking', 'moving']);

const FILTERS: { value: Filter; label: string; match: (t: Torrent) => boolean }[] = [
  { value: 'all', label: 'Tous', match: () => true },
  { value: 'active', label: 'En cours', match: (t) => ACTIVE.has(t.status) && t.progress < 1 },
  { value: 'seeding', label: 'En partage', match: (t) => t.status === 'seeding' },
  { value: 'completed', label: 'Terminés', match: (t) => t.progress >= 1 },
  { value: 'paused', label: 'En pause', match: (t) => t.status === 'paused' || t.status === 'completed' },
  { value: 'error', label: 'Erreurs', match: (t) => t.status === 'error' },
];

type Sort = 'added' | 'name' | 'size' | 'progress' | 'dl' | 'ul' | 'ratio';

const SORTS: Record<Sort, { label: string; compare: (a: Torrent, b: Torrent) => number }> = {
  added: { label: 'Date d’ajout', compare: (a, b) => b.addedOn - a.addedOn },
  name: { label: 'Nom', compare: (a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true }) },
  size: { label: 'Taille', compare: (a, b) => b.size - a.size },
  progress: { label: 'Progression', compare: (a, b) => b.progress - a.progress },
  dl: { label: 'Vitesse de réception', compare: (a, b) => b.dlSpeed - a.dlSpeed },
  ul: { label: 'Vitesse d’envoi', compare: (a, b) => b.upSpeed - a.upSpeed },
  ratio: { label: 'Ratio', compare: (a, b) => b.ratio - a.ratio },
};

const PAGE = 100;

export function TorrentsPage() {
  const { data: me } = useMe();
  const { data, isLoading } = useTorrents();
  const { openAddTorrent } = useShell();
  const actions = useTorrentActions();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [sort, setSort] = useState<Sort>('added');
  const [owner, setOwner] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(PAGE);
  const [replaceOpen, setReplaceOpen] = useState(false);

  const filter = (FILTERS.find((f) => f.value === params.get('filter'))?.value ?? 'all') as Filter;
  const openHash = params.get('open');
  const openTab = params.get('tab') === 'trackers' ? 'trackers' : 'overview';
  const isAdmin = me?.user.role === 'admin';
  const torrents = useMemo(() => data?.torrents ?? [], [data]);

  const setParam = (key: string, value: string | null) => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === null) next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true },
    );
  };

  const owners = useMemo(
    () => [...new Set(torrents.map((t) => t.owner).filter((o): o is string => Boolean(o)))].sort(),
    [torrents],
  );

  const scoped = useMemo(() => (owner ? torrents.filter((t) => t.owner === owner) : torrents), [torrents, owner]);

  const counts = useMemo(
    () => Object.fromEntries(FILTERS.map((f) => [f.value, scoped.filter(f.match).length])) as Record<Filter, number>,
    [scoped],
  );

  const visible = useMemo(() => {
    const query = deferredSearch.trim().toLowerCase();
    const matcher = FILTERS.find((f) => f.value === filter)!.match;
    return scoped
      .filter((t) => matcher(t) && (!query || t.name.toLowerCase().includes(query) || t.hash.startsWith(query)))
      .sort(SORTS[sort].compare);
  }, [scoped, filter, deferredSearch, sort]);

  // Les actions groupées ne portent QUE sur les torrents affichés : un torrent sélectionné puis
  // masqué par un filtre ou une recherche (ou supprimé entre-temps) n'est jamais touché.
  const selectedTorrents = useMemo(() => visible.filter((t) => selected.has(t.hash)), [visible, selected]);
  const selectedCount = selectedTorrents.length;
  const allVisibleSelected = visible.length > 0 && visible.every((t) => selected.has(t.hash));

  const onSelect = useCallback((hash: string, value: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      if (value) next.add(hash);
      else next.delete(hash);
      return next;
    });
  }, []);

  const onOpen = useCallback(
    (hash: string, tab?: 'trackers') =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.set('open', hash);
          if (tab) next.set('tab', tab);
          else next.delete('tab');
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  const totals = useMemo(
    () =>
      visible.reduce((acc, t) => ({ size: acc.size + t.size, dl: acc.dl + t.dlSpeed, ul: acc.ul + t.upSpeed }), {
        size: 0,
        dl: 0,
        ul: 0,
      }),
    [visible],
  );

  return (
    <>
      <PageHeader
        title="Torrents"
        description={
          data ? (
            <>
              {plural(visible.length, 'torrent')} · {formatBytes(totals.size)} · ↓ {formatSpeed(totals.dl)} · ↑{' '}
              {formatSpeed(totals.ul)}
            </>
          ) : (
            'Chargement…'
          )
        }
        actions={
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openAddTorrent()}>
            Ajouter
          </Button>
        }
      />

      {data && !data.connected && (
        <Banner tone="warning" title="qBittorrent est momentanément injoignable" className="mb-5">
          La liste affichée correspond au dernier état connu.
        </Banner>
      )}

      {/* Les filtres gardent toujours leur largeur ; s'il ne reste pas assez de place à côté,
          la recherche et les listes passent à la ligne au lieu de les rogner. */}
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Segmented
          className="shrink-0"
          value={filter}
          onChange={(value) => {
            setParam('filter', value === 'all' ? null : value);
            setLimit(PAGE);
            setSelected(new Set());
          }}
          items={FILTERS.map((f) => ({ value: f.value, label: f.label, count: counts[f.value] }))}
        />
        <div
          className={cn(
            'flex min-w-0 flex-1 basis-full flex-col gap-3 sm:flex-row sm:justify-end',
            isAdmin && owners.length > 0 ? 'sm:basis-[46rem]' : 'sm:basis-[34rem]',
          )}
        >
          <div className="sm:w-72">
            <Input
              icon={<Search className="size-4" />}
              placeholder="Rechercher un torrent…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Rechercher"
              type="search"
            />
          </div>
          {isAdmin && owners.length > 0 && (
            <div className="sm:w-48">
              <Select
                value={owner}
                onChange={(e) => {
                  setOwner(e.target.value);
                  setSelected(new Set());
                }}
                aria-label="Filtrer par utilisateur"
              >
                <option value="">Tous les utilisateurs</option>
                {owners.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div className="sm:w-56">
            <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Trier par">
              {Object.entries(SORTS).map(([value, s]) => (
                <option key={value} value={value}>
                  Trier : {s.label}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </div>

      {visible.length > 0 && (
        <div className="sticky top-14 z-10 -mx-1 mb-3 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface/90 px-4 py-2.5 shadow-card backdrop-blur-xl lg:top-2">
          <label className="flex items-center gap-2.5 text-sm text-ink-2">
            <Checkbox
              checked={allVisibleSelected}
              ref={(el) => {
                if (el) el.indeterminate = selectedCount > 0 && !allVisibleSelected;
              }}
              onChange={(e) => setSelected(e.target.checked ? new Set(visible.map((t) => t.hash)) : new Set())}
              aria-label="Tout sélectionner"
            />
            {selectedCount > 0 ? plural(selectedCount, 'sélectionné', 'sélectionnés') : 'Tout sélectionner'}
          </label>
          {selectedCount > 0 && (
            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                variant="ghost"
                icon={<Play className="size-4" />}
                onClick={() => actions.start(selectedTorrents)}
              >
                Démarrer
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={<Pause className="size-4" />}
                onClick={() => actions.stop(selectedTorrents)}
              >
                Pause
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={<RefreshCw className="size-4" />}
                onClick={() => actions.recheck(selectedTorrents)}
              >
                Revérifier
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={<RadioTower className="size-4" />}
                onClick={() => setReplaceOpen(true)}
              >
                Trackers…
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-critical-ink hover:bg-critical/10 hover:text-critical-ink"
                icon={<Trash2 className="size-4" />}
                onClick={async () => {
                  if (await actions.remove(selectedTorrents)) setSelected(new Set());
                }}
              >
                Supprimer
              </Button>
              <Button size="sm" variant="ghost" icon={<X className="size-4" />} onClick={() => setSelected(new Set())}>
                Annuler
              </Button>
            </div>
          )}
        </div>
      )}

      {isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-[104px] rounded-2xl" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="card">
          {torrents.length === 0 ? (
            <EmptyState
              icon={<ArrowDownUp />}
              title="Votre liste est vide"
              description="Ajoutez un lien magnet ou glissez-déposez un fichier .torrent n’importe où sur cette page."
              action={
                <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openAddTorrent()}>
                  Ajouter un torrent
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={<Search />}
              title="Aucun résultat"
              description="Aucun torrent ne correspond à ces critères."
            />
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {visible.slice(0, limit).map((torrent) => (
            <TorrentRow
              key={torrent.hash}
              torrent={torrent}
              selected={selected.has(torrent.hash)}
              onSelect={onSelect}
              onOpen={onOpen}
              actions={actions}
              showOwner={isAdmin}
            />
          ))}
          {visible.length > limit && (
            <div className="flex justify-center pt-3">
              <Button onClick={() => setLimit((l) => l + PAGE)}>
                Afficher {Math.min(PAGE, visible.length - limit)} de plus
              </Button>
            </div>
          )}
        </div>
      )}

      <TorrentDrawer
        hash={openHash}
        initialTab={openTab}
        onClose={() =>
          setParams(
            (current) => {
              const next = new URLSearchParams(current);
              next.delete('open');
              next.delete('tab');
              return next;
            },
            { replace: true },
          )
        }
      />
      <ReplaceTrackersDialog
        open={replaceOpen}
        onClose={() => setReplaceOpen(false)}
        hashes={selectedTorrents.map((t) => t.hash)}
      />
    </>
  );
}
