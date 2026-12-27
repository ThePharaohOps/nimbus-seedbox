import { ArrowDownUp, Pause, Play, Plus, RadioTower, RefreshCw, Search, Tag, Trash2, X } from 'lucide-react';
import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { PageHeader, useShell } from '../components/layout/AppShell.tsx';
import { LabelsDialog, allLabels } from '../components/torrents/LabelsDialog.tsx';
import { ReplaceTrackersDialog } from '../components/torrents/ReplaceTrackersDialog.tsx';
import { TorrentDrawer } from '../components/torrents/TorrentDrawer.tsx';
import { TorrentRow } from '../components/torrents/TorrentRow.tsx';
import { useTorrentActions } from '../components/torrents/useTorrentActions.ts';
import { Button } from '../components/ui/button.tsx';
import { Banner, EmptyState, Skeleton } from '../components/ui/feedback.tsx';
import { Checkbox, Input, Select } from '../components/ui/form.tsx';
import { Segmented } from '../components/ui/tabs.tsx';
import { cn } from '../lib/cn.ts';
import { formatBytes, formatSpeed } from '../lib/format.ts';
import { defineMessages, getLocale, useMessages } from '../lib/i18n.tsx';
import { commonMessages } from '../lib/messages.ts';
import { useMe, useTorrents } from '../lib/queries.ts';
import type { Torrent } from '../lib/types.ts';

type Filter = 'all' | 'active' | 'seeding' | 'completed' | 'paused' | 'error';

const ACTIVE = new Set(['downloading', 'metadata', 'stalled', 'queued', 'checking', 'moving']);

const FILTERS: { value: Filter; match: (t: Torrent) => boolean }[] = [
  { value: 'all', match: () => true },
  { value: 'active', match: (t) => ACTIVE.has(t.status) && t.progress < 1 },
  { value: 'seeding', match: (t) => t.status === 'seeding' },
  { value: 'completed', match: (t) => t.progress >= 1 },
  { value: 'paused', match: (t) => t.status === 'paused' || t.status === 'completed' },
  { value: 'error', match: (t) => t.status === 'error' },
];

type Sort = 'added' | 'name' | 'size' | 'progress' | 'dl' | 'ul' | 'ratio';

const SORTS: Record<Sort, (a: Torrent, b: Torrent) => number> = {
  added: (a, b) => b.addedOn - a.addedOn,
  name: (a, b) => a.name.localeCompare(b.name, getLocale(), { numeric: true }),
  size: (a, b) => b.size - a.size,
  progress: (a, b) => b.progress - a.progress,
  dl: (a, b) => b.dlSpeed - a.dlSpeed,
  ul: (a, b) => b.upSpeed - a.upSpeed,
  ratio: (a, b) => b.ratio - a.ratio,
};

