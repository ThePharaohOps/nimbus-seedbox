import { defineMessages } from './i18n.tsx';
import type { NotificationEvent } from './types.ts';

/** Textes partagés par plusieurs écrans (boutons, états, rôles…). */
export const commonMessages = defineMessages({
  fr: {
    cancel: 'Annuler',
    close: 'Fermer',
    confirm: 'Confirmer',
    copy: 'Copier',
    copied: 'Copié',
    copiedExclaim: 'Copié !',
    loading: 'Chargement',
    show: 'Afficher',
    hide: 'Masquer',
    showPassword: 'Afficher le mot de passe',
    hidePassword: 'Masquer le mot de passe',
    closeNotification: 'Fermer la notification',
    save: 'Enregistrer',
    retry: 'Réessayer',
    admin: 'Administrateur',
    user: 'Utilisateur',
    download: 'Télécharger',
    reception: 'Réception',
    upload: 'Envoi',
    online: 'En ligne',
    offline: 'Hors ligne',
    never: 'Jamais',
    unlimited: 'Illimité',
    language: 'Langue',
  },
  en: {
    cancel: 'Cancel',
    close: 'Close',
    confirm: 'Confirm',
    copy: 'Copy',
    copied: 'Copied',
    copiedExclaim: 'Copied!',
    loading: 'Loading',
    show: 'Show',
    hide: 'Hide',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    closeNotification: 'Dismiss notification',
    save: 'Save',
    retry: 'Try again',
    admin: 'Administrator',
    user: 'User',
    download: 'Download',
    reception: 'Download',
    upload: 'Upload',
    online: 'Online',
    offline: 'Offline',
    never: 'Never',
    unlimited: 'Unlimited',
    language: 'Language',
  },
});

/** Évènements notifiés (canal du serveur et notifications push). */
export const eventMessages = defineMessages({
  fr: {
    labels: {
      torrentCompleted: 'Téléchargement terminé',
      tunnel: 'Tunnel WARP coupé ou rétabli',
      diskLow: 'Espace disque faible',
      loginBlocked: 'Connexions bloquées après trop d’échecs',
      updates: 'Mises à jour de Nimbus',
    } as Record<NotificationEvent, string>,
    hints: {
      torrentCompleted: 'Les fins rapprochées sont regroupées en un seul message.',
      tunnel: 'Uniquement avec l’option WARP.',
      diskLow: 'Une seule alerte, jusqu’à ce que l’espace se libère.',
      loginBlocked: 'Signale une tentative d’intrusion probable.',
      updates: 'Nouvelle version disponible, installation réussie ou échouée.',
    } as Record<NotificationEvent, string>,
  },
  en: {
    labels: {
      torrentCompleted: 'Download complete',
      tunnel: 'WARP tunnel down or restored',
      diskLow: 'Low disk space',
      loginBlocked: 'Sign-ins blocked after too many failures',
      updates: 'Nimbus updates',
    },
    hints: {
      torrentCompleted: 'Downloads finishing close together are grouped into one message.',
      tunnel: 'Only with the WARP option.',
      diskLow: 'A single alert, until space is freed.',
      loginBlocked: 'Flags a likely intrusion attempt.',
      updates: 'New version available, update installed or failed.',
    },
  },
});
