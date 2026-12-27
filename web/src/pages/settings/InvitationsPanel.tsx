import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MailPlus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AccountLimitFields, NO_LIMITS, inputsToLimits } from '../../components/AccountLimitFields.tsx';
import { Button, IconButton } from '../../components/ui/button.tsx';
import { CopyButton } from '../../components/ui/copy.tsx';
import { Badge, Banner } from '../../components/ui/feedback.tsx';
import { Field, Input, Select } from '../../components/ui/form.tsx';
import { Modal } from '../../components/ui/modal.tsx';
import { Panel } from '../../components/ui/panel.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { formatBytes, formatDate, relativeTime } from '../../lib/format.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';
import { queryKeys } from '../../lib/queries.ts';
import type { Invitation } from '../../lib/types.ts';

const EXPIRY_DAYS = [1, 7, 30] as const;

const messages = defineMessages({
  fr: {
    title: 'Invitations',
    text: 'Envoyez un lien : la personne crée elle-même son compte, avec les limites que vous avez fixées.',
    invite: 'Inviter',
    none: 'Aucune invitation en cours.',
    unnamed: 'Invitation',
    pending: 'En attente',
    used: 'Acceptée',
    expired: 'Expirée',
    expires: (when: string) => `expire ${when}`,
    joined: (name: string, when: string) => `${name} a créé son compte ${when}`,
    quota: (size: string) => `quota de ${size}`,
    noQuota: 'sans quota',
    copyLink: 'Copier le lien',
    revoke: 'Annuler l’invitation',
    forget: 'Retirer de la liste',
    revoked: 'Invitation annulée',
    actionFailed: 'Action impossible',
    // Création
    newTitle: 'Inviter quelqu’un',
    newText: 'Le lien sert une seule fois. Le compte créé est un compte utilisateur, jamais administrateur.',
    note: 'Pour qui ?',
    noteHint: 'Facultatif, pour vous y retrouver.',
    validity: 'Validité du lien',
    days: (n: number) => (n > 1 ? `${n} jours` : '24 heures'),
    create: 'Créer le lien',
    readyTitle: 'Votre lien d’invitation',
    readyText: (date: string) => `Envoyez-le à la personne concernée. Il fonctionne une fois, jusqu’au ${date}.`,
    done: 'Terminé',
  },
  en: {
    title: 'Invitations',
    text: 'Send a link: the person creates their own account, with the limits you set.',
    invite: 'Invite',
    none: 'No pending invitations.',
    unnamed: 'Invitation',
    pending: 'Pending',
    used: 'Accepted',
    expired: 'Expired',
    expires: (when: string) => `expires ${when}`,
    joined: (name: string, when: string) => `${name} created their account ${when}`,
    quota: (size: string) => `${size} quota`,
    noQuota: 'no quota',
    copyLink: 'Copy link',
    revoke: 'Cancel the invitation',
    forget: 'Remove from the list',
    revoked: 'Invitation cancelled',
    actionFailed: 'Action failed',
    newTitle: 'Invite someone',
    newText: 'The link works only once. The account created is a user account, never an administrator.',
    note: 'Who is it for?',
    noteHint: 'Optional, to help you keep track.',
    validity: 'Link validity',
    days: (n: number) => (n > 1 ? `${n} days` : '24 hours'),
    create: 'Create link',
    readyTitle: 'Your invitation link',
    readyText: (date: string) => `Send it to the person. It works once, until ${date}.`,
    done: 'Done',
  },
});

