import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, KeyRound, LogIn, ShieldCheck, User as UserIcon } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { AuthLayout } from '../components/AuthLayout.tsx';
import { Button } from '../components/ui/button.tsx';
import { Banner } from '../components/ui/feedback.tsx';
import { Field, Input, PasswordInput } from '../components/ui/form.tsx';
import { ApiError, api } from '../lib/api.ts';
import { defineMessages, useMessages } from '../lib/i18n.tsx';
import { queryKeys, resetStatsHistory, useMe } from '../lib/queries.ts';
import type { User } from '../lib/types.ts';

const messages = defineMessages({
  fr: {
    loginFailed: 'Connexion impossible',
    verifyFailed: 'Vérification impossible',
    title: 'Connexion',
    subtitle: 'Heureux de vous revoir. Identifiez-vous pour accéder à votre espace.',
    username: 'Identifiant',
    password: 'Mot de passe',
    signIn: 'Se connecter',
    forgot: 'Mot de passe oublié ? Demandez à un administrateur de le réinitialiser.',
    twoFactor: 'Vérification en deux étapes',
    recoveryHint: 'Saisissez l’un de vos codes de secours. Chaque code ne fonctionne qu’une fois.',
    totpHint: 'Saisissez le code à 6 chiffres affiché par votre application d’authentification.',
    recoveryCode: 'Code de secours',
    totpCode: 'Code à 6 chiffres',
    verify: 'Vérifier',
    back: 'Retour',
    useApp: 'Utiliser l’application',
    useRecovery: 'Utiliser un code de secours',
  },
  en: {
    loginFailed: 'Unable to sign in',
    verifyFailed: 'Verification failed',
    title: 'Sign in',
    subtitle: 'Welcome back. Sign in to access your space.',
    username: 'Username',
    password: 'Password',
    signIn: 'Sign in',
    forgot: 'Forgot your password? Ask an administrator to reset it.',
    twoFactor: 'Two-step verification',
    recoveryHint: 'Enter one of your recovery codes. Each code only works once.',
    totpHint: 'Enter the 6-digit code shown in your authenticator app.',
    recoveryCode: 'Recovery code',
    totpCode: '6-digit code',
    verify: 'Verify',
    back: 'Back',
    useApp: 'Use the app',
    useRecovery: 'Use a recovery code',
  },
});

export function LoginPage() {
  const { data: me } = useMe();
  const t = useMessages(messages);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/';

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (challenge) codeRef.current?.focus();
  }, [challenge, useRecovery]);

  if (me) return <Navigate to={from} replace />;

  const finish = (user: User) => {
    resetStatsHistory();
    queryClient.clear();
    queryClient.setQueryData(queryKeys.me, { user, recoveryCodesRemaining: null });
    void queryClient.invalidateQueries({ queryKey: queryKeys.me });
    navigate(from, { replace: true });
  };

  const submitPassword = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const result = await api.login(username.trim(), password);
      if ('twoFactorRequired' in result) {
        setChallenge(result.challenge);
        setPassword('');
      } else {
        finish(result.user);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.loginFailed);
    } finally {
      setBusy(false);
    }
  };

  const submitCode = async (value = code) => {
    if (!challenge) return;
    setError(null);
    setBusy(true);
    try {
      const result = await api.login2fa(challenge, value.trim());
      finish(result.user);
    } catch (err) {
      setCode('');
      if (err instanceof ApiError && err.code === 'CHALLENGE_EXPIRED') {
        setChallenge(null);
        setUseRecovery(false);
      }
      setError(err instanceof ApiError ? err.message : t.verifyFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      {!challenge ? (
        <form onSubmit={submitPassword} className="space-y-6" noValidate>
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">{t.title}</h2>
            <p className="mt-1.5 text-sm text-ink-3">{t.subtitle}</p>
          </div>
          {error && <Banner tone="critical">{error}</Banner>}
          <div className="space-y-4">
            <Field label={t.username}>
              {(id) => (
                <Input
                  id={id}
                  icon={<UserIcon className="size-4" />}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  autoFocus
                  required
                />
              )}
            </Field>
            <Field label={t.password}>
              {(id) => (
                <PasswordInput
                  id={id}
                  icon={<KeyRound className="size-4" />}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />
              )}
            </Field>
          </div>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="w-full"
            loading={busy}
            disabled={!username || !password}
            icon={<LogIn className="size-4" />}
          >
            {t.signIn}
          </Button>
          <p className="text-center text-xs text-ink-3">{t.forgot}</p>
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitCode();
          }}
          className="space-y-6"
          noValidate
        >
          <div>
            <div className="mb-5 flex size-12 items-center justify-center rounded-2xl border border-line bg-surface text-brand-ink shadow-card">
              <ShieldCheck className="size-6" />
            </div>
            <h2 className="text-2xl font-semibold tracking-tight">{t.twoFactor}</h2>
            <p className="mt-1.5 text-sm text-ink-3">{useRecovery ? t.recoveryHint : t.totpHint}</p>
          </div>
          {error && <Banner tone="critical">{error}</Banner>}
          {useRecovery ? (
            <Input
              ref={codeRef}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="xxxxx-xxxxx"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              className="h-12 text-center font-mono text-lg tracking-widest"
              aria-label={t.recoveryCode}
            />
          ) : (
            <Input
              ref={codeRef}
              value={code}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
                setCode(digits);
                if (digits.length === 6 && !busy) void submitCode(digits);
              }}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="••••••"
              className="h-14 text-center text-2xl font-semibold tracking-[0.6em] tabular-nums"
              aria-label={t.totpCode}
            />
          )}
          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="w-full"
            loading={busy}
            disabled={code.length < 6}
          >
            {t.verify}
          </Button>
          <div className="flex items-center justify-between text-sm">
            <button
              type="button"
              className="inline-flex items-center gap-1.5 text-ink-3 hover:text-ink"
              onClick={() => {
                setChallenge(null);
                setCode('');
                setError(null);
                setUseRecovery(false);
              }}
            >
              <ArrowLeft className="size-4" /> {t.back}
            </button>
            <button
              type="button"
              className="font-medium text-brand-ink hover:underline"
              onClick={() => {
                setUseRecovery((v) => !v);
                setCode('');
                setError(null);
              }}
            >
              {useRecovery ? t.useApp : t.useRecovery}
            </button>
          </div>
        </form>
      )}
    </AuthLayout>
  );
}