const messages = defineMessages({
  fr: {
    filters: {
      all: 'Tous',
      active: 'En cours',
      seeding: 'En partage',
      // 100 % téléchargés, en partage ou non (« Terminé » désigne ailleurs un torrent arrêté).
      completed: 'Téléchargés',
      paused: 'En pause',
      error: 'Erreurs',
    } satisfies Record<Filter, string>,
    sorts: {
      added: 'Date d’ajout',
      name: 'Nom',
      size: 'Taille',
      progress: 'Progression',
      dl: 'Vitesse de réception',
      ul: 'Vitesse d’envoi',
      ratio: 'Ratio',
    } satisfies Record<Sort, string>,
    title: 'Torrents',
    count: (n: number) => `${n} torrent${n > 1 ? 's' : ''}`,
    loading: 'Chargement…',
    add: 'Ajouter',
    qbtDown: 'qBittorrent est momentanément injoignable',
    qbtDownText: 'La liste affichée correspond au dernier état connu.',
    searchPlaceholder: 'Rechercher un torrent…',
    search: 'Rechercher',
    filterByUser: 'Filtrer par utilisateur',
    allUsers: 'Tous les utilisateurs',
    filterByLabel: 'Filtrer par étiquette',
    everyLabel: 'Toutes les étiquettes',
    labels: 'Étiquettes…',
    sortBy: 'Trier par',
    sortOption: (label: string) => `Trier : ${label}`,
    selectAll: 'Tout sélectionner',
    selected: (n: number) => `${n} sélectionné${n > 1 ? 's' : ''}`,
    start: 'Démarrer',
    pause: 'Pause',
    recheck: 'Revérifier',
    trackers: 'Trackers…',
    delete: 'Supprimer',
    emptyTitle: 'Votre liste est vide',
    emptyText: 'Ajoutez un lien magnet ou glissez-déposez un fichier .torrent n’importe où sur cette page.',
    addTorrent: 'Ajouter un torrent',
    noResults: 'Aucun résultat',
    noResultsText: 'Aucun torrent ne correspond à ces critères.',
    showMore: (n: number) => `Afficher ${n} de plus`,
  },
  en: {
    filters: {
      all: 'All',
      active: 'Active',
      seeding: 'Seeding',
      completed: 'Downloaded',
      paused: 'Paused',
      error: 'Errors',
    },
    sorts: {
      added: 'Date added',
      name: 'Name',
      size: 'Size',
      progress: 'Progress',
      dl: 'Download speed',
      ul: 'Upload speed',
      ratio: 'Ratio',
    },
    title: 'Torrents',
    count: (n: number) => `${n} torrent${n === 1 ? '' : 's'}`,
    loading: 'Loading…',
    add: 'Add',
    qbtDown: 'qBittorrent is temporarily unreachable',
    qbtDownText: 'The list shows the last known state.',
    searchPlaceholder: 'Search torrents…',
    search: 'Search',
    filterByUser: 'Filter by user',
    allUsers: 'All users',
    filterByLabel: 'Filter by label',
    everyLabel: 'All labels',
    labels: 'Labels…',
    sortBy: 'Sort by',
    sortOption: (label: string) => `Sort: ${label}`,
    selectAll: 'Select all',
    selected: (n: number) => `${n} selected`,
    start: 'Start',
    pause: 'Pause',
    recheck: 'Recheck',
    trackers: 'Trackers…',
    delete: 'Delete',
    emptyTitle: 'Your list is empty',
    emptyText: 'Add a magnet link or drag and drop a .torrent file anywhere on this page.',
    addTorrent: 'Add a torrent',
    noResults: 'No results',
    noResultsText: 'No torrent matches these criteria.',
    showMore: (n: number) => `Show ${n} more`,
  },
});

const PAGE = 100;

/** Largeur qu'il faut à la recherche et au tri, avec zéro, une ou deux listes de filtres. */
const FILTER_BASIS = ['sm:basis-[34rem]', 'sm:basis-[46rem]', 'sm:basis-[58rem]'];

