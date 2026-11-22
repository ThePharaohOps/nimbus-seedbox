import { useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Link2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError, api } from '../../lib/api.ts';
import { formatDate } from '../../lib/format.ts';
import { queryKeys } from '../../lib/queries.ts';
import type { Share } from '../../lib/types.ts';
import { Button, buttonClasses } from '../ui/button.tsx';
import { CopyButton } from '../ui/copy.tsx';
import { Banner } from '../ui/feedback.tsx';
import { Field, Select } from '../ui/form.tsx';
import { Modal } from '../ui/modal.tsx';

const EXPIRIES = [
  { value: '3600', label: '1 heure' },
  { value: '86400', label: '24 heures' },
  { value: '604800', label: '7 jours' },
  { value: '2592000', label: '30 jours' },
  { value: 'never', label: 'Jamais' },
];

const LIMITS = [
  { value: 'none', label: 'Illimité' },
  { value: '1', label: '1 téléchargement' },
  { value: '3', label: '3 téléchargements' },
  { value: '10', label: '10 téléchargements' },
  { value: '50', label: '50 téléchargements' },
];

export function ShareDialog({
  target,
  onClose,
}: {
  target: { path: string; name: string; isDir: boolean } | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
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
      setError(err instanceof ApiError ? err.message : 'Création impossible');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={target !== null}
      onClose={onClose}
      icon={<Link2 />}
      title={share ? 'Lien prêt à partager' : 'Partager par lien'}
      description={
        target ? `« ${target.name} »${target.isDir ? ' sera téléchargé sous forme d’archive ZIP.' : ''}` : undefined
      }
      footer={
        share ? (
          <Button variant="primary" onClick={onClose}>
            Terminé
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              Annuler
            </Button>
            <Button variant="primary" onClick={create} loading={busy} icon={<Link2 className="size-4" />}>
              Créer le lien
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
              aria-label="Lien de partage"
            />
            <CopyButton value={share.url} />
            <a
              href={share.url}
              target="_blank"
              rel="noreferrer"
              className={buttonClasses('ghost', 'sm')}
              aria-label="Ouvrir le lien"
            >
              <ExternalLink className="size-4" />
            </a>
          </div>
          <p className="text-[13px] text-ink-3">
            {share.expiresAt ? `Expire le ${formatDate(share.expiresAt)}` : 'N’expire jamais'}
            {share.maxDownloads
              ? ` · ${share.maxDownloads} téléchargement${share.maxDownloads > 1 ? 's' : ''} maximum`
              : ''}
            . Vous pouvez le révoquer à tout moment depuis la page Partages.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Expiration">
              {(id) => (
                <Select id={id} value={expiry} onChange={(e) => setExpiry(e.target.value)}>
                  {EXPIRIES.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Limite">
              {(id) => (
                <Select id={id} value={limit} onChange={(e) => setLimit(e.target.value)}>
                  {LIMITS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <Banner tone="info">
            Toute personne disposant du lien pourra télécharger ce contenu, sans compte. Le lien est impossible à
            deviner.
          </Banner>
          {error && <Banner tone="critical">{error}</Banner>}
        </div>
      )}
    </Modal>
  );
}
