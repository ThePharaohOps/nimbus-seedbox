/**
 * Traduction anglaise des messages renvoyés par l'API.
 *
 * Les messages restent écrits en français dans le code (langue de référence). L'interface
 * envoie la langue choisie dans l'en-tête `X-Nimbus-Lang` ; en anglais, le gestionnaire
 * d'erreurs traduit le message avant de répondre. Un message inconnu reste en français
 * plutôt que de disparaître.
 */

export type Lang = 'fr' | 'en';

/** Langue demandée par l'interface (français par défaut, y compris pour les clients API). */
export function requestLang(headers: Record<string, string | string[] | undefined>): Lang {
  return headers['x-nimbus-lang'] === 'en' ? 'en' : 'fr';
}

const EXACT: Record<string, string> = {
  // Génériques
  'Action non autorisée': 'Action not allowed',
  'Authentification requise': 'Authentication required',
  'Ressource introuvable': 'Resource not found',
  'Requête invalide': 'Invalid request',
  'Erreur interne du serveur': 'Internal server error',
  'Trop de requêtes : patientez un instant.': 'Too many requests: please wait a moment.',
  'Fichier trop volumineux (10 Mo maximum).': 'File too large (10 MB maximum).',
  // Sécurité et sessions
  'Requête inter-sites refusée': 'Cross-site request refused',
  'Origine de la requête non autorisée': 'Request origin not allowed',
  'En-tête de sécurité manquant': 'Missing security header',
  'Vous devez d’abord changer votre mot de passe': 'You must change your password first',
  'Accès réservé aux administrateurs': 'Administrators only',
  // Mots de passe
  'Le mot de passe doit contenir au moins 10 caractères.': 'The password must be at least 10 characters long.',
  'Le mot de passe ne peut pas dépasser 256 caractères.': 'The password cannot exceed 256 characters.',
  'Le mot de passe ne doit pas contenir le nom d’utilisateur.': 'The password must not contain the username.',
  'Ce mot de passe est trop courant.': 'This password is too common.',
  'Le mot de passe n’est pas assez varié.': 'The password is not varied enough.',
  // Authentification
  'Identifiant requis': 'Username required',
  'Mot de passe requis': 'Password required',
  'Mot de passe actuel requis': 'Current password required',
  'Code requis': 'Code required',
  'Identifiant ou mot de passe incorrect': 'Incorrect username or password',
  'Ce compte est désactivé. Contactez un administrateur.': 'This account is disabled. Contact an administrator.',
  'La vérification a expiré. Reconnectez-vous.': 'The verification has expired. Please sign in again.',
  'Code incorrect ou déjà utilisé': 'Incorrect or already used code',
  'Trop d’essais. Reconnectez-vous.': 'Too many attempts. Please sign in again.',
  'Le mot de passe actuel est incorrect': 'The current password is incorrect',
  'Le nouveau mot de passe doit être différent de l’actuel': 'The new password must be different from the current one',
  'Session introuvable': 'Session not found',
  'La double authentification est déjà activée': 'Two-factor authentication is already enabled',
  'Lancez d’abord la configuration de la double authentification': 'Start the two-factor authentication setup first',
  'Code incorrect. Vérifiez que l’heure de votre téléphone est juste.':
    'Incorrect code. Check that your phone’s clock is correct.',
  'Mot de passe incorrect': 'Incorrect password',
  'La double authentification n’est pas activée': 'Two-factor authentication is not enabled',
  // Utilisateurs
  'Nom d’utilisateur invalide : 3 à 32 caractères parmi a-z, 0-9, « . », « _ » et « - »':
    'Invalid username: 3 to 32 characters among a-z, 0-9, “.”, “_” and “-”',
  'Ce nom d’utilisateur est déjà pris': 'This username is already taken',
  'Utilisateur introuvable': 'User not found',
  'Vous ne pouvez pas retirer vos propres droits ni désactiver votre compte':
    'You cannot remove your own rights or disable your own account',
  'Vous ne pouvez pas supprimer votre propre compte': 'You cannot delete your own account',
  'Il doit rester au moins un administrateur actif': 'At least one active administrator must remain',
  'qBittorrent est indisponible : impossible de supprimer les torrents de ce compte':
    'qBittorrent is unavailable: the torrents of this account cannot be deleted',
  // Torrents et trackers
  'Torrent introuvable': 'Torrent not found',
  'Identifiant de torrent invalide': 'Invalid torrent identifier',
  'qBittorrent est momentanément indisponible': 'qBittorrent is temporarily unavailable',
  'Requête multipart attendue': 'Multipart request expected',
  'Lien invalide : seuls les liens magnet (magnet:?xt=urn:btih:…) sont acceptés':
    'Invalid link: only magnet links (magnet:?xt=urn:btih:…) are accepted',
  'Ajoutez au moins un lien magnet ou un fichier .torrent': 'Add at least one magnet link or .torrent file',
  '50 torrents maximum par ajout': '50 torrents maximum per addition',
  'Quota de stockage atteint : supprimez des torrents pour en ajouter de nouveaux':
    'Storage quota reached: delete torrents to add new ones',
  'Ce fichier .torrent est invalide ou corrompu': 'This .torrent file is invalid or corrupted',
  'qBittorrent a refusé ces torrents (déjà présents ou invalides)':
    'qBittorrent rejected these torrents (already present or invalid)',
  'Les sources DHT, PeX et LSD ne sont pas modifiables': 'The DHT, PeX and LSD sources cannot be edited',
  'Ce tracker est déjà présent sur ce torrent': 'This tracker is already on this torrent',
  'Tracker introuvable : la liste a changé entre-temps, rechargez-la':
    'Tracker not found: the list has changed in the meantime, reload it',
  'Nouvelle URL requise': 'New URL required',
  'Saisissez au moins 3 caractères à rechercher': 'Enter at least 3 characters to search for',
  // Raisons de refus d'une URL de tracker
  'URL vide': 'empty URL',
  'URL invalide': 'invalid URL',
  'URL trop longue (2048 caractères maximum)': 'URL too long (2048 characters maximum)',
  'l’URL ne doit contenir ni espace ni « | »': 'the URL must not contain spaces or “|”',
  'protocole non pris en charge (http, https, udp ou wss)': 'unsupported protocol (http, https, udp or wss)',
  'nom d’hôte invalide': 'invalid host name',
  'nom d’hôte manquant': 'missing host name',
  'adresse locale ou privée refusée': 'local or private address refused',
  'nom d’hôte non public refusé': 'non-public host name refused',
  'nom d’hôte local refusé': 'local host name refused',
  // Fichiers et partages
  'Chemin requis': 'Path required',
  'Chemin hors de votre espace': 'Path outside of your space',
  'Fichier ou dossier introuvable': 'File or folder not found',
  'Ce chemin n’est pas un dossier': 'This path is not a folder',
  'Ce chemin n’est pas un fichier': 'This path is not a file',
  'Fichier de sous-titres invalide': 'Invalid subtitle file',
  'Dossier trop volumineux pour une archive': 'Folder too large for an archive',
  'Ce dossier ne peut pas être supprimé': 'This folder cannot be deleted',
  'Lien invalide': 'Invalid link',
  'Lien introuvable': 'Link not found',
  'Ce lien de partage n’existe pas ou a expiré': 'This share link does not exist or has expired',
  'Le fichier partagé n’existe plus': 'The shared file no longer exists',
  'Les liens de partage sont désactivés sur ce serveur': 'Share links are disabled on this server',
  'Impossible de partager la racine': 'The root folder cannot be shared',
  'Ce lien a atteint son nombre maximal de téléchargements': 'This link has reached its maximum number of downloads',
  // Notifications
  'URL de notification invalide': 'Invalid notification URL',
  'Seules les adresses http(s) sont acceptées': 'Only http(s) addresses are accepted',
  'Adresse de notification requise': 'Notification address required',
  'Indiquez l’URL complète du sujet ntfy (ex. https://ntfy.sh/mon-sujet)':
    'Enter the full ntfy topic URL (e.g. https://ntfy.sh/my-topic)',
  'URL de webhook Discord invalide': 'Invalid Discord webhook URL',
  'Jeton du bot Telegram invalide': 'Invalid Telegram bot token',
  'Identifiant de conversation Telegram invalide': 'Invalid Telegram chat ID',
  'Choisissez un canal de notification': 'Choose a notification channel',
  // Passkeys
  'La vérification a expiré. Réessayez.': 'The verification has expired. Try again.',
  'Réponse de la passkey illisible': 'Unreadable passkey response',
  'Réponse de la passkey inattendue': 'Unexpected passkey response',
  'Réponse de la passkey incomplète': 'Incomplete passkey response',
  'Passkey utilisée depuis une autre adresse que le panneau': 'Passkey used from another address than the panel',
  'Passkey utilisée depuis un cadre d’un autre site': 'Passkey used from a frame of another site',
  'Données d’authentificateur invalides': 'Invalid authenticator data',
  'Passkey créée pour un autre site': 'Passkey created for another site',
  'Présence de l’utilisateur non confirmée': 'User presence not confirmed',
  'Vérification de l’utilisateur (biométrie ou code) exigée': 'User verification (biometrics or PIN) required',
  'Identifiant de passkey invalide': 'Invalid passkey identifier',
  'Clé publique de la passkey illisible': 'Unreadable passkey public key',
  'Clé publique de la passkey invalide': 'Invalid passkey public key',
  'Type de passkey non pris en charge': 'Unsupported passkey type',
  'Clé RSA trop courte': 'RSA key too short',
  'Type d’identifiant inattendu': 'Unexpected credential type',
  'Identifiant de passkey incohérent': 'Inconsistent passkey identifier',
  'Signature de la passkey invalide': 'Invalid passkey signature',
  'Compteur de la passkey incohérent : elle a peut-être été copiée':
    'Inconsistent passkey counter: it may have been copied',
  'Passkeys indisponibles : PUBLIC_URL n’est pas défini': 'Passkeys unavailable: PUBLIC_URL is not set',
  'Cette passkey est déjà enregistrée': 'This passkey is already registered',
  'Passkey introuvable': 'Passkey not found',
  'Passkey inconnue : elle a peut-être été supprimée du panneau':
    'Unknown passkey: it may have been removed from the panel',
  'Passkey invalide': 'Invalid passkey',
  'Nom requis': 'Name required',
  'Encodage invalide': 'Invalid encoding',
  // RSS
  'Nom invalide (1 à 64 caractères)': 'Invalid name (1 to 64 characters)',
  'Nom de flux invalide (1 à 64 caractères)': 'Invalid feed name (1 to 64 characters)',
  'Nom de règle invalide (1 à 64 caractères)': 'Invalid rule name (1 to 64 characters)',
  'Expression régulière invalide': 'Invalid regular expression',
  'Vous avez déjà un flux de ce nom': 'You already have a feed with this name',
  'Vous suivez déjà ce flux': 'You already follow this feed',
  'Flux introuvable': 'Feed not found',
  'Règle introuvable': 'Rule not found',
  'Article introuvable ou sans lien de téléchargement': 'Article not found or without a download link',
  'Quota de stockage atteint : libérez de l’espace avant d’activer une règle':
    'Storage quota reached: free up space before enabling a rule',
  'seules les adresses http(s) sont acceptées': 'only http(s) addresses are accepted',
  'Une règle porte déjà ce nom': 'A rule with this name already exists',
  'nom d’hôte introuvable': 'host name not found',
  'délai dépassé': 'timed out',
  'fichier trop volumineux': 'file too large',
  'ce n’est pas un fichier .torrent': 'not a .torrent file',
  'trop de redirections': 'too many redirects',
  // qBittorrent
  'qBittorrent a temporairement banni le panneau après trop d’échecs d’authentification':
    'qBittorrent temporarily banned the panel after too many authentication failures',
  'qBittorrent a refusé les identifiants du panneau (QBT_USERNAME / QBT_PASSWORD)':
    'qBittorrent rejected the panel credentials (QBT_USERNAME / QBT_PASSWORD)',
  'qBittorrent n’a pas renvoyé de cookie de session': 'qBittorrent did not return a session cookie',
};

