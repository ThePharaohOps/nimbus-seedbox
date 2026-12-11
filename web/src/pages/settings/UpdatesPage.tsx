import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpCircle,
  CheckCircle2,
  ExternalLink,
  FileText,
  Loader2,
  RefreshCw,
  RotateCcw,
  ServerCog,
  XCircle,
} from 'lucide-react';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Button, buttonClasses } from '../../components/ui/button.tsx';
import { useConfirm } from '../../components/ui/confirm.tsx';
import { CopyButton } from '../../components/ui/copy.tsx';
import { Badge, Banner, Skeleton, Spinner } from '../../components/ui/feedback.tsx';
import { Switch } from '../../components/ui/form.tsx';
import { Modal } from '../../components/ui/modal.tsx';
import { Panel } from '../../components/ui/panel.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { cn } from '../../lib/cn.ts';
import { formatDate, relativeTime } from '../../lib/format.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { queryKeys } from '../../lib/queries.ts';
import type { UpdateRun, UpdateState } from '../../lib/types.ts';

const messages = defineMessages({
  fr: {
    version: 'Version',
    installed: (v: string) => `Nimbus ${v} installé`,
    upToDate: 'À jour',
    available: (v: string) => `Version ${v} disponible`,
    checkedWhen: (when: string) => `Vérifié ${when}`,
    neverChecked: 'Pas encore vérifié',
    repo: (repo: string) => `dépôt ${repo}`,
    checkNow: 'Vérifier maintenant',
    errors: {
      unreachable: 'GitHub est injoignable depuis le serveur.',
      'rate-limited': 'GitHub limite les requêtes pour le moment : nouvel essai plus tard.',
      'no-release': 'Aucune version publiée pour ce dépôt.',
      'invalid-response': 'Réponse inattendue de GitHub.',
    } as Record<string, string>,
    releaseTitle: (v: string) => `Nouveautés de la version ${v}`,
    publishedOn: (date: string) => `Publiée le ${date}`,
    viewOnGithub: 'Voir sur GitHub',
    updateNow: 'Mettre à jour maintenant',
    updateHint:
      'Sauvegarde de la base, puis redémarrage (une à deux minutes). Les transferts reprennent ensuite d’eux-mêmes ; en cas d’échec, retour automatique à la version actuelle.',
    confirmTitle: (v: string) => `Installer la version ${v} ?`,
    confirmText:
      'Le panneau et qBittorrent redémarrent pendant une à deux minutes. Une sauvegarde de la base est faite avant.',
    confirm: 'Mettre à jour',
    requestFailed: 'Mise à jour impossible',
    manualTitle: 'Installation depuis l’interface',
    manualText: 'Installez une fois l’assistant de mise à jour sur le serveur (systemd), depuis le dossier de Nimbus :',
    manualCron: 'Sans systemd (NAS…), une tâche cron fait le même travail :',
    cronLine: '* * * * * /chemin/vers/nimbus/scripts/update.sh --service',
    manualHand: 'Ou mettez à jour à la main :',
    progressTitle: (v: string) => `Mise à jour vers la version ${v}`,
    waiting: 'Demande envoyée : en attente de l’assistant…',
    waitingLong:
      'L’assistant n’a pas encore pris la demande en compte. Vérifiez qu’il tourne : systemctl status nimbus-update.path',
    restarting: 'Redémarrage du panneau…',
    reloading: 'Nouvelle version en service : rechargement…',
    steps: [
      'Sauvegarde de la base',
      'Fichiers de configuration',
      'Téléchargement',
      'Redémarrage',
      'Contrôle du panneau',
    ],
    showLog: 'Voir le journal',
    settings: 'Réglages',
    autoCheck: 'Vérifier les nouvelles versions',
    autoCheckText:
      'Deux fois par jour auprès de GitHub (seule l’adresse IP du serveur est transmise). Les administrateurs sont prévenus par notification.',
    autoInstall: 'Installer automatiquement',
    autoInstallText: 'Chaque nuit vers 4 h, avec sauvegarde et retour arrière en cas d’échec. Nécessite l’assistant.',
    saved: 'Réglages enregistrés',
    saveFailed: 'Enregistrement impossible',
    assistant: 'Assistant de mise à jour',
    assistantText:
      'Programme du serveur qui installe les mises à jour : le panneau ne reçoit jamais le droit de piloter Docker.',
    assistantOk: 'Installé',
    assistantMissing: 'Non installé',
    lastSeen: (when: string) => `Dernier passage ${when}`,
    lastRun: 'Dernière mise à jour',
    noRun: 'Aucune mise à jour lancée depuis l’assistant pour le moment.',
    runStates: {
      running: 'En cours',
      success: 'Réussie',
      failed: 'Échouée',
      'rolled-back': 'Annulée, version précédente rétablie',
      'up-to-date': 'Déjà à jour',
    } as Record<string, string>,
    codes: {
      github: 'GitHub était injoignable.',
      backup: 'La sauvegarde de la base a échoué : rien n’a été modifié.',
      'git-fetch': 'Le tag de la version est introuvable sur GitHub.',
      'git-diverged':
        'Le dossier de Nimbus contient des modifications locales : mettez-le à jour à la main (git status).',
      pull: 'Le téléchargement des images a échoué : rien n’a été redémarré.',
      build: 'La construction des images a échoué : rien n’a été redémarré.',
      start: 'Le redémarrage des conteneurs a échoué.',
      health: 'La nouvelle version n’a pas démarré correctement.',
      interrupted: 'L’assistant a été interrompu (redémarrage du serveur ?).',
    } as Record<string, string>,
    log: 'Journal de la mise à jour',
    logEmpty: 'Journal vide.',
    close: 'Fermer',
  },
  en: {
    version: 'Version',
    installed: (v: string) => `Nimbus ${v} installed`,
    upToDate: 'Up to date',
    available: (v: string) => `Version ${v} available`,
    checkedWhen: (when: string) => `Checked ${when}`,
    neverChecked: 'Not checked yet',
    repo: (repo: string) => `repository ${repo}`,
    checkNow: 'Check now',
    errors: {
      unreachable: 'GitHub cannot be reached from the server.',
      'rate-limited': 'GitHub is rate-limiting requests right now: it will try again later.',
      'no-release': 'No version has been released for this repository.',
      'invalid-response': 'Unexpected response from GitHub.',
    } as Record<string, string>,
    releaseTitle: (v: string) => `What’s new in version ${v}`,
    publishedOn: (date: string) => `Released on ${date}`,
    viewOnGithub: 'View on GitHub',
    updateNow: 'Update now',
    updateHint:
      'Database backup, then restart (one or two minutes). Transfers resume on their own afterwards; if anything fails, the current version is restored automatically.',
    confirmTitle: (v: string) => `Install version ${v}?`,
    confirmText: 'The panel and qBittorrent restart for one or two minutes. The database is backed up first.',
    confirm: 'Update',
    requestFailed: 'Could not update',
    manualTitle: 'Updating from the interface',
    manualText: 'Install the update assistant on the server once (systemd), from the Nimbus folder:',
    manualCron: 'Without systemd (NAS…), a cron job does the same:',
    cronLine: '* * * * * /path/to/nimbus/scripts/update.sh --service',
    manualHand: 'Or update by hand:',
    progressTitle: (v: string) => `Updating to version ${v}`,
    waiting: 'Request sent: waiting for the assistant…',
    waitingLong:
      'The assistant has not picked up the request yet. Check that it is running: systemctl status nimbus-update.path',
    restarting: 'Restarting the panel…',
    reloading: 'New version running: reloading…',
    steps: ['Database backup', 'Configuration files', 'Download', 'Restart', 'Panel check'],
    showLog: 'View log',
    settings: 'Settings',
    autoCheck: 'Check for new versions',
    autoCheckText:
      'Twice a day with GitHub (only the server’s IP address is sent). Administrators are told through notifications.',
    autoInstall: 'Install automatically',
    autoInstallText: 'Every night around 4 a.m., with a backup and rollback if anything fails. Requires the assistant.',
    saved: 'Settings saved',
    saveFailed: 'Could not save',
    assistant: 'Update assistant',
    assistantText: 'Server-side program that installs updates: the panel is never given control over Docker.',
    assistantOk: 'Installed',
    assistantMissing: 'Not installed',
    lastSeen: (when: string) => `Last run ${when}`,
    lastRun: 'Last update',
    noRun: 'No update has been run by the assistant yet.',
    runStates: {
      running: 'In progress',
      success: 'Successful',
      failed: 'Failed',
      'rolled-back': 'Cancelled, previous version restored',
      'up-to-date': 'Already up to date',
    } as Record<string, string>,
    codes: {
      github: 'GitHub could not be reached.',
      backup: 'The database backup failed: nothing was changed.',
      'git-fetch': 'The version tag could not be found on GitHub.',
      'git-diverged': 'The Nimbus folder has local changes: update it by hand (git status).',
      pull: 'Downloading the images failed: nothing was restarted.',
      build: 'Building the images failed: nothing was restarted.',
      start: 'Restarting the containers failed.',
      health: 'The new version did not start properly.',
      interrupted: 'The assistant was interrupted (server restart?).',
    } as Record<string, string>,
    log: 'Update log',
    logEmpty: 'Empty log.',
    close: 'Close',
  },
});

