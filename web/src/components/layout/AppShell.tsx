import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownUp,
  Check,
  ChevronsUpDown,
  FileUp,
  FolderOpen,
  KeyRound,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu as MenuIcon,
  Monitor,
  Moon,
  ScrollText,
  Server,
  Settings,
  ShieldCheck,
  Sun,
  Turtle,
  Users,
  X,
} from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { api } from '../../lib/api.ts';
import { cn } from '../../lib/cn.ts';
import { formatSpeed } from '../../lib/format.ts';
import { resetStatsHistory, useMe, useMeta, useStats } from '../../lib/queries.ts';
import { useTheme, type ThemePreference } from '../../lib/theme.tsx';
import type { User } from '../../lib/types.ts';
import { LogoMark } from '../Logo.tsx';
import { PrivacyLine } from '../PrivacyStatus.tsx';
import { AddTorrentDialog } from '../torrents/AddTorrentDialog.tsx';
import { IconButton } from '../ui/button.tsx';
import { Menu } from '../ui/menu.tsx';

interface ShellContextValue {
  openAddTorrent: (files?: File[]) => void;
}

const ShellContext = createContext<ShellContextValue | null>(null);

export function useShell(): ShellContextValue {
  const context = useContext(ShellContext);
  if (!context) throw new Error('useShell doit être utilisé dans AppShell');
  return context;
}

const mainNav = [
  { to: '/', label: 'Tableau de bord', icon: LayoutDashboard, end: true },
  { to: '/torrents', label: 'Torrents', icon: ArrowDownUp },
  { to: '/files', label: 'Fichiers', icon: FolderOpen },
  { to: '/shares', label: 'Partages', icon: Link2 },
];

const adminNav = [
  { to: '/settings/users', label: 'Utilisateurs', icon: Users },
  { to: '/settings/server', label: 'Serveur', icon: Server },
  { to: '/settings/audit', label: 'Journal d’audit', icon: ScrollText },
];

function NavItem({
  to,
  label,
  icon: Icon,
  end,
  onNavigate,
  badge,
}: {
  to: string;
  label: string;
  icon: typeof Users;
  end?: boolean;
  onNavigate?: () => void;
  badge?: number;
}) {
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          'group relative flex h-9 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors',
          isActive
            ? 'bg-surface-2 text-ink shadow-[inset_0_0_0_1px_var(--border)]'
            : 'text-ink-3 hover:bg-surface-2/70 hover:text-ink',
        )
      }
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <span className="absolute -left-3 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-brand" aria-hidden />
          )}
          <Icon
            className={cn('size-[18px] shrink-0', isActive ? 'text-brand-ink' : 'text-ink-3 group-hover:text-ink-2')}
          />
          <span className="flex-1 truncate">{label}</span>
          {badge !== undefined && badge > 0 && (
            <span className="rounded-full bg-brand-soft px-1.5 text-[11px] font-semibold tabular-nums text-brand-ink">
              {badge}
            </span>
          )}
        </>
      )}
    </NavLink>
  );
}

function SpeedWidget() {
  const { data } = useStats();
  const connected = data?.connected ?? true;
  return (
    <div className="rounded-xl border border-line bg-surface-2/60 p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-3">Débit en direct</span>
        <span
          className="flex items-center gap-1.5 text-[11px] text-ink-3"
          title={connected ? 'qBittorrent connecté' : 'qBittorrent injoignable'}
        >
          {data?.server?.altSpeed && <Turtle className="size-3.5 text-warning" aria-label="Vitesse réduite active" />}
          <span className={cn('size-1.5 rounded-full', connected ? 'bg-good' : 'bg-critical')} />
          {connected ? 'En ligne' : 'Hors ligne'}
        </span>
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center gap-2 text-sm">
          <span className="h-0.5 w-3 rounded-full bg-dl" aria-hidden />
          <span className="text-ink-3">Réception</span>
          <span className="ml-auto font-medium tabular-nums text-ink">{formatSpeed(data?.speeds.dl ?? 0)}</span>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="h-0.5 w-3 rounded-full bg-ul" aria-hidden />
          <span className="text-ink-3">Envoi</span>
          <span className="ml-auto font-medium tabular-nums text-ink">{formatSpeed(data?.speeds.ul ?? 0)}</span>
        </div>
      </div>
      <PrivacyLine privacy={data?.privacy} />
    </div>
  );
}

function initials(name: string): string {
  return (
    name
      .replace(/[^a-z0-9]/gi, ' ')
      .trim()
      .split(/\s+/)
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || name.slice(0, 2).toUpperCase()
  );
}

export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  // Teinte stable dérivée du nom (décorative, le nom est toujours affiché à côté).
  const hue = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white ring-2 ring-surface',
        { sm: 'size-7 text-[11px]', md: 'size-8 text-xs', lg: 'size-12 text-base' }[size],
      )}
      style={{ background: `linear-gradient(135deg, hsl(${hue} 70% 58%), hsl(${(hue + 40) % 360} 72% 46%))` }}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}

