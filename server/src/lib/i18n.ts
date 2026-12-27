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
  // Jetons d'accès
  'Nom trop long (60 caractères maximum)': 'Name too long (60 characters maximum)',
  'Choisissez au moins un usage': 'Choose at least one use',
  'Les métriques sont réservées aux administrateurs': 'Metrics are reserved for administrators',
  'Jeton introuvable': 'Token not found',
  'Identifiant invalide': 'Invalid identifier',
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
  'Format de sous-titres non pris en charge': 'Unsupported subtitle format',
  'Fichier de sous-titres invalide': 'Invalid subtitle file',
  'Dossier trop volumineux pour une archive': 'Folder too large for an archive',
  'Ce dossier ne peut pas être supprimé': 'This folder cannot be deleted',
  'Lien invalide': 'Invalid link',
  'Lien introuvable': 'Link not found',
  'Ce lien de partage n’existe pas ou a expiré': 'This share link does not exist or has expired',
  'Le fichier partagé n’existe plus': 'The shared file no longer exists',
  'Les liens de partage sont désactivés sur ce serveur': 'Share links are disabled on this server',
  'Nom invalide': 'Invalid name',
  'Un fichier ou un dossier porte déjà ce nom': 'A file or folder with this name already exists',
  'Plusieurs torrents partagent ces fichiers': 'Several torrents share these files',
  'Ce dossier ne peut pas être renommé': 'This folder cannot be renamed',
  'Ce dossier ne peut pas être déplacé': 'This folder cannot be moved',
  'Un dossier ne peut pas être déplacé dans lui-même': 'A folder cannot be moved into itself',
  'Ce fichier fait partie d’un torrent : déplacez le torrent entier':
    'This file is part of a torrent: move the whole torrent',
  'Un torrent ne peut pas changer de propriétaire': 'A torrent cannot change owner',
  'qBittorrent n’a pas pu renommer ces fichiers': 'qBittorrent could not rename these files',
  'qBittorrent n’a pas pu déplacer ces fichiers': 'qBittorrent could not move these files',
  'Impossible de partager la racine': 'The root folder cannot be shared',
  'Ce lien a atteint son nombre maximal de téléchargements': 'This link has reached its maximum number of downloads',
  // Extraction d'archives
  "L'extraction d'archives n'est pas disponible sur ce serveur": 'Archive extraction is not available on this server',
  'Ce fichier n’est pas une archive prise en charge (RAR, ZIP, 7z ou TAR)':
    'This file is not a supported archive (RAR, ZIP, 7z or TAR)',
  "Cette archive est déjà en cours d'extraction": 'This archive is already being extracted',
  'Archive introuvable': 'Archive not found',
  'Archive protégée par un mot de passe': 'Password-protected archive',
  'Archive incomplète': 'Incomplete archive',
  'Archive illisible ou endommagée': 'Unreadable or damaged archive',
  'Archive vide': 'Empty archive',
  'Espace disque insuffisant pour extraire cette archive': 'Not enough disk space to extract this archive',
  'Quota de stockage insuffisant pour extraire cette archive': 'Not enough storage quota to extract this archive',
  'Extraction impossible': 'Extraction failed',
  // Lecture et conversion
  "La conversion des vidéos n'est pas disponible sur ce serveur": 'Video conversion is not available on this server',
  'Trop de vidéos sont converties en même temps : réessayez':
    'Too many videos are being converted at the same time: try again',
  'Ce fichier est illisible ou endommagé': 'This file is unreadable or damaged',
  'Piste audio introuvable': 'Audio track not found',
  // Jellyfin et Plex
  'Adresse du serveur multimédia invalide': 'Invalid media server address',
  'Clé d’API requise': 'API key required',
  'Choisissez Jellyfin ou Plex': 'Choose Jellyfin or Plex',
  'serveur injoignable': 'server unreachable',
  'clé d’API refusée': 'API key rejected',
  // Invitations et étiquettes
  'Invitation introuvable': 'Invitation not found',
  'Cette invitation n’existe pas, a expiré ou a déjà servi':
    'This invitation does not exist, has expired or has already been used',
  'Note trop longue (80 caractères maximum)': 'Note too long (80 characters maximum)',
  'Étiquette invalide (1 à 40 caractères, sans virgule)': 'Invalid label (1 to 40 characters, without commas)',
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
  // Mises à jour
  'L’assistant de mise à jour n’est pas installé sur le serveur': 'The update assistant is not installed on the server',
  'Une mise à jour est déjà en cours': 'An update is already in progress',
  'Aucune nouvelle version à installer': 'No new version to install',
  'Une mise à jour a déjà été demandée': 'An update has already been requested',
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
  // Limites de débit
  'Débit minimal : 8 Ko/s': 'Minimum speed: 8 KB/s',
  'Débit maximal : 10 Go/s': 'Maximum speed: 10 GB/s',
  // Sauvegardes
  'Sauvegarde introuvable': 'Backup not found',
  'Ce fichier n’est pas une sauvegarde Nimbus': 'This file is not a Nimbus backup',
  'Sauvegarde endommagée': 'Damaged backup',
  'Sauvegarde faite par une version plus récente de Nimbus : mettez d’abord à jour':
    'Backup made by a newer version of Nimbus: update first',
  'Cette sauvegarde ne contient aucun administrateur actif': 'This backup contains no active administrator',
  'Fichier trop volumineux (100 Mo maximum)': 'File too large (100 MB maximum)',
  'Choisissez un fichier de sauvegarde': 'Choose a backup file',
  // Création de .torrent
  'Choisissez un fichier ou un dossier': 'Choose a file or a folder',
  'Deux créations au plus en même temps : patientez': 'Two creations at most at the same time: please wait',
  'Créer des torrents demande qBittorrent 5 ou plus récent': 'Creating torrents requires qBittorrent 5 or later',
  'qBittorrent crée déjà trop de torrents': 'qBittorrent is already creating too many torrents',
  'Le .torrent n’est pas encore prêt': 'The .torrent is not ready yet',
  'Création introuvable': 'Creation not found',
  'tâche disparue de qBittorrent': 'task vanished from qBittorrent',
  'création impossible': 'creation failed',
  // Règles de partage
  'Indiquez un ratio ou une durée de partage': 'Enter a ratio or a seeding time',
  // Envoi vers le cloud
  "L'envoi vers le cloud n'est pas activé sur ce serveur": 'Cloud upload is not enabled on this server',
  "Aucun stockage cloud n'est configuré": 'No cloud storage is configured',
  "Le téléchargement n'est pas terminé": 'The download is not finished',
  "Les fichiers de ce torrent sont hors de l'espace de l'utilisateur":
    "This torrent's files are outside the user's space",
  'Fichiers introuvables': 'Files not found',
  'Fichiers introuvables (torrent supprimé ?)': 'Files not found (torrent deleted?)',
  "Ce torrent est déjà en cours d'envoi": 'This torrent is already being uploaded',
  'Envoi introuvable': 'Upload not found',
  'Cet envoi est déjà terminé': 'This upload has already finished',
  "Suivi interrompu (rclone a redémarré) : relancez l'envoi": 'Tracking interrupted (rclone restarted): upload again',
  'Échec de la copie': 'Copy failed',
  'Nom de remote invalide': 'Invalid remote name',
  'Dossier invalide': 'Invalid folder',
  'rclone refuse les identifiants (RCLONE_RC_PASS)': 'rclone rejected the credentials (RCLONE_RC_PASS)',
  // Notifications push
  'Abonnement push invalide': 'Invalid push subscription',
  'Abonnement push déjà utilisé': 'Push subscription already in use',
  "Cet appareil n'est pas abonné": 'This device is not subscribed',
  "Le navigateur a retiré l'abonnement : réactivez les notifications":
    'The browser removed the subscription: turn notifications on again',
  'Clé invalide': 'Invalid key',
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
  [
    /^Ce dossier contient des torrents \((.+)\) : rangez-les un par un$/s,
    (m) => `This folder contains torrents (${m[1]}): organize them one by one`,
  ],
  [/^Connexion impossible : (.+)$/s, (m) => `Connection failed: ${translate(m[1]!, 'en')}`],
  [/^Envoi impossible : (.+)$/s, (m) => `Sending failed: ${m[1]}`],
  [/^(\d+) passkeys au maximum par compte$/, (m) => `${m[1]} passkeys at most per account`],
  [/^(\d+) jetons au maximum par compte$/, (m) => `${m[1]} tokens at most per account`],
  [/^Flux refusé : (.+)$/s, (m) => `Feed refused: ${translate(m[1]!, 'en')}`],
  [/^Flux introuvable : (.+)$/s, (m) => `Feed not found: ${m[1]}`],
  [/^Lien refusé : (.+)$/s, (m) => `Link refused: ${translate(m[1]!, 'en')}`],
  [
    /^Téléchargement du fichier \.torrent impossible : (.+)$/s,
    (m) => `Could not download the .torrent file: ${translate(m[1]!, 'en')}`,
  ],
  [/^qBittorrent injoignable \((.*)\)$/s, (m) => `qBittorrent unreachable (${m[1]})`],
  [/^qBittorrent : (.+)$/s, (m) => `qBittorrent: ${translate(m[1]!, 'en')}`],
  [/^Remote rclone inconnu : (.+)$/s, (m) => `Unknown rclone remote: ${m[1]}`],
  [/^rclone injoignable \((.*)\)$/s, (m) => `rclone unreachable (${m[1]})`],
  [/^rclone a répondu (\d+)$/, (m) => `rclone responded ${m[1]}`],
  [/^rclone : (.+)$/s, (m) => `rclone: ${translate(m[1]!, 'en')}`],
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
