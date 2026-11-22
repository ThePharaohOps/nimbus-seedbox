import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Gauge, ListOrdered, Lock, Save, Sprout } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button } from '../../components/ui/button.tsx';
import { Banner, Skeleton } from '../../components/ui/feedback.tsx';
import { Field, Input, Select, Switch } from '../../components/ui/form.tsx';
import { Panel } from '../../components/ui/panel.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { queryKeys, useStats } from '../../lib/queries.ts';
import type { TorrentSettings } from '../../lib/types.ts';

type Draft = Partial<TorrentSettings>;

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
  const [text, setText] = useState(toKiB(value));
  useEffect(() => setText(toKiB(value)), [value]);
  return (
    <Field label={label} hint="En Ko/s · 0 = illimité">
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
          suffix={<span className="pr-2 text-xs text-ink-3">Ko/s</span>}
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
      toast.success('Réglages enregistrés');
      await queryClient.invalidateQueries({ queryKey: queryKeys.settings });
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats });
    } catch (err) {
      toast.error('Enregistrement impossible', err instanceof ApiError ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  if (error)
    return (
      <Banner tone="critical" title="Réglages indisponibles">
        {error instanceof ApiError ? error.message : 'qBittorrent est injoignable.'}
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
      <Panel title="Moteur BitTorrent">
        <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
          {[
            ['Version', stats?.server?.appVersion ?? '—'],
            ['API Web', stats?.server?.apiVersion ?? '—'],
            ['Port d’écoute', data.listenPort ?? '—'],
            ['Nœuds DHT', stats?.server?.dhtNodes ?? 0],
          ].map(([label, value]) => (
            <div key={label as string}>
              <dt className="text-xs text-ink-3">{label}</dt>
              <dd className="mt-1 font-medium tabular-nums text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      </Panel>

      <Section
        icon={<Gauge />}
        title="Limites de vitesse"
        description="Plafonds globaux, et limites alternatives du « mode tortue »."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <SpeedField label="Réception" value={draft.dl_limit} onChange={(v) => set('dl_limit', v)} />
          <SpeedField label="Envoi" value={draft.up_limit} onChange={(v) => set('up_limit', v)} />
          <SpeedField
            label="Réception (vitesse réduite)"
            value={draft.alt_dl_limit}
            onChange={(v) => set('alt_dl_limit', v)}
          />
          <SpeedField
            label="Envoi (vitesse réduite)"
            value={draft.alt_up_limit}
            onChange={(v) => set('alt_up_limit', v)}
          />
        </div>
      </Section>

      <Section
        icon={<ListOrdered />}
        title="File d’attente"
        description="Nombre de torrents actifs simultanément (−1 = illimité)."
      >
        <div className="space-y-5">
          <Switch
            checked={draft.queueing_enabled ?? false}
            onChange={(v) => set('queueing_enabled', v)}
            label="Activer la file d’attente"
            description="Les torrents au-delà des limites patientent dans la file."
          />
          {draft.queueing_enabled && (
            <div className="grid gap-4 sm:grid-cols-3">
              <NumberField
                label="Téléchargements actifs"
                value={draft.max_active_downloads}
                onChange={(v) => set('max_active_downloads', v)}
              />
              <NumberField
                label="Envois actifs"
                value={draft.max_active_uploads}
                onChange={(v) => set('max_active_uploads', v)}
              />
              <NumberField
                label="Torrents actifs"
                value={draft.max_active_torrents}
                onChange={(v) => set('max_active_torrents', v)}
              />
            </div>
          )}
        </div>
      </Section>

      <Section icon={<Sprout />} title="Partage" description="Objectifs atteints, que faire des torrents terminés ?">
        <div className="space-y-5">
          <div className="grid items-end gap-4 sm:grid-cols-2">
            <Switch
              checked={draft.max_ratio_enabled ?? false}
              onChange={(v) => set('max_ratio_enabled', v)}
              label="Ratio maximal"
            />
            <NumberField label="Ratio" value={draft.max_ratio} step={0.1} onChange={(v) => set('max_ratio', v)} />
            <Switch
              checked={draft.max_seeding_time_enabled ?? false}
              onChange={(v) => set('max_seeding_time_enabled', v)}
              label="Durée de partage maximale"
            />
            <NumberField
              label="Durée (minutes)"
              value={draft.max_seeding_time}
              onChange={(v) => set('max_seeding_time', v)}
            />
          </div>
          <Field label="Action une fois la limite atteinte">
            {(id) => (
              <Select
                id={id}
                value={draft.max_ratio_act ?? 0}
                onChange={(e) => set('max_ratio_act', Number(e.target.value))}
              >
                <option value={0}>Mettre en pause</option>
                <option value={1}>Retirer le torrent</option>
                <option value={3}>Retirer le torrent et ses fichiers</option>
                <option value={2}>Activer le super-seeding</option>
              </Select>
            )}
          </Field>
        </div>
      </Section>

      <Section icon={<Lock />} title="Confidentialité" description="Découverte de pairs et chiffrement du protocole.">
        <div className="space-y-5">
          <Switch
            checked={draft.dht ?? false}
            onChange={(v) => set('dht', v)}
            label="DHT"
            description="Trouver des pairs sans tracker (nécessaire pour les liens magnet)."
          />
          <Switch checked={draft.pex ?? false} onChange={(v) => set('pex', v)} label="Échange de pairs (PeX)" />
          <Switch
            checked={draft.lsd ?? false}
            onChange={(v) => set('lsd', v)}
            label="Découverte locale (LSD)"
            description="Inutile sur un serveur distant."
          />
          <Switch
            checked={draft.anonymous_mode ?? false}
            onChange={(v) => set('anonymous_mode', v)}
            label="Mode anonyme"
            description="Masque l’identité du client auprès des pairs et des trackers."
          />
          <Field label="Chiffrement">
            {(id) => (
              <Select id={id} value={draft.encryption ?? 0} onChange={(e) => set('encryption', Number(e.target.value))}>
                <option value={0}>Préférer le chiffrement</option>
                <option value={1}>Forcer le chiffrement</option>
                <option value={2}>Désactiver le chiffrement</option>
              </Select>
            )}
          </Field>
        </div>
      </Section>

      <div
        className={`fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/90 backdrop-blur-xl transition-transform duration-300 lg:left-[264px] ${dirty ? 'translate-y-0' : 'translate-y-full'}`}
      >
        <div className="mx-auto flex max-w-7xl items-center justify-end gap-3 px-4 py-3 sm:px-6 lg:px-10">
          <span className="mr-auto text-sm text-ink-3">
            {Object.keys(changes).length} modification(s) non enregistrée(s)
          </span>
          <Button variant="ghost" onClick={() => setDraft(data.settings)} disabled={busy}>
            Annuler
          </Button>
          <Button variant="primary" onClick={save} loading={busy} icon={<Save className="size-4" />}>
            Enregistrer
          </Button>
        </div>
      </div>
    </div>
  );
}