export function InvitationsPanel() {
  const t = useMessages(messages);
  const toast = useToast();
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const { data } = useQuery({ queryKey: queryKeys.invitations, queryFn: api.invitations });
  const invitations = data?.invitations ?? [];

  const refresh = () => void queryClient.invalidateQueries({ queryKey: queryKeys.invitations });

  const revoke = async (invitation: Invitation) => {
    try {
      await api.revokeInvitation(invitation.id);
      if (invitation.url) toast.success(t.revoked);
    } catch (error) {
      toast.error(t.actionFailed, error instanceof ApiError ? error.message : undefined);
    }
    refresh();
  };

  return (
    <>
      <Panel
        title={t.title}
        description={t.text}
        padded={false}
        action={
          <Button size="sm" icon={<MailPlus className="size-4" />} onClick={() => setCreating(true)}>
            {t.invite}
          </Button>
        }
      >
        {invitations.length === 0 ? (
          <p className="border-t border-line px-5 py-4 text-sm text-ink-3 sm:px-6">{t.none}</p>
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {invitations.map((invitation) => (
              <InvitationRow key={invitation.id} invitation={invitation} onRevoke={() => void revoke(invitation)} />
            ))}
          </ul>
        )}
      </Panel>
      <InviteDialog open={creating} onClose={() => setCreating(false)} onCreated={refresh} />
    </>
  );
}

function InvitationRow({ invitation, onRevoke }: { invitation: Invitation; onRevoke: () => void }) {
  const t = useMessages(messages);
  const { url, note, acceptedAt, acceptedBy, expiresAt, quotaBytes } = invitation;
  return (
    <li className="flex items-center gap-3 px-5 py-3.5 sm:px-6">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
          <span className="truncate">{note || t.unnamed}</span>
          {url ? (
            <Badge tone="brand">{t.pending}</Badge>
          ) : acceptedAt ? (
            <Badge tone="good">{t.used}</Badge>
          ) : (
            <Badge>{t.expired}</Badge>
          )}
        </p>
        <p className="mt-0.5 text-xs text-ink-3">
          {acceptedAt && acceptedBy
            ? t.joined(acceptedBy, relativeTime(acceptedAt))
            : [quotaBytes ? t.quota(formatBytes(quotaBytes)) : t.noQuota, url && t.expires(relativeTime(expiresAt))]
                .filter(Boolean)
                .join(' · ')}
        </p>
      </div>
      {url && <CopyButton value={url} label={t.copyLink} />}
      <IconButton label={url ? t.revoke : t.forget} size="sm" tone="danger" onClick={onRevoke}>
        <Trash2 className="size-4" />
      </IconButton>
    </li>
  );
}

function InviteDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
  const [note, setNote] = useState('');
  const [days, setDays] = useState<number>(7);
  const [limits, setLimits] = useState(NO_LIMITS);
  const [created, setCreated] = useState<Invitation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setNote('');
    setDays(7);
    setLimits(NO_LIMITS);
    setCreated(null);
    setError(null);
  }, [open]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const { invitation } = await api.createInvitation({ note, expiresInDays: days, ...inputsToLimits(limits) });
      setCreated(invitation);
      onCreated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.actionFailed);
    } finally {
      setBusy(false);
    }
  };

  if (created?.url) {
    return (
      <Modal
        open={open}
        onClose={onClose}
        icon={<MailPlus />}
        title={t.readyTitle}
        description={t.readyText(formatDate(created.expiresAt))}
        footer={
          <Button variant="primary" onClick={onClose}>
            {t.done}
          </Button>
        }
      >
        <div className="flex items-center gap-3 rounded-xl border border-line bg-surface-2/60 p-1.5 pl-3.5">
          <code className="min-w-0 flex-1 truncate font-mono text-[13px] text-ink">{created.url}</code>
          <CopyButton value={created.url} label={t.copyLink} />
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      locked={busy}
      icon={<MailPlus />}
      title={t.newTitle}
      description={t.newText}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {c.cancel}
          </Button>
          <Button variant="primary" onClick={submit} loading={busy}>
            {t.create}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Banner tone="critical">{error}</Banner>}
        <Field label={t.note} hint={t.noteHint}>
          {(id, describedBy) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              value={note}
              maxLength={80}
              autoComplete="off"
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t.validity}>
            {(id) => (
              <Select id={id} value={days} onChange={(e) => setDays(Number(e.target.value))}>
                {EXPIRY_DAYS.map((n) => (
                  <option key={n} value={n}>
                    {t.days(n)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <AccountLimitFields value={limits} onChange={setLimits} />
        </div>
      </div>
    </Modal>
  );
}
