import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleAlert, CircleCheck, Clock, Cloud, CloudUpload as UploadIcon, Save, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Button, IconButton } from '../../components/ui/button.tsx';
import { Code, CodeBlock } from '../../components/ui/code.tsx';
import { Badge, Banner, Meter, Skeleton } from '../../components/ui/feedback.tsx';
import { Field, Input, Select, Switch } from '../../components/ui/form.tsx';
import { Panel } from '../../components/ui/panel.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { formatBytes, formatDate, formatSpeed } from '../../lib/format.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';
import { queryKeys, useMe } from '../../lib/queries.ts';
import type { CloudSettings, CloudStatus, CloudUpload, CloudUploadState } from '../../lib/types.ts';

const messages = defineMessages({
  fr: {
    title: 'Envoi vers le cloud',
    text: 'Copie les téléchargements terminés vers un stockage distant (Google Drive, OneDrive, S3, SFTP…) avec rclone. Les fichiers restent aussi sur la seedbox.',
    disabledTitle: 'Option non activée sur ce serveur',
    disabledText: 'Ajoutez rclone à la pile Docker, configurez un remote, puis revenez ici :',
    enableSteps: [
      '# Nouvelle installation',
      './scripts/install.sh --cloud',
      '',
      '# Installation existante : ajoutez docker-compose.rclone.yml à COMPOSE_FILE dans .env, puis',
      'echo "RCLONE_RC_PASS=$(openssl rand -hex 24)" >> .env',
      'mkdir -p data/rclone',
      '',
      '# Créez un remote (Google Drive, S3, SFTP…), puis redémarrez',
      'docker compose run --rm rclone config',
      'docker compose up -d',
    ].join('\n'),
    connected: (version: string) => `rclone ${version} connecté`,
    unreachable: 'rclone injoignable',
    noRemote: (command: ReactNode) => <>Aucun remote configuré. Créez-en un sur le serveur avec {command}.</>,
    remote: 'Destination (remote rclone)',
    chooseRemote: 'Choisir…',
    missingRemote: (name: string) => `${name} (introuvable)`,
    folder: 'Dossier',
    folderHint: (example: string) => `Chaque utilisateur a son sous-dossier : ${example}`,
    exampleUser: 'utilisateur',
    exampleTorrent: 'torrent',
    auto: 'Envoyer automatiquement les téléchargements terminés',
    autoText: 'Sinon, utilisez « Envoyer vers le cloud » dans le menu d’un torrent.',
    saved: 'Réglages enregistrés',
    saveFailed: 'Enregistrement impossible',
    notConfigured: 'L’envoi vers le cloud n’est pas encore configuré par l’administrateur.',
    uploads: 'Envois',
    uploadsText: 'Les envois terminés restent listés 30 jours.',
    none: 'Aucun envoi pour le moment. Choisissez « Envoyer vers le cloud » dans le menu d’un torrent terminé.',
    states: {
      queued: 'En attente',
      running: 'En cours',
      done: 'Terminé',
      failed: 'Échec',
      cancelled: 'Annulé',
    } satisfies Record<CloudUploadState, string>,
    autoBadge: 'Auto',
    progress: (done: string, total: string, speed: string) => `${done} sur ${total} · ${speed}`,
    cancel: (name: string) => `Annuler l’envoi de ${name}`,
    cancelled: 'Envoi annulé',
    cancelFailed: 'Annulation impossible',
  },
  en: {
    title: 'Cloud upload',
    text: 'Copies finished downloads to remote storage (Google Drive, OneDrive, S3, SFTP…) with rclone. The files also stay on the seedbox.',
    disabledTitle: 'Option not enabled on this server',
    disabledText: 'Add rclone to the Docker stack, configure a remote, then come back here:',
    enableSteps: [
      '# New installation',
      './scripts/install.sh --cloud',
      '',
      '# Existing installation: add docker-compose.rclone.yml to COMPOSE_FILE in .env, then',
      'echo "RCLONE_RC_PASS=$(openssl rand -hex 24)" >> .env',
      'mkdir -p data/rclone',
      '',
      '# Create a remote (Google Drive, S3, SFTP…), then restart',
      'docker compose run --rm rclone config',
      'docker compose up -d',
    ].join('\n'),
    connected: (version: string) => `rclone ${version} connected`,
    unreachable: 'rclone unreachable',
    noRemote: (command: ReactNode) => <>No remote configured. Create one on the server with {command}.</>,
    remote: 'Destination (rclone remote)',
    chooseRemote: 'Choose…',
    missingRemote: (name: string) => `${name} (not found)`,
    folder: 'Folder',
    folderHint: (example: string) => `Each user gets a subfolder: ${example}`,
    exampleUser: 'user',
    exampleTorrent: 'torrent',
    auto: 'Upload finished downloads automatically',
    autoText: 'Otherwise, use “Upload to cloud” in a torrent’s menu.',
    saved: 'Settings saved',
    saveFailed: 'Could not save',
    notConfigured: 'Cloud upload has not been set up by the administrator yet.',
    uploads: 'Uploads',
    uploadsText: 'Finished uploads stay listed for 30 days.',
    none: 'No uploads yet. Choose “Upload to cloud” in the menu of a finished torrent.',
    states: {
      queued: 'Queued',
      running: 'Uploading',
      done: 'Done',
      failed: 'Failed',
      cancelled: 'Cancelled',
    } satisfies Record<CloudUploadState, string>,
    autoBadge: 'Auto',
    progress: (done: string, total: string, speed: string) => `${done} of ${total} · ${speed}`,
    cancel: (name: string) => `Cancel the upload of ${name}`,
    cancelled: 'Upload cancelled',
    cancelFailed: 'Could not cancel',
  },
});

