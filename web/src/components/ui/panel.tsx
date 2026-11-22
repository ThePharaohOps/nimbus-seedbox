import type { ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';

export function Panel({
  title,
  description,
  action,
  children,
  className,
  padded = true,
}: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <section className={cn('card', padded && 'p-5 sm:p-6', className)}>
      {(title || action) && (
        <div className={cn('flex items-start justify-between gap-4', padded ? 'mb-5' : 'px-5 pb-4 pt-5 sm:px-6')}>
          <div className="min-w-0">
            {title && <h2 className="text-[15px] font-semibold text-ink">{title}</h2>}
            {description && <p className="mt-0.5 text-[13px] text-ink-3">{description}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/**
 * Tuile de statistique : libellé, valeur (chiffres proportionnels), complément optionnel.
 * L'icône colorée porte l'identité ; le texte reste dans les encres neutres.
 */
export function StatTile({
  label,
  value,
  detail,
  icon,
  iconClassName,
  footer,
}: {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  icon: ReactNode;
  iconClassName?: string;
  footer?: ReactNode;
}) {
  return (
    <div className="card relative overflow-hidden p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13px] font-medium text-ink-3">{label}</p>
        <span
          className={cn(
            'flex size-8 items-center justify-center rounded-lg ring-1 ring-inset [&>svg]:size-4',
            iconClassName ?? 'bg-surface-2 text-ink-3 ring-line',
          )}
        >
          {icon}
        </span>
      </div>
      <p className="mt-3 truncate text-[26px] font-semibold leading-none tracking-tight text-ink">{value}</p>
      {detail && <p className="mt-2 truncate text-[13px] text-ink-3">{detail}</p>}
      {footer && <div className="mt-3.5">{footer}</div>}
    </div>
  );
}
