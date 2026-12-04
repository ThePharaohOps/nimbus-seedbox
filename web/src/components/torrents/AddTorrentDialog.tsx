import { useQueryClient } from '@tanstack/react-query';
import { FileUp, Link2, Magnet, Plus, Trash2, UploadCloud } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ApiError, api } from '../../lib/api.ts';
import { cn } from '../../lib/cn.ts';
import { formatBytes } from '../../lib/format.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';
import { queryKeys } from '../../lib/queries.ts';
import { Button, IconButton } from '../ui/button.tsx';
import { Switch, Textarea } from '../ui/form.tsx';
import { Modal } from '../ui/modal.tsx';
import { Segmented } from '../ui/tabs.tsx';
import { useToast } from '../ui/toast.tsx';

type Mode = 'magnet' | 'file';

const messages = defineMessages({
  fr: {
    onlyTorrents: 'Seuls les fichiers .torrent sont acceptés.',
    magnetOnly: 'Chaque ligne doit être un lien magnet commençant par « magnet:? ».',
    added: (n: number) => (n > 1 ? `${n} torrents ajoutés` : 'Torrent ajouté'),
    refused: (n: number) => `${n} refusé(s) : déjà présent(s) ou invalide(s).`,
    starting: 'Le téléchargement démarre dans un instant.',
    addFailed: 'Ajout impossible',
    title: 'Ajouter des torrents',
    description: 'Collez des liens magnet ou importez des fichiers .torrent. Ils seront téléchargés dans votre espace.',
    add: (n: number) => (n > 1 ? `Ajouter ${n} torrents` : 'Ajouter'),
    magnets: 'Liens magnet',
    files: 'Fichiers .torrent',
    magnetsLabel: 'Liens magnet, un par ligne',
    magnetsHint: 'Un lien par ligne. Les URL http(s) ne sont pas acceptées, par sécurité.',
    dropHere: 'Glissez vos fichiers ici ou cliquez pour parcourir',
    dropHint: 'Fichiers .torrent, 10 Mo maximum chacun',
    remove: (name: string) => `Retirer ${name}`,
    paused: 'Ajouter en pause',
    pausedHint: 'Le téléchargement ne démarrera qu’à votre demande.',
    sequential: 'Téléchargement séquentiel',
    sequentialHint: 'Télécharge dans l’ordre pour lire une vidéo avant la fin.',
  },
  en: {
    onlyTorrents: 'Only .torrent files are accepted.',
    magnetOnly: 'Each line must be a magnet link starting with “magnet:?”.',
    added: (n: number) => (n === 1 ? 'Torrent added' : `${n} torrents added`),
    refused: (n: number) => `${n} rejected: already present or invalid.`,
    starting: 'The download will start in a moment.',
    addFailed: 'Could not add',
    title: 'Add torrents',
    description: 'Paste magnet links or import .torrent files. They will be downloaded to your space.',
    add: (n: number) => (n > 1 ? `Add ${n} torrents` : 'Add'),
    magnets: 'Magnet links',
    files: '.torrent files',
    magnetsLabel: 'Magnet links, one per line',
    magnetsHint: 'One link per line. http(s) URLs are not accepted, for security.',
    dropHere: 'Drop your files here or click to browse',
    dropHint: '.torrent files, 10 MB maximum each',
    remove: (name: string) => `Remove ${name}`,
    paused: 'Add paused',
    pausedHint: 'The download will only start when you ask.',
    sequential: 'Sequential download',
    sequentialHint: 'Downloads in order so you can play a video before it finishes.',
  },
});

