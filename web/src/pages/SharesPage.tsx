import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, Clock, Download, ExternalLink, Link2, Trash2 } from 'lucide-react';
import { Link } from 'react-router';
import { FileIcon } from '../components/files/FileIcon.tsx';
import { PageHeader } from '../components/layout/AppShell.tsx';
import { IconButton, buttonClasses } from '../components/ui/button.tsx';
import { useConfirm } from '../components/ui/confirm.tsx';
import { CopyButton } from '../components/ui/copy.tsx';
import { Badge, EmptyState, Skeleton } from '../components/ui/feedback.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { ApiError, api } from '../lib/api.ts';
import { formatDate, relativeTime } from '../lib/format.ts';
import { defineMessages, messagesFor, useMessages } from '../lib/i18n.tsx';
import { queryKeys, useMe } from '../lib/queries.ts';
import type { Share } from '../lib/types.ts';

const messages = defineMessages({
  fr: {
    active: 'Actif',
    exhausted: 'Épuisé',
    expired: 'Expiré',
    revokeTitle: 'Révoquer ce lien ?',
    revokeText: (name: string) => `Le lien vers « ${name} » cessera immédiatement de fonctionner.`,
    revoke: 'Révoquer',
    revoked: 'Lien révoqué',
    revokeFailed: 'Révocation impossible',
    title: 'Partages',
    subtitle: 'Liens publics vers vos fichiers, avec expiration et limite de téléchargements.',
    shareFile: 'Partager un fichier',
    empty: 'Aucun lien de partage',
    emptyText:
      'Depuis la page Fichiers, ouvrez le menu d’un fichier ou d’un dossier et choisissez « Partager par lien ».',
    browse: 'Parcourir mes fichiers',
    expires: (when: string) => `Expire ${when}`,
    expiredAt: (when: string) => `Expiré ${when}`,
    noExpiry: 'Sans expiration',
    downloads: (count: number, max: number | null) =>
      `${count}${max !== null ? ` / ${max}` : ''} téléchargement${count > 1 ? 's' : ''}`,
    created: (when: string) => `Créé ${when}`,
    copyLink: 'Copier le lien',
    openLink: 'Ouvrir le lien',
    open: 'Ouvrir',
  },
  en: {
    active: 'Active',
    exhausted: 'Used up',
    expired: 'Expired',
    revokeTitle: 'Revoke this link?',
    revokeText: (name: string) => `The link to “${name}” will stop working immediately.`,
    revoke: 'Revoke',
    revoked: 'Link revoked',
    revokeFailed: 'Could not revoke',
    title: 'Shares',
    subtitle: 'Public links to your files, with expiry and download limits.',
    shareFile: 'Share a file',
    empty: 'No share links',
    emptyText: 'From the Files page, open the menu of a file or folder and choose “Share via link”.',
    browse: 'Browse my files',
    expires: (when: string) => `Expires ${when}`,
    expiredAt: (when: string) => `Expired ${when}`,
    noExpiry: 'No expiry',
    downloads: (count: number, max: number | null) =>
      `${count}${max !== null ? ` / ${max}` : ''} download${count === 1 ? '' : 's'}`,
    created: (when: string) => `Created ${when}`,
    copyLink: 'Copy link',
    openLink: 'Open link',
    open: 'Open',
  },
});

function shareState(share: Share): { label: string; tone: 'good' | 'neutral' | 'warning' } {
  const t = messagesFor(messages);
  if (share.active) return { label: t.active, tone: 'good' };
  if (share.maxDownloads !== null && share.downloadCount >= share.maxDownloads)
    return { label: t.exhausted, tone: 'warning' };
  return { label: t.expired, tone: 'neutral' };
}

export function SharesPage() {
  const { data: me } = useMe();
  const t = useMessages(messages);
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, isLoading } = useQuery({ queryKey: queryKeys.shares, queryFn: api.shares, refetchInterval: 30_000 });
  const shares = data?.shares ?? [];
  const isAdmin = me?.user.role === 'admin';

  const revoke = async (share: Share) => {
    const { confirmed } = await confirm({
      title: t.revokeTitle,
      message: t.revokeText(share.name),
      confirmLabel: t.revoke,
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.revokeShare(share.id);
      toast.success(t.revoked);
      void queryClient.invalidateQueries({ queryKey: queryKeys.shares });
    } catch (error) {
      toast.error(t.revokeFailed, error instanceof ApiError ? error.message : undefined);
    }
  };

  return (
    <>
      <PageHeader
        title={t.title}
        description={t.subtitle}
        actions={
          <Link to="/files" className={buttonClasses('secondary')}>
            <Link2 className="size-4" /> {t.shareFile}
          </Link>
        }
      />
      <div className="card overflow-hidden">
        {isLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-16" />
            ))}
          </div>
        ) : shares.length === 0 ? (
          <EmptyState
            icon={<Link2 />}
            title={t.empty}
            description={t.emptyText}
            action={
              <Link to="/files" className={buttonClasses('primary')}>
                {t.browse}
              </Link>
            }
          />
        ) : (
          <ul className="divide-y divide-line">
            {shares.map((share) => {
              const state = shareState(share);
              return (
                <li key={share.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <FileIcon kind={share.isDir ? 'folder' : 'other'} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-medium text-ink" title={share.path}>
                          {share.name}
                        </p>
                        <Badge
                          tone={state.tone}
                          icon={state.tone === 'good' ? <CircleCheck className="size-3" /> : undefined}
                        >
                          {state.label}
                        </Badge>
                        {isAdmin && share.owner && <Badge>@{share.owner}</Badge>}
                      </div>
                      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-3">
                        <span
                          className="inline-flex items-center gap-1"
                          title={share.expiresAt ? formatDate(share.expiresAt) : undefined}
                        >
                          <Clock className="size-3.5" />
                          {share.expiresAt
                            ? share.expiresAt > Date.now()
                              ? t.expires(relativeTime(share.expiresAt))
                              : t.expiredAt(relativeTime(share.expiresAt))
                            : t.noExpiry}
                        </span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Download className="size-3.5" />
                          {t.downloads(share.downloadCount, share.maxDownloads)}
                        </span>
                        <span>{t.created(relativeTime(share.createdAt))}</span>
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 sm:shrink-0">
                    {share.active && (
                      <>
                        <CopyButton value={share.url} label={t.copyLink} />
                        <a
                          href={share.url}
                          target="_blank"
                          rel="noreferrer"
                          className={buttonClasses('ghost', 'sm')}
                          aria-label={t.openLink}
                          title={t.open}
                        >
                          <ExternalLink className="size-4" />
                        </a>
                      </>
                    )}
                    <IconButton label={t.revoke} size="sm" tone="danger" onClick={() => revoke(share)}>
                      <Trash2 className="size-4" />
                    </IconButton>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
