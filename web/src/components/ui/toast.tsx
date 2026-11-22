import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';

type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  tone: ToastTone;
  title: string;
  description?: string;
}

interface ToastApi {
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const icons: Record<ToastTone, ReactNode> = {
  success: <CircleCheck className="size-5 text-good" />,
  error: <CircleAlert className="size-5 text-critical" />,
  info: <Info className="size-5 text-brand-ink" />,
};

let nextId = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const c = useMessages(commonMessages);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);

  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  const push = useCallback(
    (tone: ToastTone, title: string, description?: string) => {
      const id = nextId++;
      setToasts((list) => [...list.slice(-3), { id, tone, title, description }]);
      window.setTimeout(() => dismiss(id), tone === 'error' ? 7000 : 4500);
    },
    [dismiss],
  );

  // Les toasts passent dans la couche supérieure (API Popover) pour rester visibles
  // au-dessus des boîtes de dialogue modales.
  useEffect(() => {
    const el = containerRef.current as (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
    if (!el?.showPopover) return;
    try {
      if (toasts.length > 0) {
        if (el.matches(':popover-open')) el.hidePopover?.();
        el.showPopover();
      } else if (el.matches(':popover-open')) {
        el.hidePopover?.();
      }
    } catch {
      /* API Popover indisponible : affichage normal */
    }
  }, [toasts]);

  const api = useMemo<ToastApi>(
    () => ({
      success: (title, description) => push('success', title, description),
      error: (title, description) => push('error', title, description),
      info: (title, description) => push('info', title, description),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        ref={containerRef}
        popover="manual"
        aria-live="polite"
        className="pointer-events-none fixed inset-auto bottom-4 left-1/2 m-0 flex w-[min(24rem,calc(100vw-2rem))] -translate-x-1/2 flex-col gap-2 overflow-visible border-0 bg-transparent p-0 sm:left-auto sm:right-4 sm:translate-x-0"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.tone === 'error' ? 'alert' : 'status'}
            className="card pointer-events-auto flex items-start gap-3 p-3.5 pr-2.5 shadow-[0_16px_40px_-12px_rgb(0_0_0/0.35)] animate-[toast-in_220ms_cubic-bezier(0.2,0.9,0.25,1)]"
          >
            <span className="mt-px shrink-0">{icons[toast.tone]}</span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-ink">{toast.title}</p>
              {toast.description && <p className="mt-0.5 text-[13px] text-ink-3">{toast.description}</p>}
            </div>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              className="flex size-7 shrink-0 items-center justify-center rounded-lg text-ink-3 hover:bg-surface-2 hover:text-ink"
              aria-label={c.closeNotification}
            >
              <X className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast doit être utilisé dans ToastProvider');
  return context;
}
