import { KeyRound, ScrollText, Server, ShieldCheck, Users } from 'lucide-react';
import { NavLink, Outlet } from 'react-router';
import { PageHeader } from '../../components/layout/AppShell.tsx';
import { cn } from '../../lib/cn.ts';
import { useMe } from '../../lib/queries.ts';

export function SettingsLayout() {
  const { data: me } = useMe();
  const items = [
    { to: 'account', label: 'Compte', icon: KeyRound },
    { to: 'security', label: 'Sécurité', icon: ShieldCheck },
    ...(me?.user.role === 'admin'
      ? [
          { to: 'users', label: 'Utilisateurs', icon: Users },
          { to: 'server', label: 'Serveur', icon: Server },
          { to: 'audit', label: 'Journal d’audit', icon: ScrollText },
        ]
      : []),
  ];

  return (
    <>
      <PageHeader title="Paramètres" description="Gérez votre compte, votre sécurité et votre serveur." />
      <div className="flex flex-col gap-6 lg:flex-row lg:gap-10">
        <nav
          aria-label="Sections des paramètres"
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
