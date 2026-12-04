import { useQueryClient } from '@tanstack/react-query';
import { Download, KeyRound, Magnet } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { LanguageSwitch } from '../../components/LanguageSwitch.tsx';
import { Avatar } from '../../components/layout/AppShell.tsx';
import { PasswordStrength } from '../../components/PasswordFields.tsx';
import { Button } from '../../components/ui/button.tsx';
import { Badge, Banner } from '../../components/ui/feedback.tsx';
import { Field, PasswordInput } from '../../components/ui/form.tsx';
import { Panel } from '../../components/ui/panel.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { formatBytes, formatDate } from '../../lib/format.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import {
  canHandleMagnets,
  isStandalone,
  promptInstall,
  registerMagnetHandler,
  useCanInstall,
} from '../../lib/install.ts';
import { commonMessages } from '../../lib/messages.ts';
import { queryKeys, useMe } from '../../lib/queries.ts';

const messages = defineMessages({
  fr: {
    mismatch: 'Les deux nouveaux mots de passe ne correspondent pas.',
    changed: 'Mot de passe modifié',
    changedText: 'Vos autres sessions ont été déconnectées.',
    failed: 'Modification impossible',
    twoFactorOn: '2FA active',
    memberSince: (date: string) => `Membre depuis le ${date}`,
    lastLogin: (date: string) => ` · dernière connexion le ${date}`,
    quota: 'Quota de stockage',
    language: 'Langue de l’interface',
    languageText: 'Le choix est mémorisé dans ce navigateur.',
    password: 'Mot de passe',
    passwordText: 'Utilisez une phrase de passe longue et unique. Les autres appareils seront déconnectés.',
    current: 'Mot de passe actuel',
    newPassword: 'Nouveau mot de passe',
    confirmation: 'Confirmation',
    noMatch: 'Les mots de passe ne correspondent pas',
    update: 'Mettre à jour',
  },
  en: {
    mismatch: 'The two new passwords do not match.',
    changed: 'Password changed',
    changedText: 'Your other sessions have been signed out.',
    failed: 'Could not change the password',
    twoFactorOn: '2FA enabled',
    memberSince: (date: string) => `Member since ${date}`,
    lastLogin: (date: string) => ` · last sign-in on ${date}`,
    quota: 'Storage quota',
    language: 'Interface language',
    languageText: 'Your choice is remembered in this browser.',
    password: 'Password',
    passwordText: 'Use a long, unique passphrase. Other devices will be signed out.',
    current: 'Current password',
    newPassword: 'New password',
    confirmation: 'Confirm password',
    noMatch: 'The passwords do not match',
    update: 'Update',
  },
});

const appMessages = defineMessages({
  fr: {
    title: 'Application et liens magnet',
    text: 'Installez le panneau comme une application et ouvrez-y directement les liens magnet.',
    install: 'Installer l’application',
    installed: 'Application installée',
    installHint:
      'Pour l’installer : menu du navigateur › « Installer » ou « Ajouter à l’écran d’accueil » (Safari : Partager › « Sur l’écran d’accueil »).',
    alreadyInstalled: 'Vous utilisez déjà l’application installée.',
    magnets: 'Ouvrir les liens magnet avec Nimbus',
    magnetsAsked: 'Confirmez dans votre navigateur',
    magnetsAskedText: 'Les liens magnet ouvriront ensuite la fenêtre d’ajout, pré-remplie.',
    magnetsFailed: 'Votre navigateur a refusé (une connexion HTTPS est nécessaire).',
    magnetsUnsupported: 'Votre navigateur ne permet pas de choisir l’application des liens magnet.',
  },
  en: {
    title: 'App and magnet links',
    text: 'Install the panel as an app and open magnet links directly in it.',
    install: 'Install the app',
    installed: 'App installed',
    installHint:
      'To install it: browser menu › “Install” or “Add to Home Screen” (Safari: Share › “Add to Home Screen”).',
    alreadyInstalled: 'You are already using the installed app.',
    magnets: 'Open magnet links with Nimbus',
    magnetsAsked: 'Confirm in your browser',
    magnetsAskedText: 'Magnet links will then open the add dialog, pre-filled.',
    magnetsFailed: 'Your browser refused (an HTTPS connection is required).',
    magnetsUnsupported: 'Your browser does not let you choose the app for magnet links.',
  },
});

