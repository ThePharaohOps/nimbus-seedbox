import { X } from 'lucide-react';
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';
import { IconButton } from './button.tsx';

const widths = { sm: '26rem', md: '32rem', lg: '40rem', xl: '52rem' } as const;

function useDialog(open: boolean) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return ref;
}

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  width?: keyof typeof widths;
  /** Empêche la fermeture (clic extérieur, Échap) pendant une action. */
  locked?: boolean;
}

/** Boîte de dialogue modale native (<dialog>) : focus piégé, Échap, couche supérieure. */
export function Modal({ open, onClose, title, description, icon, children, footer, width = 'md', locked }: ModalProps) {
  const c = useMessages(commonMessages);
  const ref = useDialog(open);
  return (
    <dialog
      ref={ref}
      className="modal"
      style={{ '--modal-width': widths[width] } as CSSProperties}
      onCancel={(event) => {
        event.preventDefault();
        if (!locked) onClose();
      }}
      onMouseDown={(event) => {
        if (event.target === ref.current && !locked) onClose();
      }}
      aria-labelledby="modal-title"
    >
      {open && (
        <div className="card flex max-h-[calc(100dvh-1.5rem)] flex-col overflow-hidden shadow-[0_24px_64px_-12px_rgb(0_0_0/0.35)]">
          <div className="flex items-start gap-3.5 px-6 pb-2 pt-5">
            {icon && (
              <div className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl border border-line bg-surface-2 text-brand-ink [&>svg]:size-5">
                {icon}
              </div>
            )}
            <div className="min-w-0 flex-1 pt-0.5">
              <h2 id="modal-title" className="text-base font-semibold text-ink">
                {title}
              </h2>
              {description && <p className="mt-1 text-sm text-ink-3">{description}</p>}
            </div>
            <IconButton label={c.close} size="sm" onClick={onClose} disabled={locked} className="-mr-2 -mt-1">
              <X className="size-4" />
            </IconButton>
          </div>
          {children && <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">{children}</div>}
          {footer && (
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-surface-2/50 px-6 py-3.5">
              {footer}
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  label: string;
  className?: string;
}

/** Panneau latéral (détails d'un torrent). */
export function Drawer({ open, onClose, children, label, className }: DrawerProps) {
  const ref = useDialog(open);
  return (
    <dialog
      ref={ref}
      className="drawer"
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onMouseDown={(event) => {
        if (event.target === ref.current) onClose();
      }}
    >
      {open && (
        <div
          className={cn(
            'flex h-full flex-col border-l border-line bg-surface shadow-[-24px_0_64px_-24px_rgb(0_0_0/0.4)]',
            className,
          )}
        >
          {children}
        </div>
      )}
    </dialog>
  );
}
