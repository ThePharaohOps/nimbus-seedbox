import { createContext, Fragment, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

/**
 * Traduction de l'interface (français / anglais), sans dépendance.
 *
 * Les textes sont déclarés à côté du composant qui les affiche, avec `defineMessages` :
 * la version française sert de référence et TypeScript refuse toute version anglaise
 * incomplète. Les textes variables (nombres, pluriels) sont de simples fonctions.
 *
 *   const messages = defineMessages({
 *     fr: { title: 'Fichiers', count: (n: number) => `${n} fichier${n > 1 ? 's' : ''}` },
 *     en: { title: 'Files', count: (n: number) => `${n} file${n === 1 ? '' : 's'}` },
 *   });
 *   const t = useMessages(messages);   // dans un composant
 *   const t = messagesFor(messages);   // hors React (actions, client API…)
 */

export type Lang = 'fr' | 'en';

export const LANGUAGES: { value: Lang; label: string; short: string }[] = [
  { value: 'fr', label: 'Français', short: 'FR' },
  { value: 'en', label: 'English', short: 'EN' },
];

const STORAGE_KEY = 'nimbus-lang';

function detectLang(): Lang {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'fr' || stored === 'en') return stored;
  } catch {
    /* stockage indisponible (navigation privée) */
  }
  const preferred = typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language]);
  for (const tag of preferred) {
    const base = tag.toLowerCase().slice(0, 2);
    if (base === 'fr' || base === 'en') return base;
  }
  return 'en';
}

// Langue courante, lisible hors React (formatage, client API, actions).
let current: Lang = detectLang();
if (typeof document !== 'undefined') document.documentElement.lang = current;

export const getLang = (): Lang => current;

/** Locale Intl correspondant à la langue courante (nombres, dates, durées relatives). */
export const getLocale = (): string => (current === 'fr' ? 'fr-FR' : 'en-GB');

interface I18nContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(current);

  const setLang = useCallback((next: Lang) => {
    current = next;
    document.documentElement.lang = next;
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* stockage indisponible : choix non mémorisé */
    }
    setLangState(next);
  }, []);

  const value = useMemo(() => ({ lang, setLang }), [lang, setLang]);
  // La clé remonte l'arbre au changement de langue : tous les textes et formats sont
  // recalculés, y compris ceux produits hors React. Le cache des requêtes est conservé.
  return (
    <I18nContext.Provider value={value}>
      <Fragment key={lang}>{children}</Fragment>
    </I18nContext.Provider>
  );
}

export function useLang(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) throw new Error('useLang must be used within I18nProvider');
  return context;
}

/** Déclare les textes d'un composant : l'anglais doit reprendre exactement les clés du français. */
export function defineMessages<T>(messages: { fr: T; en: NoInfer<T> }): Record<Lang, T> {
  return messages;
}

/** Textes dans la langue courante, pour un composant React. */
export function useMessages<T>(messages: Record<Lang, T>): T {
  return messages[useLang().lang];
}

/** Textes dans la langue courante, hors React. */
export function messagesFor<T>(messages: Record<Lang, T>): T {
  return messages[current];
}
