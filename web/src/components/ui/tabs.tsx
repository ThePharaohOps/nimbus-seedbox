import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';

interface TabItem<T extends string> {
  value: T;
  label: ReactNode;
  count?: number;
  icon?: ReactNode;
}

/** Onglets soulignés (navigation à l'intérieur d'un panneau). */
export function Tabs<T extends string>({
  items,
  value,
  onChange,
  className,
}: {
  items: TabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div role="tablist" className={cn('flex gap-1 overflow-x-auto border-b border-line', className)}>
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.value)}
            className={cn(
              'relative inline-flex shrink-0 items-center gap-2 px-3 pb-3 pt-1 text-sm font-medium transition-colors [&>svg]:size-4',
              active ? 'text-ink' : 'text-ink-3 hover:text-ink-2',
            )}
          >
            {item.icon}
            {item.label}
            {item.count !== undefined && (
              <span
                className={cn(
                  'rounded-full px-1.5 text-xs tabular-nums',
                  active ? 'bg-brand-soft text-brand-ink' : 'bg-surface-2 text-ink-3',
                )}
              >
                {item.count}
              </span>
            )}
            {active && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-brand" />}
          </button>
        );
      })}
    </div>
  );
}

/** Contrôle segmenté (filtres, choix exclusifs). */
export function Segmented<T extends string>({
  items,
  value,
  onChange,
  className,
  size = 'md',
}: {
  items: TabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
  size?: 'sm' | 'md';
}) {
  // Quand la place manque (téléphone), la liste défile horizontalement : un fondu sur le bord
  // indique qu'il reste des choix cachés, au lieu de couper net un libellé.
  const ref = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState({ left: false, right: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const left = el.scrollLeft > 1;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setFade((current) => (current.left === left && current.right === right ? current : { left, right }));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    el.addEventListener('scroll', update, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', update);
    };
  }, [items.length]);

  const stops = [
    ...(fade.left ? ['transparent', 'black 28px'] : ['black']),
    ...(fade.right ? ['black calc(100% - 28px)', 'transparent'] : ['black']),
  ];
  const mask = fade.left || fade.right ? `linear-gradient(to right, ${stops.join(', ')})` : undefined;
  const style: CSSProperties | undefined = mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined;

  return (
    <div
      ref={ref}
      role="radiogroup"
      style={style}
      className={cn(
        'inline-flex max-w-full overflow-x-auto rounded-xl border border-line bg-surface-2 p-0.5',
        className,
      )}
    >
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={(e) => {
              e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
              onChange(item.value);
            }}
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 rounded-[10px] font-medium transition-all [&>svg]:size-4',
              size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-8 px-3 text-[13px]',
              active
                ? 'bg-surface text-ink shadow-[0_1px_2px_rgb(0_0_0/0.12)] ring-1 ring-line'
                : 'text-ink-3 hover:text-ink-2',
            )}
          >
            {item.icon}
            {item.label}
            {item.count !== undefined && (
              <span className={cn('tabular-nums', active ? 'text-ink-2' : 'text-ink-3')}>{item.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
