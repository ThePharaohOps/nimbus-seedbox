import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Sparkles, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { FileIcon, useKindLabels } from '../components/files/FileIcon.tsx';
import { PageHeader } from '../components/layout/AppShell.tsx';
import { Button, buttonClasses } from '../components/ui/button.tsx';
import { useConfirm } from '../components/ui/confirm.tsx';
import { Banner, EmptyState, Meter, Skeleton } from '../components/ui/feedback.tsx';
import { Checkbox } from '../components/ui/form.tsx';
import { Panel } from '../components/ui/panel.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { ApiError, api } from '../lib/api.ts';
import { fileUrlInFolder } from '../lib/file-links.ts';
import { formatBytes, plural, relativeTime } from '../lib/format.ts';
import { defineMessages, useMessages } from '../lib/i18n.tsx';
import { queryKeys } from '../lib/queries.ts';
import type { StorageItem, StorageReport } from '../lib/types.ts';

const messages = defineMessages({
  fr: {
    title: 'Nettoyage du disque',
    subtitle: 'Ce qui prend de la place, et ce qui ne sert plus.',
    back: 'Fichiers',
    failed: 'Analyse impossible',
    unexpected: 'Erreur inattendue',
    truncated: 'Il y a trop de fichiers pour tout analyser : le résultat est partiel.',
    byKind: 'Répartition',
    total: (size: string, files: string) => `${size} · ${files}`,
    file: 'fichier',
    orphans: 'Sans torrent',
    orphansText:
      'Ces fichiers n’appartiennent à aucun torrent de la liste. Vérifiez avant de supprimer : ce peut être un fichier que vous avez gardé exprès.',
    noOrphans: 'Tout est propre',
    noOrphansText: 'Chaque fichier appartient à un torrent.',
    selectAll: 'Tout sélectionner',
    select: (name: string) => `Sélectionner ${name}`,
    other: 'Autres',
    delete: 'Supprimer',
    deleteSize: (size: string) => `Supprimer (${size})`,
    confirmTitle: (n: number) => (n > 1 ? `Supprimer ${n} éléments ?` : 'Supprimer cet élément ?'),
    confirmText: (size: string) => `${size} seront libérés. Cette suppression est définitive.`,
    confirm: 'Supprimer définitivement',
    deleted: (size: string) => `${size} libérés`,
    deleteFailed: 'Suppression impossible',
    largest: 'Les plus gros fichiers',
    largestText: 'Pour supprimer un fichier utilisé par un torrent, supprimez plutôt le torrent avec ses fichiers.',
    none: 'Aucun fichier.',
  },
  en: {
    title: 'Disk cleanup',
    subtitle: 'What takes up space, and what is no longer needed.',
    back: 'Files',
    failed: 'Could not analyze the disk',
    unexpected: 'Unexpected error',
    truncated: 'There are too many files to analyze them all: the result is partial.',
    byKind: 'Breakdown',
    total: (size: string, files: string) => `${size} · ${files}`,
    file: 'file',
    orphans: 'Without a torrent',
    orphansText:
      'These files do not belong to any torrent in the list. Check before deleting: you may have kept some of them on purpose.',
    noOrphans: 'All clean',
    noOrphansText: 'Every file belongs to a torrent.',
    selectAll: 'Select all',
    select: (name: string) => `Select ${name}`,
    other: 'Other',
    delete: 'Delete',
    deleteSize: (size: string) => `Delete (${size})`,
    confirmTitle: (n: number) => (n === 1 ? 'Delete this item?' : `Delete ${n} items?`),
    confirmText: (size: string) => `${size} will be freed. This cannot be undone.`,
    confirm: 'Delete permanently',
    deleted: (size: string) => `${size} freed`,
    deleteFailed: 'Could not delete',
    largest: 'Largest files',
    largestText: 'To delete a file used by a torrent, delete the torrent along with its files instead.',
    none: 'No files.',
  },
});

const sumSizes = (items: StorageItem[]) => items.reduce((sum, item) => sum + item.size, 0);
/** L'API supprime au plus ce nombre d'éléments à la fois. */
const DELETE_BATCH = 100;

