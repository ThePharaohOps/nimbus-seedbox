import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, RadioTower } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError, api, type TrackerReplacePreview } from '../../lib/api.ts';
import { maskTrackerUrl } from '../../lib/format.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';
import { queryKeys } from '../../lib/queries.ts';
import { Button } from '../ui/button.tsx';
import { Banner } from '../ui/feedback.tsx';
import { Field, Input } from '../ui/form.tsx';
import { Modal } from '../ui/modal.tsx';
import { useToast } from '../ui/toast.tsx';

const messages = defineMessages({
  fr: {
    previewFailed: 'Aperçu impossible',
    updated: (n: number) => (n > 1 ? `${n} URL d’annonce mises à jour` : `${n} URL d’annonce mise à jour`),
    inTorrents: (n: number, failed: number) =>
      `Dans ${n} torrent${n > 1 ? 's' : ''}${failed ? ` · ${failed} échec(s)` : ''}.`,
    replaceFailed: 'Remplacement impossible',
    title: 'Modifier les trackers',
    description: (n: number) =>
      `${n} torrent${n > 1 ? 's sélectionnés' : ' sélectionné'}. Remplacez un texte dans leurs URL d’annonce : nouveau domaine, nouvelle passkey…`,
    preview: 'Prévisualiser',
    apply: 'Appliquer',
    find: 'Rechercher',
    findHint: '3 caractères minimum, sensible à la casse',
    findPlaceholder: 'ancien-tracker.org',
    replace: 'Remplacer par',
    replaceHint: 'Laisser vide pour supprimer le texte',
    replacePlaceholder: 'nouveau-tracker.org',
    stale: 'Les critères ont changé : relancez l’aperçu.',
    noMatch: 'Aucune URL d’annonce ne contient ce texte',
    alreadyUpToDate: (n: number) => (n > 1 ? `${n} trackers sont déjà à jour.` : `${n} tracker est déjà à jour.`),
    checkInput: 'Vérifiez la saisie (majuscules comprises).',
    wouldBeInvalid: (n: number) => (n > 1 ? `${n} URL deviendraient invalides` : `${n} URL deviendrait invalide`),
    summaryUrls: (n: number) => `${n} URL d’annonce`,
    summaryIn: 'dans',
    summaryTorrents: (n: number) => `${n} torrent${n > 1 ? 's' : ''}`,
    summaryEnd: 'seront modifiées',
    upToDate: (n: number) => `${n} déjà à jour`,
    becomes: 'devient',
    andMore: (n: number) => `… et ${n} autre(s).`,
  },
  en: {
    previewFailed: 'Could not preview',
    updated: (n: number) => (n === 1 ? '1 announce URL updated' : `${n} announce URLs updated`),
    inTorrents: (n: number, failed: number) =>
      `In ${n} torrent${n === 1 ? '' : 's'}${failed ? ` · ${failed} failed` : ''}.`,
    replaceFailed: 'Could not replace',
    title: 'Edit trackers',
    description: (n: number) =>
      `${n} torrent${n === 1 ? '' : 's'} selected. Replace text in their announce URLs: new domain, new passkey…`,
    preview: 'Preview',
    apply: 'Apply',
    find: 'Find',
    findHint: 'At least 3 characters, case-sensitive',
    findPlaceholder: 'old-tracker.org',
    replace: 'Replace with',
    replaceHint: 'Leave empty to remove the text',
    replacePlaceholder: 'new-tracker.org',
    stale: 'The criteria have changed: run the preview again.',
    noMatch: 'No announce URL contains this text',
    alreadyUpToDate: (n: number) =>
      n === 1 ? '1 tracker is already up to date.' : `${n} trackers are already up to date.`,
    checkInput: 'Check your input (case matters).',
    wouldBeInvalid: (n: number) => (n === 1 ? '1 URL would become invalid' : `${n} URLs would become invalid`),
    summaryUrls: (n: number) => `${n} announce URL${n === 1 ? '' : 's'}`,
    summaryIn: 'in',
    summaryTorrents: (n: number) => `${n} torrent${n === 1 ? '' : 's'}`,
    summaryEnd: 'will be changed',
    upToDate: (n: number) => `${n} already up to date`,
    becomes: 'becomes',
    andMore: (n: number) => `… and ${n} more.`,
  },
});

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
  const m = useMessages(messages);
  const c = useMessages(commonMessages);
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
      setError(err instanceof ApiError ? err.message : m.previewFailed);
    } finally {
      setBusy(null);
    }
  };

  const apply = async () => {
    setBusy('apply');
    setError(null);
    try {
      const result = await api.applyTrackerReplace({ hashes, find, replace });
      toast.success(m.updated(result.trackers), m.inTorrents(result.torrents, result.failed));
      void queryClient.invalidateQueries({ queryKey: queryKeys.torrents });
      void queryClient.invalidateQueries({ queryKey: ['torrent'] });
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : m.replaceFailed);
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
      title={m.title}
      description={m.description(hashes.length)}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy !== null}>
            {c.cancel}
          </Button>
          <Button onClick={runPreview} loading={busy === 'preview'} disabled={find.length < 3 || busy !== null}>
            {m.preview}
          </Button>
          <Button variant="primary" onClick={apply} loading={busy === 'apply'} disabled={!canApply || busy !== null}>
            {m.apply}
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
          <Field label={m.find} hint={m.findHint}>
            {(id, describedBy) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                value={find}
                onChange={(e) => setFind(e.target.value)}
                placeholder={m.findPlaceholder}
                className="font-mono text-[13px]"
                spellCheck={false}
                autoComplete="off"
                autoFocus
              />
            )}
          </Field>
          <Field label={m.replace} hint={m.replaceHint}>
            {(id, describedBy) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                value={replace}
                onChange={(e) => setReplace(e.target.value)}
                placeholder={m.replacePlaceholder}
                className="font-mono text-[13px]"
                spellCheck={false}
                autoComplete="off"
              />
            )}
          </Field>
        </div>
        <button type="submit" className="sr-only" tabIndex={-1}>
          {m.preview}
        </button>
      </form>

      <div className="mt-5 space-y-3">
        {error && <Banner tone="critical">{error}</Banner>}
        {preview && !fresh && <Banner tone="info">{m.stale}</Banner>}
        {fresh && preview.trackers === 0 && preview.invalid === 0 && (
          <Banner tone="warning" title={m.noMatch}>
            {preview.duplicates > 0 ? m.alreadyUpToDate(preview.duplicates) : m.checkInput}
          </Banner>
        )}
        {fresh && preview.invalid > 0 && (
          <Banner tone="critical" title={m.wouldBeInvalid(preview.invalid)}>
            {preview.invalidExamples[0] && (
              <span className="wrap-anywhere font-mono text-xs">
                {maskTrackerUrl(preview.invalidExamples[0].to)} — {preview.invalidExamples[0].reason}
              </span>
            )}
          </Banner>
        )}
        {fresh && preview.trackers > 0 && (
          <div className="rounded-xl border border-line bg-surface-2/40">
            <p className="border-b border-line px-4 py-3 text-sm text-ink">
              <span className="font-semibold">{m.summaryUrls(preview.trackers)}</span> {m.summaryIn}{' '}
              <span className="font-semibold">{m.summaryTorrents(preview.torrents)}</span> {m.summaryEnd}
              {preview.duplicates > 0 && <span className="text-ink-3"> · {m.upToDate(preview.duplicates)}</span>}
            </p>
            <ul className="divide-y divide-line">
              {preview.examples.map((example) => (
                <li key={example.name + example.from} className="space-y-1 px-4 py-2.5">
                  <p className="truncate text-xs text-ink-3" title={example.name}>
                    {example.name}
                  </p>
                  <p className="flex min-w-0 items-center gap-2 font-mono text-xs">
                    <span className="min-w-0 truncate text-ink-3 line-through">{maskTrackerUrl(example.from)}</span>
                    <ArrowRight className="size-3.5 shrink-0 text-ink-3" aria-label={m.becomes} />
                    <span className="min-w-0 truncate text-ink">{maskTrackerUrl(example.to)}</span>
                  </p>
                </li>
              ))}
            </ul>
            {preview.trackers > preview.examples.length && (
              <p className="border-t border-line px-4 py-2 text-xs text-ink-3">
                {m.andMore(preview.trackers - preview.examples.length)}
              </p>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
