import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Fingerprint, KeyRound, LogIn, ShieldCheck, User as UserIcon } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { AuthLayout } from '../components/AuthLayout.tsx';
import { Button } from '../components/ui/button.tsx';
import { Banner } from '../components/ui/feedback.tsx';
import { Field, Input, PasswordInput } from '../components/ui/form.tsx';
import { ApiError, api } from '../lib/api.ts';
import { defineMessages, useMessages } from '../lib/i18n.tsx';
import { queryKeys, resetStatsHistory, useMe, useMeta } from '../lib/queries.ts';
import type { User } from '../lib/types.ts';
import {
  autofillSupported,
  getPasskey,
  isPasskeyAbort,
  passkeyErrorMessage,
  passkeysSupported,
} from '../lib/webauthn.ts';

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
    or: 'ou',
    passkey: 'Se connecter avec une passkey',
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
    or: 'or',
    passkey: 'Sign in with a passkey',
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
  const { data: meta } = useMeta();
  const passkeysOn = Boolean(meta?.passkeys) && passkeysSupported();
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const autofillRef = useRef<AbortController | null>(null);
  const [autofillRun, setAutofillRun] = useState(0);
  const autofillFailures = useRef(0);
  const signedIn = Boolean(me);

  useEffect(() => {
    if (challenge) codeRef.current?.focus();
  }, [challenge, useRecovery]);

  // Saisie automatique : le navigateur propose les passkeys dès le champ identifiant. La
  // demande reste en attente ; elle est annulée en quittant la page ou à l'étape 2FA.
  useEffect(() => {
    if (!passkeysOn || challenge || signedIn) return;
    const controller = new AbortController();
    autofillRef.current = controller;
    void (async () => {
      const options = (await autofillSupported()) ? await api.passkeyLoginOptions().catch(() => null) : null;
      if (!options || controller.signal.aborted) return;
      try {
        const credential = await getPasskey(options, { autofill: true, signal: controller.signal });
        const result = await api.loginWithPasskey(options.challenge, credential);
        finish(result.user);
      } catch (err) {
        if (controller.signal.aborted || isPasskeyAbort(err)) return;
        setError(passkeyErrorMessage(err));
        // Nouvelle demande (nouveau défi) pour essayer une autre passkey ; bornée, au cas où
        // un gestionnaire répondrait seul et enchaînerait les refus.
        if (++autofillFailures.current < 3) setAutofillRun((n) => n + 1);
      }
    })();
    return () => controller.abort();
  }, [passkeysOn, challenge, signedIn, autofillRun]);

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

  const submitPasskey = async () => {
    // Une seule demande WebAuthn à la fois : la saisie automatique s'efface.
    autofillRef.current?.abort();
    setError(null);
    setPasskeyBusy(true);
    try {
      const options = await api.passkeyLoginOptions();
      const credential = await getPasskey(options);
      const result = await api.loginWithPasskey(options.challenge, credential);
      finish(result.user);
      return;
    } catch (err) {
      if (!isPasskeyAbort(err)) setError(passkeyErrorMessage(err));
    } finally {
      setPasskeyBusy(false);
    }
    setAutofillRun((n) => n + 1);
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
                  autoComplete={passkeysOn ? 'username webauthn' : 'username'}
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
          {passkeysOn && (
            <>
              <div className="flex items-center gap-3 text-xs text-ink-3">
                <span className="h-px flex-1 bg-line" />
                {t.or}
                <span className="h-px flex-1 bg-line" />
              </div>
              <Button
                type="button"
                size="lg"
                className="w-full"
                loading={passkeyBusy}
                disabled={busy}
                icon={<Fingerprint className="size-4" />}
                onClick={() => void submitPasskey()}
              >
                {t.passkey}
              </Button>
            </>
          )}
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
