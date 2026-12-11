import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Database, Download, Ellipsis, HardDriveUpload, RotateCcw, Save, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { PasswordPrompt } from '../../components/PasswordPrompt.tsx';
import { Button, IconButton } from '../../components/ui/button.tsx';
import { useConfirm } from '../../components/ui/confirm.tsx';
import { Badge, Banner, Skeleton, Spinner } from '../../components/ui/feedback.tsx';
import { Field, Input, Switch } from '../../components/ui/form.tsx';
import { Menu } from '../../components/ui/menu.tsx';
import { Modal } from '../../components/ui/modal.tsx';
import { Panel } from '../../components/ui/panel.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { formatBytes, formatDate } from '../../lib/format.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';
import { queryKeys } from '../../lib/queries.ts';
import type { Backup, BackupKind } from '../../lib/types.ts';

const messages = defineMessages({
  fr: {
    title: 'Sauvegardes de la base',
    text: 'Comptes, réglages, jetons, règles et journal. Les fichiers téléchargés n’en font pas partie : sauvegardez le dossier des téléchargements à part.',
    backupNow: 'Sauvegarder maintenant',
    created: 'Sauvegarde créée',
    none: 'Aucune sauvegarde pour le moment.',
    kinds: {
      manual: 'Manuelle',
      auto: 'Automatique',
      'pre-update': 'Avant mise à jour',
      'pre-restore': 'Avant restauration',
    } satisfies Record<BackupKind, string>,
    actionsFor: (date: string) => `Actions pour la sauvegarde du ${date}`,
    download: 'Télécharger',
    restore: 'Restaurer',
    remove: 'Supprimer',
    removeTitle: 'Supprimer cette sauvegarde ?',
    removeText: 'Le fichier sera effacé du serveur.',
    removed: 'Sauvegarde supprimée',
    downloadTitle: 'Télécharger la sauvegarde',
    downloadText: 'Elle contient les empreintes des mots de passe et les secrets chiffrés : conservez-la en lieu sûr.',
    restoreTitle: 'Restaurer cette sauvegarde ?',
    restoreText: 'Comptes, réglages et journal reviennent à leur état de cette date.',
    restoreWarning:
      'Le panneau redémarre et tout le monde devra se reconnecter. La base actuelle est sauvegardée avant d’être remplacée.',
    secretNote:
      'La sauvegarde doit venir de ce serveur (même APP_SECRET), sinon la 2FA et les notifications seront à reconfigurer.',
    auto: 'Sauvegarde automatique',
    autoLabel: 'Sauvegarder la base chaque jour',
    autoText: 'Les plus anciennes sont supprimées au-delà du nombre choisi.',
    keep: 'Sauvegardes automatiques conservées',
    saved: 'Réglages enregistrés',
    fromFile: 'Restaurer un fichier',
    fromFileText: 'Une sauvegarde téléchargée auparavant depuis cette page (fichier .db, 100 Mo au plus).',
    chooseFile: 'Choisir un fichier…',
    actionFailed: 'Action impossible',
    restartingTitle: 'Restauration en cours',
    restartingText: 'Le panneau redémarre avec la sauvegarde. La page se rechargera d’elle-même.',
  },
  en: {
    title: 'Database backups',
    text: 'Accounts, settings, tokens, rules and the audit log. Downloaded files are not included: back up the downloads folder separately.',
    backupNow: 'Back up now',
    created: 'Backup created',
    none: 'No backups yet.',
    kinds: {
      manual: 'Manual',
      auto: 'Automatic',
      'pre-update': 'Before update',
      'pre-restore': 'Before restore',
    } satisfies Record<BackupKind, string>,
    actionsFor: (date: string) => `Actions for the backup of ${date}`,
    download: 'Download',
    restore: 'Restore',
    remove: 'Delete',
    removeTitle: 'Delete this backup?',
    removeText: 'The file will be erased from the server.',
    removed: 'Backup deleted',
    downloadTitle: 'Download the backup',
    downloadText: 'It contains password hashes and encrypted secrets: keep it somewhere safe.',
    restoreTitle: 'Restore this backup?',
    restoreText: 'Accounts, settings and the audit log go back to their state at that date.',
    restoreWarning:
      'The panel restarts and everyone will have to sign in again. The current database is backed up before being replaced.',
    secretNote:
      'The backup must come from this server (same APP_SECRET), otherwise 2FA and notifications must be set up again.',
    auto: 'Automatic backup',
    autoLabel: 'Back up the database every day',
    autoText: 'The oldest ones are deleted beyond the chosen number.',
    keep: 'Automatic backups kept',
    saved: 'Settings saved',
    fromFile: 'Restore a file',
    fromFileText: 'A backup previously downloaded from this page (.db file, 100 MB at most).',
    chooseFile: 'Choose a file…',
    actionFailed: 'Action failed',
    restartingTitle: 'Restoring',
    restartingText: 'The panel is restarting with the backup. The page will reload by itself.',
  },
});