export function AddTorrentDialog({
  open,
  onClose,
  initialFiles,
  initialMagnets = '',
}: {
  open: boolean;
  onClose: () => void;
  initialFiles: File[];
  /** Liens magnet à pré-remplir (lien magnet ouvert ou partagé vers l'appli). */
  initialMagnets?: string;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const m = useMessages(messages);
  const c = useMessages(commonMessages);
  const [mode, setMode] = useState<Mode>('magnet');
  const [magnets, setMagnets] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [paused, setPaused] = useState(false);
  const [sequential, setSequential] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setFiles(initialFiles);
    setMode(initialFiles.length ? 'file' : 'magnet');
    setMagnets(initialMagnets);
    setPaused(false);
    setSequential(false);
    setError(null);
  }, [open, initialFiles, initialMagnets]);

  const addFiles = (list: FileList | File[]) => {
    const accepted = [...list].filter((f) => f.name.toLowerCase().endsWith('.torrent'));
    if (accepted.length < [...list].length) setError(m.onlyTorrents);
    else setError(null);
    setFiles((current) => {
      const names = new Set(current.map((f) => f.name + f.size));
      return [...current, ...accepted.filter((f) => !names.has(f.name + f.size))];
    });
  };

  const magnetLines = magnets
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const count = magnetLines.length + files.length;

  const submit = async () => {
    setError(null);
    const invalid = magnetLines.find((l) => !/^magnet:\?/i.test(l));
    if (invalid) {
      setError(m.magnetOnly);
      setMode('magnet');
      return;
    }
    const form = new FormData();
    form.set('magnets', magnetLines.join('\n'));
    form.set('paused', String(paused));
    form.set('sequential', String(sequential));
    for (const file of files) form.append('torrents', file, file.name);
    setBusy(true);
    try {
      const result = await api.addTorrents(form);
      toast.success(m.added(result.added), result.failed ? m.refused(result.failed) : m.starting);
      void queryClient.invalidateQueries({ queryKey: queryKeys.torrents });
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats });
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : m.addFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      locked={busy}
      width="lg"
      icon={<Plus />}
      title={m.title}
      description={m.description}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {c.cancel}
          </Button>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={count === 0}
            icon={<Plus className="size-4" />}
          >
            {m.add(count)}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Segmented
          className="w-full [&>button]:flex-1 [&>button]:justify-center"
          value={mode}
          onChange={setMode}
          items={[
            { value: 'magnet', label: m.magnets, icon: <Magnet />, count: magnetLines.length || undefined },
            { value: 'file', label: m.files, icon: <FileUp />, count: files.length || undefined },
          ]}
        />

        {mode === 'magnet' ? (
          <div className="space-y-2">
            <Textarea
              value={magnets}
              onChange={(e) => setMagnets(e.target.value)}
              placeholder={'magnet:?xt=urn:btih:…\nmagnet:?xt=urn:btih:…'}
              className="min-h-36 font-mono text-[13px]"
              spellCheck={false}
              autoFocus
              aria-label={m.magnetsLabel}
            />
            <p className="flex items-center gap-1.5 text-[13px] text-ink-3">
              <Link2 className="size-3.5" /> {m.magnetsHint}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setOver(false);
                addFiles(e.dataTransfer.files);
              }}
              className={cn(
                'flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-6 py-9 text-center transition-colors',
                over
                  ? 'border-brand bg-brand-soft'
                  : 'border-line-strong bg-surface-2/40 hover:border-brand/50 hover:bg-surface-2',
              )}
            >
              <UploadCloud className="size-8 text-brand-ink" />
              <span className="text-sm font-medium text-ink">{m.dropHere}</span>
              <span className="text-[13px] text-ink-3">{m.dropHint}</span>
            </button>
            <input
              ref={inputRef}
              type="file"
              accept=".torrent,application/x-bittorrent"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = '';
              }}
            />
            {files.length > 0 && (
              <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                {files.map((file) => (
                  <li key={file.name + file.size} className="flex items-center gap-3 px-3.5 py-2.5">
                    <FileUp className="size-4 shrink-0 text-ink-3" />
                    <span className="min-w-0 flex-1 truncate text-sm text-ink" title={file.name}>
                      {file.name}
                    </span>
                    <span className="text-xs tabular-nums text-ink-3">{formatBytes(file.size)}</span>
                    <IconButton
                      label={m.remove(file.name)}
                      size="sm"
                      tone="danger"
                      onClick={() => setFiles((list) => list.filter((f) => f !== file))}
                    >
                      <Trash2 className="size-4" />
                    </IconButton>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="space-y-4 rounded-xl border border-line bg-surface-2/40 p-4">
          <Switch checked={paused} onChange={setPaused} label={m.paused} description={m.pausedHint} />
          <Switch checked={sequential} onChange={setSequential} label={m.sequential} description={m.sequentialHint} />
        </div>

        {error && (
          <p
            className="rounded-xl border border-critical/25 bg-critical/8 px-3.5 py-2.5 text-sm text-critical-ink"
            role="alert"
          >
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