// ── Notes de version : rendu Markdown minimal, sans HTML injecté ─────────────────────────

function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g);
  return (
    <>
      {parts.map((part, i) => {
        if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={i}>{part.slice(2, -2)}</strong>;
        if (/^`[^`]+`$/.test(part))
          return (
            <code key={i} className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[12px] ring-1 ring-line">
              {part.slice(1, -1)}
            </code>
          );
        const link = /^\[([^\]]+)\]\([^)]+\)$/.exec(part);
        return <Fragment key={i}>{link ? link[1] : part}</Fragment>;
      })}
    </>
  );
}

export function ReleaseNotes({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (list.length) {
      blocks.push(
        <ul key={blocks.length} className="list-disc space-y-1.5 pl-5">
          {list.map((item, i) => (
            <li key={i}>
              <Inline text={item} />
            </li>
          ))}
        </ul>,
      );
      list = [];
    }
    if (paragraph.length) {
      blocks.push(
        <p key={blocks.length}>
          <Inline text={paragraph.join(' ')} />
        </p>,
      );
      paragraph = [];
    }
  };
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const item = /^\s*[-*]\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push(
        <h4 key={blocks.length} className="pt-1 text-xs font-semibold uppercase tracking-wider text-ink-3">
          {heading[1]}
        </h4>,
      );
    } else if (item) {
      if (paragraph.length) flush();
      list.push(item[1]!);
    } else if (!line.trim()) {
      flush();
    } else if (list.length && /^\s+/.test(line)) {
      list[list.length - 1] += ` ${line.trim()}`;
    } else {
      if (list.length) flush();
      paragraph.push(line.trim());
    }
  }
  flush();
  return <div className="space-y-3 text-sm leading-relaxed text-ink-2">{blocks}</div>;
}

// ── Composants ───────────────────────────────────────────────────────────────────────────

function Command({ value }: { value: string }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-line bg-surface-2/60 p-1.5 pl-3">
      <code className="min-w-0 flex-1 wrap-anywhere font-mono text-[13px] text-ink">{value}</code>
      <CopyButton value={value} compact />
    </div>
  );
}

function LogModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useMessages(messages);
  const { data, isLoading } = useQuery({
    queryKey: [...queryKeys.updates, 'log'],
    queryFn: api.updateLog,
    enabled: open,
    refetchInterval: open ? 3000 : false,
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      width="xl"
      icon={<FileText />}
      title={t.log}
      footer={<Button onClick={onClose}>{t.close}</Button>}
    >
      {isLoading ? (
        <Skeleton className="h-64" />
      ) : (
        <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-xl bg-surface-2/60 p-3 font-mono text-[12px] leading-relaxed text-ink-2 ring-1 ring-line">
          {data?.log || t.logEmpty}
        </pre>
      )}
    </Modal>
  );
}

function RunSummary({ run, onShowLog }: { run: UpdateRun; onShowLog: () => void }) {
  const t = useMessages(messages);
  const tone =
    run.state === 'success' ? 'good' : run.state === 'running' || run.state === 'up-to-date' ? 'brand' : 'critical';
  const Icon =
    run.state === 'success'
      ? CheckCircle2
      : run.state === 'rolled-back'
        ? RotateCcw
        : run.state === 'running'
          ? Loader2
          : XCircle;
  const when = run.finishedAt ?? run.startedAt;
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface-2/50 p-4 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1 text-sm">
        <p className="flex flex-wrap items-center gap-2 font-medium text-ink">
          {t.lastRun}
          <Badge tone={tone} icon={<Icon className={cn('size-3', run.state === 'running' && 'animate-spin')} />}>
            {t.runStates[run.state]}
          </Badge>
        </p>
        <p className="mt-1 text-ink-3">
          {run.from && run.to && run.from !== run.to ? `${run.from} → ${run.to}` : (run.to ?? run.from ?? '')}
          {when ? ` · ${formatDate(when)}` : ''}
        </p>
        {run.code && run.state !== 'success' && <p className="mt-1 text-ink-2">{t.codes[run.code] ?? run.code}</p>}
      </div>
      <Button size="sm" icon={<FileText className="size-4" />} onClick={onShowLog}>
        {t.showLog}
      </Button>
    </div>
  );
}

/** Étape en cours, d'après les lignes « N/5 » du journal de l'assistant. */
function Progress({
  target,
  started,
  waiting,
  restarting,
}: {
  target: string;
  started: boolean;
  waiting: 'short' | 'long' | null;
  restarting: boolean;
}) {
  const t = useMessages(messages);
  const { data } = useQuery({
    queryKey: [...queryKeys.updates, 'log'],
    queryFn: api.updateLog,
    refetchInterval: 2000,
    retry: false,
    enabled: started,
  });
  const log = started ? (data?.log ?? '') : '';
  const step = Math.max(0, ...[...log.matchAll(/ (\d)\/5 /g)].map((m) => Number(m[1])));
  return (
    <Panel title={t.progressTitle(target)}>
      <div className="space-y-4">
        {waiting && (
          <Banner tone={waiting === 'long' ? 'warning' : 'info'}>
            {waiting === 'long' ? t.waitingLong : t.waiting}
          </Banner>
        )}
        {restarting && <Banner tone="info">{t.restarting}</Banner>}
        <ol className="space-y-2.5">
          {t.steps.map((label, i) => {
            const n = i + 1;
            const done = n < step || (restarting && n < 4);
            const current = n === step && !done;
            return (
              <li key={label} className="flex items-center gap-3 text-sm">
                <span
                  className={cn(
                    'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ring-1',
                    done && 'bg-good/10 text-good-ink ring-good/25',
                    current && 'bg-brand-soft text-brand-ink ring-brand/25',
                    !done && !current && 'bg-surface-2 text-ink-3 ring-line',
                  )}
                >
                  {done ? (
                    <CheckCircle2 className="size-3.5" />
                  ) : current ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    n
                  )}
                </span>
                <span className={cn(done || current ? 'text-ink' : 'text-ink-3')}>{label}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </Panel>
  );
}

export function UpdatesPage() {
  const t = useMessages(messages);
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  /** Mise à jour suivie : version visée, version de départ, exécution précédente (à ignorer). */
  const [tracking, setTracking] = useState<{ target: string; from: string; previous: string | null } | null>(null);
  const [checking, setChecking] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [reloading, setReloading] = useState(false);

  const { data, isLoading, isError } = useQuery({
    queryKey: queryKeys.updates,
    queryFn: api.updates,
    refetchInterval: tracking ? 2000 : 60_000,
    retry: tracking ? false : 1,
  });
  const run = data?.run ?? null;
  const running = run?.state === 'running';
  const fresh = Boolean(tracking && run && run.id !== tracking.previous);

  // Une mise à jour lancée ailleurs (minuteur de la nuit, autre onglet) est suivie aussi.
  useEffect(() => {
    if (tracking || !data) return;
    if (running && run?.to) setTracking({ target: run.to, from: data.current, previous: null });
    else if (data.pending && data.latest)
      setTracking({ target: data.latest.version, from: data.current, previous: run?.id ?? null });
  }, [tracking, data, running, run]);

  // Nouvelle version en service : le panneau a redémarré, on recharge la page.
  useEffect(() => {
    if (!tracking) return;
    const timer = setInterval(async () => {
      try {
        const meta = await api.meta();
        if (meta.version !== tracking.from) {
          clearInterval(timer);
          setReloading(true);
          setTimeout(() => window.location.reload(), 1500);
        }
      } catch {
        // Panneau en cours de redémarrage.
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [tracking]);

  // Fin sans changement de version : échec (retour arrière) ou rien à installer.
  useEffect(() => {
    if (!tracking || !run || !fresh || reloading) return;
    if (run.state === 'failed' || run.state === 'rolled-back') {
      setTracking(null);
      toast.error(t.requestFailed, t.codes[run.code ?? ''] ?? t.runStates[run.state]);
    } else if (run.state === 'up-to-date') {
      setTracking(null);
      toast.info(t.runStates[run.state]!);
    }
  }, [tracking, run, fresh, reloading, toast, t]);

  const set = (state: UpdateState) => queryClient.setQueryData(queryKeys.updates, state);

  const check = async () => {
    setChecking(true);
    try {
      set(await api.checkUpdates());
    } catch (error) {
      toast.error(t.requestFailed, error instanceof ApiError ? error.message : undefined);
    } finally {
      setChecking(false);
    }
  };

  const saveSettings = async (settings: { check: boolean; auto: boolean }) => {
    try {
      set(await api.saveUpdateSettings(settings));
      toast.success(t.saved);
    } catch (error) {
      toast.error(t.saveFailed, error instanceof ApiError ? error.message : undefined);
    }
  };

  const install = async () => {
    const version = data?.latest?.version;
    if (!version) return;
    const { confirmed } = await confirm({
      title: t.confirmTitle(version),
      message: t.confirmText,
      confirmLabel: t.confirm,
    });
    if (!confirmed) return;
    setRequesting(true);
    try {
      const previous = data.run?.id ?? null;
      set(await api.installUpdate());
      setTracking({ target: version, from: data.current, previous });
    } catch (error) {
      toast.error(t.requestFailed, error instanceof ApiError ? error.message : undefined);
    } finally {
      setRequesting(false);
    }
  };

  if (isLoading || !data) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-32 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }

  const latest = data.latest;
  const waitingSince = data.pending?.since ?? null;
  const waiting =
    waitingSince === null || (running && fresh) ? null : Date.now() - waitingSince > 2 * 60_000 ? 'long' : 'short';

  return (
    <div className="space-y-6">
      <Panel
        title={t.version}
        action={
          data.available && latest ? (
            <Badge tone="brand" icon={<ArrowUpCircle className="size-3" />}>
              {t.available(latest.version)}
            </Badge>
          ) : (
            <Badge tone="good" icon={<CheckCircle2 className="size-3" />}>
              {t.upToDate}
            </Badge>
          )
        }
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="text-lg font-semibold tracking-tight text-ink">{t.installed(data.current)}</p>
            <p className="mt-0.5 text-[13px] text-ink-3">
              {data.checkedAt ? t.checkedWhen(relativeTime(data.checkedAt)) : t.neverChecked} · {t.repo(data.repo)}
            </p>
          </div>
          <Button
            icon={<RefreshCw className={cn('size-4', checking && 'animate-spin')} />}
            onClick={check}
            disabled={checking}
          >
            {t.checkNow}
          </Button>
        </div>
        {data.error && (
          <Banner tone="warning" className="mt-4">
            {t.errors[data.error]}
          </Banner>
        )}
      </Panel>

      {tracking ? (
        reloading ? (
          <Panel>
            <div className="flex items-center gap-3 text-sm text-ink-2">
              <Spinner /> {t.reloading}
            </div>
          </Panel>
        ) : (
          <Progress target={tracking.target} started={fresh && running} waiting={waiting} restarting={isError} />
        )
      ) : (
        data.available &&
        latest && (
          <Panel
            title={t.releaseTitle(latest.version)}
            description={latest.publishedAt ? t.publishedOn(formatDate(latest.publishedAt)) : undefined}
            action={
              latest.url && (
                <a href={latest.url} target="_blank" rel="noreferrer noopener" className={buttonClasses('ghost', 'sm')}>
                  <ExternalLink className="size-4" /> {t.viewOnGithub}
                </a>
              )
            }
          >
            <div className="max-h-96 overflow-y-auto rounded-xl border border-line bg-surface-2/40 p-4">
              <ReleaseNotes text={latest.notes} />
            </div>
            <div className="mt-5">
              {data.agent.installed ? (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <p className="flex-1 text-[13px] text-ink-3">{t.updateHint}</p>
                  <Button
                    variant="primary"
                    icon={<ArrowUpCircle className="size-4" />}
                    loading={requesting}
                    onClick={() => void install()}
                  >
                    {t.updateNow}
                  </Button>
                </div>
              ) : (
                <div className="space-y-3 text-sm">
                  <p className="font-medium text-ink">{t.manualTitle}</p>
                  <p className="text-ink-3">{t.manualText}</p>
                  <Command value="sudo ./scripts/update.sh --install-service" />
                  <p className="text-ink-3">{t.manualHand}</p>
                  <Command value="./scripts/update.sh" />
                </div>
              )}
            </div>
          </Panel>
        )
      )}

      <Panel title={t.settings}>
        <div className="space-y-5">
          <Switch
            checked={data.settings.check}
            onChange={(check) => void saveSettings({ ...data.settings, check })}
            label={t.autoCheck}
            description={t.autoCheckText}
          />
          <Switch
            checked={data.settings.auto}
            onChange={(auto) => void saveSettings({ ...data.settings, auto })}
            label={t.autoInstall}
            description={t.autoInstallText}
            disabled={!data.agent.installed && !data.settings.auto}
          />
        </div>
      </Panel>

      <Panel
        title={t.assistant}
        description={t.assistantText}
        action={
          data.agent.installed ? (
            <Badge tone="good" icon={<ServerCog className="size-3" />}>
              {t.assistantOk}
            </Badge>
          ) : (
            <Badge tone="neutral">{t.assistantMissing}</Badge>
          )
        }
      >
        <div className="space-y-4">
          {data.agent.lastSeen && (
            <p className="text-[13px] text-ink-3">{t.lastSeen(relativeTime(data.agent.lastSeen))}</p>
          )}
          {!data.agent.installed && (
            <div className="space-y-3 text-sm">
              <p className="text-ink-3">{t.manualText}</p>
              <Command value="sudo ./scripts/update.sh --install-service" />
              <p className="text-ink-3">{t.manualCron}</p>
              <Command value={t.cronLine} />
            </div>
          )}
          {run ? (
            <RunSummary run={run} onShowLog={() => setLogOpen(true)} />
          ) : (
            <p className="text-sm text-ink-3">{t.noRun}</p>
          )}
        </div>
      </Panel>

      <LogModal open={logOpen} onClose={() => setLogOpen(false)} />
    </div>
  );
}