/** Installation (PWA) et ouverture des liens magnet par le panneau. */
function AppPanel() {
  const t = useMessages(appMessages);
  const toast = useToast();
  const canInstall = useCanInstall();
  const standalone = isStandalone();

  const handleMagnets = () => {
    try {
      registerMagnetHandler();
      toast.info(t.magnetsAsked, t.magnetsAskedText);
    } catch {
      toast.error(t.magnetsFailed);
    }
  };

  return (
    <Panel title={t.title} description={t.text}>
      <div className="flex flex-wrap gap-2">
        {canInstall && (
          <Button
            icon={<Download className="size-4" />}
            onClick={async () => {
              if (await promptInstall()) toast.success(t.installed);
            }}
          >
            {t.install}
          </Button>
        )}
        {canHandleMagnets() && (
          <Button icon={<Magnet className="size-4" />} onClick={handleMagnets}>
            {t.magnets}
          </Button>
        )}
      </div>
      <p className="mt-3 text-xs text-ink-3">
        {standalone ? t.alreadyInstalled : canInstall ? null : t.installHint}
        {!canHandleMagnets() && ` ${t.magnetsUnsupported}`}
      </p>
    </Panel>
  );
}

export function AccountPage() {
  const { data: me } = useMe();
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
  const queryClient = useQueryClient();
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const user = me?.user;
  if (!user) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (next !== confirm) return setError(t.mismatch);
    setBusy(true);
    try {
      await api.changePassword(current, next);
      setCurrent('');
      setNext('');
      setConfirm('');
      toast.success(t.changed, t.changedText);
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <Panel>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <Avatar name={user.username} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold text-ink">{user.username}</h2>
              <Badge tone={user.role === 'admin' ? 'brand' : 'neutral'}>
                {user.role === 'admin' ? c.admin : c.user}
              </Badge>
              {user.twoFactorEnabled && <Badge tone="good">{t.twoFactorOn}</Badge>}
            </div>
            <p className="mt-1 text-sm text-ink-3">
              {t.memberSince(formatDate(user.createdAt))}
              {user.lastLoginAt && t.lastLogin(formatDate(user.lastLoginAt))}
            </p>
          </div>
          <div className="rounded-xl border border-line bg-surface-2/50 px-4 py-3 text-sm">
            <p className="text-xs text-ink-3">{t.quota}</p>
            <p className="mt-0.5 font-medium text-ink">
              {user.quotaBytes ? formatBytes(user.quotaBytes) : c.unlimited}
            </p>
          </div>
        </div>
      </Panel>

      <AppPanel />

      <Panel title={t.language} description={t.languageText}>
        <LanguageSwitch />
      </Panel>

      <Panel title={t.password} description={t.passwordText}>
        <form onSubmit={submit} className="max-w-md space-y-4" noValidate>
          {error && <Banner tone="critical">{error}</Banner>}
          <Field label={t.current}>
            {(id) => (
              <PasswordInput
                id={id}
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                autoComplete="current-password"
              />
            )}
          </Field>
          <Field label={t.newPassword}>
            {(id) => (
              <div className="space-y-2">
                <PasswordInput
                  id={id}
                  value={next}
                  onChange={(e) => setNext(e.target.value)}
                  autoComplete="new-password"
                />
                <PasswordStrength password={next} username={user.username} />
              </div>
            )}
          </Field>
          <Field label={t.confirmation} error={confirm && next !== confirm ? t.noMatch : null}>
            {(id, describedBy) => (
              <PasswordInput
                id={id}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                aria-invalid={Boolean(confirm && next !== confirm)}
                aria-describedby={describedBy}
              />
            )}
          </Field>
          <Button
            type="submit"
            variant="primary"
            loading={busy}
            disabled={!current || next.length < 10 || next !== confirm}
            icon={<KeyRound className="size-4" />}
          >
            {t.update}
          </Button>
        </form>
      </Panel>
    </div>
  );
}
