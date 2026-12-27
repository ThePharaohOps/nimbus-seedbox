import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Gauge, ListOrdered, Lock, Save, Sprout } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button } from '../../components/ui/button.tsx';
import { Banner, Skeleton } from '../../components/ui/feedback.tsx';
import { Field, Input, Select, Switch } from '../../components/ui/form.tsx';
import { Panel } from '../../components/ui/panel.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';
import { queryKeys, useStats } from '../../lib/queries.ts';
import type { TorrentSettings } from '../../lib/types.ts';
import { ExtractionPanel } from './ExtractionPanel.tsx';

type Draft = Partial<TorrentSettings>;

const messages = defineMessages({
  fr: {
    speedHint: 'En Ko/s · 0 = illimité',
    speedUnit: 'Ko/s',
    saved: 'Réglages enregistrés',
    saveFailed: 'Enregistrement impossible',
    unavailable: 'Réglages indisponibles',
    qbtUnreachable: 'qBittorrent est injoignable.',
    engine: 'Moteur BitTorrent',
    version: 'Version',
    webApi: 'API Web',
    listenPort: 'Port d’écoute',
    dhtNodes: 'Nœuds DHT',
    speedLimits: 'Limites de vitesse',
    speedLimitsText: 'Plafonds globaux, et limites alternatives du « mode tortue ».',
    dl: 'Réception',
    ul: 'Envoi',
    altDl: 'Réception (vitesse réduite)',
    altUl: 'Envoi (vitesse réduite)',
    scheduler: 'Planifier la vitesse réduite',
    schedulerText:
      'Les limites de vitesse réduite s’appliquent d’elles-mêmes sur cette plage horaire (heure du serveur).',
    from: 'De',
    to: 'À',
    days: 'Jours',
    dayChoices: [
      'Tous les jours',
      'En semaine',
      'Le week-end',
      'Le lundi',
      'Le mardi',
      'Le mercredi',
      'Le jeudi',
      'Le vendredi',
      'Le samedi',
      'Le dimanche',
    ],
    queue: 'File d’attente',
    queueText: 'Nombre de torrents actifs simultanément (−1 = illimité).',
    enableQueue: 'Activer la file d’attente',
    enableQueueText: 'Les torrents au-delà des limites patientent dans la file.',
    activeDownloads: 'Téléchargements actifs',
    activeUploads: 'Envois actifs',
    activeTorrents: 'Torrents actifs',
    seeding: 'Partage',
    seedingText: 'Objectifs atteints, que faire des torrents terminés ?',
    maxRatio: 'Ratio maximal',
    ratio: 'Ratio',
    maxSeedingTime: 'Durée de partage maximale',
    duration: 'Durée (minutes)',
    limitAction: 'Action une fois la limite atteinte',
    actPause: 'Mettre en pause',
    actRemove: 'Retirer le torrent',
    actRemoveFiles: 'Retirer le torrent et ses fichiers',
    actSuperSeed: 'Activer le super-seeding',
    privacy: 'Confidentialité',
    privacyText: 'Découverte de pairs et chiffrement du protocole.',
    dhtText: 'Trouver des pairs sans tracker (nécessaire pour les liens magnet).',
    pex: 'Échange de pairs (PeX)',
    lsd: 'Découverte locale (LSD)',
    lsdText: 'Inutile sur un serveur distant.',
    anonymous: 'Mode anonyme',
    anonymousText: 'Masque l’identité du client auprès des pairs et des trackers.',
    encryption: 'Chiffrement',
    encPrefer: 'Préférer le chiffrement',
    encForce: 'Forcer le chiffrement',
    encDisable: 'Désactiver le chiffrement',
    unsaved: (n: number) => `${n} modification(s) non enregistrée(s)`,
  },
  en: {
    speedHint: 'In KB/s · 0 = unlimited',
    speedUnit: 'KB/s',
    saved: 'Settings saved',
    saveFailed: 'Could not save',
    unavailable: 'Settings unavailable',
    qbtUnreachable: 'qBittorrent is unreachable.',
    engine: 'BitTorrent engine',
    version: 'Version',
    webApi: 'Web API',
    listenPort: 'Listening port',
    dhtNodes: 'DHT nodes',
    speedLimits: 'Speed limits',
    speedLimitsText: 'Global caps, and the alternative “turtle mode” limits.',
    dl: 'Download',
    ul: 'Upload',
    altDl: 'Download (reduced speed)',
    altUl: 'Upload (reduced speed)',
    scheduler: 'Schedule the reduced speed',
    schedulerText: 'The reduced speed limits apply on their own during this time range (server time).',
    from: 'From',
    to: 'To',
    days: 'Days',
    dayChoices: [
      'Every day',
      'Weekdays',
      'Weekends',
      'Mondays',
      'Tuesdays',
      'Wednesdays',
      'Thursdays',
      'Fridays',
      'Saturdays',
      'Sundays',
    ],
    queue: 'Queue',
    queueText: 'Number of torrents active at the same time (−1 = unlimited).',
    enableQueue: 'Enable queueing',
    enableQueueText: 'Torrents beyond the limits wait in the queue.',
    activeDownloads: 'Active downloads',
    activeUploads: 'Active uploads',
    activeTorrents: 'Active torrents',
    seeding: 'Seeding',
    seedingText: 'Once the goals are reached, what to do with completed torrents?',
    maxRatio: 'Maximum ratio',
    ratio: 'Ratio',
    maxSeedingTime: 'Maximum seeding time',
    duration: 'Duration (minutes)',
    limitAction: 'Action once the limit is reached',
    actPause: 'Pause',
    actRemove: 'Remove the torrent',
    actRemoveFiles: 'Remove the torrent and its files',
    actSuperSeed: 'Enable super-seeding',
    privacy: 'Privacy',
    privacyText: 'Peer discovery and protocol encryption.',
    dhtText: 'Find peers without a tracker (required for magnet links).',
    pex: 'Peer exchange (PeX)',
    lsd: 'Local discovery (LSD)',
    lsdText: 'Useless on a remote server.',
    anonymous: 'Anonymous mode',
    anonymousText: 'Hides the client’s identity from peers and trackers.',
    encryption: 'Encryption',
    encPrefer: 'Prefer encryption',
    encForce: 'Require encryption',
    encDisable: 'Disable encryption',
    unsaved: (n: number) => `${n} unsaved change${n === 1 ? '' : 's'}`,
  },
});

