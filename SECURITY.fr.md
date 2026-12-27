# Sécurité de Nimbus

🇬🇧 [English](SECURITY.md) · 🇫🇷 **Français**

Ce document décrit le modèle de menace de Nimbus, les protections en place, et les
responsabilités de l'exploitant.

## Modèle de menace

| Acteur | Capacité supposée | Objectif à empêcher |
|---|---|---|
| Visiteur anonyme sur Internet | Peut joindre le reverse proxy | Accéder au panneau, à qBittorrent, aux fichiers ; deviner des mots de passe ou des liens de partage |
| Site tiers malveillant | Peut faire exécuter du code au navigateur d'un utilisateur connecté | Agir à sa place (CSRF), l'encadrer (clickjacking) |
| Utilisateur authentifié non administrateur | Possède un compte ordinaire | Lire ou modifier les données d'un autre utilisateur, s'élever en administrateur, atteindre le réseau interne ou le système de fichiers hors de son espace |
| Contenu malveillant | Fichier piégé dans un torrent (HTML, SVG, lien symbolique…) | Exécuter du script sur l'origine du panneau, lire des fichiers hors de l'espace |
| Fuite de la base de données | Copie de `nimbus.db` | Récupérer des mots de passe, des secrets 2FA ou des liens de partage exploitables |

Hors périmètre : la compromission du serveur hôte ou du démon Docker, et un
administrateur malveillant (il a, par conception, accès à tout).

## Mesures en place

### Réseau et conteneurs

