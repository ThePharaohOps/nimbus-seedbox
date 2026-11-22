import { CircleAlert, CircleCheck, Info, LoaderCircle, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';

export function Spinner({ className }: { className?: string }) {
  const c = useMessages(commonMessages);
  return <LoaderCircle className={cn('size-5 animate-spin text-ink-3', className)} aria-label={c.loading} />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton', className)} aria-hidden />;
}

type Tone = 'neutral' | 'brand' | 'good' | 'warning' | 'critical' | 'dl' | 'ul';

const toneClasses: Record<Tone, string> = {
  neutral: 'bg-surface-2 text-ink-2 ring-line',
  brand: 'bg-brand-soft text-brand-ink ring-brand/20',
  good: 'bg-good/10 text-good-ink ring-good/20',
  warning: 'bg-warning/12 text-warning-ink ring-warning/25',
  critical: 'bg-critical/10 text-critical-ink ring-critical/20',
  dl: 'bg-dl/10 text-ink-2 ring-dl/20',
  ul: 'bg-ul/10 text-ink-2 ring-ul/20',
};

export function Badge({
  tone = 'neutral',
  icon,
  children,
  className,
}: {
  tone?: Tone;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
        toneClasses[tone],
        className,
      )}
    >
      {icon}
      {children}
    </span>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-16 text-center', className)}>
      <div className="relative mb-5">
        <div className="absolute inset-0 -z-10 scale-150 rounded-full bg-brand/10 blur-2xl" aria-hidden />
        <div className="flex size-14 items-center justify-center rounded-2xl border border-line bg-surface text-brand-ink shadow-card [&>svg]:size-6">
          {icon}
        </div>
      </div>
      <h3 className="text-base font-semibold text-ink">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-sm text-ink-3 text-balance">{description}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

const bannerIcons = {
  info: <Info className="size-4 text-brand-ink" />,
  good: <CircleCheck className="size-4 text-good" />,
  warning: <TriangleAlert className="size-4 text-warning" />,
  critical: <CircleAlert className="size-4 text-critical" />,
};

const bannerTones = {
  info: 'border-brand/25 bg-brand-soft',
  good: 'border-good/25 bg-good/8',
  warning: 'border-warning/30 bg-warning/8',
  critical: 'border-critical/25 bg-critical/8',
};

export function Banner({
  tone = 'info',
  title,
  children,
  action,
  className,
}: {
  tone?: keyof typeof bannerIcons;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn('flex items-start gap-3 rounded-xl border px-4 py-3', bannerTones[tone], className)}
      role={tone === 'critical' ? 'alert' : 'status'}
    >
      <span className="mt-0.5 shrink-0">{bannerIcons[tone]}</span>
      <div className="min-w-0 flex-1 text-sm">
        {title && <p className="font-medium text-ink">{title}</p>}
        {children && <div className={cn('text-ink-2', title && 'mt-0.5')}>{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** Jauge : le remplissage porte l'état, la piste est une teinte claire de la même couleur. */
export function Meter({
  value,
  tone = 'dl',
  live = false,
  size = 'md',
  label,
  className,
}: {
  value: number;
  tone?: 'dl' | 'ul' | 'good' | 'warning' | 'critical' | 'brand' | 'neutral' | 'severity';
  live?: boolean;
  size?: 'xs' | 'sm' | 'md';
  label?: string;
  className?: string;
}) {
  const ratio = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const resolved = tone === 'severity' ? (ratio >= 0.9 ? 'critical' : ratio >= 0.75 ? 'warning' : 'dl') : tone;
  const fill = {
    dl: 'bg-dl',
    ul: 'bg-ul',
    good: 'bg-good',
    warning: 'bg-warning',
    critical: 'bg-critical',
    brand: 'bg-brand',
    neutral: 'bg-ink-3',
  }[resolved];
  const track = {
    dl: 'bg-track',
    ul: 'bg-ul/15',
    good: 'bg-good/15',
    warning: 'bg-warning/18',
    critical: 'bg-critical/15',
    brand: 'bg-brand/15',
    neutral: 'bg-surface-3',
  }[resolved];
  return (
    <div
      className={cn(
        'w-full overflow-hidden rounded-full',
        track,
        { xs: 'h-1', sm: 'h-1.5', md: 'h-2' }[size],
        className,
      )}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(ratio * 100)}
    >
      <div
        className={cn(
          'h-full rounded-full transition-[width] duration-700 ease-out',
          fill,
          live && ratio > 0 && ratio < 1 && 'meter-live',
        )}
        style={{ width: `${ratio * 100}%` }}
      />
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-line-strong bg-surface-2 px-1 font-sans text-[11px] font-medium text-ink-3">
      {children}
    </kbd>
  );
}
