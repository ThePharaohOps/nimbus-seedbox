import { useQueryClient } from '@tanstack/react-query';
import { KeyRound, LogOut } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { AuthLayout } from '../components/AuthLayout.tsx';
import { PasswordStrength } from '../components/PasswordFields.tsx';
import { Button } from '../components/ui/button.tsx';
import { Banner } from '../components/ui/feedback.tsx';
import { Field, PasswordInput } from '../components/ui/form.tsx';
import { ApiError, api } from '../lib/api.ts';
import { queryKeys } from '../lib/queries.ts';
import type { User } from '../lib/types.ts';

export function ForcePasswordChange({ user }: { user: User }) {
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (next !== confirm) return setError('Les deux nouveaux mots de passe ne correspondent pas.');
    setBusy(true);
    try {
      await api.changePassword(current, next);
      await queryClient.invalidateQueries({ queryKey: queryKeys.me });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Modification impossible');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      <form onSubmit={submit} className="space-y-6" noValidate>
        <div>
          <div className="mb-5 flex size-12 items-center justify-center rounded-2xl border border-line bg-surface text-brand-ink shadow-card">
            <KeyRound className="size-6" />
          </div>
          <h2 className="text-2xl font-semibold tracking-tight">Bienvenue, {user.username}</h2>
          <p className="mt-1.5 text-sm text-ink-3">
            Pour sécuriser votre compte, remplacez le mot de passe temporaire par un mot de passe personnel.
          </p>
        </div>
        {error && <Banner tone="critical">{error}</Banner>}
        <div className="space-y-4">
          <Field label="Mot de passe temporaire">
            {(id) => (
              <PasswordInput
                id={id}
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                autoComplete="current-password"
                autoFocus
              />
            )}
          </Field>
          <Field label="Nouveau mot de passe">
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
          <Field
            label="Confirmation"
            error={confirm && next !== confirm ? 'Les mots de passe ne correspondent pas' : null}
          >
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
        </div>
        <Button
          type="submit"
          variant="primary"
          size="lg"
          className="w-full"
          loading={busy}
          disabled={!current || next.length < 10 || next !== confirm}
        >
          Enregistrer et continuer
        </Button>
        <button
          type="button"
          className="mx-auto flex items-center gap-1.5 text-sm text-ink-3 hover:text-ink"
          onClick={async () => {
            await api.logout().catch(() => undefined);
            queryClient.setQueryData(queryKeys.me, null);
          }}
        >
          <LogOut className="size-4" /> Se déconnecter
        </button>
      </form>
    </AuthLayout>
  );
}
