import type { ReactNode } from 'react';
import { CopyButton } from './copy.tsx';

/** Code en ligne : commande, chemin, nom de fichier. */
export function Code({ children }: { children: ReactNode }) {
  return (
    <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[12px] text-ink ring-1 ring-line">{children}</code>
  );
}

/** Bloc de code à copier : configuration, suite de commandes. */
export function CodeBlock({ value }: { value: string }) {
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-xl bg-surface-2 p-4 pr-12 font-mono text-[12px] leading-relaxed text-ink ring-1 ring-line">
        {value}
      </pre>
      <CopyButton value={value} compact className="absolute right-2 top-2" />
    </div>
  );
}
