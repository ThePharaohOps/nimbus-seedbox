import { useQuery } from '@tanstack/react-query';
import { ChevronRight, CornerLeftUp, Folder, FolderInput } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError, api } from '../../lib/api.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';
import { queryKeys } from '../../lib/queries.ts';
import { Button } from '../ui/button.tsx';
import { Banner, Skeleton } from '../ui/feedback.tsx';
import { Modal } from '../ui/modal.tsx';

const messages = defineMessages({
  fr: {
    title: 'Déplacer vers…',
    text: (name: string) => `« ${name} » garde ses liens de partage. Un torrent continue d’être partagé.`,
    root: 'Racine',
    parent: 'Dossier parent',
    noFolder: 'Aucun sous-dossier ici.',
    move: 'Déplacer ici',
    failed: 'Déplacement impossible',
  },
  en: {
    title: 'Move to…',
    text: (name: string) => `“${name}” keeps its share links. A torrent keeps seeding.`,
    root: 'Root',
    parent: 'Parent folder',
    noFolder: 'No subfolder here.',
    move: 'Move here',
    failed: 'Could not move',
  },
});

const parentOf = (path: string) => path.split('/').slice(0, -1).join('/');

const rowClasses =
  'flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-sm text-ink transition-colors hover:bg-surface-2';

/** Choix du dossier de destination, en parcourant l'espace de l'utilisateur. */
export function MoveDialog({
  target,
  onClose,
  onDone,
}: {
  target: { path: string; name: string } | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
  const [folder, setFolder] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!target) return;
    setFolder(parentOf(target.path));
    setError(null);
  }, [target]);

  const { data } = useQuery({
    queryKey: queryKeys.files(folder, false),
    queryFn: () => api.files(folder),
    enabled: target !== null,
  });
  const folders = data?.entries.filter((entry) => entry.type === 'dir' && entry.path !== target?.path);

  const open = (path: string) => {
    setFolder(path);
    setError(null);
  };

  const submit = async () => {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      await api.moveFiles([target.path], folder);
      onDone();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={target !== null}
      onClose={onClose}
      locked={busy}
      icon={<FolderInput />}
      title={t.title}
      description={target ? t.text(target.name) : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {c.cancel}
          </Button>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={target !== null && folder === parentOf(target.path)}
          >
            {t.move}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {error && <Banner tone="critical">{error}</Banner>}
        <p className="truncate text-[13px] font-medium text-ink-2" title={folder}>
          {folder ? folder.replaceAll('/', ' › ') : t.root}
        </p>
        <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {folder && (
            <li>
              <button type="button" className={rowClasses} onClick={() => open(parentOf(folder))}>
                <CornerLeftUp className="size-4 text-ink-3" /> {t.parent}
              </button>
            </li>
          )}
          {folders === undefined ? (
            <li className="p-3">
              <Skeleton className="h-8" />
            </li>
          ) : folders.length === 0 ? (
            <li className="px-3.5 py-3 text-sm text-ink-3">{t.noFolder}</li>
          ) : (
            folders.map((entry) => (
              <li key={entry.path}>
                <button type="button" className={rowClasses} onClick={() => open(entry.path)}>
                  <Folder className="size-4 shrink-0 text-brand-ink" />
                  <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                  <ChevronRight className="size-4 shrink-0 text-ink-3" aria-hidden />
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </Modal>
  );
}
