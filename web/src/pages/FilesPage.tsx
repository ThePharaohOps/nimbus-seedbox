import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronRight,
  Download,
  Ellipsis,
  Eye,
  EyeOff,
  FileArchive,
  FilePlus2,
  FolderArchive,
  FolderInput,
  FolderOpen,
  FolderPlus,
  House,
  Link2,
  Pencil,
  Play,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Extractions } from '../components/files/Extractions.tsx';
import { FileIcon, isPreviewable } from '../components/files/FileIcon.tsx';
import { MediaViewer } from '../components/files/MediaViewer.tsx';
import { CreateTorrentDialog } from '../components/files/CreateTorrentDialog.tsx';
import { MoveDialog } from '../components/files/MoveDialog.tsx';
import { NameDialog, type NameTarget } from '../components/files/NameDialog.tsx';
import { ShareDialog } from '../components/files/ShareDialog.tsx';
import { WatchProgress, WatchedBadge } from '../components/files/WatchProgress.tsx';
import { PageHeader } from '../components/layout/AppShell.tsx';
import { Button, IconButton, buttonClasses } from '../components/ui/button.tsx';
import { useConfirm } from '../components/ui/confirm.tsx';
import { Banner, EmptyState, Skeleton } from '../components/ui/feedback.tsx';
import { Input } from '../components/ui/form.tsx';
import { Menu } from '../components/ui/menu.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { ApiError, api, fileUrl } from '../lib/api.ts';
import { cn } from '../lib/cn.ts';
import { formatBytes, formatDate, relativeTime } from '../lib/format.ts';
import { defineMessages, useMessages } from '../lib/i18n.tsx';
import { commonMessages } from '../lib/messages.ts';
import { queryKeys, useMe, useMeta, useStats } from '../lib/queries.ts';
import type { FileEntry } from '../lib/types.ts';

