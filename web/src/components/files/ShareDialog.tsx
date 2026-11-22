import { useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Link2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError, api } from '../../lib/api.ts';
import { formatDate } from '../../lib/format.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';
import { queryKeys } from '../../lib/queries.ts';
import type { Share } from '../../lib/types.ts';
import { Button, buttonClasses } from '../ui/button.tsx';
import { CopyButton } from '../ui/copy.tsx';
import { Banner } from '../ui/feedback.tsx';
import { Field, Select } from '../ui/form.tsx';
import { Modal } from '../ui/modal.tsx';

const EXPIRIES = ['3600', '86400', '604800', '2592000', 'never'];
const LIMITS = ['none', '1', '3', '10', '50'];

const messages = defineMessages({
  fr: {
    expiries: {
      '3600': '1 heure',
      '86400': '24 heures',
      '604800': '7 jours',
      '2592000': '30 jours',
      never: 'Jamais',
    } as Record<string, string>,
    limit: (value: string) =>
      value === 'none' ? 'Illimité' : `${value} téléchargement${Number(value) > 1 ? 's' : ''}`,
    createFailed: 'Création impossible',
    ready: 'Lien prêt à partager',
    share: 'Partager par lien',
    quote: (name: string) => `« ${name} »`,
    zip: ' sera téléchargé sous forme d’archive ZIP.',
    done: 'Terminé',
    create: 'Créer le lien',
    shareLink: 'Lien de partage',
    open: 'Ouvrir le lien',
    expiresOn: (date: string) => `Expire le ${date}`,
    neverExpires: 'N’expire jamais',
    maxDownloads: (n: number) => ` · ${n} téléchargement${n > 1 ? 's' : ''} maximum`,
    revokeHint: '. Vous pouvez le révoquer à tout moment depuis la page Partages.',
    expiration: 'Expiration',
    limitLabel: 'Limite',
    publicHint:
      'Toute personne disposant du lien pourra télécharger ce contenu, sans compte. Le lien est impossible à deviner.',
  },
  en: {
    expiries: { '3600': '1 hour', '86400': '24 hours', '604800': '7 days', '2592000': '30 days', never: 'Never' },
    limit: (value: string) => (value === 'none' ? 'Unlimited' : `${value} download${value === '1' ? '' : 's'}`),
    createFailed: 'Could not create the link',
    ready: 'Link ready to share',
    share: 'Share via link',
    quote: (name: string) => `“${name}”`,
    zip: ' will be downloaded as a ZIP archive.',
    done: 'Done',
    create: 'Create link',
    shareLink: 'Share link',
    open: 'Open link',
    expiresOn: (date: string) => `Expires on ${date}`,
    neverExpires: 'Never expires',
    maxDownloads: (n: number) => ` · ${n} download${n === 1 ? '' : 's'} maximum`,
    revokeHint: '. You can revoke it at any time from the Shares page.',
    expiration: 'Expiry',
    limitLabel: 'Limit',
    publicHint: 'Anyone with the link can download this content, without an account. The link cannot be guessed.',
  },
});

export function ShareDialog({
  target,
  onClose,
}: {
  target: { path: string; name: string; isDir: boolean } | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const m = useMessages(messages);
  const c = useMessages(commonMessages);
  const [expiry, setExpiry] = useState('604800');
  const [limit, setLimit] = useState('none');
  const [share, setShare] = useState<Share | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (target) {
      setShare(null);
      setError(null);
      setExpiry('604800');
      setLimit('none');
    }
  }, [target]);

  const create = async () => {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.createShare({
        path: target.path,
        expiresIn: expiry === 'never' ? null : Number(expiry),
        maxDownloads: limit === 'none' ? null : Number(limit),
      });
      setShare(result.share);
      void queryClient.invalidateQueries({ queryKey: queryKeys.shares });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : m.createFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={target !== null}
      onClose={onClose}
      icon={<Link2 />}
      title={share ? m.ready : m.share}
      description={target ? `${m.quote(target.name)}${target.isDir ? m.zip : ''}` : undefined}
      footer={
        share ? (
          <Button variant="primary" onClick={onClose}>
            {m.done}
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              {c.cancel}
            </Button>
            <Button variant="primary" onClick={create} loading={busy} icon={<Link2 className="size-4" />}>
              {m.create}
            </Button>
          </>
        )
      }
    >
      {share ? (
        <div className="space-y-4">
          <div className="flex items-center gap-2 rounded-xl border border-line bg-surface-2/60 p-1.5 pl-3.5">
            <input
              readOnly
              value={share.url}
              onFocus={(e) => e.target.select()}
              className="min-w-0 flex-1 bg-transparent font-mono text-[13px] text-ink outline-none"
              aria-label={m.shareLink}
            />
            <CopyButton value={share.url} />
            <a
              href={share.url}
              target="_blank"
              rel="noreferrer"
              className={buttonClasses('ghost', 'sm')}
              aria-label={m.open}
            >
              <ExternalLink className="size-4" />
            </a>
          </div>
          <p className="text-[13px] text-ink-3">
            {share.expiresAt ? m.expiresOn(formatDate(share.expiresAt)) : m.neverExpires}
            {share.maxDownloads ? m.maxDownloads(share.maxDownloads) : ''}
            {m.revokeHint}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={m.expiration}>
              {(id) => (
                <Select id={id} value={expiry} onChange={(e) => setExpiry(e.target.value)}>
                  {EXPIRIES.map((value) => (
                    <option key={value} value={value}>
                      {m.expiries[value]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={m.limitLabel}>
              {(id) => (
                <Select id={id} value={limit} onChange={(e) => setLimit(e.target.value)}>
                  {LIMITS.map((value) => (
                    <option key={value} value={value}>
                      {m.limit(value)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <Banner tone="info">{m.publicHint}</Banner>
          {error && <Banner tone="critical">{error}</Banner>}
        </div>
      )}
    </Modal>
  );
}