/** Les limites sont saisies en Ko/s (0 = illimité) et stockées en octets/s. */
const toKiB = (bytes: number | undefined) => (bytes ? String(Math.round(bytes / 1024)) : '0');
const fromKiB = (value: string) => Math.max(0, Math.round(Number(value || 0) * 1024));

function Section({
  icon,
  title,
  description,
  children,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Panel
      title={
        <span className="inline-flex items-center gap-2 [&>svg]:size-4 [&>svg]:text-ink-3">
          {icon}
          {title}
        </span>
      }
      description={description}
    >
      {children}
    </Panel>
  );
}

function SpeedField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | undefined;
  onChange: (bytes: number) => void;
}) {
  const t = useMessages(messages);
  const [text, setText] = useState(toKiB(value));
  useEffect(() => setText(toKiB(value)), [value]);
  return (
    <Field label={label} hint={t.speedHint}>
      {(id, describedBy) => (
        <Input
          id={id}
          aria-describedby={describedBy}
          inputMode="numeric"
          value={text}
          onChange={(e) => {
            const clean = e.target.value.replace(/\D/g, '');
            setText(clean);
            onChange(fromKiB(clean));
          }}
          suffix={<span className="pr-2 text-xs text-ink-3">{t.speedUnit}</span>}
        />
      )}
    </Field>
  );
}

const pad = (n: number | undefined) => String(n ?? 0).padStart(2, '0');

/** Heure (HH:MM) d'une borne du planificateur. */
function TimeField({
  label,
  hour,
  minute,
  onChange,
}: {
  label: string;
  hour: number | undefined;
  minute: number | undefined;
  onChange: (hour: number, minute: number) => void;
}) {
  return (
    <Field label={label}>
      {(id) => (
        <Input
          id={id}
          type="time"
          required
          value={`${pad(hour)}:${pad(minute)}`}
          onChange={(e) => {
            const [h, m] = e.target.value.split(':').map(Number);
            if (Number.isInteger(h) && Number.isInteger(m)) onChange(h!, m!);
          }}
        />
      )}
    </Field>
  );
}

