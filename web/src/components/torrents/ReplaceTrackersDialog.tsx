import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, RadioTower } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError, api, type TrackerReplacePreview } from '../../lib/api.ts';
import { maskTrackerUrl, plural } from '../../lib/format.ts';
import { queryKeys } from '../../lib/queries.ts';
import { Button } from '../ui/button.tsx';
import { Banner } from '../ui/feedback.tsx';
import { Field, Input } from '../ui/form.tsx';
import { Modal } from '../ui/modal.tsx';
import { useToast } from '../ui/toast.tsx';

/**
 * Remplacement en lot dans les URL d'annonce des torrents sélectionnés : nouveau domaine ou
 * nouvelle passkey d'un tracker privé. Un aperçu est obligatoire avant d'appliquer.
 */
export function ReplaceTrackersDialog({
  open,
  onClose,
  hashes,
}: {
  open: boolean;
  onClose: () => void;
  hashes: string[];
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [find, setFind] = useState('');
  const [replace, setReplace] = useState('');
  const [preview, setPreview] = useState<TrackerReplacePreview | null>(null);
  const [previewFor, setPreviewFor] = useState('');
  const [busy, setBusy] = useState<'preview' | 'apply' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFind('');
    setReplace('');
    setPreview(null);
    setPreviewFor('');
    setError(null);
  }, [open]);

  const inputs = `${find}\u0000${replace}`;
  const fresh = preview !== null && previewFor === inputs;
  const canApply = fresh && preview.trackers > 0 && preview.invalid === 0;

  const runPreview = async () => {
    setBusy('preview');
    setError(null);
    try {
      const result = await api.previewTrackerReplace({ hashes, find, replace });
      setPreview(result);
      setPreviewFor(inputs);
    } catch (err) {
      setPreview(null);
      setError(err instanceof ApiError ? err.message : 'Aperçu impossible');
    } finally {
      setBusy(null);
    }
  };

  const apply = async () => {
    setBusy('apply');
    setError(null);
    try {
      const result = await api.applyTrackerReplace({ hashes, find, replace });
      toast.success(
        `${plural(result.trackers, 'URL d’annonce mise à jour', 'URL d’annonce mises à jour')}`,
        `Dans ${plural(result.torrents, 'torrent')}${result.failed ? ` · ${result.failed} échec(s)` : ''}.`,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.torrents });
      void queryClient.invalidateQueries({ queryKey: ['torrent'] });
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Remplacement impossible');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      locked={busy !== null}
      width="lg"
      icon={<RadioTower />}
      title="Modifier les trackers"
      description={`${plural(hashes.length, 'torrent sélectionné', 'torrents sélectionnés')}. Remplacez un texte dans leurs URL d’annonce : nouveau domaine, nouvelle passkey…`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy !== null}>
            Annuler
          </Button>
          <Button onClick={runPreview} loading={busy === 'preview'} disabled={find.length < 3 || busy !== null}>
            Prévisualiser
          </Button>
          <Button variant="primary" onClick={apply} loading={busy === 'apply'} disabled={!canApply || busy !== null}>
            Appliquer
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (find.length >= 3) void runPreview();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Rechercher" hint="3 caractères minimum, sensible à la casse">
            {(id, describedBy) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                value={find}
                onChange={(e) => setFind(e.target.value)}
                placeholder="ancien-tracker.org"
                className="font-mono text-[13px]"
                spellCheck={false}
                autoComplete="off"
                autoFocus
              />
            )}
          </Field>
          <Field label="Remplacer par" hint="Laisser vide pour supprimer le texte">
            {(id, describedBy) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                value={replace}
                onChange={(e) => setReplace(e.target.value)}
                placeholder="nouveau-tracker.org"
                className="font-mono text-[13px]"
                spellCheck={false}
                autoComplete="off"
              />
            )}
          </Field>
        </div>
        <button type="submit" className="sr-only" tabIndex={-1}>
          Prévisualiser
        </button>
      </form>

      <div className="mt-5 space-y-3">
        {error && <Banner tone="critical">{error}</Banner>}
        {preview && !fresh && <Banner tone="info">Les critères ont changé : relancez l’aperçu.</Banner>}
        {fresh && preview.trackers === 0 && preview.invalid === 0 && (
          <Banner tone="warning" title="Aucune URL d’annonce ne contient ce texte">
            {preview.duplicates > 0
              ? `${plural(preview.duplicates, 'tracker est déjà à jour', 'trackers sont déjà à jour')}.`
              : 'Vérifiez la saisie (majuscules comprises).'}
          </Banner>
        )}
        {fresh && preview.invalid > 0 && (
          <Banner
            tone="critical"
            title={`${plural(preview.invalid, 'URL deviendrait invalide', 'URL deviendraient invalides')}`}
          >
            {preview.invalidExamples[0] && (
              <span className="break-all font-mono text-xs">
                {maskTrackerUrl(preview.invalidExamples[0].to)} — {preview.invalidExamples[0].reason}
              </span>
            )}
          </Banner>
        )}
        {fresh && preview.trackers > 0 && (
          <div className="rounded-xl border border-line bg-surface-2/40">
            <p className="border-b border-line px-4 py-3 text-sm text-ink">
              <span className="font-semibold">{plural(preview.trackers, 'URL d’annonce', 'URL d’annonce')}</span> dans{' '}
              <span className="font-semibold">{plural(preview.torrents, 'torrent')}</span> seront modifiées
              {preview.duplicates > 0 && <span className="text-ink-3"> · {preview.duplicates} déjà à jour</span>}
            </p>
            <ul className="divide-y divide-line">
              {preview.examples.map((example) => (
                <li key={example.name + example.from} className="space-y-1 px-4 py-2.5">
                  <p className="truncate text-xs text-ink-3" title={example.name}>
                    {example.name}
                  </p>
                  <p className="flex min-w-0 items-center gap-2 font-mono text-xs">
                    <span className="min-w-0 truncate text-ink-3 line-through">{maskTrackerUrl(example.from)}</span>
                    <ArrowRight className="size-3.5 shrink-0 text-ink-3" aria-label="devient" />
                    <span className="min-w-0 truncate text-ink">{maskTrackerUrl(example.to)}</span>
                  </p>
                </li>
              ))}
            </ul>
            {preview.trackers > preview.examples.length && (
              <p className="border-t border-line px-4 py-2 text-xs text-ink-3">
                … et {preview.trackers - preview.examples.length} autre(s).
              </p>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