const STATE_TONES = {
  queued: 'neutral',
  running: 'brand',
  done: 'good',
  failed: 'critical',
  cancelled: 'neutral',
} as const satisfies Record<CloudUploadState, string>;

const isActive = (upload: CloudUpload) => upload.state === 'queued' || upload.state === 'running';

export function CloudPage() {
  const t = useMessages(messages);
  const { data: me } = useMe();
  const { data } = useQuery({ queryKey: queryKeys.cloud, queryFn: api.cloud });
  const isAdmin = me?.user.role === 'admin';

  if (!data || !me) return <Skeleton className="h-72 rounded-2xl" />;

  return (
    <div className="space-y-6">
      {isAdmin ? (
        <SettingsPanel enabled={data.enabled} />
      ) : (
        !data.configured && <Banner title={t.title}>{t.notConfigured}</Banner>
      )}
      {data.enabled && <UploadsPanel showOwner={isAdmin} />}
    </div>
  );
}

function SettingsPanel({ enabled }: { enabled: boolean }) {
  const t = useMessages(messages);
  const title = (
    <span className="inline-flex items-center gap-2 [&>svg]:size-4 [&>svg]:text-ink-3">
      <Cloud />
      {t.title}
    </span>
  );
  return (
    <Panel title={title} description={t.text}>
      {enabled ? (
        <SettingsForm />
      ) : (
        <div className="space-y-4">
          <Banner tone="warning" title={t.disabledTitle}>
            {t.disabledText}
          </Banner>
          <CodeBlock value={t.enableSteps} />
        </div>
      )}
    </Panel>
  );
}

function SettingsForm() {
  const t = useMessages(messages);
  const { data } = useQuery({ queryKey: queryKeys.cloudSettings, queryFn: api.cloudSettings });
  if (!data) return <Skeleton className="h-48 rounded-xl" />;
  return (
    <div className="space-y-5">
      <ConnectionStatus status={data.status} />
      {data.status.connected && data.status.remotes.length === 0 && (
        <Banner tone="warning">{t.noRemote(<Code>docker compose run --rm rclone config</Code>)}</Banner>
      )}
      <SettingsFields settings={data.settings} remotes={data.status.remotes} />
    </div>
  );
}

function ConnectionStatus({ status }: { status: CloudStatus }) {
  const t = useMessages(messages);
  if (status.connected) {
    return (
      <Badge tone="good" icon={<CircleCheck className="size-3.5" />}>
        {t.connected(status.version ?? '?')}
      </Badge>
    );
  }
  return (
    <Banner tone="critical" title={t.unreachable}>
      {status.error}
    </Banner>
  );
}

