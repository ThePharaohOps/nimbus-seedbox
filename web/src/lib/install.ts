import { useSyncExternalStore } from 'react';

/**
 * Installation de l'application (PWA) et gestion des liens magnet.
 *
 * Les navigateurs Chromium émettent « beforeinstallprompt » une seule fois, souvent avant
 * l'affichage de la page des paramètres : l'évènement est donc capturé dès le chargement
 * du module, puis proposé à la demande.
 */

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    notify();
  });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** `true` quand le navigateur permet d'installer l'application depuis un bouton. */
export function useCanInstall(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => deferred !== null,
    () => false,
  );
}

/** Affiche la fenêtre d'installation du navigateur ; renvoie `true` si l'utilisateur accepte. */
export async function promptInstall(): Promise<boolean> {
  const event = deferred;
  if (!event) return false;
  deferred = null;
  notify();
  await event.prompt();
  return (await event.userChoice).outcome === 'accepted';
}

/** L'application tourne-t-elle déjà en mode installé (fenêtre autonome) ? */
export const isStandalone = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia('(display-mode: standalone)').matches;

export const canHandleMagnets = (): boolean =>
  typeof navigator !== 'undefined' && typeof navigator.registerProtocolHandler === 'function';

/**
 * Demande au navigateur d'ouvrir les liens magnet avec ce panneau. Le navigateur affiche
 * sa propre confirmation ; un contexte sécurisé (HTTPS ou localhost) est exigé.
 */
export function registerMagnetHandler(): void {
  navigator.registerProtocolHandler('magnet', `${window.location.origin}/torrents?magnet=%s`);
}

const MAGNET_RE = /magnet:\?[^\s"'<>]+/gi;

/** Paramètres d'URL par lesquels un lien magnet peut arriver (gestionnaire, partage). */
export const SHARE_PARAMS = ['magnet', 'shared_url', 'shared_text', 'shared_title'] as const;

/** Liens magnet distincts contenus dans ces paramètres. */
export function magnetsFromParams(params: URLSearchParams): string[] {
  const text = SHARE_PARAMS.map((key) => params.get(key) ?? '').join('\n');
  return [...new Set(text.match(MAGNET_RE) ?? [])];
}