export function TorrentsPage() {
  const { data: me } = useMe();
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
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
  const [labelTargets, setLabelTargets] = useState<Torrent[] | null>(null);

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

  const labels = useMemo(() => allLabels(torrents), [torrents]);
  // Une étiquette que plus aucun torrent ne porte ne filtre plus rien.
  const labelParam = params.get('label');
  const label = labelParam && labels.includes(labelParam) ? labelParam : '';

  const scoped = useMemo(
    () => torrents.filter((t) => (!owner || t.owner === owner) && (!label || t.labels.includes(label))),
    [torrents, owner, label],
  );

  const counts = useMemo(
    () => Object.fromEntries(FILTERS.map((f) => [f.value, scoped.filter(f.match).length])) as Record<Filter, number>,
    [scoped],
  );

  const visible = useMemo(() => {
    const query = deferredSearch.trim().toLowerCase();
    const matcher = FILTERS.find((f) => f.value === filter)!.match;
    return scoped
      .filter((t) => matcher(t) && (!query || t.name.toLowerCase().includes(query) || t.hash.startsWith(query)))
      .sort(SORTS[sort]);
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

  const onEditLabels = useCallback((torrent: Torrent) => setLabelTargets([torrent]), []);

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
        title={t.title}
        description={
          data ? (
            <>
              {t.count(visible.length)} · {formatBytes(totals.size)} · ↓ {formatSpeed(totals.dl)} · ↑{' '}
              {formatSpeed(totals.ul)}
            </>
          ) : (
            t.loading
          )
        }
        actions={
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openAddTorrent()}>
            {t.add}
          </Button>
        }
      />

      {data && !data.connected && (
        <Banner tone="warning" title={t.qbtDown} className="mb-5">
          {t.qbtDownText}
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
          items={FILTERS.map((f) => ({ value: f.value, label: t.filters[f.value], count: counts[f.value] }))}
        />
        <div
          className={cn(
            'flex min-w-0 flex-1 basis-full flex-col gap-3 sm:flex-row sm:justify-end',
            FILTER_BASIS[Number(isAdmin && owners.length > 0) + Number(labels.length > 0)],
          )}
        >
          <div className="sm:w-72">
            <Input
              icon={<Search className="size-4" />}
              placeholder={t.searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={t.search}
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
                aria-label={t.filterByUser}
              >
                <option value="">{t.allUsers}</option>
                {owners.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </Select>
            </div>
          )}
          {labels.length > 0 && (
            <div className="sm:w-48">
              <Select
                value={label}
                onChange={(e) => {
                  setParam('label', e.target.value || null);
                  setSelected(new Set());
                }}
                aria-label={t.filterByLabel}
              >
                <option value="">{t.everyLabel}</option>
                {labels.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div className="sm:w-56">
            <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={t.sortBy}>
              {(Object.keys(SORTS) as Sort[]).map((value) => (
                <option key={value} value={value}>
                  {t.sortOption(t.sorts[value])}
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
              aria-label={t.selectAll}
            />
            {selectedCount > 0 ? t.selected(selectedCount) : t.selectAll}
          </label>
          {selectedCount > 0 && (
            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                variant="ghost"
                icon={<Play className="size-4" />}
                onClick={() => actions.start(selectedTorrents)}
              >
                {t.start}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={<Pause className="size-4" />}
                onClick={() => actions.stop(selectedTorrents)}
              >
                {t.pause}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={<RefreshCw className="size-4" />}
                onClick={() => actions.recheck(selectedTorrents)}
              >
                {t.recheck}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={<Tag className="size-4" />}
                onClick={() => setLabelTargets(selectedTorrents)}
              >
                {t.labels}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={<RadioTower className="size-4" />}
                onClick={() => setReplaceOpen(true)}
              >
                {t.trackers}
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
                {t.delete}
              </Button>
              <Button size="sm" variant="ghost" icon={<X className="size-4" />} onClick={() => setSelected(new Set())}>
                {c.cancel}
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
              title={t.emptyTitle}
              description={t.emptyText}
              action={
                <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openAddTorrent()}>
                  {t.addTorrent}
                </Button>
              }
            />
          ) : (
            <EmptyState icon={<Search />} title={t.noResults} description={t.noResultsText} />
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
              onEditLabels={onEditLabels}
              actions={actions}
              showOwner={isAdmin}
            />
          ))}
          {visible.length > limit && (
            <div className="flex justify-center pt-3">
              <Button onClick={() => setLimit((l) => l + PAGE)}>
                {t.showMore(Math.min(PAGE, visible.length - limit))}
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
      <LabelsDialog targets={labelTargets} known={labels} onClose={() => setLabelTargets(null)} />
      <ReplaceTrackersDialog
        open={replaceOpen}
        onClose={() => setReplaceOpen(false)}
        hashes={selectedTorrents.map((t) => t.hash)}
      />
    </>
  );
}
