import { useQueryClient } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Avatar } from '../../components/layout/AppShell.tsx';
import { PasswordStrength } from '../../components/PasswordFields.tsx';
import { Button } from '../../components/ui/button.tsx';
import { Badge, Banner } from '../../components/ui/feedback.tsx';
import { Field, PasswordInput } from '../../components/ui/form.tsx';
import { Panel } from '../../components/ui/panel.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { formatBytes, formatDate } from '../../lib/format.ts';
import { queryKeys, useMe } from '../../lib/queries.ts';

export function AccountPage() {
  const { data: me } = useMe();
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
    if (next !== confirm) return setError('Les deux nouveaux mots de passe ne correspondent pas.');
    setBusy(true);
    try {
      await api.changePassword(current, next);
      setCurrent('');
      setNext('');
      setConfirm('');
      toast.success('Mot de passe modifié', 'Vos autres sessions ont été déconnectées.');
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Modification impossible');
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
                {user.role === 'admin' ? 'Administrateur' : 'Utilisateur'}
              </Badge>
              {user.twoFactorEnabled && <Badge tone="good">2FA active</Badge>}
            </div>
            <p className="mt-1 text-sm text-ink-3">
              Membre depuis le {formatDate(user.createdAt)}
              {user.lastLoginAt && ` · dernière connexion le ${formatDate(user.lastLoginAt)}`}
            </p>
          </div>
          <div className="rounded-xl border border-line bg-surface-2/50 px-4 py-3 text-sm">
            <p className="text-xs text-ink-3">Quota de stockage</p>
            <p className="mt-0.5 font-medium text-ink">{user.quotaBytes ? formatBytes(user.quotaBytes) : 'Illimité'}</p>
          </div>
        </div>
      </Panel>

      <Panel
        title="Mot de passe"
        description="Utilisez une phrase de passe longue et unique. Les autres appareils seront déconnectés."
      >
        <form onSubmit={submit} className="max-w-md space-y-4" noValidate>
          {error && <Banner tone="critical">{error}</Banner>}
          <Field label="Mot de passe actuel">
            {(id) => (
              <PasswordInput
                id={id}
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                autoComplete="current-password"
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
          <Button
            type="submit"
            variant="primary"
            loading={busy}
            disabled={!current || next.length < 10 || next !== confirm}
            icon={<KeyRound className="size-4" />}
          >
            Mettre à jour
          </Button>
        </form>
      </Panel>
    </div>
  );
}
