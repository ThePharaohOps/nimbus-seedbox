import {
  ArrowUpCircle,
  Bell,
  Cloud,
  DatabaseBackup,
  KeyRound,
  Plug,
  ScrollText,
  Server,
  ShieldCheck,
  Sprout,
  Users,
} from 'lucide-react';
import { NavLink, Outlet } from 'react-router';
import { PageHeader } from '../../components/layout/AppShell.tsx';
import { cn } from '../../lib/cn.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { useMe } from '../../lib/queries.ts';

const messages = defineMessages({
  fr: {
    account: 'Compte',
    security: 'Sécurité',
    seeding: 'Partage',
    cloud: 'Cloud',
    applications: 'Applications',
    users: 'Utilisateurs',
    server: 'Serveur',
    notifications: 'Notifications',
    audit: 'Journal d’audit',
    backups: 'Sauvegardes',
    updates: 'Mises à jour',
    title: 'Paramètres',
    subtitle: 'Gérez votre compte, votre sécurité et votre serveur.',
    sections: 'Sections des paramètres',
  },
  en: {
    account: 'Account',
    security: 'Security',
    seeding: 'Seeding',
    cloud: 'Cloud',
    applications: 'Applications',
    users: 'Users',
    server: 'Server',
    notifications: 'Notifications',
    audit: 'Audit log',
    backups: 'Backups',
    updates: 'Updates',
    title: 'Settings',
    subtitle: 'Manage your account, your security and your server.',
    sections: 'Settings sections',
  },
});

export function SettingsLayout() {
  const { data: me } = useMe();
  const t = useMessages(messages);
  const items = [
    { to: 'account', label: t.account, icon: KeyRound },
    { to: 'security', label: t.security, icon: ShieldCheck },
    { to: 'seeding', label: t.seeding, icon: Sprout },
    { to: 'cloud', label: t.cloud, icon: Cloud },
    { to: 'notifications', label: t.notifications, icon: Bell },
    { to: 'applications', label: t.applications, icon: Plug },
    ...(me?.user.role === 'admin'
      ? [
          { to: 'users', label: t.users, icon: Users },
          { to: 'server', label: t.server, icon: Server },
          { to: 'audit', label: t.audit, icon: ScrollText },
          { to: 'backups', label: t.backups, icon: DatabaseBackup },
          { to: 'updates', label: t.updates, icon: ArrowUpCircle },
        ]
      : []),
  ];

  return (
    <>
      <PageHeader title={t.title} description={t.subtitle} />
      <div className="flex flex-col gap-6 lg:flex-row lg:gap-10">
        <nav
          aria-label={t.sections}
          className="-mx-1 flex gap-1 overflow-x-auto pb-1 lg:mx-0 lg:w-52 lg:shrink-0 lg:flex-col lg:overflow-visible"
        >
          {items.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cn(
                  'flex h-9 shrink-0 items-center gap-2.5 rounded-lg px-3 text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-surface text-ink shadow-card ring-1 ring-line'
                    : 'text-ink-3 hover:bg-surface-2 hover:text-ink',
                )
              }
            >
              <Icon className="size-4" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="min-w-0 flex-1">
          <Outlet />
        </div>
      </div>
    </>
  );
}
