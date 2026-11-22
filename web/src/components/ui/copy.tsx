import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { cn } from '../../lib/cn.ts';
import { useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';

/** Copie dans le presse-papiers, avec repli pour les contextes non sécurisés (HTTP). */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* repli ci-dessous */
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.className = 'fixed -left-[9999px] top-0 opacity-0';
  (document.querySelector('dialog[open]') ?? document.body).appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

export function CopyButton({
  value,
  label,
  className,
  compact,
}: {
  value: string;
  label?: string;
  className?: string;
  compact?: boolean;
}) {
  const c = useMessages(commonMessages);
  const [copied, setCopied] = useState(false);
  const text = label ?? c.copy;
  return (
    <button
      type="button"
      onClick={async () => {
        if (await copyText(value)) {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1600);
        }
      }}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg text-[13px] font-medium transition-colors',
        compact
          ? 'size-8 text-ink-3 hover:bg-surface-2 hover:text-ink'
          : 'h-8 border border-line-strong bg-surface px-2.5 text-ink-2 hover:bg-surface-2 hover:text-ink',
        className,
      )}
      aria-label={copied ? c.copied : text}
      title={copied ? c.copiedExclaim : text}
    >
      {copied ? <Check className="size-4 text-good" /> : <Copy className="size-4" />}
      {!compact && (copied ? c.copied : text)}
    </button>
  );
}