export function CleanupPage() {
  const t = useMessages(messages);
  const { data, error, isLoading } = useQuery({
    queryKey: queryKeys.storage,
    queryFn: api.storage,
    refetchOnWindowFocus: false,
  });
  const report = data?.report;
  return (
    <>
      <PageHeader
        title={t.title}
        description={t.subtitle}
        actions={
          <Link to="/files" className={buttonClasses('secondary')}>
            <ArrowLeft className="size-4" /> {t.back}
          </Link>
        }
      />
      {error ? (
        <Banner tone="critical" title={t.failed}>
          {error instanceof ApiError ? error.message : t.unexpected}
        </Banner>
      ) : isLoading || !report ? (
        <div className="space-y-6">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-56 rounded-2xl" />
          ))}
        </div>
      ) : (
        <div className="space-y-6">
          {report.truncated && <Banner tone="warning">{t.truncated}</Banner>}
          <KindsPanel report={report} />
          <OrphansPanel items={report.orphans} />
          <Panel title={t.largest} description={t.largestText} padded={false}>
            {report.largest.length === 0 ? (
              <p className="border-t border-line px-5 py-4 text-sm text-ink-3 sm:px-6">{t.none}</p>
            ) : (
              <ul className="divide-y divide-line border-t border-line">
                {report.largest.map((item) => (
                  <li key={item.path} className="px-5 py-2.5 sm:px-6">
                    <ItemRow item={item} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}
    </>
  );
}

function KindsPanel({ report }: { report: StorageReport }) {
  const t = useMessages(messages);
  const labels = { ...useKindLabels(), other: t.other };
  return (
    <Panel title={t.byKind} description={t.total(formatBytes(report.totalBytes), plural(report.files, t.file))}>
      <ul className="space-y-3">
        {report.byKind.map(({ kind, bytes }) => (
          <li key={kind} className="flex items-center gap-4 text-sm">
            <span className="w-28 shrink-0 text-ink-2">{labels[kind]}</span>
            <Meter value={report.totalBytes ? bytes / report.totalBytes : 0} tone="dl" size="sm" label={labels[kind]} />
            <span className="w-20 shrink-0 text-right tabular-nums text-ink-2">{formatBytes(bytes)}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function OrphansPanel({ items }: { items: StorageItem[] }) {
  const t = useMessages(messages);
  const toast = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  // Un élément disparu depuis l'analyse précédente ne compte plus.
  const chosen = useMemo(() => items.filter((item) => selected.has(item.path)), [items, selected]);
  const size = formatBytes(sumSizes(chosen));

  const toggle = (path: string, value: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (value) next.add(path);
      else next.delete(path);
      return next;
    });

  const remove = async () => {
    const { confirmed } = await confirm({
      title: t.confirmTitle(chosen.length),
      message: t.confirmText(size),
      confirmLabel: t.confirm,
      danger: true,
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      const paths = chosen.map((item) => item.path);
      for (let i = 0; i < paths.length; i += DELETE_BATCH) await api.deleteFiles(paths.slice(i, i + DELETE_BATCH));
      toast.success(t.deleted(size));
      setSelected(new Set());
    } catch (error) {
      toast.error(t.deleteFailed, error instanceof ApiError ? error.message : undefined);
    } finally {
      setBusy(false);
      void queryClient.invalidateQueries({ queryKey: ['files'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats });
    }
  };

  if (items.length === 0) {
    return (
      <Panel>
        <EmptyState icon={<Sparkles />} title={t.noOrphans} description={t.noOrphansText} className="py-6" />
      </Panel>
    );
  }
  return (
    <Panel
      title={`${t.orphans} · ${formatBytes(sumSizes(items))}`}
      description={t.orphansText}
      padded={false}
      action={
        <Button
          variant="danger"
          size="sm"
          icon={<Trash2 className="size-4" />}
          onClick={remove}
          loading={busy}
          disabled={chosen.length === 0}
        >
          {chosen.length > 0 ? t.deleteSize(size) : t.delete}
        </Button>
      }
    >
      <label className="flex items-center gap-3 border-t border-line bg-surface-2/40 px-5 py-2.5 text-[13px] text-ink-2 sm:px-6">
        <Checkbox
          checked={chosen.length === items.length}
          ref={(el) => {
            if (el) el.indeterminate = chosen.length > 0 && chosen.length < items.length;
          }}
          onChange={(e) => setSelected(new Set(e.target.checked ? items.map((item) => item.path) : []))}
        />
        {t.selectAll}
      </label>
      <ul className="divide-y divide-line border-t border-line">
        {items.map((item) => (
          <li key={item.path} className="flex items-center gap-3 px-5 py-2.5 sm:px-6">
            <Checkbox
              checked={selected.has(item.path)}
              onChange={(e) => toggle(item.path, e.target.checked)}
              aria-label={t.select(item.name)}
            />
            <ItemRow item={item} />
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** Fichier ou dossier, avec un lien vers son emplacement. */
function ItemRow({ item }: { item: StorageItem }) {
  const url = item.isDir ? `/files?${new URLSearchParams({ path: item.path })}` : fileUrlInFolder(item.path, 'file');
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <FileIcon kind={item.kind} />
      <div className="min-w-0 flex-1">
        <Link to={url} className="block truncate text-sm font-medium text-ink hover:text-brand-ink" title={item.path}>
          {item.name}
        </Link>
        <p className="truncate text-xs text-ink-3">
          {relativeTime(item.mtime)}
          {item.path.includes('/') && ` · ${item.path.slice(0, item.path.lastIndexOf('/'))}`}
        </p>
      </div>
      <span className="shrink-0 text-sm tabular-nums text-ink-2">{formatBytes(item.size)}</span>
    </div>
  );
}
