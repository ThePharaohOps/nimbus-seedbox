import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link2Off, UserPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { AuthLayout } from '../components/AuthLayout.tsx';
import { PasswordStrength } from '../components/PasswordFields.tsx';
import { Button, buttonClasses } from '../components/ui/button.tsx';
import { Banner, EmptyState, Spinner } from '../components/ui/feedback.tsx';
import { Field, Input, PasswordInput } from '../components/ui/form.tsx';
import { ApiError, api } from '../lib/api.ts';
import { formatBytes } from '../lib/format.ts';
import { defineMessages, useMessages } from '../lib/i18n.tsx';
import { openSession, useMe } from '../lib/queries.ts';

const messages = defineMessages({
  fr: {
    title: 'Créez votre compte',
    text: (app: string) => `Vous êtes invité à rejoindre ${app}. Choisissez un nom d’utilisateur et un mot de passe.`,
    quota: (size: string) => `Votre espace : ${size}`,
    username: 'Nom d’utilisateur',
    usernameHint: '3 à 32 caractères : lettres minuscules, chiffres, « . », « _ », « - ».',
    password: 'Mot de passe',
    submit: 'Créer mon compte',
    failed: 'Création impossible',
    unavailable: 'Invitation indisponible',
    unavailableText:
      'Ce lien n’existe pas, a expiré ou a déjà servi. Demandez-en un nouveau à la personne qui vous a invité.',
    signedIn: 'Vous avez déjà un compte',
    signedInText: (name: string) =>
      `Vous êtes connecté en tant que ${name}. Pour créer un autre compte, déconnectez-vous d’abord.`,
    home: 'Aller à mon espace',
    signIn: 'Se connecter',
  },
  en: {
    title: 'Create your account',
    text: (app: string) => `You are invited to join ${app}. Choose a username and a password.`,
    quota: (size: string) => `Your space: ${size}`,
    username: 'Username',
    usernameHint: '3 to 32 characters: lowercase letters, digits, “.”, “_”, “-”.',
    password: 'Password',
    submit: 'Create my account',
    failed: 'Could not create the account',
    unavailable: 'Invitation unavailable',
    unavailableText:
      'This link does not exist, has expired or has already been used. Ask the person who invited you for a new one.',
    signedIn: 'You already have an account',
    signedInText: (name: string) => `You are signed in as ${name}. To create another account, sign out first.`,
    home: 'Go to my space',
    signIn: 'Sign in',
  },
});

export function InvitePage() {
  const { token = '' } = useParams();
  const t = useMessages(messages);
  const { data: me, isLoading: meLoading } = useMe();
  const { data, error, isLoading } = useQuery({
    queryKey: ['public-invitation', token],
    queryFn: () => api.publicInvitation(token),
    retry: false,
    refetchOnWindowFocus: false,
  });

  return (
    <AuthLayout>
      {isLoading || meLoading ? (
        <div className="flex justify-center py-12">
          <Spinner />
        </div>
      ) : me ? (
        <EmptyState
          icon={<UserPlus />}
          title={t.signedIn}
          description={t.signedInText(me.user.username)}
          action={
            <Link to="/" className={buttonClasses('primary')}>
              {t.home}
            </Link>
          }
        />
      ) : error || !data ? (
        <EmptyState
          icon={<Link2Off />}
          title={t.unavailable}
          description={error instanceof ApiError && error.status !== 404 ? error.message : t.unavailableText}
          action={
            <Link to="/login" className={buttonClasses('secondary')}>
              {t.signIn}
            </Link>
          }
        />
      ) : (
        <SignUpForm token={token} appName={data.appName} quotaBytes={data.quotaBytes} />
      )}
    </AuthLayout>
  );
}

function SignUpForm({ token, appName, quotaBytes }: { token: string; appName: string; quotaBytes: number | null }) {
  const t = useMessages(messages);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { user } = await api.acceptInvitation(token, username.trim(), password);
      openSession(queryClient, user);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.failed);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">{t.title}</h2>
        <p className="mt-1.5 text-sm text-ink-3">{t.text(appName)}</p>
        {quotaBytes !== null && <p className="mt-1.5 text-sm text-ink-3">{t.quota(formatBytes(quotaBytes))}</p>}
      </div>
      {error && <Banner tone="critical">{error}</Banner>}
      <div className="space-y-4">
        <Field label={t.username} hint={t.usernameHint}>
          {(id, describedBy) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              value={username}
              onChange={(e) => setUsername(e.target.value.toLowerCase())}
              autoComplete="username"
              autoCapitalize="off"
              spellCheck={false}
              autoFocus
            />
          )}
        </Field>
        <Field label={t.password}>
          {(id) => (
            <div className="space-y-2">
              <PasswordInput
                id={id}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
              />
              <PasswordStrength password={password} username={username} />
            </div>
          )}
        </Field>
      </div>
      <Button
        type="submit"
        variant="primary"
        size="lg"
        className="w-full"
        loading={busy}
        disabled={username.trim().length < 3 || password.length < 10}
      >
        {t.submit}
      </Button>
    </form>
  );
}