function UserMenu({ user }: { user: User }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { preference, setPreference } = useTheme();

  const logout = async () => {
    await api.logout().catch(() => undefined);
    resetStatsHistory();
    queryClient.clear();
    queryClient.setQueryData(['me'], null);
    navigate('/login', { replace: true });
  };

  const themeItem = (value: ThemePreference, label: string, icon: ReactNode) => ({
    label,
    icon,
    onSelect: () => setPreference(value),
    hint: preference === value ? <Check className="size-4 text-brand-ink" /> : undefined,
  });

  return (
    <Menu
      align="start"
      width={232}
      items={[
        { label: 'Mon compte', icon: <KeyRound />, onSelect: () => navigate('/settings/account') },
        { label: 'Sécurité', icon: <ShieldCheck />, onSelect: () => navigate('/settings/security') },
        'separator',
        themeItem('light', 'Thème clair', <Sun />),
        themeItem('dark', 'Thème sombre', <Moon />),
        themeItem('system', 'Thème du système', <Monitor />),
        'separator',
        { label: 'Se déconnecter', icon: <LogOut />, onSelect: logout, danger: true },
      ]}
      trigger={(props) => (
        <button
          type="button"
          {...props}
          className="flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-surface-2"
        >
          <Avatar name={user.username} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-ink">{user.username}</span>
            <span className="block text-xs text-ink-3">{user.role === 'admin' ? 'Administrateur' : 'Utilisateur'}</span>
          </span>
          <ChevronsUpDown className="size-4 text-ink-3" />
        </button>
      )}
    />
  );
}

function SidebarContent({ user, appName, onNavigate }: { user: User; appName: string; onNavigate?: () => void }) {
  const { data: stats } = useStats();
  return (
    <div className="flex h-full flex-col gap-6 px-4 pb-4 pt-5">
      <div className="flex items-center gap-2.5 px-2">
        <LogoMark />
        <span className="text-[17px] font-semibold tracking-tight">{appName}</span>
      </div>
      <nav className="flex flex-1 flex-col gap-6 overflow-y-auto" aria-label="Navigation principale">
        <div className="space-y-0.5">
          {mainNav.map((item) => (
            <NavItem
              key={item.to}
              {...item}
              onNavigate={onNavigate}
              badge={item.to === '/torrents' ? stats?.counts.active : undefined}
            />
          ))}
        </div>
        {user.role === 'admin' && (
          <div className="space-y-0.5">
            <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-3">Administration</p>
            {adminNav.map((item) => (
              <NavItem key={item.to} {...item} onNavigate={onNavigate} />
            ))}
          </div>
        )}
        <div className="mt-auto space-y-0.5">
          <NavItem to="/settings/account" label="Paramètres" icon={Settings} onNavigate={onNavigate} />
        </div>
      </nav>
      <SpeedWidget />
      <UserMenu user={user} />
    </div>
  );
}

function MobileNav({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="drawer drawer-left"
      aria-label="Navigation"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => e.target === ref.current && onClose()}
    >
      {open && (
        <div className="relative h-full border-r border-line bg-surface">
          <IconButton label="Fermer le menu" onClick={onClose} className="absolute right-3 top-4">
            <X className="size-5" />
          </IconButton>
          {children}
        </div>
      )}
    </dialog>
  );
}

export function AppShell() {
  const { data: me } = useMe();
  const { data: meta } = useMeta();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [initialFiles, setInitialFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const appName = meta?.name ?? 'Nimbus';

  const openAddTorrent = useCallback((files: File[] = []) => {
    setInitialFiles(files);
    setAddOpen(true);
  }, []);

  useEffect(() => setMobileOpen(false), [location.pathname]);

  useEffect(() => {
    document.title = appName;
  }, [appName]);

  // Glisser-déposer de fichiers .torrent n'importe où dans l'application.
  useEffect(() => {
    const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes('Files');
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e) || document.querySelector('dialog[open]')) return;
      dragDepth.current += 1;
      setDragging(true);
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragging(false);
    };
    const onOver = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      if (document.querySelector('dialog[open]')) return;
      const files = [...(e.dataTransfer?.files ?? [])].filter((f) => f.name.toLowerCase().endsWith('.torrent'));
      if (files.length) openAddTorrent(files);
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('dragover', onOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [openAddTorrent]);

  if (!me) return null;

  return (
    <ShellContext.Provider value={{ openAddTorrent }}>
      <div className="app-glow min-h-dvh">
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] border-r border-line bg-surface/70 backdrop-blur-xl lg:block">
          <SidebarContent user={me.user} appName={appName} />
        </aside>

        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-bg/80 px-4 backdrop-blur-xl lg:hidden">
          <IconButton label="Ouvrir le menu" onClick={() => setMobileOpen(true)}>
            <MenuIcon className="size-5" />
          </IconButton>
          <LogoMark className="size-7" />
          <span className="font-semibold tracking-tight">{appName}</span>
        </header>

        <MobileNav open={mobileOpen} onClose={() => setMobileOpen(false)}>
          <SidebarContent user={me.user} appName={appName} onNavigate={() => setMobileOpen(false)} />
        </MobileNav>

        <main className="lg:pl-[264px]">
          <div className="mx-auto w-full max-w-7xl px-4 pb-16 pt-6 sm:px-6 lg:px-10 lg:pt-10">
            <Outlet />
          </div>
        </main>

        {dragging && (
          <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-bg/70 p-6 backdrop-blur-sm">
            <div className="flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-brand/60 bg-surface/90 px-12 py-10 text-center shadow-2xl">
              <FileUp className="size-10 text-brand-ink" />
              <p className="text-lg font-semibold">Déposez vos fichiers .torrent</p>
              <p className="text-sm text-ink-3">Ils seront ajoutés à votre espace</p>
            </div>
          </div>
        )}

        <AddTorrentDialog open={addOpen} onClose={() => setAddOpen(false)} initialFiles={initialFiles} />
      </div>
    </ShellContext.Provider>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-[28px]">{title}</h1>
        {description && <div className="mt-1.5 text-sm text-ink-3">{description}</div>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
