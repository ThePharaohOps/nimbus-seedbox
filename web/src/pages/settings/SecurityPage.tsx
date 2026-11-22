import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, KeyRound, Laptop, LogOut, RefreshCw, ShieldCheck, ShieldOff, Smartphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../../components/ui/button.tsx';
import { CopyButton } from '../../components/ui/copy.tsx';
import { Badge, Banner, Skeleton, Spinner } from '../../components/ui/feedback.tsx';
import { Checkbox, Field, Input, PasswordInput } from '../../components/ui/form.tsx';
import { Modal } from '../../components/ui/modal.tsx';
import { Panel } from '../../components/ui/panel.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { describeUserAgent, formatDate, relativeTime } from '../../lib/format.ts';
import { queryKeys, useMe, useMeta } from '../../lib/queries.ts';

function downloadCodes(codes: string[], appName: string) {
  const content = `Codes de secours ${appName}\nGénérés le ${new Date().toLocaleString('fr-FR')}\n\nChaque code ne peut servir qu’une seule fois.\n\n${codes.join('\n')}\n`;
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${appName.toLowerCase()}-codes-de-secours.txt`;
  (document.querySelector('dialog[open]') ?? document.body).appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function RecoveryCodes({ codes, appName }: { codes: string[]; appName: string }) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 rounded-xl border border-line bg-surface-2/60 p-4">
        {codes.map((code) => (
          <code
            key={code}
            className="rounded-lg bg-surface px-2.5 py-1.5 text-center font-mono text-sm tracking-wide text-ink ring-1 ring-line"
          >
            {code}
          </code>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <CopyButton value={codes.join('\n')} label="Copier les codes" />
        <Button size="sm" icon={<Download className="size-4" />} onClick={() => downloadCodes(codes, appName)}>
          Télécharger (.txt)
        </Button>
      </div>
    </div>
  );
}

function TwoFactorSetup({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: meta } = useMeta();
  const [setup, setSetup] = useState<{ secret: string; qrSvg: string } | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSetup(null);
    setCode('');
    setCodes(null);
    setSaved(false);
    setError(null);
    let cancelled = false;
    api
      .setup2fa()
      .then((result) => !cancelled && setSetup(result))
      .catch(
        (err: unknown) => !cancelled && setError(err instanceof ApiError ? err.message : 'Configuration impossible'),
      );
    return () => {
      cancelled = true;
    };
  }, [open]);

  const enable = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await api.enable2fa(code);
      setCodes(result.recoveryCodes);
      void queryClient.invalidateQueries({ queryKey: queryKeys.me });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Activation impossible');
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  const finish = () => {
    if (codes)
      toast.success('Double authentification activée', 'Votre compte est désormais protégé par un second facteur.');
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={finish}
      locked={busy || (codes !== null && !saved)}
      width="md"
      icon={<ShieldCheck />}
      title={codes ? 'Conservez vos codes de secours' : 'Activer la double authentification'}
      description={
        codes
          ? 'Ils vous permettront de vous connecter si vous perdez votre téléphone. Ils ne seront plus affichés.'
          : 'Scannez le QR code avec une application comme Aegis, 2FAS, Google Authenticator ou 1Password.'
      }
      footer={
        codes ? (
          <Button variant="primary" onClick={finish} disabled={!saved}>
            Terminer
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose} disabled={busy}>
              Annuler
            </Button>
            <Button variant="primary" onClick={enable} loading={busy} disabled={code.length !== 6 || !setup}>
              Activer
            </Button>
          </>
        )
      }
    >
      {codes ? (
        <div className="space-y-4">
          <RecoveryCodes codes={codes} appName={meta?.name ?? 'Nimbus'} />
          <label className="flex cursor-pointer items-center gap-2.5 text-sm text-ink-2">
            <Checkbox checked={saved} onChange={(e) => setSaved(e.target.checked)} />
            J’ai conservé mes codes en lieu sûr
          </label>
        </div>
      ) : (
        <div className="space-y-5">
          {error && <Banner tone="critical">{error}</Banner>}
          {!setup ? (
            !error && (
              <div className="flex h-48 items-center justify-center">
                <Spinner />
              </div>
            )
          ) : (
            <>
              <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
                <div className="rounded-2xl bg-white p-3 shadow-card ring-1 ring-line">
                  <img
                    src={`data:image/svg+xml;base64,${btoa(setup.qrSvg)}`}
                    alt="QR code à scanner avec votre application d’authentification"
                    className="size-40"
                  />
                </div>
                <div className="min-w-0 flex-1 space-y-2 text-sm">
                  <p className="text-ink-2">Impossible de scanner ? Saisissez cette clé manuellement :</p>
                  <div className="flex items-center gap-2 rounded-xl border border-line bg-surface-2/60 p-1.5 pl-3">
                    <code className="min-w-0 flex-1 break-all font-mono text-[13px] text-ink">
                      {setup.secret.match(/.{1,4}/g)?.join(' ')}
                    </code>
                    <CopyButton value={setup.secret} compact label="Copier la clé" />
                  </div>
                  <p className="text-xs text-ink-3">Type : basé sur le temps (TOTP), 6 chiffres, 30 secondes.</p>
                </div>
              </div>
              <Field label="Code de vérification" hint="Saisissez le code à 6 chiffres affiché par l’application.">
                {(id, describedBy) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    onKeyDown={(e) => e.key === 'Enter' && code.length === 6 && void enable()}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="123456"
                    className="h-12 text-center text-xl font-semibold tracking-[0.5em] tabular-nums"
                  />
                )}
              </Field>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

function PasswordPrompt({
  open,
  title,
  description,
  confirmLabel,
  danger,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  onClose: () => void;
  onConfirm: (password: string) => Promise<void>;
}) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setPassword('');
      setError(null);
    }
  }, [open]);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm(password);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Action impossible');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      locked={busy}
      width="sm"
      icon={<KeyRound />}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Annuler
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={submit} loading={busy} disabled={!password}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {error && <Banner tone="critical">{error}</Banner>}
        <Field label="Mot de passe">
          {(id) => (
            <PasswordInput
              id={id}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && password && void submit()}
              autoComplete="current-password"
              autoFocus
            />
          )}
        </Field>
      </div>
    </Modal>
  );
}

function SessionsPanel() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data, isLoading } = useQuery({
    queryKey: queryKeys.sessions,
    queryFn: api.sessions,
    refetchInterval: 60_000,
  });

  const revoke = async (id: string) => {
    try {
      await api.revokeSession(id);
      toast.success('Session déconnectée');
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
    } catch (error) {
      toast.error('Action impossible', error instanceof ApiError ? error.message : undefined);
    }
  };

  return (
    <Panel title="Sessions actives" description="Les appareils actuellement connectés à votre compte." padded={false}>
      {isLoading ? (
        <div className="space-y-2 px-5 pb-5 sm:px-6">
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </div>
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {data?.sessions.map((session) => {
            const ua = describeUserAgent(session.userAgent);
            const Icon = ua.mobile ? Smartphone : Laptop;
            return (
              <li key={session.id} className="flex items-center gap-4 px-5 py-3.5 sm:px-6">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-ink-2 ring-1 ring-line">
                  <Icon className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                    {ua.browser}
                    {ua.os && <span className="font-normal text-ink-3">sur {ua.os}</span>}
                    {session.current && <Badge tone="good">Cet appareil</Badge>}
                  </p>
                  <p
                    className="mt-0.5 truncate text-xs text-ink-3"
                    title={`Connecté le ${formatDate(session.createdAt)}`}
                  >
                    {session.ip ?? 'IP inconnue'} · actif {relativeTime(session.lastSeenAt)}
                  </p>
                </div>
                {!session.current && (
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<LogOut className="size-4" />}
                    onClick={() => revoke(session.id)}
                  >
                    Déconnecter
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

export function SecurityPage() {
  const { data: me } = useMe();
  const { data: meta } = useMeta();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [setupOpen, setSetupOpen] = useState(false);
  const [prompt, setPrompt] = useState<'disable' | 'regenerate' | null>(null);
  const [newCodes, setNewCodes] = useState<string[] | null>(null);
  const enabled = me?.user.twoFactorEnabled ?? false;
  const remaining = me?.recoveryCodesRemaining ?? null;

  return (
    <div className="space-y-6">
      <Panel
        title="Double authentification"
        description="Un code temporaire, généré par votre téléphone, est demandé en plus du mot de passe."
        action={
          enabled ? (
            <Badge tone="good" icon={<ShieldCheck className="size-3" />}>
              Activée
            </Badge>
          ) : (
            <Badge tone="warning">Désactivée</Badge>
          )
        }
      >
        {enabled ? (
          <div className="space-y-4">
            {remaining !== null && remaining <= 3 && (
              <Banner tone="warning" title="Peu de codes de secours restants">
                Régénérez-les pour ne pas risquer de perdre l’accès à votre compte.
              </Banner>
            )}
            <div className="flex flex-col gap-4 rounded-xl border border-line bg-surface-2/50 p-4 sm:flex-row sm:items-center">
              <div className="flex-1 text-sm">
                <p className="font-medium text-ink">Codes de secours</p>
                <p className="mt-0.5 text-ink-3">
                  {remaining ?? 0} code{(remaining ?? 0) > 1 ? 's' : ''} inutilisé{(remaining ?? 0) > 1 ? 's' : ''} sur
                  10
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" icon={<RefreshCw className="size-4" />} onClick={() => setPrompt('regenerate')}>
                  Régénérer
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-critical-ink hover:bg-critical/10 hover:text-critical-ink"
                  icon={<ShieldOff className="size-4" />}
                  onClick={() => setPrompt('disable')}
                >
                  Désactiver
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <p className="flex-1 text-sm text-ink-2">
              Même si votre mot de passe est dérobé, personne ne pourra se connecter sans votre téléphone. Fortement
              recommandé.
            </p>
            <Button variant="primary" icon={<ShieldCheck className="size-4" />} onClick={() => setSetupOpen(true)}>
              Activer
            </Button>
          </div>
        )}
      </Panel>

      <SessionsPanel />

      <TwoFactorSetup open={setupOpen} onClose={() => setSetupOpen(false)} />

      <PasswordPrompt
        open={prompt === 'disable'}
        title="Désactiver la double authentification ?"
        description="Votre compte ne sera plus protégé que par son mot de passe."
        confirmLabel="Désactiver"
        danger
        onClose={() => setPrompt(null)}
        onConfirm={async (password) => {
          await api.disable2fa(password);
          setPrompt(null);
          toast.success('Double authentification désactivée');
          void queryClient.invalidateQueries({ queryKey: queryKeys.me });
        }}
      />
      <PasswordPrompt
        open={prompt === 'regenerate'}
        title="Régénérer les codes de secours ?"
        description="Les codes actuels cesseront immédiatement de fonctionner."
        confirmLabel="Régénérer"
        onClose={() => setPrompt(null)}
        onConfirm={async (password) => {
          const result = await api.regenerateRecoveryCodes(password);
          setPrompt(null);
          setNewCodes(result.recoveryCodes);
          void queryClient.invalidateQueries({ queryKey: queryKeys.me });
        }}
      />
      <Modal
        open={newCodes !== null}
        onClose={() => setNewCodes(null)}
        icon={<ShieldCheck />}
        title="Nouveaux codes de secours"
        description="Conservez-les en lieu sûr : ils ne seront plus affichés."
        footer={
          <Button variant="primary" onClick={() => setNewCodes(null)}>
            Terminé
          </Button>
        }
      >
        {newCodes && <RecoveryCodes codes={newCodes} appName={meta?.name ?? 'Nimbus'} />}
      </Modal>
    </div>
  );
}
