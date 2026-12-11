import { KeyRound } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { ApiError } from '../lib/api.ts';
import { defineMessages, useMessages } from '../lib/i18n.tsx';
import { commonMessages } from '../lib/messages.ts';
import { Button } from './ui/button.tsx';
import { Banner } from './ui/feedback.tsx';
import { Field, PasswordInput } from './ui/form.tsx';
import { Modal } from './ui/modal.tsx';

const messages = defineMessages({
  fr: { password: 'Mot de passe', actionFailed: 'Action impossible' },
  en: { password: 'Password', actionFailed: 'Action failed' },
});

/** Confirmation d'une action sensible par le mot de passe du compte. */
export function PasswordPrompt({
  open,
  title,
  description,
  confirmLabel,
  danger,
  children,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  /** Précisions affichées au-dessus du champ (avertissement…). */
  children?: ReactNode;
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
        {children}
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
