import { useInfiniteQuery } from '@tanstack/react-query';
import {
  ArrowDownUp,
  FileX,
  KeyRound,
  Link2,
  LogIn,
  LogOut,
  RadioTower,
  ScrollText,
  Settings,
  ShieldAlert,
  ShieldCheck,
  UserCog,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/button.tsx';
import { EmptyState, Skeleton } from '../../components/ui/feedback.tsx';
import { Select } from '../../components/ui/form.tsx';
import { Panel } from '../../components/ui/panel.tsx';
import { api } from '../../lib/api.ts';
import { cn } from '../../lib/cn.ts';
import { formatDate, relativeTime } from '../../lib/format.ts';
import { queryKeys } from '../../lib/queries.ts';
import type { AuditEntry } from '../../lib/types.ts';

const ACTIONS: Record<string, { label: string; icon: LucideIcon; alert?: boolean }> = {
  'auth.login': { label: 'Connexion', icon: LogIn },
  'auth.login_failed': { label: 'Échec de connexion', icon: ShieldAlert, alert: true },
  'auth.logout': { label: 'Déconnexion', icon: LogOut },
  'auth.password_changed': { label: 'Mot de passe modifié', icon: KeyRound },
  'auth.2fa_enabled': { label: '2FA activée', icon: ShieldCheck },
  'auth.2fa_disabled': { label: '2FA désactivée', icon: ShieldAlert, alert: true },
  'auth.recovery_codes_regenerated': { label: 'Codes de secours régénérés', icon: ShieldCheck },
  'auth.recovery_code_used': { label: 'Code de secours utilisé', icon: ShieldAlert, alert: true },
  'auth.session_revoked': { label: 'Session révoquée', icon: LogOut },
  'user.created': { label: 'Utilisateur créé', icon: UserCog },
  'user.updated': { label: 'Utilisateur modifié', icon: UserCog },
  'user.deleted': { label: 'Utilisateur supprimé', icon: UserCog, alert: true },
  'torrent.added': { label: 'Torrent ajouté', icon: ArrowDownUp },
  'torrent.deleted': { label: 'Torrent supprimé', icon: ArrowDownUp },
  'torrent.trackers_updated': { label: 'Trackers modifiés', icon: RadioTower },
  'torrent.trackers_replaced': { label: 'Trackers remplacés en lot', icon: RadioTower },
  'file.deleted': { label: 'Fichier supprimé', icon: FileX },
  'share.created': { label: 'Lien de partage créé', icon: Link2 },
  'share.revoked': { label: 'Lien de partage révoqué', icon: Link2 },
  'share.downloaded': { label: 'Téléchargement via un lien', icon: Link2 },
  'settings.updated': { label: 'Réglages modifiés', icon: Settings },
};

const FILTERS = [
  { value: '', label: 'Tous les évènements' },
  { value: 'auth.', label: 'Authentification' },
  { value: 'auth.login_failed', label: 'Échecs de connexion' },
  { value: 'user.', label: 'Utilisateurs' },
  { value: 'torrent.', label: 'Torrents' },
  { value: 'file.', label: 'Fichiers' },
  { value: 'share.', label: 'Partages' },
  { value: 'settings.', label: 'Réglages' },
];

function describe(entry: AuditEntry): string | null {
  const d = entry.details ?? {};
  if (entry.action === 'auth.login')
    return d.method === 'totp'
      ? 'avec double authentification'
      : d.method === 'recovery_code'
        ? 'avec un code de secours'
        : 'par mot de passe';
  if (entry.action === 'auth.login_failed')
    return d.reason === '2fa'
      ? 'code 2FA incorrect'
      : d.reason === 'disabled'
        ? 'compte désactivé'
        : 'mot de passe incorrect';
  if (entry.action === 'torrent.added') return `${d.count ?? 1} torrent(s)`;
  if (entry.action === 'torrent.deleted')
    return `${d.count ?? 1} torrent(s)${d.deleteFiles ? ', fichiers supprimés' : ''}`;
  if (entry.action === 'torrent.trackers_updated') {
    const parts = [
      d.added ? `${d.added} ajouté(s)` : null,
      d.edited ? `${d.edited} modifié(s)` : null,
      d.removed ? `${d.removed} retiré(s)` : null,
    ].filter(Boolean);
    return parts.join(', ') || null;
  }
  if (entry.action === 'torrent.trackers_replaced') {
    return `${d.trackers ?? 0} URL dans ${d.torrents ?? 0} torrent(s)${d.failed ? `, ${d.failed} échec(s)` : ''}`;
  }
  if (entry.action === 'user.updated' && Array.isArray(d.changes)) return (d.changes as string[]).join(', ');
  if (entry.action === 'settings.updated' && Array.isArray(d.keys)) return (d.keys as string[]).join(', ');
  return null;
}

export function AuditPage() {
  const [action, setAction] = useState('');
  const { data, isLoading, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: queryKeys.audit(action),
    queryFn: ({ pageParam }) => api.audit({ before: pageParam, action: action || undefined }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
    refetchInterval: 30_000,
  });
  const entries = data?.pages.flatMap((p) => p.entries) ?? [];

  return (
    <Panel
      title="Journal d’audit"
      description="Toutes les actions sensibles, conservées selon la durée configurée sur le serveur."
      padded={false}
      action={
        <div className="w-52">
          <Select value={action} onChange={(e) => setAction(e.target.value)} aria-label="Filtrer les évènements">
            {FILTERS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </Select>
        </div>
      }
    >
      {isLoading ? (
        <div className="space-y-2 px-5 pb-5 sm:px-6">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <EmptyState
          icon={<ScrollText />}
          title="Aucun évènement"
          description="Rien n’a encore été enregistré pour ce filtre."
        />
      ) : (
        <>
          <ul className="divide-y divide-line border-t border-line">
            {entries.map((entry) => {
              const meta = ACTIONS[entry.action] ?? { label: entry.action, icon: ScrollText };
              const Icon = meta.icon;
              const detail = describe(entry);
              return (
                <li key={entry.id} className="flex items-start gap-3.5 px-5 py-3 sm:px-6">
                  <span
                    className={cn(
                      'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset',
                      meta.alert
                        ? 'bg-critical/10 text-critical ring-critical/20'
                        : 'bg-surface-2 text-ink-3 ring-line',
                    )}
                  >
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-ink">
                      <span className="font-medium">{meta.label}</span>
                      {detail && <span className="text-ink-3"> · {detail}</span>}
                    </p>
                    <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-ink-3">
                      <span>{entry.username ?? 'système'}</span>
                      {entry.target && (
                        <span className="max-w-full truncate" title={entry.target}>
                          → {entry.target}
                        </span>
                      )}
                      {entry.ip && <span className="font-mono">{entry.ip}</span>}
                    </p>
                  </div>
                  <time
                    className="shrink-0 text-xs text-ink-3"
                    dateTime={new Date(entry.ts).toISOString()}
                    title={formatDate(entry.ts)}
                  >
                    {relativeTime(entry.ts)}
                  </time>
                </li>
              );
            })}
          </ul>
          {hasNextPage && (
            <div className="flex justify-center border-t border-line p-4">
              <Button size="sm" onClick={() => fetchNextPage()} loading={isFetchingNextPage}>
                Charger plus
              </Button>
            </div>
          )}
        </>
      )}
    </Panel>
  );
}