const messages = defineMessages({
  fr: {
    downloads: 'Téléchargements',
    mySpace: 'Mon espace',
    deleteFolder: 'Supprimer ce dossier ?',
    deleteFile: 'Supprimer ce fichier ?',
    deleteText: (name: string, isDir: boolean) =>
      `« ${name} » sera définitivement effacé du disque.${isDir ? ' Tout son contenu sera supprimé.' : ''} Si un torrent l’utilise encore, il passera en erreur.`,
    deleteForever: 'Supprimer définitivement',
    deleted: 'Supprimé',
    deleteFailed: 'Suppression impossible',
    title: 'Fichiers',
    usedOf: (used: string, quota: string) => `${used} utilisés sur ${quota}`,
    freeOf: (free: string, total: string) => `${free} libres sur ${total}`,
    subtitle: 'Vos téléchargements terminés et en cours',
    downloadFolder: 'Télécharger le dossier',
    downloadAll: 'Tout télécharger',
    breadcrumb: 'Fil d’Ariane',
    filterPlaceholder: 'Filtrer ce dossier…',
    filter: 'Filtrer',
    inaccessible: 'Dossier inaccessible',
    unexpected: 'Erreur inattendue',
    backToRoot: 'Revenir à la racine',
    name: 'Nom',
    size: 'Taille',
    modified: 'Modifié',
    actions: 'Actions',
    noResults: 'Aucun résultat',
    noMatch: (q: string) => `Rien ne correspond à « ${q} » dans ce dossier.`,
    emptyFolder: 'Ce dossier est vide',
    noFiles: 'Aucun fichier pour l’instant',
    noFilesText: 'Les fichiers de vos torrents apparaîtront ici au fil du téléchargement.',
    seeTorrents: 'Voir mes torrents',
    folder: 'Dossier',
    play: 'Lire',
    preview: 'Aperçu',
    downloadZip: 'Télécharger en ZIP',
    open: 'Ouvrir',
    shareLink: 'Partager par lien…',
    createTorrent: 'Créer un .torrent…',
    delete: 'Supprimer…',
    moreActions: 'Plus d’actions',
    items: (n: number) => `${n} élément${n > 1 ? 's' : ''}`,
    newFolder: 'Nouveau dossier',
    cleanup: 'Nettoyer le disque',
    rename: 'Renommer…',
    move: 'Déplacer…',
    extract: 'Extraire',
    extractFailed: 'Extraction impossible',
    markWatched: 'Marquer comme vu',
    markUnwatched: 'Marquer comme non vu',
    actionFailed: 'Action impossible',
    onlyFile: 'Seul le fichier de ce torrent est affiché.',
    showFolder: 'Voir tout le dossier',
  },
  en: {
    downloads: 'Downloads',
    mySpace: 'My space',
    deleteFolder: 'Delete this folder?',
    deleteFile: 'Delete this file?',
    deleteText: (name: string, isDir: boolean) =>
      `“${name}” will be permanently erased from the disk.${isDir ? ' All of its content will be deleted.' : ''} If a torrent still uses it, that torrent will go into error.`,
    deleteForever: 'Delete permanently',
    deleted: 'Deleted',
    deleteFailed: 'Could not delete',
    title: 'Files',
    usedOf: (used: string, quota: string) => `${used} used of ${quota}`,
    freeOf: (free: string, total: string) => `${free} free of ${total}`,
    subtitle: 'Your completed and ongoing downloads',
    downloadFolder: 'Download folder',
    downloadAll: 'Download all',
    breadcrumb: 'Breadcrumb',
    filterPlaceholder: 'Filter this folder…',
    filter: 'Filter',
    inaccessible: 'Folder unavailable',
    unexpected: 'Unexpected error',
    backToRoot: 'Back to the root',
    name: 'Name',
    size: 'Size',
    modified: 'Modified',
    actions: 'Actions',
    noResults: 'No results',
    noMatch: (q: string) => `Nothing matches “${q}” in this folder.`,
    emptyFolder: 'This folder is empty',
    noFiles: 'No files yet',
    noFilesText: 'The files from your torrents will show up here as they download.',
    seeTorrents: 'See my torrents',
    folder: 'Folder',
    play: 'Play',
    preview: 'Preview',
    downloadZip: 'Download as ZIP',
    open: 'Open',
    shareLink: 'Share via link…',
    createTorrent: 'Create a .torrent…',
    delete: 'Delete…',
    moreActions: 'More actions',
    items: (n: number) => `${n} item${n === 1 ? '' : 's'}`,
    newFolder: 'New folder',
    cleanup: 'Clean up disk',
    rename: 'Rename…',
    move: 'Move…',
    extract: 'Extract',
    extractFailed: 'Could not extract',
    markWatched: 'Mark as watched',
    markUnwatched: 'Mark as not watched',
    actionFailed: 'Action failed',
    onlyFile: 'Only this torrent’s file is shown.',
    showFolder: 'Show the whole folder',
  },
});

/** Archive que le serveur sait extraire ; d'une archive découpée, seul le premier volume. */
const isArchive = ({ type, name }: FileEntry) =>
  type === 'file' && /\.(rar|tar|(zip|7z)(\.001)?)$/i.test(name) && !/\.part0*([2-9]|[1-9]\d+)\.rar$/i.test(name);

