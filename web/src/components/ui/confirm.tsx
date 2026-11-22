import { TriangleAlert } from 'lucide-react';
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';
import { Button } from './button.tsx';
import { Checkbox } from './form.tsx';
import { Modal } from './modal.tsx';

interface ConfirmOptions {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  checkbox?: { label: string; defaultChecked?: boolean };
}

interface ConfirmResult {
  confirmed: boolean;
  checked: boolean;
}

type ConfirmFn = (options: ConfirmOptions) => Promise<ConfirmResult>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const c = useMessages(commonMessages);
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const [checked, setChecked] = useState(false);
  const resolver = useRef<((result: ConfirmResult) => void) | null>(null);

  const confirm = useCallback<ConfirmFn>((opts) => {
    setOptions(opts);
    setChecked(opts.checkbox?.defaultChecked ?? false);
    return new Promise<ConfirmResult>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const finish = (confirmed: boolean) => {
    resolver.current?.({ confirmed, checked });
    resolver.current = null;
    setOptions(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Modal
        open={options !== null}
        onClose={() => finish(false)}
        width="sm"
        icon={options?.danger ? <TriangleAlert className="text-critical" /> : undefined}
        title={options?.title ?? ''}
        description={options?.message}
        footer={
          <>
            <Button variant="ghost" onClick={() => finish(false)}>
              {c.cancel}
            </Button>
            <Button variant={options?.danger ? 'danger' : 'primary'} onClick={() => finish(true)} autoFocus>
              {options?.confirmLabel ?? c.confirm}
            </Button>
          </>
        }
      >
        {options?.checkbox && (
          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-line bg-surface-2/60 px-3.5 py-3 text-sm text-ink-2">
            <Checkbox checked={checked} onChange={(e) => setChecked(e.target.checked)} />
            {options.checkbox.label}
          </label>
        )}
      </Modal>
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const context = useContext(ConfirmContext);
  if (!context) throw new Error('useConfirm doit être utilisé dans ConfirmProvider');
  return context;
}