function SettingsFields({ settings, remotes }: { settings: CloudSettings; remotes: string[] }) {
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
  const toast = useToast();
  const queryClient = useQueryClient();
  const [remote, setRemote] = useState(settings.remote ?? '');
  const [folder, setFolder] = useState(settings.folder);
  const [auto, setAuto] = useState(settings.auto);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setRemote(settings.remote ?? '');
    setFolder(settings.folder);
    setAuto(settings.auto);
  }, [settings]);

  // Remote enregistré puis supprimé de rclone : reste affiché pour être remplacé.
  const choices = settings.remote && !remotes.includes(settings.remote) ? [settings.remote, ...remotes] : remotes;
  const example = `${remote || 'remote'}:${[folder.replace(/^\/+|\/+$/g, ''), t.exampleUser, t.exampleTorrent]
    .filter(Boolean)
    .join('/')}`;

  const save = async () => {
    setBusy(true);
    try {
      await api.saveCloudSettings({ remote: remote || null, folder, auto });
      toast.success(t.saved);
      void queryClient.invalidateQueries({ queryKey: queryKeys.cloud });
    } catch (error) {
      toast.error(t.saveFailed, error instanceof ApiError ? error.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t.remote}>
          {(id) => (
            <Select id={id} value={remote} onChange={(e) => setRemote(e.target.value)}>
              <option value="">{t.chooseRemote}</option>
              {choices.map((name) => (
                <option key={name} value={name}>
                  {remotes.includes(name) ? name : t.missingRemote(name)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t.folder} hint={t.folderHint(example)}>
          {(id, describedBy) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              value={folder}
              maxLength={200}
              placeholder="nimbus"
              onChange={(e) => setFolder(e.target.value)}
            />
          )}
        </Field>
      </div>
      <Switch checked={auto} onChange={setAuto} label={t.auto} description={t.autoText} />
      <div className="flex justify-end">
        <Button variant="primary" icon={<Save className="size-4" />} onClick={save} loading={busy}>
          {c.save}
        </Button>
      </div>
    </div>
  );
}

function UploadsPanel({ showOwner }: { showOwner: boolean }) {
  const t = useMessages(messages);
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: queryKeys.cloudUploads,
    queryFn: api.cloudUploads,
    // Suivi rapproché pendant les copies.
    refetchInterval: (query) => (query.state.data?.uploads.some(isActive) ? 3_000 : 30_000),
  });

  const cancel = async (upload: CloudUpload) => {
    try {
      await api.cancelCloudUpload(upload.id);
      toast.success(t.cancelled);
    } catch (error) {
      toast.error(t.cancelFailed, error instanceof ApiError ? error.message : undefined);
    }
    void queryClient.invalidateQueries({ queryKey: queryKeys.cloudUploads });
  };

  return (
    <Panel title={t.uploads} description={t.uploadsText} padded={false}>
      {!data ? (
        <Skeleton className="mx-5 mb-5 h-24 rounded-xl sm:mx-6" />
      ) : data.uploads.length === 0 ? (
        <p className="border-t border-line px-5 py-4 text-sm text-ink-3 sm:px-6">{t.none}</p>
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {data.uploads.map((upload) => (
            <UploadRow
              key={upload.id}
              upload={upload}
              showOwner={showOwner}
              onCancel={isActive(upload) ? () => void cancel(upload) : undefined}
            />
          ))}
        </ul>
      )}
    </Panel>
  );
}

const STATE_ICONS = {
  queued: <Clock />,
  running: <UploadIcon />,
  done: <CircleCheck />,
  failed: <CircleAlert />,
  cancelled: <X />,
} satisfies Record<CloudUploadState, ReactNode>;

function UploadRow({
  upload,
  showOwner,
  onCancel,
}: {
  upload: CloudUpload;
  showOwner: boolean;
  onCancel?: () => void;
}) {
  const t = useMessages(messages);
  const running = upload.state === 'running';
  return (
    <li className="flex items-start gap-4 px-5 py-3.5 sm:px-6">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-ink-2 ring-1 ring-line [&>svg]:size-5">
        {STATE_ICONS[upload.state]}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
          <span className="min-w-0 truncate" title={upload.name}>
            {upload.name}
          </span>
          <Badge tone={STATE_TONES[upload.state]}>{t.states[upload.state]}</Badge>
          {upload.origin === 'auto' && <Badge>{t.autoBadge}</Badge>}
        </p>
        <p className="mt-0.5 truncate font-mono text-xs text-ink-3" title={upload.destination}>
          {upload.destination}
        </p>
        {running && (
          <div className="mt-2 space-y-1">
            <Meter value={upload.totalBytes ? upload.bytes / upload.totalBytes : 0} tone="ul" live size="sm" />
            <p className="text-xs text-ink-3">
              {t.progress(formatBytes(upload.bytes), formatBytes(upload.totalBytes), formatSpeed(upload.speed))}
            </p>
          </div>
        )}
        {upload.error && <p className="mt-1 text-xs text-critical-ink">{upload.error}</p>}
        <p className="mt-1 text-xs text-ink-3">
          {[showOwner && upload.username, formatDate(upload.finishedAt ?? upload.createdAt)]
            .filter(Boolean)
            .join(' · ')}
          {upload.state === 'done' && upload.totalBytes > 0 && ` · ${formatBytes(upload.totalBytes)}`}
        </p>
      </div>
      {onCancel && (
        <IconButton label={t.cancel(upload.name)} size="sm" onClick={onCancel}>
          <X className="size-4" />
        </IconButton>
      )}
    </li>
  );
}
