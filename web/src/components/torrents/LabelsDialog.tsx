import { useQueryClient } from '@tanstack/react-query';
import { Check, Minus, Plus, Tag } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ApiError, api } from '../../lib/api.ts';
import { cn } from '../../lib/cn.ts';
import { defineMessages, getLocale, useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';
import { queryKeys } from '../../lib/queries.ts';
import type { Torrent } from '../../lib/types.ts';
import { Button } from '../ui/button.tsx';
import { Banner } from '../ui/feedback.tsx';
import { Field, Input } from '../ui/form.tsx';
import { Modal } from '../ui/modal.tsx';

const messages = defineMessages({
  fr: {
    title: 'Étiquettes',
    text: (name: string, count: number) => (count > 1 ? `Pour ${count} torrents` : name),
    none: 'Aucune étiquette pour l’instant : créez la première.',
    newLabel: 'Nouvelle étiquette',
    placeholder: 'À regarder, Famille…',
    add: 'Ajouter',
    failed: 'Enregistrement impossible',
  },
  en: {
    title: 'Labels',
    text: (name: string, count: number) => (count > 1 ? `For ${count} torrents` : name),
    none: 'No labels yet: create the first one.',
    newLabel: 'New label',
    placeholder: 'To watch, Family…',
    add: 'Add',
    failed: 'Could not save',
  },
});

/** Étiquettes présentes sur des torrents, par ordre alphabétique. */
export const allLabels = (torrents: Torrent[]): string[] =>
  [...new Set(torrents.flatMap((torrent) => torrent.labels))].sort((a, b) => a.localeCompare(b, getLocale()));

/** Choix des étiquettes d'un ou plusieurs torrents. */
export function LabelsDialog({
  targets,
  known,
  onClose,
}: {
  targets: Torrent[] | null;
  /** Étiquettes déjà utilisées, proposées d'un clic. */
  known: string[];
  onClose: () => void;
}) {
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
  const queryClient = useQueryClient();
  /** Modifications en attente : vrai pour ajouter l'étiquette à tous, faux pour la retirer. */
  const [changes, setChanges] = useState<Map<string, boolean>>(new Map());
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!targets) return;
    setChanges(new Map());
    setName('');
    setError(null);
  }, [targets]);

  const labels = useMemo(() => [...new Set([...known, ...changes.keys()])], [known, changes]);
  const stateOf = (label: string): 'all' | 'some' | 'none' => {
    const change = changes.get(label);
    if (change !== undefined) return change ? 'all' : 'none';
    const count = targets?.filter((torrent) => torrent.labels.includes(label)).length ?? 0;
    return count === 0 ? 'none' : count === targets?.length ? 'all' : 'some';
  };
  const change = (label: string, value: boolean) => setChanges((current) => new Map(current).set(label, value));

  const addNew = (event: FormEvent) => {
    event.preventDefault();
    const label = name.trim();
    if (!label) return;
    change(label, true);
    setName('');
  };

  const save = async () => {
    if (!targets) return;
    setBusy(true);
    setError(null);
    const pending = new Map(changes);
    if (name.trim()) pending.set(name.trim(), true); // saisie non validée : elle compte aussi
    const pick = (value: boolean) => [...pending].filter(([, v]) => v === value).map(([label]) => label);
    try {
      await api.updateLabels({ hashes: targets.map((torrent) => torrent.hash), add: pick(true), remove: pick(false) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.torrents });
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={targets !== null}
      onClose={onClose}
      locked={busy}
      width="sm"
      icon={<Tag />}
      title={t.title}
      description={targets ? t.text(targets[0]?.name ?? '', targets.length) : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {c.cancel}
          </Button>
          <Button variant="primary" onClick={save} loading={busy} disabled={changes.size === 0 && !name.trim()}>
            {c.save}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {error && <Banner tone="critical">{error}</Banner>}
        {labels.length === 0 ? (
          <p className="text-sm text-ink-3">{t.none}</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {labels.map((label) => {
              const state = stateOf(label);
              return (
                <button
                  key={label}
                  type="button"
                  role="checkbox"
                  aria-checked={state === 'some' ? 'mixed' : state === 'all'}
                  onClick={() => change(label, state !== 'all')}
                  className={cn(
                    'inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-medium ring-1 ring-inset transition-colors',
                    state === 'none'
                      ? 'bg-surface text-ink-2 ring-line-strong hover:bg-surface-2'
                      : 'bg-brand-soft text-brand-ink ring-brand/30',
                  )}
                >
                  {state === 'all' && <Check className="size-3.5 shrink-0" />}
                  {state === 'some' && <Minus className="size-3.5 shrink-0" />}
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>
        )}
        <form onSubmit={addNew}>
          <Field label={t.newLabel}>
            {(id) => (
              <div className="flex gap-2">
                <Input
                  id={id}
                  value={name}
                  maxLength={40}
                  placeholder={t.placeholder}
                  autoComplete="off"
                  onChange={(e) => setName(e.target.value.replaceAll(',', ''))}
                />
                <Button type="submit" icon={<Plus className="size-4" />} disabled={!name.trim()}>
                  {t.add}
                </Button>
              </div>
            )}
          </Field>
        </form>
      </div>
    </Modal>
  );
}
