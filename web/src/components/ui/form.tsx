import { ChevronDown, Eye, EyeOff } from 'lucide-react';
import {
  forwardRef,
  type ComponentPropsWithRef,
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { cn } from '../../lib/cn.ts';
import { useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';

const fieldBase =
  'w-full rounded-xl border border-line-strong bg-surface text-sm text-ink shadow-card outline-none transition-[border-color,box-shadow] placeholder:text-ink-3 focus:border-brand focus:ring-4 focus:ring-brand/15 disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-critical aria-[invalid=true]:focus:ring-critical/15';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  icon?: ReactNode;
  suffix?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { icon, suffix, className, ...props },
  ref,
) {
  if (!icon && !suffix) return <input ref={ref} className={cn(fieldBase, 'h-10 px-3.5', className)} {...props} />;
  return (
    <div className="relative">
      {icon && (
        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-ink-3">{icon}</span>
      )}
      <input
        ref={ref}
        className={cn(fieldBase, 'h-10', icon ? 'pl-10' : 'pl-3.5', suffix ? 'pr-11' : 'pr-3.5', className)}
        {...props}
      />
      {suffix && <span className="absolute inset-y-0 right-1.5 flex items-center">{suffix}</span>}
    </div>
  );
});

export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputProps, 'type' | 'suffix'>>(
  function PasswordInput(props, ref) {
    const c = useMessages(commonMessages);
    const [visible, setVisible] = useState(false);
    return (
      <Input
        ref={ref}
        type={visible ? 'text' : 'password'}
        spellCheck={false}
        autoCapitalize="off"
        {...props}
        suffix={
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            className="flex size-8 items-center justify-center rounded-lg text-ink-3 hover:bg-surface-2 hover:text-ink"
            aria-label={visible ? c.hidePassword : c.showPassword}
            title={visible ? c.hide : c.show}
          >
            {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        }
      />
    );
  },
);

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea(
  { className, ...props },
  ref,
) {
  return (
    <textarea
      ref={ref}
      className={cn(fieldBase, 'min-h-24 resize-y px-3.5 py-2.5 leading-relaxed', className)}
      {...props}
    />
  );
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  { className, children, ...props },
  ref,
) {
  return (
    <div className="relative">
      <select ref={ref} className={cn(fieldBase, 'h-10 appearance-none pl-3.5 pr-10', className)} {...props}>
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-ink-3"
        aria-hidden
      />
    </div>
  );
});

interface FieldProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  children: (id: string, describedBy: string | undefined) => ReactNode;
  className?: string;
}

/** Champ de formulaire : libellé, aide et message d'erreur reliés au contrôle (accessibilité). */
export function Field({ label, hint, error, children, className }: FieldProps) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={id} className="block text-[13px] font-medium text-ink-2">
        {label}
      </label>
      {children(id, describedBy)}
      {error ? (
        <p id={`${id}-error`} className="text-[13px] text-critical-ink" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[13px] text-ink-3">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: ReactNode;
  disabled?: boolean;
  hideLabel?: boolean;
}

export function Switch({ checked, onChange, label, description, disabled, hideLabel }: SwitchProps) {
  const id = useId();
  const control = (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={hideLabel ? label : undefined}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors duration-200 disabled:opacity-50',
        checked ? 'bg-brand' : 'bg-surface-3 ring-1 ring-inset ring-line-strong',
      )}
    >
      <span
        className={cn(
          'inline-block size-[18px] rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.25)] transition-transform duration-200',
          checked ? 'translate-x-[19px]' : 'translate-x-[3px]',
        )}
      />
    </button>
  );
  if (hideLabel) return control;
  return (
    <div className="flex items-start justify-between gap-6">
      <label htmlFor={id} className="min-w-0">
        <span className="block text-sm font-medium text-ink">{label}</span>
        {description && <span className="mt-0.5 block text-[13px] text-ink-3">{description}</span>}
      </label>
      {control}
    </div>
  );
}

export function Checkbox({ className, ...props }: ComponentPropsWithRef<'input'>) {
  return (
    <input
      type="checkbox"
      className={cn('size-4 shrink-0 rounded border-line-strong accent-[var(--brand)] disabled:opacity-50', className)}
      {...props}
    />
  );
}
