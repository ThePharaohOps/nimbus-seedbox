import { FolderPlus, Pencil } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, api } from '../../lib/api.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';
import { Button } from '../ui/button.tsx';
import { Field, Input } from '../ui/form.tsx';
import { Modal } from '../ui/modal.tsx';

const messages = defineMessages({
  fr: {
    createTitle: 'Nouveau dossier',
    create: 'Créer',
    renameTitle: 'Renommer',
    renameText: 'Si un torrent utilise ce fichier ou ce dossier, il continue d’être partagé.',
    rename: 'Renommer',
    name: 'Nom',
    failed: 'Action impossible',
  },
  en: {
    createTitle: 'New folder',
    create: 'Create',
    renameTitle: 'Rename',
    renameText: 'If a torrent uses this file or folder, it keeps seeding.',
    rename: 'Rename',
    name: 'Name',
    failed: 'Action failed',
  },
});

/** Créer un dossier dans `folder`, ou renommer `path`. */
export type NameTarget = { folder: string } | { path: string; name: string; isDir: boolean };

interface NameDialogProps {
  target: NameTarget;
  onClose: () => void;
  onDone: () => void;
}

export function NameDialog({ target, ...props }: Omit<NameDialogProps, 'target'> & { target: NameTarget | null }) {
  // Monté à chaque ouverture : la saisie repart toujours du nom actuel.
  return target && <OpenNameDialog target={target} {...props} />;
}

function OpenNameDialog({ target, onClose, onDone }: NameDialogProps) {
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
  const renaming = 'path' in target ? target : null;
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(renaming?.name ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // L'extension d'un fichier n'est pas sélectionnée : on la change rarement.
    const dot = renaming && !renaming.isDir ? renaming.name.lastIndexOf('.') : -1;
    input.current?.focus();
    if (renaming) input.current?.setSelectionRange(0, dot > 0 ? dot : renaming.name.length);
  }, [renaming]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if ('path' in target) await api.renameFile(target.path, name.trim());
      else await api.createFolder(target.folder, name.trim());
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
      open
      onClose={onClose}
      locked={busy}
      width="sm"
      icon={renaming ? <Pencil /> : <FolderPlus />}
      title={renaming ? t.renameTitle : t.createTitle}
      description={renaming ? t.renameText : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {c.cancel}
          </Button>
          <Button
            type="submit"
            form="name-form"
            variant="primary"
            loading={busy}
            disabled={!name.trim() || name.trim() === renaming?.name}
          >
            {renaming ? t.rename : t.create}
          </Button>
        </>
      }
    >
      <form id="name-form" onSubmit={submit}>
        <Field label={t.name} error={error}>
          {(id, describedBy) => (
            <Input
              ref={input}
              id={id}
              aria-describedby={describedBy}
              aria-invalid={error !== null}
              value={name}
              maxLength={255}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
      </form>
    </Modal>
  );
}