/** Messages composés : la partie variable est conservée, les sous-messages sont traduits. */
const PATTERNS: [RegExp, (match: RegExpExecArray) => string][] = [
  [
    /^Trop de tentatives\. Réessayez dans (\d+) minutes?\.$/,
    (m) => `Too many attempts. Try again in ${m[1]} minute${m[1] === '1' ? '' : 's'}.`,
  ],
  [/^« (.+) » n’est pas un fichier \.torrent valide$/s, (m) => `“${m[1]}” is not a valid .torrent file`],
  [
    /^Lien magnet refusé, (tracker|source) « (.+) » : (.+)$/s,
    (m) => `Magnet link refused, ${m[1]} “${m[2]}”: ${translate(m[3]!, 'en')}`,
  ],
  [/^Tracker refusé \((.+)\) : (.+)$/s, (m) => `Tracker refused (${m[1]}): ${translate(m[2]!, 'en')}`],
  [
    /^Le remplacement produirait (\d+) URL invalide\(s\) : (.+)$/s,
    (m) => `The replacement would produce ${m[1]} invalid URL(s): ${translate(m[2]!, 'en')}`,
  ],
  [/^qBittorrent a répondu (\d+)$/, (m) => `qBittorrent responded ${m[1]}`],
  [/^Envoi impossible : (.+)$/s, (m) => `Sending failed: ${m[1]}`],
  [/^(\d+) passkeys au maximum par compte$/, (m) => `${m[1]} passkeys at most per account`],
  [/^Flux refusé : (.+)$/s, (m) => `Feed refused: ${translate(m[1]!, 'en')}`],
  [/^Flux introuvable : (.+)$/s, (m) => `Feed not found: ${m[1]}`],
  [/^Lien refusé : (.+)$/s, (m) => `Link refused: ${translate(m[1]!, 'en')}`],
  [
    /^Téléchargement du fichier \.torrent impossible : (.+)$/s,
    (m) => `Could not download the .torrent file: ${translate(m[1]!, 'en')}`,
  ],
  [/^qBittorrent injoignable \((.*)\)$/s, (m) => `qBittorrent unreachable (${m[1]})`],
  [/^qBittorrent : (.+)$/s, (m) => `qBittorrent: ${translate(m[1]!, 'en')}`],
  // Erreur de validation : « message (champ) ».
  [/^(.+) \(([\w.]+)\)$/s, (m) => `${translate(m[1]!, 'en')} (${m[2]})`],
];

/** Traduit un message de l'API dans la langue demandée (inchangé en français). */
export function translate(message: string, lang: Lang): string {
  if (lang === 'fr') return message;
  const exact = EXACT[message];
  if (exact) return exact;
  for (const [pattern, render] of PATTERNS) {
    const match = pattern.exec(message);
    if (match) return render(match);
  }
  return message;
}
