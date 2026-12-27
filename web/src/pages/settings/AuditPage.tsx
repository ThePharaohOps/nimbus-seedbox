import { useInfiniteQuery } from '@tanstack/react-query';
import {
  ArrowDownUp,
  ArrowUpCircle,
  DatabaseBackup,
  FileArchive,
  FilePen,
  FileX,
  Fingerprint,
  KeyRound,
  Link2,
  LogIn,
  LogOut,
  MailPlus,
  RadioTower,
  Rss,
  ScrollText,
  Settings,
  BellRing,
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
import { defineMessages, messagesFor, useMessages } from '../../lib/i18n.tsx';
import { queryKeys } from '../../lib/queries.ts';
import type { AuditEntry } from '../../lib/types.ts';

const ACTIONS: Record<string, { icon: LucideIcon; alert?: boolean }> = {
  'auth.login': { icon: LogIn },
  'auth.login_failed': { icon: ShieldAlert, alert: true },
  'auth.logout': { icon: LogOut },
  'auth.password_changed': { icon: KeyRound },
  'auth.2fa_enabled': { icon: ShieldCheck },
  'auth.2fa_disabled': { icon: ShieldAlert, alert: true },
  'auth.recovery_codes_regenerated': { icon: ShieldCheck },
  'auth.recovery_code_used': { icon: ShieldAlert, alert: true },
  'auth.session_revoked': { icon: LogOut },
  'auth.passkey_added': { icon: Fingerprint },
  'auth.passkey_removed': { icon: Fingerprint },
  'auth.token_created': { icon: KeyRound },
  'auth.token_revoked': { icon: KeyRound },
  'user.created': { icon: UserCog },
  'user.updated': { icon: UserCog },
  'user.deleted': { icon: UserCog, alert: true },
  'invitation.created': { icon: MailPlus },
  'invitation.revoked': { icon: MailPlus },
  'invitation.accepted': { icon: UserCog },
  'torrent.added': { icon: ArrowDownUp },
  'torrent.deleted': { icon: ArrowDownUp },
  'torrent.trackers_updated': { icon: RadioTower },
  'torrent.trackers_replaced': { icon: RadioTower },
  'file.deleted': { icon: FileX },
  'file.renamed': { icon: FilePen },
  'file.moved': { icon: FilePen },
  'file.extracted': { icon: FileArchive },
  'share.created': { icon: Link2 },
  'share.revoked': { icon: Link2 },
  'share.downloaded': { icon: Link2 },
  'settings.updated': { icon: Settings },
  'settings.notifications_updated': { icon: BellRing },
  'rss.feed_added': { icon: Rss },
  'rss.feed_removed': { icon: Rss },
  'rss.rule_saved': { icon: Rss },
  'rss.rule_removed': { icon: Rss },
  'settings.updates_updated': { icon: Settings },
  'settings.seeding_updated': { icon: Settings },
  'settings.backups_updated': { icon: Settings },
  'settings.cloud_updated': { icon: Settings },
  'settings.extraction_updated': { icon: Settings },
  'settings.library_updated': { icon: Settings },
  'backup.created': { icon: DatabaseBackup },
  'backup.deleted': { icon: DatabaseBackup },
  'backup.downloaded': { icon: DatabaseBackup, alert: true },
  'backup.restored': { icon: DatabaseBackup, alert: true },
  'update.requested': { icon: ArrowUpCircle },
  'update.installed': { icon: ArrowUpCircle },
  'update.failed': { icon: ArrowUpCircle, alert: true },
};

const FILTERS = [
  '',
  'auth.',
  'auth.login_failed',
  'user.',
  'invitation.',
  'torrent.',
  'file.',
  'share.',
  'rss.',
  'settings.',
  'update.',
  'backup.',
];

const messages = defineMessages({
  fr: {
    actions: {
      'auth.login': 'Connexion',
      'auth.login_failed': 'Échec de connexion',
      'auth.logout': 'Déconnexion',
      'auth.password_changed': 'Mot de passe modifié',
      'auth.2fa_enabled': '2FA activée',
      'auth.2fa_disabled': '2FA désactivée',
      'auth.recovery_codes_regenerated': 'Codes de secours régénérés',
      'auth.recovery_code_used': 'Code de secours utilisé',
      'auth.session_revoked': 'Session révoquée',
      'auth.passkey_added': 'Passkey ajoutée',
      'auth.passkey_removed': 'Passkey supprimée',
      'auth.token_created': 'Jeton d’accès créé',
      'auth.token_revoked': 'Jeton d’accès révoqué',
      'user.created': 'Utilisateur créé',
      'user.updated': 'Utilisateur modifié',
      'user.deleted': 'Utilisateur supprimé',
      'invitation.created': 'Invitation créée',
      'invitation.revoked': 'Invitation annulée',
      'invitation.accepted': 'Compte créé par invitation',
      'torrent.added': 'Torrent ajouté',
      'torrent.deleted': 'Torrent supprimé',
      'torrent.trackers_updated': 'Trackers modifiés',
      'torrent.trackers_replaced': 'Trackers remplacés en lot',
      'file.deleted': 'Fichier supprimé',
      'file.renamed': 'Fichier renommé',
      'file.moved': 'Fichier déplacé',
      'file.extracted': 'Archive extraite',
      'share.created': 'Lien de partage créé',
      'share.revoked': 'Lien de partage révoqué',
      'share.downloaded': 'Téléchargement via un lien',
      'settings.updated': 'Réglages modifiés',
      'settings.notifications_updated': 'Notifications modifiées',
      'rss.feed_added': 'Flux RSS ajouté',
      'rss.feed_removed': 'Flux RSS supprimé',
      'rss.rule_saved': 'Règle RSS enregistrée',
      'rss.rule_removed': 'Règle RSS supprimée',
      'settings.updates_updated': 'Réglages de mise à jour modifiés',
      'settings.seeding_updated': 'Règle de partage modifiée',
      'settings.backups_updated': 'Réglages des sauvegardes modifiés',
      'settings.cloud_updated': 'Réglages de l’envoi vers le cloud modifiés',
      'settings.extraction_updated': 'Extraction automatique modifiée',
      'settings.library_updated': 'Serveur multimédia modifié',
      'backup.created': 'Sauvegarde créée',
      'backup.deleted': 'Sauvegarde supprimée',
      'backup.downloaded': 'Sauvegarde téléchargée',
      'backup.restored': 'Base restaurée',
      'update.requested': 'Mise à jour demandée',
      'update.installed': 'Mise à jour installée',
      'update.failed': 'Mise à jour échouée',
    } as Record<string, string>,
    filters: {
      '': 'Tous les évènements',
      'auth.': 'Authentification',
      'auth.login_failed': 'Échecs de connexion',
      'user.': 'Utilisateurs',
      'torrent.': 'Torrents',
      'invitation.': 'Invitations',
      'file.': 'Fichiers',
      'share.': 'Partages',
      'rss.': 'RSS',
      'settings.': 'Réglages',
      'update.': 'Mises à jour',
      'backup.': 'Sauvegardes',
    } as Record<string, string>,
    withTotp: 'avec double authentification',
    withRecovery: 'avec un code de secours',
    withPassword: 'par mot de passe',
    withPasskey: 'avec une passkey',
    wrongPasskey: 'passkey refusée',
    wrongToken: 'jeton refusé (application)',
    scopes: { torrents: 'applications', metrics: 'métriques' } as Record<string, string>,
    viaApi: ', via une application',
    viaRss: ', via RSS',
    viaRule: ', règle de partage',
    viaCreator: ', créé sur la seedbox',
    synced: 'synchronisée',
    fromVersion: (v: string) => `depuis la version ${v}`,
    rolledBack: 'version précédente rétablie',
    failedStep: (step: string) => `étape : ${step}`,
    autoCheck: (on: boolean) => `vérification ${on ? 'activée' : 'désactivée'}`,
    autoInstall: (on: boolean) => `installation automatique ${on ? 'activée' : 'désactivée'}`,
    cloudAuto: ', envoi automatique',
    noDestination: 'aucune destination',
    wrong2fa: 'code 2FA incorrect',
    accountDisabled: 'compte désactivé',
    wrongPassword: 'mot de passe incorrect',
    torrents: (n: number) => `${n} torrent(s)`,
    filesDeleted: ', fichiers supprimés',
    added: (n: number) => `${n} ajouté(s)`,
    edited: (n: number) => `${n} modifié(s)`,
    removed: (n: number) => `${n} retiré(s)`,
    replaced: (urls: number, torrents: number, failed: number) =>
      `${urls} URL dans ${torrents} torrent(s)${failed ? `, ${failed} échec(s)` : ''}`,
    title: 'Journal d’audit',
    subtitle: 'Toutes les actions sensibles, conservées selon la durée configurée sur le serveur.',
    filter: 'Filtrer les évènements',
    empty: 'Aucun évènement',
    emptyText: 'Rien n’a encore été enregistré pour ce filtre.',
    system: 'système',
    loadMore: 'Charger plus',
  },
  en: {
    actions: {
      'auth.login': 'Sign-in',
      'auth.login_failed': 'Failed sign-in',
      'auth.logout': 'Sign-out',
      'auth.password_changed': 'Password changed',
      'auth.2fa_enabled': '2FA enabled',
      'auth.2fa_disabled': '2FA disabled',
      'auth.recovery_codes_regenerated': 'Recovery codes regenerated',
      'auth.recovery_code_used': 'Recovery code used',
      'auth.session_revoked': 'Session revoked',
      'auth.passkey_added': 'Passkey added',
      'auth.passkey_removed': 'Passkey removed',
      'auth.token_created': 'Access token created',
      'auth.token_revoked': 'Access token revoked',
      'user.created': 'User created',
      'user.updated': 'User updated',
      'user.deleted': 'User deleted',
      'invitation.created': 'Invitation created',
      'invitation.revoked': 'Invitation cancelled',
      'invitation.accepted': 'Account created by invitation',
      'torrent.added': 'Torrent added',
      'torrent.deleted': 'Torrent deleted',
      'torrent.trackers_updated': 'Trackers edited',
      'torrent.trackers_replaced': 'Trackers bulk-replaced',
      'file.deleted': 'File deleted',
      'file.renamed': 'File renamed',
      'file.moved': 'File moved',
      'file.extracted': 'Archive extracted',
      'share.created': 'Share link created',
      'share.revoked': 'Share link revoked',
      'share.downloaded': 'Download via a link',
      'settings.updated': 'Settings changed',
      'settings.notifications_updated': 'Notifications changed',
      'rss.feed_added': 'RSS feed added',
      'rss.feed_removed': 'RSS feed removed',
      'rss.rule_saved': 'RSS rule saved',
      'rss.rule_removed': 'RSS rule removed',
      'settings.updates_updated': 'Update settings changed',
      'settings.seeding_updated': 'Seeding rule changed',
      'settings.backups_updated': 'Backup settings changed',
      'settings.cloud_updated': 'Cloud upload settings changed',
      'settings.extraction_updated': 'Automatic extraction changed',
      'settings.library_updated': 'Media server changed',
      'backup.created': 'Backup created',
      'backup.deleted': 'Backup deleted',
      'backup.downloaded': 'Backup downloaded',
      'backup.restored': 'Database restored',
      'update.requested': 'Update requested',
      'update.installed': 'Update installed',
      'update.failed': 'Update failed',
    },
    filters: {
      '': 'All events',
      'auth.': 'Authentication',
      'auth.login_failed': 'Failed sign-ins',
      'user.': 'Users',
      'torrent.': 'Torrents',
      'invitation.': 'Invitations',
      'file.': 'Files',
      'share.': 'Shares',
      'rss.': 'RSS',
      'settings.': 'Settings',
      'update.': 'Updates',
      'backup.': 'Backups',
    },
    withTotp: 'with two-factor authentication',
    withRecovery: 'with a recovery code',
    withPassword: 'with a password',
    withPasskey: 'with a passkey',
    wrongPasskey: 'passkey rejected',
    wrongToken: 'token rejected (application)',
    scopes: { torrents: 'applications', metrics: 'metrics' } as Record<string, string>,
    viaApi: ', via an application',
    viaRss: ', via RSS',
    viaRule: ', seeding rule',
    viaCreator: ', created on the seedbox',
    synced: 'synced',
    fromVersion: (v: string) => `from version ${v}`,
    rolledBack: 'previous version restored',
    failedStep: (step: string) => `step: ${step}`,
    autoCheck: (on: boolean) => `checking ${on ? 'on' : 'off'}`,
    autoInstall: (on: boolean) => `automatic install ${on ? 'on' : 'off'}`,
    cloudAuto: ', automatic upload',
    noDestination: 'no destination',
    wrong2fa: 'wrong 2FA code',
    accountDisabled: 'account disabled',
    wrongPassword: 'wrong password',
    torrents: (n: number) => `${n} torrent(s)`,
    filesDeleted: ', files deleted',
    added: (n: number) => `${n} added`,
    edited: (n: number) => `${n} edited`,
    removed: (n: number) => `${n} removed`,
    replaced: (urls: number, torrents: number, failed: number) =>
      `${urls} URL(s) in ${torrents} torrent(s)${failed ? `, ${failed} failed` : ''}`,
    title: 'Audit log',
    subtitle: 'All sensitive actions, kept for the retention period configured on the server.',
    filter: 'Filter events',
    empty: 'No events',
    emptyText: 'Nothing has been recorded for this filter yet.',
    system: 'system',
    loadMore: 'Load more',
  },
});

function describe(entry: AuditEntry): string | null {
  const t = messagesFor(messages);
  const d = entry.details ?? {};
  if (entry.action === 'auth.login')
    return d.method === 'totp'
      ? t.withTotp
      : d.method === 'recovery_code'
        ? t.withRecovery
        : d.method === 'passkey'
          ? t.withPasskey
          : d.method === 'invitation'
            ? null
            : t.withPassword;
  if (entry.action === 'auth.login_failed')
    return d.reason === '2fa'
      ? t.wrong2fa
      : d.reason === 'disabled'
        ? t.accountDisabled
        : d.reason === 'passkey'
          ? t.wrongPasskey
          : d.reason === 'token'
            ? t.wrongToken
            : t.wrongPassword;
  if (entry.action === 'auth.passkey_added') return d.synced ? t.synced : null;
  if (entry.action === 'auth.token_created' && Array.isArray(d.scopes))
    return (d.scopes as string[]).map((scope) => t.scopes[scope] ?? scope).join(', ');
  const via = { api: t.viaApi, rss: t.viaRss, rule: t.viaRule, creator: t.viaCreator }[String(d.source)] ?? '';
  if (entry.action === 'torrent.added') return `${t.torrents(Number(d.count ?? 1))}${via}`;
  if (entry.action === 'torrent.deleted')
    return `${t.torrents(Number(d.count ?? 1))}${d.deleteFiles ? t.filesDeleted : ''}${via}`;
  if (entry.action === 'torrent.trackers_updated') {
    const parts = [
      d.added ? t.added(Number(d.added)) : null,
      d.edited ? t.edited(Number(d.edited)) : null,
      d.removed ? t.removed(Number(d.removed)) : null,
    ].filter(Boolean);
    return parts.join(', ') || null;
  }
  if (entry.action === 'torrent.trackers_replaced') {
    return t.replaced(Number(d.trackers ?? 0), Number(d.torrents ?? 0), Number(d.failed ?? 0));
  }
  if (entry.action === 'user.updated' && Array.isArray(d.changes)) return (d.changes as string[]).join(', ');
  if (entry.action === 'settings.updated' && Array.isArray(d.keys)) return (d.keys as string[]).join(', ');
  if (entry.action === 'settings.updates_updated')
    return `${t.autoCheck(Boolean(d.check))}, ${t.autoInstall(Boolean(d.auto))}`;
  if (entry.action === 'file.renamed') return `→ ${String(d.name)}`;
  if (entry.action === 'file.moved') return `→ ${String(d.folder)}`;
  if (entry.action === 'settings.cloud_updated') {
    if (typeof d.remote !== 'string') return t.noDestination;
    return `${d.remote}:${String(d.folder ?? '')}${d.auto ? t.cloudAuto : ''}`;
  }
  if (entry.action.startsWith('update.')) {
    const parts = [
      typeof d.from === 'string' && d.from !== entry.target ? t.fromVersion(d.from) : null,
      d.state === 'rolled-back' ? t.rolledBack : null,
      typeof d.step === 'string' ? t.failedStep(d.step) : null,
    ].filter(Boolean);
    return parts.join(', ') || null;
  }
  return null;
}

export function AuditPage() {
  const t = useMessages(messages);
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
      title={t.title}
      description={t.subtitle}
      padded={false}
      action={
        <div className="w-52">
          <Select value={action} onChange={(e) => setAction(e.target.value)} aria-label={t.filter}>
            {FILTERS.map((value) => (
              <option key={value} value={value}>
                {t.filters[value]}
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
        <EmptyState icon={<ScrollText />} title={t.empty} description={t.emptyText} />
      ) : (
        <>
          <ul className="divide-y divide-line border-t border-line">
            {entries.map((entry) => {
              const meta = ACTIONS[entry.action] ?? { icon: ScrollText };
              const label = t.actions[entry.action] ?? entry.action;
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
                      <span className="font-medium">{label}</span>
                      {detail && <span className="text-ink-3"> · {detail}</span>}
                    </p>
                    <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-ink-3">
                      <span>{entry.username ?? t.system}</span>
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
                {t.loadMore}
              </Button>
            </div>
          )}
        </>
      )}
    </Panel>
  );
}
