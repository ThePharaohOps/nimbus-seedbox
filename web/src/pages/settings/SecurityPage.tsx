import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Cloud,
  Download,
  Fingerprint,
  KeyRound,
  Laptop,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../../components/ui/button.tsx';
import { useConfirm } from '../../components/ui/confirm.tsx';
import { CopyButton } from '../../components/ui/copy.tsx';
import { Badge, Banner, Skeleton, Spinner } from '../../components/ui/feedback.tsx';
import { Checkbox, Field, Input, PasswordInput } from '../../components/ui/form.tsx';
import { Modal } from '../../components/ui/modal.tsx';
import { Panel } from '../../components/ui/panel.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { describeUserAgent, formatDate, relativeTime } from '../../lib/format.ts';
import { defineMessages, getLocale, messagesFor, useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';
import { queryKeys, useMe, useMeta } from '../../lib/queries.ts';
import type { Passkey } from '../../lib/types.ts';
import { createPasskey, passkeyErrorMessage, passkeysSupported } from '../../lib/webauthn.ts';

const messages = defineMessages({
  fr: {
    codesFileTitle: (app: string) => `Codes de secours ${app}`,
    codesFileDate: (date: string) => `Générés le ${date}`,
    codesFileHint: 'Chaque code ne peut servir qu’une seule fois.',
    codesFileName: (app: string) => `${app}-codes-de-secours.txt`,
    copyCodes: 'Copier les codes',
    downloadTxt: 'Télécharger (.txt)',
    setupFailed: 'Configuration impossible',
    enableFailed: 'Activation impossible',
    enabledToast: 'Double authentification activée',
    enabledToastText: 'Votre compte est désormais protégé par un second facteur.',
    keepCodes: 'Conservez vos codes de secours',
    enableTitle: 'Activer la double authentification',
    keepCodesText:
      'Ils vous permettront de vous connecter si vous perdez votre téléphone. Ils ne seront plus affichés.',
    scanText: 'Scannez le QR code avec une application comme Aegis, 2FAS, Google Authenticator ou 1Password.',
    finish: 'Terminer',
    enable: 'Activer',
    savedCodes: 'J’ai conservé mes codes en lieu sûr',
    qrAlt: 'QR code à scanner avec votre application d’authentification',
    cantScan: 'Impossible de scanner ? Saisissez cette clé manuellement :',
    copyKey: 'Copier la clé',
    keyType: 'Type : basé sur le temps (TOTP), 6 chiffres, 30 secondes.',
    verificationCode: 'Code de vérification',
    verificationHint: 'Saisissez le code à 6 chiffres affiché par l’application.',
    actionFailed: 'Action impossible',
    password: 'Mot de passe',
    sessionRevoked: 'Session déconnectée',
    sessions: 'Sessions actives',
    sessionsText: 'Les appareils actuellement connectés à votre compte.',
    on: (os: string) => `sur ${os}`,
    thisDevice: 'Cet appareil',
    connectedOn: (date: string) => `Connecté le ${date}`,
    unknownIp: 'IP inconnue',
    activeWhen: (when: string) => `actif ${when}`,
    signOut: 'Déconnecter',
    twoFactor: 'Double authentification',
    twoFactorText: 'Un code temporaire, généré par votre téléphone, est demandé en plus du mot de passe.',
    enabled: 'Activée',
    disabled: 'Désactivée',
    fewCodes: 'Peu de codes de secours restants',
    fewCodesText: 'Régénérez-les pour ne pas risquer de perdre l’accès à votre compte.',
    recoveryCodes: 'Codes de secours',
    unused: (n: number) => `${n} code${n > 1 ? 's' : ''} inutilisé${n > 1 ? 's' : ''} sur 10`,
    regenerate: 'Régénérer',
    disable: 'Désactiver',
    pitch:
      'Même si votre mot de passe est dérobé, personne ne pourra se connecter sans votre téléphone. Fortement recommandé.',
    disableTitle: 'Désactiver la double authentification ?',
    disableText: 'Votre compte ne sera plus protégé que par son mot de passe.',
    disabledToast: 'Double authentification désactivée',
    regenerateTitle: 'Régénérer les codes de secours ?',
    regenerateText: 'Les codes actuels cesseront immédiatement de fonctionner.',
    newCodes: 'Nouveaux codes de secours',
    newCodesText: 'Conservez-les en lieu sûr : ils ne seront plus affichés.',
    done: 'Terminé',
    passkeys: 'Passkeys',
    passkeysText:
      'Connectez-vous d’un geste (empreinte, visage ou code de l’appareil), sans mot de passe ni code 2FA. Une passkey ne fonctionne que sur l’adresse du panneau : elle résiste à l’hameçonnage.',
    addPasskey: 'Ajouter une passkey',
    addPasskeyText:
      'Confirmez votre mot de passe, puis suivez les instructions de votre appareil : Face ID, Touch ID, Windows Hello, téléphone ou clé de sécurité.',
    passkeyName: 'Nom',
    passkeyNameHint: 'Pour la reconnaître dans la liste.',
    create: 'Créer la passkey',
    passkeyAdded: 'Passkey ajoutée',
    passkeyAddedText: 'Vous pourrez l’utiliser à la prochaine connexion.',
    passkeysUnavailable:
      'Les passkeys sont désactivées : l’administrateur doit définir PUBLIC_URL (adresse HTTPS du panneau).',
    passkeysUnsupported: 'Ce navigateur ne prend pas en charge les passkeys, ou la page n’est pas servie en HTTPS.',
    noPasskeys: 'Aucune passkey pour le moment.',
    synced: 'Synchronisée',
    syncedHint: 'Sauvegardée dans un trousseau (iCloud, Google, gestionnaire de mots de passe)',
    addedOn: (date: string) => `Ajoutée le ${date}`,
    usedWhen: (when: string) => `utilisée ${when}`,
    neverUsed: 'jamais utilisée',
    remove: 'Supprimer',
    removeTitle: (name: string) => `Supprimer la passkey « ${name} » ?`,
    removeText: 'Elle ne permettra plus de se connecter. Pensez à la retirer aussi de l’appareil.',
    passkeyRemoved: 'Passkey supprimée',
  },
  en: {
    codesFileTitle: (app: string) => `${app} recovery codes`,
    codesFileDate: (date: string) => `Generated on ${date}`,
    codesFileHint: 'Each code can only be used once.',
    codesFileName: (app: string) => `${app}-recovery-codes.txt`,
    copyCodes: 'Copy codes',
    downloadTxt: 'Download (.txt)',
    setupFailed: 'Could not start setup',
    enableFailed: 'Could not enable',
    enabledToast: 'Two-factor authentication enabled',
    enabledToastText: 'Your account is now protected by a second factor.',
    keepCodes: 'Keep your recovery codes',
    enableTitle: 'Enable two-factor authentication',
    keepCodesText: 'They let you sign in if you lose your phone. They will not be shown again.',
    scanText: 'Scan the QR code with an app such as Aegis, 2FAS, Google Authenticator or 1Password.',
    finish: 'Finish',
    enable: 'Enable',
    savedCodes: 'I have stored my codes in a safe place',
    qrAlt: 'QR code to scan with your authenticator app',
    cantScan: 'Can’t scan it? Enter this key manually:',
    copyKey: 'Copy key',
    keyType: 'Type: time-based (TOTP), 6 digits, 30 seconds.',
    verificationCode: 'Verification code',
    verificationHint: 'Enter the 6-digit code shown in the app.',
    actionFailed: 'Action failed',
    password: 'Password',
    sessionRevoked: 'Session signed out',
    sessions: 'Active sessions',
    sessionsText: 'The devices currently signed in to your account.',
    on: (os: string) => `on ${os}`,
    thisDevice: 'This device',
    connectedOn: (date: string) => `Signed in on ${date}`,
    unknownIp: 'Unknown IP',
    activeWhen: (when: string) => `active ${when}`,
    signOut: 'Sign out',
    twoFactor: 'Two-factor authentication',
    twoFactorText: 'A temporary code generated by your phone is required in addition to your password.',
    enabled: 'Enabled',
    disabled: 'Disabled',
    fewCodes: 'Few recovery codes left',
    fewCodesText: 'Regenerate them so you don’t risk losing access to your account.',
    recoveryCodes: 'Recovery codes',
    unused: (n: number) => `${n} unused code${n === 1 ? '' : 's'} out of 10`,
    regenerate: 'Regenerate',
    disable: 'Disable',
    pitch: 'Even if your password is stolen, nobody can sign in without your phone. Strongly recommended.',
    disableTitle: 'Disable two-factor authentication?',
    disableText: 'Your account will only be protected by its password.',
    disabledToast: 'Two-factor authentication disabled',
    regenerateTitle: 'Regenerate recovery codes?',
    regenerateText: 'The current codes will stop working immediately.',
    newCodes: 'New recovery codes',
    newCodesText: 'Store them in a safe place: they will not be shown again.',
    done: 'Done',
    passkeys: 'Passkeys',
    passkeysText:
      'Sign in with a gesture (fingerprint, face or device PIN), with no password or 2FA code. A passkey only works on the panel’s address, so it resists phishing.',
    addPasskey: 'Add a passkey',
    addPasskeyText:
      'Confirm your password, then follow your device’s prompts: Face ID, Touch ID, Windows Hello, phone or security key.',
    passkeyName: 'Name',
    passkeyNameHint: 'To recognise it in the list.',
    create: 'Create passkey',
    passkeyAdded: 'Passkey added',
    passkeyAddedText: 'You can use it next time you sign in.',
    passkeysUnavailable: 'Passkeys are disabled: the administrator must set PUBLIC_URL (the panel’s HTTPS address).',
    passkeysUnsupported: 'This browser does not support passkeys, or the page is not served over HTTPS.',
    noPasskeys: 'No passkeys yet.',
    synced: 'Synced',
    syncedHint: 'Backed up to a keychain (iCloud, Google, password manager)',
    addedOn: (date: string) => `Added on ${date}`,
    usedWhen: (when: string) => `used ${when}`,
    neverUsed: 'never used',
    remove: 'Remove',
    removeTitle: (name: string) => `Remove the passkey “${name}”?`,
    removeText: 'It will no longer let you sign in. Remember to remove it from the device too.',
    passkeyRemoved: 'Passkey removed',
  },
});

function downloadCodes(codes: string[], appName: string) {
  const t = messagesFor(messages);
  const content = `${t.codesFileTitle(appName)}\n${t.codesFileDate(new Date().toLocaleString(getLocale()))}\n\n${t.codesFileHint}\n\n${codes.join('\n')}\n`;
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = t.codesFileName(appName.toLowerCase());
  (document.querySelector('dialog[open]') ?? document.body).appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function RecoveryCodes({ codes, appName }: { codes: string[]; appName: string }) {
  const t = useMessages(messages);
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
        <CopyButton value={codes.join('\n')} label={t.copyCodes} />
        <Button size="sm" icon={<Download className="size-4" />} onClick={() => downloadCodes(codes, appName)}>
          {t.downloadTxt}
        </Button>
      </div>
    </div>
  );
}

function TwoFactorSetup({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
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
      .catch((err: unknown) => !cancelled && setError(err instanceof ApiError ? err.message : t.setupFailed));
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
      setError(err instanceof ApiError ? err.message : t.enableFailed);
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  const finish = () => {
    if (codes) toast.success(t.enabledToast, t.enabledToastText);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={finish}
      locked={busy || (codes !== null && !saved)}
      width="md"
      icon={<ShieldCheck />}
      title={codes ? t.keepCodes : t.enableTitle}
      description={codes ? t.keepCodesText : t.scanText}
      footer={
        codes ? (
          <Button variant="primary" onClick={finish} disabled={!saved}>
            {t.finish}
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose} disabled={busy}>
              {c.cancel}
            </Button>
            <Button variant="primary" onClick={enable} loading={busy} disabled={code.length !== 6 || !setup}>
              {t.enable}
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
            {t.savedCodes}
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
                  <img src={`data:image/svg+xml;base64,${btoa(setup.qrSvg)}`} alt={t.qrAlt} className="size-40" />
                </div>
                <div className="min-w-0 flex-1 space-y-2 text-sm">
                  <p className="text-ink-2">{t.cantScan}</p>
                  <div className="flex items-center gap-2 rounded-xl border border-line bg-surface-2/60 p-1.5 pl-3">
                    <code className="min-w-0 flex-1 wrap-anywhere font-mono text-[13px] text-ink">
                      {setup.secret.match(/.{1,4}/g)?.join(' ')}
                    </code>
                    <CopyButton value={setup.secret} compact label={t.copyKey} />
                  </div>
                  <p className="text-xs text-ink-3">{t.keyType}</p>
                </div>
              </div>
              <Field label={t.verificationCode} hint={t.verificationHint}>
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
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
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
      setError(err instanceof ApiError ? err.message : t.actionFailed);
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
            {c.cancel}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={submit} loading={busy} disabled={!password}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {error && <Banner tone="critical">{error}</Banner>}
        <Field label={t.password}>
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

function AddPasskey({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
  const queryClient = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const ua = describeUserAgent(navigator.userAgent);
    setName(ua.os ? `${ua.browser} ${t.on(ua.os)}` : ua.browser);
    setPassword('');
    setError(null);
  }, [open]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const options = await api.passkeyOptions(password);
      const credential = await createPasskey(options);
      await api.addPasskey(options.challenge, name.trim(), credential);
      toast.success(t.passkeyAdded, t.passkeyAddedText);
      void queryClient.invalidateQueries({ queryKey: queryKeys.passkeys });
      onClose();
    } catch (err) {
      setError(passkeyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const ready = name.trim().length > 0 && password.length > 0;
  return (
    <Modal
      open={open}
      onClose={onClose}
      locked={busy}
      width="sm"
      icon={<Fingerprint />}
      title={t.addPasskey}
      description={t.addPasskeyText}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {c.cancel}
          </Button>
          <Button variant="primary" onClick={submit} loading={busy} disabled={!ready}>
            {t.create}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Banner tone="critical">{error}</Banner>}
        <Field label={t.passkeyName} hint={t.passkeyNameHint}>
          {(id, describedBy) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              value={name}
              maxLength={64}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <Field label={t.password}>
          {(id) => (
            <PasswordInput
              id={id}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && ready && void submit()}
              autoComplete="current-password"
              autoFocus
            />
          )}
        </Field>
      </div>
    </Modal>
  );
}

function PasskeysPanel() {
  const t = useMessages(messages);
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const { data: meta } = useMeta();
  const available = meta?.passkeys ?? false;
  const supported = passkeysSupported();
  const { data, isLoading } = useQuery({ queryKey: queryKeys.passkeys, queryFn: api.passkeys, enabled: available });
  const [adding, setAdding] = useState(false);

  const remove = async (passkey: Passkey) => {
    const { confirmed } = await confirm({
      title: t.removeTitle(passkey.name),
      message: t.removeText,
      confirmLabel: t.remove,
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.removePasskey(passkey.id);
      toast.success(t.passkeyRemoved);
    } catch (error) {
      toast.error(t.actionFailed, error instanceof ApiError ? error.message : undefined);
    }
    void queryClient.invalidateQueries({ queryKey: queryKeys.passkeys });
  };

  const notice = !available ? t.passkeysUnavailable : !supported ? t.passkeysUnsupported : null;
  return (
    <Panel
      title={t.passkeys}
      description={t.passkeysText}
      padded={false}
      action={
        !notice && (
          <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>
            {t.addPasskey}
          </Button>
        )
      }
    >
      {notice && (
        <div className="px-5 pb-5 sm:px-6">
          <Banner tone="info">{notice}</Banner>
        </div>
      )}
      {available &&
        (isLoading ? (
          <div className="px-5 pb-5 sm:px-6">
            <Skeleton className="h-14" />
          </div>
        ) : data?.passkeys.length ? (
          <ul className="divide-y divide-line border-t border-line">
            {data.passkeys.map((passkey) => (
              <li key={passkey.id} className="flex items-center gap-4 px-5 py-3.5 sm:px-6">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-ink-2 ring-1 ring-line">
                  <Fingerprint className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                    <span className="min-w-0 truncate">{passkey.name}</span>
                    {passkey.backedUp && (
                      <span title={t.syncedHint}>
                        <Badge tone="brand" icon={<Cloud className="size-3" />}>
                          {t.synced}
                        </Badge>
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-ink-3">
                    {t.addedOn(formatDate(passkey.createdAt))} ·{' '}
                    {passkey.lastUsedAt ? t.usedWhen(relativeTime(passkey.lastUsedAt)) : t.neverUsed}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-critical-ink hover:bg-critical/10 hover:text-critical-ink"
                  icon={<Trash2 className="size-4" />}
                  onClick={() => void remove(passkey)}
                >
                  {t.remove}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          !notice && <p className="border-t border-line px-5 py-4 text-sm text-ink-3 sm:px-6">{t.noPasskeys}</p>
        ))}
      <AddPasskey open={adding} onClose={() => setAdding(false)} />
    </Panel>
  );
}

function SessionsPanel() {
  const t = useMessages(messages);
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
      toast.success(t.sessionRevoked);
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
    } catch (error) {
      toast.error(t.actionFailed, error instanceof ApiError ? error.message : undefined);
    }
  };

  return (
    <Panel title={t.sessions} description={t.sessionsText} padded={false}>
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
                    {ua.os && <span className="font-normal text-ink-3">{t.on(ua.os)}</span>}
                    {session.current && <Badge tone="good">{t.thisDevice}</Badge>}
                  </p>
                  <p
                    className="mt-0.5 truncate text-xs text-ink-3"
                    title={t.connectedOn(formatDate(session.createdAt))}
                  >
                    {session.ip ?? t.unknownIp} · {t.activeWhen(relativeTime(session.lastSeenAt))}
                  </p>
                </div>
                {!session.current && (
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<LogOut className="size-4" />}
                    onClick={() => revoke(session.id)}
                  >
                    {t.signOut}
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
  const t = useMessages(messages);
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
        title={t.twoFactor}
        description={t.twoFactorText}
        action={
          enabled ? (
            <Badge tone="good" icon={<ShieldCheck className="size-3" />}>
              {t.enabled}
            </Badge>
          ) : (
            <Badge tone="warning">{t.disabled}</Badge>
          )
        }
      >
        {enabled ? (
          <div className="space-y-4">
            {remaining !== null && remaining <= 3 && (
              <Banner tone="warning" title={t.fewCodes}>
                {t.fewCodesText}
              </Banner>
            )}
            <div className="flex flex-col gap-4 rounded-xl border border-line bg-surface-2/50 p-4 sm:flex-row sm:items-center">
              <div className="flex-1 text-sm">
                <p className="font-medium text-ink">{t.recoveryCodes}</p>
                <p className="mt-0.5 text-ink-3">{t.unused(remaining ?? 0)}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" icon={<RefreshCw className="size-4" />} onClick={() => setPrompt('regenerate')}>
                  {t.regenerate}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-critical-ink hover:bg-critical/10 hover:text-critical-ink"
                  icon={<ShieldOff className="size-4" />}
                  onClick={() => setPrompt('disable')}
                >
                  {t.disable}
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <p className="flex-1 text-sm text-ink-2">{t.pitch}</p>
            <Button variant="primary" icon={<ShieldCheck className="size-4" />} onClick={() => setSetupOpen(true)}>
              {t.enable}
            </Button>
          </div>
        )}
      </Panel>

      <PasskeysPanel />

      <SessionsPanel />

      <TwoFactorSetup open={setupOpen} onClose={() => setSetupOpen(false)} />

      <PasswordPrompt
        open={prompt === 'disable'}
        title={t.disableTitle}
        description={t.disableText}
        confirmLabel={t.disable}
        danger
        onClose={() => setPrompt(null)}
        onConfirm={async (password) => {
          await api.disable2fa(password);
          setPrompt(null);
          toast.success(t.disabledToast);
          void queryClient.invalidateQueries({ queryKey: queryKeys.me });
        }}
      />
      <PasswordPrompt
        open={prompt === 'regenerate'}
        title={t.regenerateTitle}
        description={t.regenerateText}
        confirmLabel={t.regenerate}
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
        title={t.newCodes}
        description={t.newCodesText}
        footer={
          <Button variant="primary" onClick={() => setNewCodes(null)}>
            {t.done}
          </Button>
        }
      >
        {newCodes && <RecoveryCodes codes={newCodes} appName={meta?.name ?? 'Nimbus'} />}
      </Modal>
    </div>
  );
}
