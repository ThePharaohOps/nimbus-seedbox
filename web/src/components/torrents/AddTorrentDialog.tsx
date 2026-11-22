import { useQueryClient } from '@tanstack/react-query';
import { FileUp, Link2, Magnet, Plus, Trash2, UploadCloud } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ApiError, api } from '../../lib/api.ts';
import { cn } from '../../lib/cn.ts';
import { formatBytes } from '../../lib/format.ts';
import { queryKeys } from '../../lib/queries.ts';
import { Button, IconButton } from '../ui/button.tsx';
import { Switch, Textarea } from '../ui/form.tsx';
import { Modal } from '../ui/modal.tsx';
import { Segmented } from '../ui/tabs.tsx';
import { useToast } from '../ui/toast.tsx';

type Mode = 'magnet' | 'file';

export function AddTorrentDialog({
  open,
  onClose,
  initialFiles,
}: {
  open: boolean;
  onClose: () => void;
  initialFiles: File[];
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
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
    setMagnets('');
    setPaused(false);
    setSequential(false);
    setError(null);
  }, [open, initialFiles]);

  const addFiles = (list: FileList | File[]) => {
    const accepted = [...list].filter((f) => f.name.toLowerCase().endsWith('.torrent'));
    if (accepted.length < [...list].length) setError('Seuls les fichiers .torrent sont acceptés.');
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
      setError('Chaque ligne doit être un lien magnet commençant par « magnet:? ».');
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
      toast.success(
        result.added > 1 ? `${result.added} torrents ajoutés` : 'Torrent ajouté',
        result.failed
          ? `${result.failed} refusé(s) : déjà présent(s) ou invalide(s).`
          : 'Le téléchargement démarre dans un instant.',
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.torrents });
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats });
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Ajout impossible');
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
      title="Ajouter des torrents"
      description="Collez des liens magnet ou importez des fichiers .torrent. Ils seront téléchargés dans votre espace."
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Annuler
          </Button>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={count === 0}
            icon={<Plus className="size-4" />}
          >
            {count > 1 ? `Ajouter ${count} torrents` : 'Ajouter'}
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
            { value: 'magnet', label: 'Liens magnet', icon: <Magnet />, count: magnetLines.length || undefined },
            { value: 'file', label: 'Fichiers .torrent', icon: <FileUp />, count: files.length || undefined },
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
              aria-label="Liens magnet, un par ligne"
            />
            <p className="flex items-center gap-1.5 text-[13px] text-ink-3">
              <Link2 className="size-3.5" /> Un lien par ligne. Les URL http(s) ne sont pas acceptées, par sécurité.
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
              <span className="text-sm font-medium text-ink">Glissez vos fichiers ici ou cliquez pour parcourir</span>
              <span className="text-[13px] text-ink-3">Fichiers .torrent, 10 Mo maximum chacun</span>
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
                      label={`Retirer ${file.name}`}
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
          <Switch
            checked={paused}
            onChange={setPaused}
            label="Ajouter en pause"
            description="Le téléchargement ne démarrera qu’à votre demande."
          />
          <Switch
            checked={sequential}
            onChange={setSequential}
            label="Téléchargement séquentiel"
            description="Télécharge dans l’ordre pour lire une vidéo avant la fin."
          />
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