/** Action demandant le mot de passe : télécharger ou restaurer une sauvegarde, ou restaurer un fichier. */
type PendingAction =
  { kind: 'download'; backup: Backup } | { kind: 'restore'; backup: Backup } | { kind: 'upload'; file: File };

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function BackupsPage() {
  const t = useMessages(messages);
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const { data } = useQuery({ queryKey: queryKeys.backups, queryFn: api.backups });
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [restarting, setRestarting] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.backups });

  const create = async () => {
    setCreating(true);
    try {
      await api.createBackup();
      toast.success(t.created);
      void refresh();
    } catch (error) {
      toast.error(t.actionFailed, error instanceof ApiError ? error.message : undefined);
    } finally {
      setCreating(false);
    }
  };

  const remove = async (backup: Backup) => {
    const { confirmed } = await confirm({
      title: t.removeTitle,
      message: t.removeText,
      confirmLabel: t.remove,
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.deleteBackup(backup.name);
      toast.success(t.removed);
    } catch (error) {
      toast.error(t.actionFailed, error instanceof ApiError ? error.message : undefined);
    }
    void refresh();
  };

  const run = async (password: string) => {
    if (!pending) return;
    if (pending.kind === 'download') {
      saveBlob(await api.downloadBackup(pending.backup.name, password), pending.backup.name);
      setPending(null);
      return;
    }
    if (pending.kind === 'restore') await api.restoreBackup(pending.backup.name, password);
    else await api.restoreUpload(pending.file, password);
    setPending(null);
    setRestarting(true);
  };

  if (!data) return <Skeleton className="h-72 rounded-2xl" />;

  return (
    <div className="space-y-6">
      <Panel
        title={t.title}
        description={t.text}
        padded={false}
        action={
          <Button size="sm" icon={<Save className="size-4" />} onClick={create} loading={creating}>
            {t.backupNow}
          </Button>
        }
      >
        {data.backups.length ? (
          <ul className="divide-y divide-line border-t border-line">
            {data.backups.map((backup) => (
              <li key={backup.name} className="flex items-center gap-4 px-5 py-3.5 sm:px-6">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-ink-2 ring-1 ring-line">
                  <Database className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                    {formatDate(backup.createdAt)}
                    <Badge tone={backup.kind === 'manual' ? 'brand' : 'neutral'}>{t.kinds[backup.kind]}</Badge>
                  </p>
                  <p className="mt-0.5 truncate text-xs text-ink-3">
                    Nimbus {backup.version} · {formatBytes(backup.size)}
                  </p>
                </div>
                <Menu
                  items={[
                    {
                      label: t.download,
                      icon: <Download />,
                      onSelect: () => setPending({ kind: 'download', backup }),
                    },
                    { label: t.restore, icon: <RotateCcw />, onSelect: () => setPending({ kind: 'restore', backup }) },
                    'separator',
                    { label: t.remove, icon: <Trash2 />, danger: true, onSelect: () => void remove(backup) },
                  ]}
                  trigger={(props) => (
                    <IconButton label={t.actionsFor(formatDate(backup.createdAt))} size="sm" {...props}>
                      <Ellipsis className="size-4" />
                    </IconButton>
                  )}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="border-t border-line px-5 py-4 text-sm text-ink-3 sm:px-6">{t.none}</p>
        )}
      </Panel>

      <AutoBackupPanel auto={data.settings.auto} keep={data.settings.keep} onSaved={refresh} />

      <Panel title={t.fromFile} description={t.fromFileText}>
        <FilePicker onPick={(file) => setPending({ kind: 'upload', file })} />
      </Panel>

      <PasswordPrompt
        open={pending !== null}
        title={pending?.kind === 'download' ? t.downloadTitle : t.restoreTitle}
        description={pending?.kind === 'download' ? t.downloadText : t.restoreText}
        confirmLabel={pending?.kind === 'download' ? t.download : t.restore}
        danger={pending?.kind !== 'download'}
        onClose={() => setPending(null)}
        onConfirm={run}
      >
        {pending?.kind !== 'download' && (
          <Banner tone="warning">
            {t.restoreWarning} {t.secretNote}
          </Banner>
        )}
      </PasswordPrompt>
      <RestartingModal open={restarting} />
    </div>
  );
}

function AutoBackupPanel({ auto, keep, onSaved }: { auto: boolean; keep: number; onSaved: () => void }) {
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
  const toast = useToast();
  const [enabled, setEnabled] = useState(auto);
  const [count, setCount] = useState(String(keep));
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setEnabled(auto);
    setCount(String(keep));
  }, [auto, keep]);

  const dirty = enabled !== auto || Number(count) !== keep;
  const save = async () => {
    setBusy(true);
    try {
      await api.saveBackupSettings({ auto: enabled, keep: Number(count) });
      toast.success(t.saved);
      onSaved();
    } catch (error) {
      toast.error(t.actionFailed, error instanceof ApiError ? error.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title={t.auto}>
      <div className="space-y-5">
        <Switch checked={enabled} onChange={setEnabled} label={t.autoLabel} description={t.autoText} />
        <div className="flex flex-wrap items-end justify-between gap-4">
          <Field label={t.keep} className="w-56">
            {(id) => (
              <Input
                id={id}
                type="number"
                min={1}
                max={60}
                value={count}
                disabled={!enabled}
                onChange={(e) => setCount(e.target.value)}
              />
            )}
          </Field>
          <Button variant="primary" onClick={save} loading={busy} disabled={!dirty || !(Number(count) >= 1)}>
            {c.save}
          </Button>
        </div>
      </div>
    </Panel>
  );
}

function FilePicker({ onPick }: { onPick: (file: File) => void }) {
  const t = useMessages(messages);
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".db,application/vnd.sqlite3,application/x-sqlite3"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onPick(file);
        }}
      />
      <Button icon={<HardDriveUpload className="size-4" />} onClick={() => input.current?.click()}>
        {t.chooseFile}
      </Button>
    </>
  );
}

/** Attend que le panneau soit relancé, puis recharge la page (il faudra se reconnecter). */
function RestartingModal({ open }: { open: boolean }) {
  const t = useMessages(messages);
  useEffect(() => {
    if (!open) return;
    let stopped = false;
    const poll = async () => {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      while (!stopped) {
        try {
          await api.meta();
          window.location.assign('/');
          return;
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 2000));
        }
      }
    };
    void poll();
    return () => {
      stopped = true;
    };
  }, [open]);
  return (
    <Modal
      open={open}
      onClose={() => undefined}
      locked
      width="sm"
      title={t.restartingTitle}
      description={t.restartingText}
    >
      <div className="flex justify-center py-4">
        <Spinner className="size-6" />
      </div>
    </Modal>
  );
}