export function FilesPage() {
  const { data: me } = useMe();
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
  const { data: meta } = useMeta();
  const { data: stats } = useStats();
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState('');
  const [preview, setPreview] = useState<FileEntry | null>(null);
  const [shareTarget, setShareTarget] = useState<{ path: string; name: string; isDir: boolean } | null>(null);
  const [torrentTarget, setTorrentTarget] = useState<{ path: string; name: string } | null>(null);

  const [nameTarget, setNameTarget] = useState<NameTarget | null>(null);
  const [moveTarget, setMoveTarget] = useState<{ path: string; name: string } | null>(null);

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

  // Arrivée depuis « Continuer à regarder » : la lecture démarre aussitôt, une seule fois.
  const playName = params.get('play');
  useEffect(() => {
    if (!playName || !data || data.path !== path) return;
    setPreview(data.entries.find((e) => e.type === 'file' && e.name === playName) ?? null);
    setParams(path ? { path } : {}, { replace: true });
  }, [playName, data, path, setParams]);

  const segments = path ? path.split('/') : [];
  // Arrivée depuis un torrent d'un seul fichier : lui seul est affiché. S'il n'est pas (ou plus)
  // là, ou dès qu'une recherche est saisie, la page montre le dossier.
  const fileName = params.get('file');
  const onlyFile = filter.trim() ? undefined : data?.entries.find((e) => e.type === 'file' && e.name === fileName);
  const entries = useMemo(() => {
    if (onlyFile) return [onlyFile];
    const q = filter.trim().toLowerCase();
    return (data?.entries ?? []).filter((e) => !q || e.name.toLowerCase().includes(q));
  }, [data, filter, onlyFile]);
  const totalSize = entries.reduce((sum, e) => sum + e.size, 0);
  const rootLabel = me?.user.role === 'admin' ? t.downloads : t.mySpace;

  const open = (entry: FileEntry) => {
    if (entry.type === 'dir') navigateTo(entry.path);
    else if (isPreviewable(entry.kind)) setPreview(entry);
    else window.location.href = fileUrl.download(entry.path);
  };

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['files'] });

  const extract = async (entry: FileEntry) => {
    try {
      await api.extract(entry.path);
      void queryClient.invalidateQueries({ queryKey: queryKeys.extractions });
    } catch (err) {
      toast.error(t.extractFailed, err instanceof ApiError ? err.message : undefined);
    }
  };

  const setWatched = async (entry: FileEntry, watched: boolean) => {
    try {
      await api.setWatched(entry.path, watched);
      refresh();
      void queryClient.invalidateQueries({ queryKey: queryKeys.unfinished });
    } catch (err) {
      toast.error(t.actionFailed, err instanceof ApiError ? err.message : undefined);
    }
  };

  const remove = async (entry: FileEntry) => {
    const { confirmed } = await confirm({
      title: entry.type === 'dir' ? t.deleteFolder : t.deleteFile,
      message: t.deleteText(entry.name, entry.type === 'dir'),
      confirmLabel: t.deleteForever,
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.deleteFiles([entry.path]);
      toast.success(t.deleted, entry.name);
      refresh();
    } catch (err) {
      toast.error(t.deleteFailed, err instanceof ApiError ? err.message : undefined);
    }
  };

  const usage = stats?.usage;

  return (
    <>
      <PageHeader
        title={t.title}
        description={
          usage?.quotaBytes
            ? t.usedOf(formatBytes(usage.bytes), formatBytes(usage.quotaBytes))
            : stats
              ? t.freeOf(formatBytes(stats.disk.free), formatBytes(stats.disk.total))
              : t.subtitle
        }
        actions={
          <>
            <Link to="/files/cleanup" className={buttonClasses('ghost')}>
              <Sparkles className="size-4" /> {t.cleanup}
            </Link>
            <Button icon={<FolderPlus className="size-4" />} onClick={() => setNameTarget({ folder: path })}>
              {t.newFolder}
            </Button>
            {entries.length > 0 && !onlyFile && (
              <a href={fileUrl.download(path)} className={buttonClasses('secondary')} download>
                <FolderArchive className="size-4" />
                {path ? t.downloadFolder : t.downloadAll}
              </a>
            )}
          </>
        }
      />

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <nav aria-label={t.breadcrumb} className="min-w-0">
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
            placeholder={t.filterPlaceholder}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            type="search"
            aria-label={t.filter}
          />
        </div>
      </div>

      {meta?.extraction && <Extractions />}

      {onlyFile && !error && (
        <Banner
          className="mb-4"
          action={
            <button
              type="button"
              className="text-sm font-medium text-brand-ink hover:underline"
              onClick={() => navigateTo(path)}
            >
              {t.showFolder}
            </button>
          }
        >
          {t.onlyFile}
        </Banner>
      )}

      {error ? (
        <Banner tone="critical" title={t.inaccessible}>
          {error instanceof ApiError ? error.message : t.unexpected}{' '}
          <button type="button" className="font-medium underline" onClick={() => navigateTo('')}>
            {t.backToRoot}
          </button>
        </Banner>
      ) : (
        <div className={cn('card overflow-hidden transition-opacity', isFetching && !isLoading && 'opacity-90')}>
          <div className="hidden grid-cols-[minmax(0,1fr)_7rem_10rem_8.5rem] gap-4 border-b border-line bg-surface-2/50 px-5 py-2.5 text-xs font-medium text-ink-3 md:grid">
            <span>{t.name}</span>
            <span className="text-right">{t.size}</span>
            <span>{t.modified}</span>
            <span className="sr-only">{t.actions}</span>
          </div>
          {isLoading ? (
            <div className="space-y-2 p-4">
              {[0, 1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-12" />
              ))}
            </div>
          ) : entries.length === 0 ? (
            filter ? (
              <EmptyState icon={<Search />} title={t.noResults} description={t.noMatch(filter)} />
            ) : (
              <EmptyState
                icon={<FolderOpen />}
                title={path ? t.emptyFolder : t.noFiles}
                description={path ? undefined : t.noFilesText}
                action={
                  !path && (
                    <Link to="/torrents" className={buttonClasses('primary')}>
                      {t.seeTorrents}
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
                      <span className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-ink group-hover:text-brand-ink">
                          {entry.name}
                        </span>
                        {entry.progress?.watched && <WatchedBadge />}
                      </span>
                      <span className="block text-xs text-ink-3 md:hidden">
                        {entry.type === 'dir' ? t.folder : formatBytes(entry.size)} · {relativeTime(entry.mtime)}
                      </span>
                      {entry.progress && entry.progress.position > 0 && (
                        <WatchProgress progress={entry.progress} className="mt-1 block max-w-64" />
                      )}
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
                        label={entry.kind === 'video' || entry.kind === 'audio' ? t.play : t.preview}
                        size="sm"
                        onClick={() => setPreview(entry)}
                        className="max-sm:hidden"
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
                      aria-label={entry.type === 'dir' ? t.downloadZip : c.download}
                      title={entry.type === 'dir' ? t.downloadZip : c.download}
                    >
                      <Download className="size-4" />
                    </a>
                    <Menu
                      items={[
                        entry.type === 'dir'
                          ? { label: t.open, icon: <FolderOpen />, onSelect: () => navigateTo(entry.path) }
                          : isPreviewable(entry.kind) && {
                              label: entry.kind === 'video' || entry.kind === 'audio' ? t.play : t.preview,
                              icon: <Play />,
                              onSelect: () => setPreview(entry),
                            },
                        {
                          label: entry.type === 'dir' ? t.downloadZip : c.download,
                          icon: <Download />,
                          onSelect: () => (window.location.href = fileUrl.download(entry.path)),
                        },
                        meta?.sharesEnabled !== false && {
                          label: t.shareLink,
                          icon: <Link2 />,
                          onSelect: () =>
                            setShareTarget({ path: entry.path, name: entry.name, isDir: entry.type === 'dir' }),
                        },
                        (entry.kind === 'video' || entry.progress !== null) && {
                          label: entry.progress?.watched ? t.markUnwatched : t.markWatched,
                          icon: entry.progress?.watched ? <EyeOff /> : <Eye />,
                          onSelect: () => void setWatched(entry, !entry.progress?.watched),
                        },
                        meta?.extraction === true &&
                          isArchive(entry) && {
                            label: t.extract,
                            icon: <FileArchive />,
                            onSelect: () => void extract(entry),
                          },
                        {
                          label: t.createTorrent,
                          icon: <FilePlus2 />,
                          onSelect: () => setTorrentTarget({ path: entry.path, name: entry.name }),
                        },
                        'separator',
                        {
                          label: t.rename,
                          icon: <Pencil />,
                          onSelect: () =>
                            setNameTarget({ path: entry.path, name: entry.name, isDir: entry.type === 'dir' }),
                        },
                        {
                          label: t.move,
                          icon: <FolderInput />,
                          onSelect: () => setMoveTarget({ path: entry.path, name: entry.name }),
                        },
                        { label: t.delete, icon: <Trash2 />, onSelect: () => void remove(entry), danger: true },
                      ]}
                      trigger={(props) => (
                        <IconButton label={t.moreActions} size="sm" {...props}>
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
              {t.items(entries.length)}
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
      <NameDialog target={nameTarget} onClose={() => setNameTarget(null)} onDone={refresh} />
      <MoveDialog target={moveTarget} onClose={() => setMoveTarget(null)} onDone={refresh} />
      <CreateTorrentDialog target={torrentTarget} onClose={() => setTorrentTarget(null)} />
    </>
  );
}