function NumberField({
  label,
  hint,
  value,
  onChange,
  step = 1,
}: {
  label: string;
  hint?: string;
  value: number | undefined;
  onChange: (n: number) => void;
  step?: number;
}) {
  return (
    <Field label={label} hint={hint}>
      {(id, describedBy) => (
        <Input
          id={id}
          aria-describedby={describedBy}
          type="number"
          step={step}
          value={value ?? 0}
          onChange={(e) => onChange(Number(e.target.value))}
        />
      )}
    </Field>
  );
}

export function ServerPage() {
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: stats } = useStats();
  const { data, isLoading, error } = useQuery({ queryKey: queryKeys.settings, queryFn: api.torrentSettings });
  const [draft, setDraft] = useState<Draft>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data) setDraft(data.settings);
  }, [data]);

  const changes = useMemo(() => {
    if (!data) return {};
    return Object.fromEntries(
      Object.entries(draft).filter(([key, value]) => data.settings[key as keyof TorrentSettings] !== value),
    ) as Draft;
  }, [draft, data]);
  const dirty = Object.keys(changes).length > 0;

  const set = <K extends keyof TorrentSettings>(key: K, value: TorrentSettings[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const save = async () => {
    setBusy(true);
    try {
      await api.updateTorrentSettings(changes);
      toast.success(t.saved);
      await queryClient.invalidateQueries({ queryKey: queryKeys.settings });
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats });
    } catch (err) {
      toast.error(t.saveFailed, err instanceof ApiError ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  if (error)
    return (
      <Banner tone="critical" title={t.unavailable}>
        {error instanceof ApiError ? error.message : t.qbtUnreachable}
      </Banner>
    );
  if (isLoading || !data) {
    return (
      <div className="space-y-6">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-48 rounded-2xl" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-20">
      <Panel title={t.engine}>
        <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
          {[
            [t.version, stats?.server?.appVersion ?? '—'],
            [t.webApi, stats?.server?.apiVersion ?? '—'],
            [t.listenPort, data.listenPort ?? '—'],
            [t.dhtNodes, stats?.server?.dhtNodes ?? 0],
          ].map(([label, value]) => (
            <div key={label as string}>
              <dt className="text-xs text-ink-3">{label}</dt>
              <dd className="mt-1 font-medium tabular-nums text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      </Panel>

      <ExtractionPanel />

      <Section icon={<Gauge />} title={t.speedLimits} description={t.speedLimitsText}>
        <div className="grid gap-4 sm:grid-cols-2">
          <SpeedField label={t.dl} value={draft.dl_limit} onChange={(v) => set('dl_limit', v)} />
          <SpeedField label={t.ul} value={draft.up_limit} onChange={(v) => set('up_limit', v)} />
          <SpeedField label={t.altDl} value={draft.alt_dl_limit} onChange={(v) => set('alt_dl_limit', v)} />
          <SpeedField label={t.altUl} value={draft.alt_up_limit} onChange={(v) => set('alt_up_limit', v)} />
        </div>
        <div className="mt-5 space-y-4 border-t border-line pt-5">
          <Switch
            checked={draft.scheduler_enabled ?? false}
            onChange={(v) => set('scheduler_enabled', v)}
            label={t.scheduler}
            description={t.schedulerText}
          />
          {draft.scheduler_enabled && (
            <div className="grid gap-4 sm:grid-cols-3">
              <TimeField
                label={t.from}
                hour={draft.schedule_from_hour}
                minute={draft.schedule_from_min}
                onChange={(hour, minute) =>
                  setDraft((d) => ({ ...d, schedule_from_hour: hour, schedule_from_min: minute }))
                }
              />
              <TimeField
                label={t.to}
                hour={draft.schedule_to_hour}
                minute={draft.schedule_to_min}
                onChange={(hour, minute) =>
                  setDraft((d) => ({ ...d, schedule_to_hour: hour, schedule_to_min: minute }))
                }
              />
              <Field label={t.days}>
                {(id) => (
                  <Select
                    id={id}
                    value={draft.scheduler_days ?? 0}
                    onChange={(e) => set('scheduler_days', Number(e.target.value))}
                  >
                    {t.dayChoices.map((label, value) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
          )}
        </div>
      </Section>

      <Section icon={<ListOrdered />} title={t.queue} description={t.queueText}>
        <div className="space-y-5">
          <Switch
            checked={draft.queueing_enabled ?? false}
            onChange={(v) => set('queueing_enabled', v)}
            label={t.enableQueue}
            description={t.enableQueueText}
          />
          {draft.queueing_enabled && (
            <div className="grid gap-4 sm:grid-cols-3">
              <NumberField
                label={t.activeDownloads}
                value={draft.max_active_downloads}
                onChange={(v) => set('max_active_downloads', v)}
              />
              <NumberField
                label={t.activeUploads}
                value={draft.max_active_uploads}
                onChange={(v) => set('max_active_uploads', v)}
              />
              <NumberField
                label={t.activeTorrents}
                value={draft.max_active_torrents}
                onChange={(v) => set('max_active_torrents', v)}
              />
            </div>
          )}
        </div>
      </Section>

      <Section icon={<Sprout />} title={t.seeding} description={t.seedingText}>
        <div className="space-y-5">
          <div className="grid items-end gap-4 sm:grid-cols-2">
            <Switch
              checked={draft.max_ratio_enabled ?? false}
              onChange={(v) => set('max_ratio_enabled', v)}
              label={t.maxRatio}
            />
            <NumberField label={t.ratio} value={draft.max_ratio} step={0.1} onChange={(v) => set('max_ratio', v)} />
            <Switch
              checked={draft.max_seeding_time_enabled ?? false}
              onChange={(v) => set('max_seeding_time_enabled', v)}
              label={t.maxSeedingTime}
            />
            <NumberField
              label={t.duration}
              value={draft.max_seeding_time}
              onChange={(v) => set('max_seeding_time', v)}
            />
          </div>
          <Field label={t.limitAction}>
            {(id) => (
              <Select
                id={id}
                value={draft.max_ratio_act ?? 0}
                onChange={(e) => set('max_ratio_act', Number(e.target.value))}
              >
                <option value={0}>{t.actPause}</option>
                <option value={1}>{t.actRemove}</option>
                <option value={3}>{t.actRemoveFiles}</option>
                <option value={2}>{t.actSuperSeed}</option>
              </Select>
            )}
          </Field>
        </div>
      </Section>

      <Section icon={<Lock />} title={t.privacy} description={t.privacyText}>
        <div className="space-y-5">
          <Switch checked={draft.dht ?? false} onChange={(v) => set('dht', v)} label="DHT" description={t.dhtText} />
          <Switch checked={draft.pex ?? false} onChange={(v) => set('pex', v)} label={t.pex} />
          <Switch checked={draft.lsd ?? false} onChange={(v) => set('lsd', v)} label={t.lsd} description={t.lsdText} />
          <Switch
            checked={draft.anonymous_mode ?? false}
            onChange={(v) => set('anonymous_mode', v)}
            label={t.anonymous}
            description={t.anonymousText}
          />
          <Field label={t.encryption}>
            {(id) => (
              <Select id={id} value={draft.encryption ?? 0} onChange={(e) => set('encryption', Number(e.target.value))}>
                <option value={0}>{t.encPrefer}</option>
                <option value={1}>{t.encForce}</option>
                <option value={2}>{t.encDisable}</option>
              </Select>
            )}
          </Field>
        </div>
      </Section>

      <div
        className={`fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/90 backdrop-blur-xl transition-transform duration-300 lg:left-[264px] ${dirty ? 'translate-y-0' : 'translate-y-full'}`}
      >
        <div className="mx-auto flex max-w-7xl items-center justify-end gap-3 px-4 py-3 sm:px-6 lg:px-10">
          <span className="mr-auto text-sm text-ink-3">{t.unsaved(Object.keys(changes).length)}</span>
          <Button variant="ghost" onClick={() => setDraft(data.settings)} disabled={busy}>
            {c.cancel}
          </Button>
          <Button variant="primary" onClick={save} loading={busy} icon={<Save className="size-4" />}>
            {c.save}
          </Button>
        </div>
      </div>
    </div>
  );
}
