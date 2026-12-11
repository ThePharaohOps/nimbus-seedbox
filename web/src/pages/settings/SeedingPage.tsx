import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save, Sprout } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../../components/ui/button.tsx';
import { Banner, Skeleton } from '../../components/ui/feedback.tsx';
import { Field, Input, Select, Switch } from '../../components/ui/form.tsx';
import { Panel } from '../../components/ui/panel.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';
import { queryKeys } from '../../lib/queries.ts';
import type { SeedingAction, SeedingRule } from '../../lib/types.ts';

const ACTIONS: SeedingAction[] = ['stop', 'delete', 'delete_files'];

const messages = defineMessages({
  fr: {
    title: 'Règle de partage',
    text: 'Une fois terminés, vos torrents sont arrêtés ou supprimés dès qu’ils atteignent l’un de ces objectifs. Cette règle s’ajoute aux limites fixées pour tout le serveur.',
    enabled: 'Appliquer une règle à mes torrents',
    enabledText: 'Vérifiée chaque minute, sur vos torrents uniquement.',
    ratio: 'Ratio à atteindre',
    ratioHint: 'Envoyé ÷ reçu. Vide : ignoré.',
    days: 'Jours de partage',
    daysHint: 'Depuis la fin du téléchargement. Vide : ignoré.',
    action: 'Ensuite',
    actions: {
      stop: 'Arrêter le torrent',
      delete: 'Retirer le torrent (garder les fichiers)',
      delete_files: 'Supprimer le torrent et ses fichiers',
    } satisfies Record<SeedingAction, string>,
    deleteWarning: 'Les fichiers seront supprimés définitivement, sans corbeille.',
    restartNote:
      'Un torrent relancé à la main après l’objectif sera de nouveau arrêté : relevez l’objectif pour le garder.',
    preview: (n: number, action: SeedingAction) =>
      `${n} torrent${n > 1 ? 's ont' : ' a'} déjà atteint cet objectif : ${
        action === 'stop' ? 'arrêt' : 'suppression'
      } dans la minute qui suit l’enregistrement.`,
    noPreview: 'Aucun torrent n’a encore atteint cet objectif.',
    needCriterion: 'Indiquez un ratio ou un nombre de jours.',
    saved: 'Règle enregistrée',
    saveFailed: 'Enregistrement impossible',
  },
  en: {
    title: 'Seeding rule',
    text: 'Once complete, your torrents are stopped or removed as soon as they reach one of these goals. This rule comes on top of the limits set for the whole server.',
    enabled: 'Apply a rule to my torrents',
    enabledText: 'Checked every minute, on your torrents only.',
    ratio: 'Ratio to reach',
    ratioHint: 'Uploaded ÷ downloaded. Empty: ignored.',
    days: 'Days of seeding',
    daysHint: 'Since the download finished. Empty: ignored.',
    action: 'Then',
    actions: {
      stop: 'Stop the torrent',
      delete: 'Remove the torrent (keep the files)',
      delete_files: 'Delete the torrent and its files',
    } satisfies Record<SeedingAction, string>,
    deleteWarning: 'Files will be deleted permanently, with no recycle bin.',
    restartNote:
      'A torrent restarted by hand after reaching the goal will be stopped again: raise the goal to keep it.',
    preview: (n: number, action: SeedingAction) =>
      `${n} torrent${n > 1 ? 's have' : ' has'} already reached this goal: ${
        action === 'stop' ? 'stopped' : 'removed'
      } within a minute of saving.`,
    noPreview: 'No torrent has reached this goal yet.',
    needCriterion: 'Enter a ratio or a number of days.',
    saved: 'Rule saved',
    saveFailed: 'Could not save',
  },
});

/** Champ numérique facultatif : texte libre, null quand il est vide ou invalide. */
const toNumber = (text: string) => (text.trim() === '' || !Number.isFinite(Number(text)) ? null : Number(text));
const toText = (value: number | null) => (value === null ? '' : String(value));

export function SeedingPage() {
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data } = useQuery({ queryKey: queryKeys.seeding, queryFn: api.seedingRule });
  const [enabled, setEnabled] = useState(false);
  const [ratio, setRatio] = useState('');
  const [days, setDays] = useState('');
  const [action, setAction] = useState<SeedingAction>('stop');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!data) return;
    setEnabled(data.rule.enabled);
    setRatio(toText(data.rule.ratio));
    setDays(toText(data.rule.days));
    setAction(data.rule.action);
  }, [data]);

  const rule: SeedingRule = { enabled, ratio: toNumber(ratio), days: toNumber(days), action };
  const hasCriterion = rule.ratio !== null || rule.days !== null;
  const criteria = { ratio: rule.ratio, days: rule.days, action };
  const { data: preview } = useQuery({
    queryKey: queryKeys.seedingPreview(criteria),
    queryFn: () => api.seedingPreview(criteria),
    enabled: enabled && hasCriterion,
    placeholderData: keepPreviousData,
  });

  const save = async () => {
    setBusy(true);
    try {
      await api.saveSeedingRule(rule);
      toast.success(t.saved);
      void queryClient.invalidateQueries({ queryKey: queryKeys.seeding });
    } catch (err) {
      toast.error(t.saveFailed, err instanceof ApiError ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  if (!data) return <Skeleton className="h-72 rounded-2xl" />;

  return (
    <Panel
      title={
        <span className="inline-flex items-center gap-2 [&>svg]:size-4 [&>svg]:text-ink-3">
          <Sprout />
          {t.title}
        </span>
      }
      description={t.text}
    >
      <div className="space-y-5">
        <Switch checked={enabled} onChange={setEnabled} label={t.enabled} description={t.enabledText} />
        <fieldset disabled={!enabled} className="space-y-5 disabled:opacity-60">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t.ratio} hint={t.ratioHint}>
              {(id, describedBy) => (
                <Input
                  id={id}
                  aria-describedby={describedBy}
                  type="number"
                  min={0.1}
                  step={0.1}
                  value={ratio}
                  onChange={(e) => setRatio(e.target.value)}
                />
              )}
            </Field>
            <Field label={t.days} hint={t.daysHint}>
              {(id, describedBy) => (
                <Input
                  id={id}
                  aria-describedby={describedBy}
                  type="number"
                  min={1}
                  step={1}
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                />
              )}
            </Field>
          </div>
          <Field label={t.action}>
            {(id) => (
              <Select id={id} value={action} onChange={(e) => setAction(e.target.value as SeedingAction)}>
                {ACTIONS.map((value) => (
                  <option key={value} value={value}>
                    {t.actions[value]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {enabled && action === 'delete_files' && <Banner tone="warning">{t.deleteWarning}</Banner>}
          {enabled &&
            (!hasCriterion ? (
              <Banner tone="info">{t.needCriterion}</Banner>
            ) : (
              preview && (
                <Banner tone={preview.count > 0 ? 'warning' : 'info'}>
                  {preview.count > 0 ? t.preview(preview.count, action) : t.noPreview}
                  {preview.names.length > 0 && (
                    <span className="mt-1 block truncate text-[13px] text-ink-3">{preview.names.join(' · ')}</span>
                  )}
                </Banner>
              )
            ))}
          {enabled && action === 'stop' && <p className="text-[13px] text-ink-3">{t.restartNote}</p>}
        </fieldset>
        <div className="flex justify-end">
          <Button
            variant="primary"
            icon={<Save className="size-4" />}
            onClick={save}
            loading={busy}
            disabled={enabled && !hasCriterion}
          >
            {c.save}
          </Button>
        </div>
      </div>
    </Panel>
  );
}
