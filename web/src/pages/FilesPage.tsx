import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronRight,
  Download,
  Ellipsis,
  Eye,
  FolderArchive,
  FolderOpen,
  House,
  Link2,
  Play,
  Search,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { FileIcon, isPreviewable } from '../components/files/FileIcon.tsx';
import { MediaViewer } from '../components/files/MediaViewer.tsx';
import { ShareDialog } from '../components/files/ShareDialog.tsx';
import { PageHeader } from '../components/layout/AppShell.tsx';
import { IconButton, buttonClasses } from '../components/ui/button.tsx';
import { useConfirm } from '../components/ui/confirm.tsx';
import { Banner, EmptyState, Skeleton } from '../components/ui/feedback.tsx';
import { Input } from '../components/ui/form.tsx';
import { Menu } from '../components/ui/menu.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { ApiError, api, fileUrl } from '../lib/api.ts';
import { cn } from '../lib/cn.ts';
import { formatBytes, formatDate, plural, relativeTime } from '../lib/format.ts';
import { queryKeys, useMe, useMeta, useStats } from '../lib/queries.ts';
import type { FileEntry } from '../lib/types.ts';

export function FilesPage() {
  const { data: me } = useMe();
  const { data: meta } = useMeta();
  const { data: stats } = useStats();
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState('');
  const [preview, setPreview] = useState<FileEntry | null>(null);
  const [shareTarget, setShareTarget] = useState<{ path: string; name: string; isDir: boolean } | null>(null);

  const path = (params.get('path') ?? '').replace(/^\/+|\/+$/g, '');
  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: queryKeys.files(path, false),
    queryFn: () => api.files(path),
    placeholderData: keepPreviousData,
    refetchInterval: 15_000,
  });

  const navigateTo = (next: string) => {
    setFilter('');
    setParams(next ? { path: next } : {});
  };

  const segments = path ? path.split('/') : [];
  const entries = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (data?.entries ?? []).filter((e) => !q || e.name.toLowerCase().includes(q));
  }, [data, filter]);
  const totalSize = entries.reduce((sum, e) => sum + e.size, 0);
  const rootLabel = me?.user.role === 'admin' ? 'Téléchargements' : 'Mon espace';

  const open = (entry: FileEntry) => {
    if (entry.type === 'dir') navigateTo(entry.path);
    else if (isPreviewable(entry.kind)) setPreview(entry);
    else window.location.href = fileUrl.download(entry.path);
  };

  const remove = async (entry: FileEntry) => {
    const { confirmed } = await confirm({
      title: entry.type === 'dir' ? 'Supprimer ce dossier ?' : 'Supprimer ce fichier ?',
      message: (
        <>
          « {entry.name} » sera définitivement effacé du disque.
          {entry.type === 'dir' && ' Tout son contenu sera supprimé.'} Si un torrent l’utilise encore, il passera en
          erreur.
        </>
      ),
      confirmLabel: 'Supprimer définitivement',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.deleteFiles([entry.path]);
      toast.success('Supprimé', entry.name);
      void queryClient.invalidateQueries({ queryKey: ['files'] });
    } catch (err) {
      toast.error('Suppression impossible', err instanceof ApiError ? err.message : undefined);
    }
  };

  const usage = stats?.usage;

  return (
    <>
      <PageHeader
        title="Fichiers"
        description={
          usage?.quotaBytes
            ? `${formatBytes(usage.bytes)} utilisés sur ${formatBytes(usage.quotaBytes)}`
            : stats
              ? `${formatBytes(stats.disk.free)} libres sur ${formatBytes(stats.disk.total)}`
              : 'Vos téléchargements terminés et en cours'
        }
        actions={
          entries.length > 0 && (
            <a href={fileUrl.download(path)} className={buttonClasses('secondary')} download>
              <FolderArchive className="size-4" />
              {path ? 'Télécharger le dossier' : 'Tout télécharger'}
            </a>
          )
        }
      />

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <nav aria-label="Fil d’Ariane" className="min-w-0">
          <ol className="flex flex-wrap items-center gap-1 text-sm">
            <li>
              <button
                type="button"
                onClick={() => navigateTo('')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-medium transition-colors hover:bg-surface-2',
                  segments.length ? 'text-ink-3 hover:text-ink' : 'text-ink',
                )}
              >
                <House className="size-4" /> {rootLabel}
              </button>
            </li>
            {segments.map((segment, i) => (
              <li key={i} className="flex min-w-0 items-center gap-1">
                <ChevronRight className="size-4 shrink-0 text-ink-3" aria-hidden />
                <button
                  type="button"
                  onClick={() => navigateTo(segments.slice(0, i + 1).join('/'))}
                  className={cn(
                    'max-w-56 truncate rounded-lg px-2 py-1 font-medium transition-colors hover:bg-surface-2',
                    i === segments.length - 1 ? 'text-ink' : 'text-ink-3 hover:text-ink',
                  )}
                  aria-current={i === segments.length - 1 ? 'page' : undefined}
                  title={segment}
                >
                  {segment}
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <div className="sm:w-64">
          <Input
            icon={<Search className="size-4" />}
            placeholder="Filtrer ce dossier…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            type="search"
            aria-label="Filtrer"
          />
        </div>
      </div>

      {error ? (
        <Banner tone="critical" title="Dossier inaccessible">
          {error instanceof ApiError ? error.message : 'Erreur inattendue'}{' '}
          <button type="button" className="font-medium underline" onClick={() => navigateTo('')}>
            Revenir à la racine
          </button>
        </Banner>
      ) : (
        <div className={cn('card overflow-hidden transition-opacity', isFetching && !isLoading && 'opacity-90')}>
          <div className="hidden grid-cols-[minmax(0,1fr)_7rem_10rem_8.5rem] gap-4 border-b border-line bg-surface-2/50 px-5 py-2.5 text-xs font-medium text-ink-3 md:grid">
            <span>Nom</span>
            <span className="text-right">Taille</span>
            <span>Modifié</span>
            <span className="sr-only">Actions</span>
          </div>
          {isLoading ? (
            <div className="space-y-2 p-4">
              {[0, 1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-12" />
              ))}
            </div>
          ) : entries.length === 0 ? (
            filter ? (
              <EmptyState
                icon={<Search />}
                title="Aucun résultat"
                description={`Rien ne correspond à « ${filter} » dans ce dossier.`}
              />
            ) : (
              <EmptyState
                icon={<FolderOpen />}
                title={path ? 'Ce dossier est vide' : 'Aucun fichier pour l’instant'}
                description={
                  path ? undefined : 'Les fichiers de vos torrents apparaîtront ici au fil du téléchargement.'
                }
                action={
                  !path && (
                    <Link to="/torrents" className={buttonClasses('primary')}>
                      Voir mes torrents
                    </Link>
                  )
                }
              />
            )
          ) : (
            <ul className="divide-y divide-line">
              {entries.map((entry) => (
                <li
                  key={entry.path}
                  className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-4 py-2.5 transition-colors hover:bg-surface-2/50 sm:px-5 md:grid-cols-[minmax(0,1fr)_7rem_10rem_8.5rem]"
                >
                  <button
                    type="button"
                    onClick={() => open(entry)}
                    className="flex min-w-0 items-center gap-3 text-left"
                    title={entry.name}
                  >
                    <FileIcon kind={entry.kind} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-ink group-hover:text-brand-ink">
                        {entry.name}
                      </span>
                      <span className="block text-xs text-ink-3 md:hidden">
                        {entry.type === 'dir' ? 'Dossier' : formatBytes(entry.size)} · {relativeTime(entry.mtime)}
                      </span>
                    </span>
                  </button>
                  <span className="hidden text-right text-sm tabular-nums text-ink-2 md:block">
                    {entry.type === 'dir' ? '—' : formatBytes(entry.size)}
                  </span>
                  <span className="hidden text-sm text-ink-3 md:block" title={formatDate(entry.mtime)}>
                    {relativeTime(entry.mtime)}
                  </span>
                  <div className="flex items-center justify-end gap-0.5">
                    {entry.type === 'file' && isPreviewable(entry.kind) && (
                      <IconButton
                        label={entry.kind === 'video' || entry.kind === 'audio' ? 'Lire' : 'Aperçu'}
                        size="sm"
                        onClick={() => setPreview(entry)}
                        className="hidden sm:inline-flex"
                      >
                        {entry.kind === 'video' || entry.kind === 'audio' ? (
                          <Play className="size-4" />
                        ) : (
                          <Eye className="size-4" />
                        )}
                      </IconButton>
                    )}
                    <a
                      href={fileUrl.download(entry.path)}
                      download
                      className="hidden size-8 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink sm:inline-flex"
                      aria-label={entry.type === 'dir' ? 'Télécharger en ZIP' : 'Télécharger'}
                      title={entry.type === 'dir' ? 'Télécharger en ZIP' : 'Télécharger'}
                    >
                      <Download className="size-4" />
                    </a>
                    <Menu
                      items={[
                        entry.type === 'dir'
                          ? { label: 'Ouvrir', icon: <FolderOpen />, onSelect: () => navigateTo(entry.path) }
                          : isPreviewable(entry.kind) && {
                              label: entry.kind === 'video' || entry.kind === 'audio' ? 'Lire' : 'Aperçu',
                              icon: <Play />,
                              onSelect: () => setPreview(entry),
                            },
                        {
                          label: entry.type === 'dir' ? 'Télécharger en ZIP' : 'Télécharger',
                          icon: <Download />,
                          onSelect: () => (window.location.href = fileUrl.download(entry.path)),
                        },
                        meta?.sharesEnabled !== false && {
                          label: 'Partager par lien…',
                          icon: <Link2 />,
                          onSelect: () =>
                            setShareTarget({ path: entry.path, name: entry.name, isDir: entry.type === 'dir' }),
                        },
                        'separator',
                        { label: 'Supprimer…', icon: <Trash2 />, onSelect: () => void remove(entry), danger: true },
                      ]}
                      trigger={(props) => (
                        <IconButton label="Plus d’actions" size="sm" {...props}>
                          <Ellipsis className="size-4" />
                        </IconButton>
                      )}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
          {entries.length > 0 && (
            <div className="border-t border-line bg-surface-2/40 px-5 py-2.5 text-xs text-ink-3">
              {plural(entries.length, 'élément')}
              {totalSize > 0 && ` · ${formatBytes(totalSize)}`}
            </div>
          )}
        </div>
      )}

      <MediaViewer
        entry={preview}
        siblings={data?.entries ?? []}
        onClose={() => setPreview(null)}
        onNavigate={setPreview}
      />
      <ShareDialog target={shareTarget} onClose={() => setShareTarget(null)} />
    </>
  );
}