- La WebUI de qBittorrent **n'est jamais publiée**. Seul le panneau la joint, sur le réseau
  Docker `backend` déclaré `internal` (sans accès Internet). Il s'authentifie avec un
  compte dédié (empreinte PBKDF2-SHA512 écrite dans `qBittorrent.conf` par un conteneur
  d'initialisation).
- Le panneau écoute sur `127.0.0.1` : il n'est joignable qu'à travers le reverse proxy TLS.
- Le conteneur du panneau tourne avec un utilisateur non privilégié, un système de
  fichiers racine en lecture seule, `cap_drop: ALL`, `no-new-privileges` et une limite
  mémoire. Le conteneur d'initialisation n'a aucun réseau.
- UPnP désactivé, protection SSRF de libtorrent activée (`ssrf_mitigation`).
- Option VPN avec coupe-circuit (Gluetun) : sans tunnel, qBittorrent n'a aucun accès réseau.
- Option WARP (client Cloudflare officiel) : coupe-circuit nftables par uid — seul le démon
  WARP (root) peut sortir hors tunnel, qBittorrent (uid 1000) jamais — et qBittorrent lié à
  l'interface du tunnel. L'état du tunnel est vérifié toutes les 30 s et affiché dans le
  panneau (les adresses ne sont montrées qu'aux administrateurs).
- Option cloud (rclone) : son API n'est jamais publiée, seul le panneau la joint sur le réseau
  `backend`, avec un mot de passe généré (`RCLONE_RC_PASS`). Les téléchargements y sont
  montés en lecture seule ; mêmes durcissements que le panneau (lecture seule, aucune
  capacité, utilisateur non privilégié).

### Authentification

- Mots de passe hachés en **Argon2id** (64 Mio, 3 passes, 4 voies : 2e recommandation de
  la RFC 9106) au format PHC, avec ré-hachage automatique si les paramètres évoluent.
- Politique de mots de passe inspirée du NIST SP 800-63B : 10 caractères minimum, pas de
  règles de composition, refus des mots de passe courants ou contenant l'identifiant.
- Réponse identique et durée constante, que le compte existe ou non (vérification
  factice) : pas d'énumération des comptes.
- **Double authentification TOTP** (RFC 6238), tolérance de ±30 s, **anti-rejeu** (un
  code déjà utilisé est refusé), 10 codes de secours à usage unique stockés hachés.
- **Passkeys (WebAuthn)**, vérifiées par le serveur lui-même, sans bibliothèque tierce :
  ES256, EdDSA et RS256, passkeys découvrables, attestation non demandée. La vérification
  de l'utilisateur (biométrie ou code de l'appareil) est exigée à la création et à chaque
  connexion : une passkey vaut donc à elle seule deux facteurs et remplace le mot de passe
  comme le code 2FA. Le serveur vérifie le défi (aléatoire, à usage unique, valable
  5 minutes pour créer une passkey et 10 minutes pour se connecter), l'origine
  (`PUBLIC_URL` : un site d'hameçonnage ne peut pas s'en servir), l'empreinte du RP ID, les
  indicateurs de présence et de vérification, et la signature. Un compteur de signatures
  qui ne progresse pas est refusé (authentificateur cloné). Ajouter une passkey exige le
  mot de passe actuel, seule la clé publique est enregistrée, et chaque utilisateur en a
  20 au plus. Les passkeys sont désactivées tant que `PUBLIC_URL` n'est pas défini.
  Réinitialiser la 2FA (administrateur ou CLI) retire aussi les passkeys de l'utilisateur,
  et les connexions par passkey refusées comptent dans la limite par IP.
- Limitation des tentatives : 10 échecs par IP en 15 minutes et 20 échecs par compte en
  une heure entraînent un blocage de 15 minutes. Chaque défi 2FA accepte 5 essais au plus
  et expire après 5 minutes. Un limiteur global s'y ajoute (20 requêtes par minute sur les
  routes d'authentification).
- Mot de passe initial temporaire : l'API reste bloquée tant qu'il n'a pas été changé.

### Sessions

- Sessions côté serveur. Le cookie ne contient qu'un jeton aléatoire de 256 bits ; la base
  n'en stocke que l'empreinte SHA-256.
- Cookie `__Host-nimbus_session` : `Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/`, sans
  `Domain` (il ne peut pas être posé ni écrasé par un sous-domaine).
- Double expiration : inactivité (24 h) et durée absolue (7 jours), réglables.
- Nouveau jeton à chaque connexion (pas de fixation de session). Déconnexion côté serveur.
- Changer de mot de passe, activer la 2FA, désactiver ou rétrograder un compte révoque les
  autres sessions concernées. Chaque utilisateur peut lister et révoquer ses sessions.

### Requêtes inter-sites et navigateur

- **CSRF**, trois barrières : cookie `SameSite=Strict`, contrôle de `Sec-Fetch-Site` et de
  l'en-tête `Origin` par rapport à `PUBLIC_URL`, et en-tête personnalisé
  `X-Nimbus-Request` obligatoire. Un formulaire tiers ne peut pas l'envoyer, et une requête
  inter-origines serait bloquée par le pré-vol CORS, qui n'est pas activé.
- **CSP stricte** : `default-src 'self'`, `script-src 'self'` et `style-src 'self'` sans
  `unsafe-inline` (le script d'initialisation du thème est un fichier externe),
  `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`.
- HSTS (2 ans) en HTTPS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy` et
  `Cross-Origin-Resource-Policy`, `Permissions-Policy` restrictive.
- `noindex` et `robots.txt` : la seedbox n'est pas indexée par les moteurs de recherche.

### Fichiers

- **Confinement des chemins** : normalisation lexicale, puis vérification après
  résolution des liens symboliques (`realpath`). Un utilisateur ne sort jamais de
  `users/<nom>`. Les liens symboliques pointant hors de l'espace sont ignorés.
- **Aucun contenu actif servi en ligne** : seuls les médias d'une liste blanche (vidéo,
  audio, images matricielles) et le texte, forcé en `text/plain`, sont affichés dans le
  navigateur. Le HTML, le SVG, le XML, le JavaScript et le PDF sont toujours téléchargés
  (`application/octet-stream`). Toute réponse contenant un fichier utilisateur porte en
  outre `Content-Security-Policy: sandbox` et `nosniff`.
- Les noms de fichiers sont encodés selon la RFC 6266 (pas d'injection d'en-têtes).

### Torrents et réseau interne

- Depuis l'interface, seuls les liens magnet et les fichiers `.torrent` sont acceptés : une
  URL http(s) ferait télécharger à qBittorrent une ressource arbitraire depuis le réseau
  interne (SSRF).
- **URL de trackers contrôlées** : qBittorrent contacte les trackers depuis le serveur et
  accepte n'importe quelle chaîne. Le panneau n'autorise que `http`, `https`, `udp` et
  `ws(s)` vers des hôtes publics. Adresses de bouclage, privées, CGNAT et lien-local, noms
  sans domaine (`app`, `qbittorrent`, `localhost`) et suffixes locaux sont refusés. Les
  formes déguisées (`127.1`, IP décimale ou hexadécimale, IPv6 mappée) sont normalisées
  avant contrôle. La même règle s'applique aux trackers et sources des liens magnet.
- Les passkeys des URL d'annonce sont masquées à l'écran (4 derniers caractères). Les
  remplacements en lot ne journalisent que des compteurs, jamais les URL.
- Fichiers `.torrent` limités à 10 Mo (50 par envoi), structure vérifiée.
- Chaque action sur un torrent est contrôlée **auprès de qBittorrent** (source de vérité) :
  le torrent doit appartenir à la catégorie de l'utilisateur. Un torrent d'autrui répond
  « introuvable » et non « interdit », pour ne rien révéler.
- Les réglages de qBittorrent modifiables depuis le panneau forment une liste blanche
  stricte : la WebUI, le port et les chemins ne sont pas exposés.
- Un lien magnet ouvert avec le panneau (gestionnaire de liens, partage vers l'application
  installée) pré-remplit seulement la fenêtre d'ajout : rien n'est ajouté sans confirmation.

### Flux RSS

- **Cloisonnement** : les flux d'un utilisateur sont rangés dans son propre dossier RSS de
  qBittorrent, et leur URL porte l'ancre `#nimbus-<utilisateur>` (jamais envoyée au site).
  Une règle ne peut viser que les flux de son propriétaire et télécharge dans sa catégorie
  et son dossier, exactement comme un ajout manuel.
- **Téléchargements faits par le panneau, jamais par le téléchargeur automatique de
  qBittorrent**, qui suivrait le lien d'un article sans contrôle. qBittorrent lit les flux et
  calcule les correspondances ; le panneau vérifie chaque lien (manuel ou automatique) avant
  de l'ajouter : liens magnet et trackers publics, et lien `.torrent` résolu uniquement en
  adresses publiques, la réponse DNS étant vérifiée au moment de la connexion (pas de
  changement d'adresse possible, des noms comme `127.0.0.1.nip.io` sont refusés) et chaque
  redirection revalidée. En mode direct, le panneau télécharge lui-même le fichier (10 Mo et
  20 s au plus) ; avec WARP ou un VPN, qBittorrent le télécharge par le tunnel, pour que l'IP
  du serveur reste masquée.
- **Pare-feu WARP** : qBittorrent ne peut ouvrir aucune connexion vers les réseaux Docker
  (panneau, passerelle de l'hôte), seulement répondre au panneau. Même une redirection ne
  peut pas atteindre le réseau interne.
- Risque résiduel, modes direct et VPN : les flux (et, avec un VPN, les liens `.torrent`)
  sont lus par qBittorrent, qui suit les redirections. Un flux malveillant pourrait lui faire
  envoyer une requête GET « à l'aveugle » vers une adresse interne (la réponse n'est affichée
  que si c'est un flux RSS valide). Les adresses elles-mêmes doivent se résoudre en IP
  publiques. L'option WARP écarte complètement ce risque, grâce à son pare-feu.
- **Quota et comptes désactivés** : les règles automatiques d'un utilisateur qui a atteint
  son quota sont désactivées (et ne peuvent pas être réactivées tant qu'il le dépasse) ;
  désactiver un compte désactive ses règles, et rien n'est téléchargé pour un compte
  désactivé.
- Les expressions régulières sont validées avant d'être transmises à qBittorrent. La
  suppression d'un compte supprime ses flux et ses règles.

### Liens de partage

- Jetons de 256 bits, impossibles à deviner. La base stocke leur empreinte pour la
  recherche, et une copie chiffrée en AES-256-GCM pour pouvoir recopier le lien.
- Expiration, nombre maximal de téléchargements (compteur atomique) et révocation
  immédiate. Le droit d'accès est revérifié à chaque téléchargement : propriétaire
  toujours actif, chemin toujours dans son espace.
- Les jetons sont masqués dans les journaux. Limiteur dédié : 60 requêtes par minute et
  par IP.

### Invitations

- Réservées aux administrateurs. Liens de 256 bits à usage unique, valables 30 jours au plus et
  révocables ; stockés hachés, avec une copie chiffrée, et masqués dans les journaux, comme les
  liens de partage.
- Le compte créé est toujours un compte ordinaire, aux limites fixées par l'administrateur. Le
  lien cesse de fonctionner si son auteur est désactivé ou n'est plus administrateur.

### Conversion des vidéos et archives

- FFmpeg et 7-Zip traitent des fichiers venus de torrents, donc non fiables. Ils tournent dans
  le conteneur du panneau (sans privilège, système en lecture seule, aucune capacité), sans
  shell et sans les variables d'environnement du panneau (`APP_SECRET`, mots de passe).
- Risque résiduel : ils tournent sous le même utilisateur que le panneau. Une faille de l'un
  d'eux, exploitée par un fichier piégé, donnerait accès à ce que le panneau peut lire, mais pas
  à l'hôte. Gardez l'image à jour ; `MEDIA_CONVERSION=false` désactive la conversion.
- FFmpeg n'ouvre que des fichiers locaux, et seulement de vrais conteneurs audio et vidéo : une
  liste de lecture déguisée en vidéo ne peut pas lui faire lire d'autres fichiers ni contacter
  une adresse. Les conversions sont limitées en nombre et s'arrêtent avec la lecture.
- Une archive est extraite dans un dossier caché, débarrassée des liens symboliques et des
  fichiers spéciaux, puis mise en place sans rien écraser. L'espace libre et le quota de
  l'utilisateur sont vérifiés avant. 7-Zip est le binaire officiel, vérifié par son empreinte.

### Serveur multimédia

- Adresse et clé réglées par les administrateurs ; la clé est chiffrée au repos, jamais renvoyée
  à l'interface ni envoyée à une autre adresse que la sienne, et les redirections sont refusées.

### Applications et jetons d'accès

- Les applications (Sonarr, Radarr…, métriques Prometheus) n'utilisent jamais le mot de passe
  du compte, protégé par la double authentification, mais un **jeton personnel** : créé après
  confirmation du mot de passe, affiché une seule fois, seule son empreinte SHA-256 est
  stockée. Chaque jeton a un usage limité (applications ou métriques), une expiration au
  choix, et se révoque d'un clic ; sa dernière utilisation (date, IP) est affichée.
- Un jeton refusé compte comme un échec de connexion (même limiteur par IP, même alerte) ;
  un compte désactivé ou dont le mot de passe doit être changé n'a plus d'accès par jeton.
- L'API compatible qBittorrent ne donne accès qu'aux torrents du compte ; les catégories des
  applications restent des sous-dossiers de son espace, et les ajouts suivent les règles de
  l'interface (quota, liens vérifiés contre la SSRF, journal d'audit).
- Les métriques (`/metrics`) sont réservées aux jetons d'usage « métriques », que seuls les
  administrateurs peuvent créer, et ne contiennent que des nombres : aucun nom de torrent, de
  fichier ni adresse IP.

### Sauvegardes

- Réservées aux administrateurs. Fichiers en permissions `600` dans un dossier `700` : ils
  contiennent les empreintes des mots de passe et les secrets chiffrés.
- Télécharger ou restaurer une sauvegarde demande de confirmer son mot de passe (tentatives
  limitées) et est consigné au journal d'audit, signalé comme sensible.
- Une base restaurée est d'abord vérifiée (intégrité SQLite, version du schéma, présence d'un
  administrateur actif) ; la base remplacée est sauvegardée avant. La restauration s'applique
  au redémarrage, avant l'ouverture de la base.

### Secrets au repos

- Secrets TOTP, jetons de partage, réglages de notification (URL de webhook, jeton de bot
  Telegram, jeton ntfy) et clé privée des notifications push (VAPID) chiffrés en
  **AES-256-GCM** avec une clé dérivée d'`APP_SECRET`
  (HKDF-SHA256) : une fuite de la base seule ne les expose pas. Les secrets de
  notification ne sont jamais renvoyés à l'interface.
- Base SQLite et `.env` en permissions `600`.

### Notifications

- Configurées par les administrateurs uniquement. Un envoi qui échoue est journalisé sans
  bloquer l'action qui l'a déclenché ; les redirections sont refusées.
- Discord : mentions désactivées (`allowed_mentions`), pour qu'un nom de torrent ou un
  identifiant saisi à la connexion contenant « @everyone » ne notifie personne.
- Alerte « connexions bloquées » quand le limiteur bloque une IP ou un compte après trop
  d'échecs : signe probable d'une tentative d'intrusion.
- Notifications push : chiffrées de bout en bout pour l'appareil (RFC 8291) ; le service push
  du navigateur ne voit qu'un message chiffré, signé par la clé VAPID du serveur (RFC 8292).
  Chacun ne reçoit que ses propres torrents, les alertes du serveur ne vont qu'aux
  administrateurs. Le panneau n'envoie qu'à des adresses https publiques (résolution DNS
  vérifiée à la connexion, sans redirection) ; un abonnement ne change de compte qu'avec les
  mêmes clés, et la déconnexion désabonne l'appareil.

### Envoi vers le cloud

- Destination choisie par les administrateurs parmi les remotes configurés dans rclone ; les
  identifiants des stockages restent dans la configuration de rclone, jamais dans le panneau.
- Les chemins copiés sont calculés par le serveur à partir du torrent (dans l'espace de son
  propriétaire) : un utilisateur ne peut ni envoyer les fichiers d'un autre, ni choisir la
  source ou la destination.

### Mises à jour

- Le panneau n'a jamais accès à Docker. Le clic d'un administrateur (protégé contre le CSRF)
  crée seulement un fichier de demande vide dans `data/app/updates` ; l'assistant de mise à
  jour tourne sur l'hôte, sous le propriétaire du dossier de Nimbus (root seulement si ce
  dossier appartient à root).
- L'assistant ignore ce que le panneau écrit : il lit lui-même la dernière version publiée sur
  GitHub (brouillons et préversions exclus), récupère le tag correspondant en HTTPS depuis le
  dépôt fixé dans `.env` (`UPDATE_REPO`, que le panneau ne peut pas modifier) et avance
  uniquement (`git merge --ff-only`) : les modifications locales ne sont jamais écrasées. Au
  pire, un panneau compromis pourrait déclencher la mise à jour vers la dernière version
  officielle.
- Base sauvegardée avant chaque mise à jour (permissions `600`), retour arrière automatique
  si la nouvelle version ne démarre pas, et une version qui a échoué n'est pas retentée
  automatiquement.
- Le panneau interroge `api.github.com` deux fois par jour : seule l'adresse IP du serveur
  est transmise. La vérification se coupe dans *Paramètres › Mises à jour*.

### Traçabilité

- Journal d'audit : connexions (réussies et échouées, méthode utilisée), changements de
  mot de passe et de 2FA, gestion des comptes, ajouts et suppressions de torrents et de
  fichiers, fichiers renommés, déplacés ou extraits, invitations, liens de partage, flux et règles RSS, réglages (notifications, règles de partage,
  sauvegardes, cloud), jetons d'accès créés ou révoqués, sauvegardes créées, téléchargées,
  supprimées ou restaurées, mises à jour demandées, installées ou échouées.
  Chaque entrée porte l'auteur, la cible et l'IP.
  Conservation configurable, 90 jours par défaut.
- Journaux applicatifs structurés (JSON). Cookies et en-têtes d'autorisation masqués.

### Qualité

- Validation de toutes les entrées par schémas (Zod), TypeScript strict.
- Tests automatisés de la sécurité : traversée de chemins, liens symboliques, CSRF,
  rejeu TOTP, codes de secours à usage unique, cloisonnement (fichiers et RSS),
  révocation des sessions, en-têtes, chiffrement authentifié, secrets de notification, jetons
  d'accès et cloisonnement de l'API compatible qBittorrent, vérification des sauvegardes,
  chiffrement Web Push (vecteur de la RFC 8291).
- Dépendances surveillées par Dependabot (npm, images Docker, actions GitHub) ; CI sur
  Node.js 24 et 26.

## Responsabilités de l'exploitant

1. **Toujours** placer le panneau derrière HTTPS et définir `PUBLIC_URL` en `https://`.
2. Activer la 2FA, au moins sur les comptes administrateurs.
3. Ouvrir dans le pare-feu uniquement 80, 443 et le port BitTorrent.
4. Sauvegarder `./data` et `.env` (qui contient `APP_SECRET`), hors du serveur.
5. Mettre à jour régulièrement : `git pull`, puis `docker compose up -d --build` (versions
   de Node.js, qBittorrent et du client WARP incluses).
6. Si le reverse proxy n'est pas sur la même machine, ou si des clients se connectent
   depuis un réseau privé, restreindre `TRUST_PROXY` à l'adresse exacte du proxy, pour que
   personne ne puisse usurper son IP via `X-Forwarded-For`.
7. Consulter régulièrement le journal d'audit (filtre « Échecs de connexion »), ou activer
   la notification « Connexions bloquées » (Paramètres › Notifications).

## Signaler une vulnérabilité

Merci de ne pas ouvrir de ticket public. Utilisez le **signalement privé de GitHub**
(onglet *Security* du dépôt › *Report a vulnerability*) en décrivant le problème, son
impact et les étapes pour le reproduire. Une première réponse est donnée sous 7 jours.
