import { Languages } from 'lucide-react';
import { cn } from '../lib/cn.ts';
import { LANGUAGES, useLang, useMessages } from '../lib/i18n.tsx';
import { commonMessages } from '../lib/messages.ts';

/**
 * Sélecteur compact Français / English (pages publiques, paramètres du compte).
 * `onDark` : variante pour les pages à fond sombre fixe (lien de partage public).
 */
export function LanguageSwitch({ className, onDark }: { className?: string; onDark?: boolean }) {
  const { lang, setLang } = useLang();
  const c = useMessages(commonMessages);
  return (
    <div
      role="group"
      aria-label={c.language}
      className={cn(
        'inline-flex items-center gap-1 rounded-xl border p-1',
        onDark ? 'border-white/10 bg-white/[0.06] backdrop-blur' : 'border-line bg-surface/80 shadow-card',
        className,
      )}
    >
      <Languages className={cn('mx-1.5 size-4', onDark ? 'text-white/50' : 'text-ink-3')} aria-hidden />
      {LANGUAGES.map((option) => (
        <button
          key={option.value}
          type="button"
          lang={option.value}
          onClick={() => setLang(option.value)}
          aria-pressed={lang === option.value}
          title={option.label}
          className={cn(
            'h-7 rounded-lg px-2.5 text-xs font-semibold transition-colors',
            onDark
              ? lang === option.value
                ? 'bg-white/15 text-white'
                : 'text-white/55 hover:bg-white/10 hover:text-white'
              : lang === option.value
                ? 'bg-surface-3 text-ink'
                : 'text-ink-3 hover:bg-surface-2 hover:text-ink',
          )}
        >
          {option.short}
        </button>
      ))}
    </div>
  );
}
