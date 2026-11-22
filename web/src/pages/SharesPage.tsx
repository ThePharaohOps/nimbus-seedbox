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
import { queryKeys, useMe } from '../lib/queries.ts';
import type { Share } from '../lib/types.ts';

function shareState(share: Share): { label: string; tone: 'good' | 'neutral' | 'warning' } {
  if (share.active) return { label: 'Actif', tone: 'good' };
  if (share.maxDownloads !== null && share.downloadCount >= share.maxDownloads)
    return { label: 'Épuisé', tone: 'warning' };
  return { label: 'Expiré', tone: 'neutral' };
}

export function SharesPage() {
  const { data: me } = useMe();
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, isLoading } = useQuery({ queryKey: queryKeys.shares, queryFn: api.shares, refetchInterval: 30_000 });
  const shares = data?.shares ?? [];
  const isAdmin = me?.user.role === 'admin';

  const revoke = async (share: Share) => {
    const { confirmed } = await confirm({
      title: 'Révoquer ce lien ?',
      message: `Le lien vers « ${share.name} » cessera immédiatement de fonctionner.`,
      confirmLabel: 'Révoquer',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.revokeShare(share.id);
      toast.success('Lien révoqué');
      void queryClient.invalidateQueries({ queryKey: queryKeys.shares });
    } catch (error) {
      toast.error('Révocation impossible', error instanceof ApiError ? error.message : undefined);
    }
  };

  return (
    <>
      <PageHeader
        title="Partages"
        description="Liens publics vers vos fichiers, avec expiration et limite de téléchargements."
        actions={
          <Link to="/files" className={buttonClasses('secondary')}>
            <Link2 className="size-4" /> Partager un fichier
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
            title="Aucun lien de partage"
            description="Depuis la page Fichiers, ouvrez le menu d’un fichier ou d’un dossier et choisissez « Partager par lien »."
            action={
              <Link to="/files" className={buttonClasses('primary')}>
                Parcourir mes fichiers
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
                              ? `Expire ${relativeTime(share.expiresAt)}`
                              : `Expiré ${relativeTime(share.expiresAt)}`
                            : 'Sans expiration'}
                        </span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Download className="size-3.5" />
                          {share.downloadCount}
                          {share.maxDownloads !== null && ` / ${share.maxDownloads}`} téléchargement
                          {share.downloadCount > 1 ? 's' : ''}
                        </span>
                        <span>Créé {relativeTime(share.createdAt)}</span>
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 sm:shrink-0">
                    {share.active && (
                      <>
                        <CopyButton value={share.url} label="Copier le lien" />
                        <a
                          href={share.url}
                          target="_blank"
                          rel="noreferrer"
                          className={buttonClasses('ghost', 'sm')}
                          aria-label="Ouvrir le lien"
                          title="Ouvrir"
                        >
                          <ExternalLink className="size-4" />
                        </a>
                      </>
                    )}
                    <IconButton label="Révoquer" size="sm" tone="danger" onClick={() => revoke(share)}>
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
