<p align="center">
  <img src="docs/nimbus-logo.jpg" alt="Nimbus — Seedbox Solution, open source" width="560">
</p>

<p align="center">
  <img alt="Licence MIT" src="https://img.shields.io/badge/licence-MIT-2f81f7">
  <img alt="Node.js 26" src="https://img.shields.io/badge/Node.js-26-339933?logo=nodedotjs&logoColor=white">
  <img alt="qBittorrent 5.3" src="https://img.shields.io/badge/qBittorrent-5.3-2f67ba?logo=qbittorrent&logoColor=white">
  <img alt="Docker Compose" src="https://img.shields.io/badge/Docker-Compose-2496ed?logo=docker&logoColor=white">
  <a href="https://www.reddit.com/r/NimbusSeedbox/"><img alt="Communauté Reddit" src="https://img.shields.io/badge/Reddit-r%2FNimbusSeedbox-ff4500?logo=reddit&logoColor=white"></a>
</p>

<p align="center">
  🇬🇧 <a href="README.md">English</a> · 🇫🇷 <b>Français</b>
</p>

# Nimbus — seedbox privée, sécurisée et élégante

Nimbus est une seedbox auto-hébergée. Elle associe le moteur éprouvé **qBittorrent** à un
**panneau web moderne** conçu de zéro pour la sécurité, et se déploie en une commande avec
Docker.

- **Moteur** : qBittorrent 5.3, isolé sur un réseau Docker interne. Il n'est jamais exposé.
- **Panneau** : API Node.js (Fastify) + interface React, dans une seule image durcie.
- **Confidentialité** : option **WARP gratuite** ou **VPN**, avec coupe-circuit : l'adresse
  du serveur n'est jamais révélée aux pairs, et le panneau affiche en direct l'IP sous
  laquelle vous êtes vu.
- **Automatisation** : flux RSS avec règles de téléchargement automatique, notifications vers
  ntfy, Discord, Telegram ou un webhook.
- **Interface** : en français et en anglais (au choix, à tout moment), thèmes clair et sombre,
  responsive, accessible au clavier, installable comme une application.

---

## Captures d’écran

<p align="center">
  <img src="docs/screenshots/fr/dashboard-dark.png" alt="Tableau de bord : débits en direct, continuer à regarder, activité, stockage et état de la confidentialité (thème sombre)" width="100%">
  <br><sub>Tableau de bord : débits en direct, continuer à regarder, activité, stockage et état de la confidentialité (thème sombre)</sub>
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/fr/torrents.png" alt="Torrents : filtres, étiquettes, recherche, propriétaire de chaque torrent et actions groupées"><br><sub>Torrents : filtres, étiquettes, recherche, propriétaire de chaque torrent et actions groupées</sub></td>
    <td width="50%"><img src="docs/screenshots/fr/torrent-details.png" alt="Détails d’un torrent : statistiques, fichiers, trackers et pairs"><br><sub>Détails d’un torrent : statistiques, fichiers, trackers et pairs</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/fr/create-torrent.png" alt="Création d’un .torrent depuis un fichier ou un dossier, partagé tout de suite"><br><sub>Création d’un .torrent depuis un fichier ou un dossier, partagé tout de suite</sub></td>
    <td width="50%"><img src="docs/screenshots/fr/player.jpg" alt="Lecture dans le navigateur avec sous-titres"><br><sub>Lecture dans le navigateur avec sous-titres</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/fr/formats.jpg" alt="Tous les formats : HEVC et DTS convertis à la volée, choix de la piste audio, reprise où vous en étiez"><br><sub>Tous les formats : HEVC et DTS convertis à la volée, choix de la piste audio, reprise où vous en étiez</sub></td>
    <td width="50%"><img src="docs/screenshots/fr/files.png" alt="Fichiers : renommer, déplacer, marquer comme vu, progression de lecture"><br><sub>Fichiers : renommer, déplacer, marquer comme vu, progression de lecture</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/fr/move.png" alt="Déplacer un fichier : son torrent reste partagé et ses liens de partage fonctionnent toujours"><br><sub>Déplacer un fichier : son torrent reste partagé et ses liens de partage fonctionnent toujours</sub></td>
    <td width="50%"><img src="docs/screenshots/fr/extraction.png" alt="Extraction RAR, ZIP, 7z et TAR, à la demande ou automatique"><br><sub>Extraction RAR, ZIP, 7z et TAR, à la demande ou automatique</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/fr/cleanup.png" alt="Nettoyage du disque : ce qui prend de la place, et les fichiers sans torrent"><br><sub>Nettoyage du disque : ce qui prend de la place, et les fichiers sans torrent</sub></td>
    <td width="50%"><img src="docs/screenshots/fr/media-library.png" alt="Bibliothèque Jellyfin ou Plex actualisée après chaque téléchargement"><br><sub>Bibliothèque Jellyfin ou Plex actualisée après chaque téléchargement</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/fr/invitations.png" alt="Liens d’invitation, avec quota et date d’expiration"><br><sub>Liens d’invitation, avec quota et date d’expiration</sub></td>
    <td width="50%"><img src="docs/screenshots/fr/invite.png" alt="La personne invitée crée elle-même son compte"><br><sub>La personne invitée crée elle-même son compte</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/fr/users.png" alt="Multi-utilisateur : espaces cloisonnés, quotas et débits par utilisateur"><br><sub>Multi-utilisateur : espaces cloisonnés, quotas et débits par utilisateur</sub></td>
    <td width="50%"><img src="docs/screenshots/fr/server.png" alt="Limites de vitesse et planification de la vitesse réduite"><br><sub>Limites de vitesse et planification de la vitesse réduite</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/fr/applications.png" alt="Applications : jetons d’accès pour Sonarr, Radarr, Prowlarr et Prometheus"><br><sub>Applications : jetons d’accès pour Sonarr, Radarr, Prowlarr et Prometheus</sub></td>
    <td width="50%"><img src="docs/screenshots/fr/cloud.png" alt="Envoi vers le cloud avec rclone, automatique ou à la demande"><br><sub>Envoi vers le cloud avec rclone, automatique ou à la demande</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/fr/backups.png" alt="Sauvegardes de la base : manuelles, quotidiennes et avant chaque mise à jour"><br><sub>Sauvegardes de la base : manuelles, quotidiennes et avant chaque mise à jour</sub></td>
    <td width="50%"><img src="docs/screenshots/fr/updates.png" alt="Mises à jour depuis l’interface, avec retour arrière automatique"><br><sub>Mises à jour depuis l’interface, avec retour arrière automatique</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/fr/dashboard-light.png" alt="Thème clair"><br><sub>Thème clair</sub></td>
    <td width="50%"><img src="docs/screenshots/fr/login.png" alt="Page de connexion"><br><sub>Page de connexion</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/fr/mobile-dashboard.png" alt="Tableau de bord sur mobile" width="260">
  &nbsp;&nbsp;
  <img src="docs/screenshots/fr/mobile-torrents.png" alt="Liste des torrents sur mobile" width="260">
  <br><sub>Adapté au mobile</sub>
</p>

<sub>Captures de l’interface en français (la version anglaise est dans le [README.md](README.md)). Données de démonstration : films libres de la Blender Foundation (Sintel, Big Buck Bunny, Tears of Steel, Cosmos Laundromat) et images officielles d’Ubuntu et de Debian, téléchargés avec l’option WARP.</sub>

---

## Sommaire

1. [Captures d’écran](#captures-décran)
2. [Fonctionnalités](#fonctionnalités)
3. [Architecture](#architecture)
4. [Installation](#installation)
5. [Mise en ligne en HTTPS](#mise-en-ligne-en-https)
6. [Confidentialité : WARP ou VPN](#confidentialité--warp-ou-vpn)
7. [Applications et intégrations](#applications-et-intégrations)
8. [Configuration](#configuration)
9. [Exploitation](#exploitation)
10. [Sécurité](#sécurité)
11. [Développement](#développement)
12. [Limites connues](#limites-connues)
13. [Communauté](#communauté)
14. [Licence](#licence)

---

## Fonctionnalités

| Domaine | Ce que propose Nimbus |
|---|---|
| **Tableau de bord** | *Continuer à regarder*, débits en direct et sur 15 minutes (graphique interactif, vue tableau), activité, ratio, stockage, état du moteur, mode « vitesse réduite » |
| **Torrents** | Ajout par liens magnet ou fichiers `.torrent` (glisser-déposer n'importe où), filtres, étiquettes, recherche, tri, actions groupées, téléchargement séquentiel, panneau de détails (fichiers et priorités, trackers, pairs), création d'un `.torrent` depuis un fichier ou un dossier (puis partage immédiat) |
| **Règles de partage** | Pour chaque utilisateur : arrêt ou suppression de ses torrents terminés à un ratio ou après une durée de partage, avec aperçu des torrents concernés |
| **Débits** | Planificateur (vitesse réduite à certaines heures et certains jours) et débit maximal par utilisateur, réparti équitablement entre ses torrents actifs |
| **Trackers** | Modification des URL d'annonce (ajout, édition, retrait) et remplacement en lot d'un domaine ou d'une passkey, avec aperçu ; passkeys masquées à l'affichage |
| **Lecture** | Vidéos et sons dans le navigateur avec sous-titres `.srt`/`.vtt` ; les formats qu'il ne sait pas lire (HEVC, DTS, AC-3, AVI…) sont convertis à la volée avec FFmpeg ; choix de la piste audio ; reprise là où vous vous étiez arrêté, sur n'importe quel appareil |
| **Fichiers** | Explorateur, nouveaux dossiers, renommage et déplacement sans casser les torrents en partage, extraction RAR/ZIP/7z/TAR (à la demande ou à la fin d'un téléchargement), nettoyage du disque (plus gros fichiers, fichiers sans torrent), visionneuse d'images, aperçu des textes et NFO, téléchargements avec reprise, dossiers en ZIP générés à la volée (fichiers de plus de 4 Go pris en charge) |
| **Partage** | Liens publics avec expiration, nombre de téléchargements limité et révocation immédiate |
| **RSS** | Flux propres à chaque utilisateur, téléchargement d'un article en un clic, règles automatiques (doit contenir / ne doit pas contenir, expressions régulières, filtre intelligent d'épisodes, ajout en pause) avec aperçu des correspondances |
| **Notifications** | Notifications push sur ordinateur et téléphone, sans service tiers (chacun reçoit la fin de ses téléchargements) ; pour l'équipe, ntfy, Discord, Telegram ou webhook JSON : téléchargement terminé, tunnel WARP coupé ou rétabli, espace disque faible, connexions bloquées après trop d'échecs, nouvelle version de Nimbus |
| **Applications** | API compatible qBittorrent pour Sonarr, Radarr, Prowlarr et consorts, avec des jetons d'accès personnels ; métriques Prometheus et tableau de bord Grafana prêt à importer ; bibliothèque Jellyfin ou Plex actualisée à la fin d'un téléchargement |
| **Cloud** | Copie des téléchargements terminés vers Google Drive, OneDrive, Dropbox, S3, SFTP… avec rclone, automatique ou à la demande, avec suivi de la progression |
| **Confidentialité** | Trafic BitTorrent par Cloudflare WARP (gratuit) ou par un VPN, coupe-circuit, état de la protection visible par tous, IP vue par les pairs affichée aux administrateurs |
| **Multi-utilisateur** | Espaces cloisonnés (chacun ne voit que ses torrents et ses fichiers), quotas, rôles administrateur / utilisateur, liens d'invitation à usage unique |
| **Sécurité** | Argon2id, passkeys (Face ID, Touch ID, Windows Hello, téléphone, clé de sécurité), double authentification TOTP et codes de secours, sessions révocables, protection CSRF, CSP stricte, journal d'audit (détail dans [SECURITY.fr.md](SECURITY.fr.md)) |
| **Interface** | Français et anglais, au choix depuis la page de connexion, le menu utilisateur ou les paramètres du compte (les messages d’erreur de l’API suivent la langue choisie) ; thème clair, sombre ou celui du système ; responsive ; application installable (PWA) qui ouvre les liens magnet |
| **Administration** | Gestion des comptes, réglages de qBittorrent (limites, file d'attente, ratio, confidentialité), journal d'audit filtrable, sauvegarde et restauration de la base depuis l'interface (automatique chaque jour), outil en ligne de commande de secours |
| **Mises à jour** | Détection des nouvelles versions sur GitHub, installation en un clic depuis l'interface ou automatique la nuit, avec sauvegarde de la base et retour arrière automatique |

## Architecture

```
             Internet
                │  HTTPS
     ┌──────────▼───────────┐
     │ Reverse proxy TLS     │  nginx existant, ou Caddy (docker-compose.caddy.yml)
     └──────────┬───────────┘
                │  http://127.0.0.1:8080
     ┌──────────▼───────────┐   réseau « backend »   ┌──────────────────┐
     │ app (panneau Nimbus) │ ─────── interne ─────► │ qBittorrent 5.3  │ ──► pairs BitTorrent
     │ Fastify + React      │    (pas d'Internet)    │ WebUI non publiée│   (directement, ou par
     └──────────┬───────────┘                        └────────┬─────────┘    WARP / VPN en option)
                │ /data (SQLite)                              │
                └──────────────── /downloads ─────────────────┘
                     users/<nom>/…  (un dossier par utilisateur)
```

| Couche | Technologies |
|---|---|
| Serveur | Node.js 26 LTS (Argon2, SQLite et CRC32 natifs, aucune dépendance compilée), Fastify 5, Zod |
| Interface | React 19, React Router, TanStack Query, Tailwind CSS 4, Vite, polices auto-hébergées (Inter, JetBrains Mono) |
| Moteur | qBittorrent-nox 5.3 / libtorrent 2.1 (image linuxserver.io) |
| Confidentialité | Client Cloudflare WARP officiel ou Gluetun (VPN), coupe-circuit nftables |
| Multimédia | FFmpeg (conversion à la volée) et 7-Zip (archives), lancés par le panneau avec une priorité basse |
| Conteneurs | Docker Compose : réseaux séparés, système de fichiers en lecture seule, aucune capacité Linux, utilisateur non privilégié |
| Cloud (optionnel) | rclone 1.76 dans son propre conteneur : joignable par le seul panneau, téléchargements montés en lecture seule |

Le panneau suit l'état de qBittorrent par l'API de synchronisation incrémentale
(`sync/maindata`) : une seule requête légère toutes les deux secondes, quel que soit le
nombre d'utilisateurs connectés.

## Installation

**Prérequis** : un serveur Linux avec Docker 24+ et Docker Compose v2. Pour l'accès
distant, un nom de domaine qui pointe vers le serveur.

```bash
git clone https://github.com/ThePharaohOps/nimbus-seedbox.git nimbus && cd nimbus
./scripts/install.sh --url https://seedbox.example.com --warp
```

Le script :

1. génère `.env` avec des secrets aléatoires (permissions `600`) ;
2. prépare `./data` (base, configuration de qBittorrent, téléchargements) ;
3. télécharge les images publiées (amd64 ou arm64) et démarre les conteneurs ;
4. affiche l'identifiant et le **mot de passe administrateur temporaire**. Il devra être
   changé à la première connexion.

| Option | Effet |
|---|---|
| `--url https://…` | URL publique du panneau (`PUBLIC_URL`) |
| `--warp` | Trafic BitTorrent par Cloudflare WARP : l'IP du serveur n'est jamais exposée ([détails](#option-warp-gratuite)) |
| `--cloud` | Ajoute rclone pour copier les téléchargements vers un stockage cloud ([détails](#envoi-vers-le-cloud-rclone)) |
| `--downloads /mnt/disque/seedbox` | Dossier des téléchargements |
| `--torrent-port 51413` / `--panel-port 8080` | Ports BitTorrent et du panneau |
| `--admin nom` | Nom du premier administrateur |
| `--build` | Construit les images sur le serveur au lieu de télécharger celles publiées |
| `--no-start` | Prépare tout sans démarrer |

> Le panneau écoute sur `127.0.0.1` uniquement : il faut un reverse proxy TLS pour y
> accéder depuis l'extérieur (section suivante). Pour un essai local, ouvrez
> `http://localhost:8080`, ou faites suivre ce port par SSH ou VS Code.

Après la première connexion, ajoutez une passkey ou activez la double authentification
dans **Paramètres › Sécurité**.

## Mise en ligne en HTTPS

### Option A — nginx déjà installé sur le serveur

1. Copiez `deploy/nginx/seedbox.conf` dans `/etc/nginx/sites-available/` et adaptez
   `server_name` et les chemins du certificat.
2. Obtenez un certificat : `sudo certbot --nginx -d seedbox.example.com`.
3. Activez le site : `sudo ln -s /etc/nginx/sites-available/seedbox.conf /etc/nginx/sites-enabled/`
   puis `sudo nginx -t && sudo systemctl reload nginx`.

`PUBLIC_URL` dans `.env` doit correspondre **exactement** à l'URL publique
(ex. `https://seedbox.example.com`). Après toute modification : `docker compose up -d`.
Les passkeys sont liées à ce domaine : s'il change, les utilisateurs doivent en recréer.

**Derrière Cloudflare** : utilisez plutôt `deploy/nginx/seedbox-cloudflare.conf`. Il
n'accepte que les adresses de Cloudflare, récupère l'IP réelle des visiteurs
(`CF-Connecting-IP`), dont dépendent les limites de connexion par IP, et masque les jetons
de partage dans les journaux. Côté Cloudflare :

- créez un **certificat Origin** (SSL/TLS › Serveur d'origine, valable 15 ans), puis passez
  le mode SSL en **Full (strict)** ;
- laissez Rocket Loader **désactivé** : il réécrit les scripts, ce que la CSP du panneau
  bloque ;
- les envois sont limités à 100 Mo par requête (offre gratuite) ;
- les conditions du CDN gratuit de Cloudflare excluent la diffusion intensive de vidéos et
  de gros fichiers : pour un usage soutenu, prévoyez un autre accès.

### Option B — serveur dédié, sans reverse proxy

Caddy obtient et renouvelle seul le certificat Let's Encrypt :

```bash
# dans .env : DOMAIN=seedbox.example.com, ACME_EMAIL=vous@example.com,
#             PUBLIC_URL=https://seedbox.example.com
docker compose -f docker-compose.yml -f docker-compose.caddy.yml up -d
```

### Pare-feu

Seuls doivent être ouverts : `443` (et `80` pour la redirection et le défi ACME), plus le
port BitTorrent (`6881` en TCP et UDP par défaut) si vous acceptez les connexions entrantes
des pairs sans WARP ni VPN. Ne publiez jamais le port 8080.

> Docker publie ses ports en contournant `ufw`. C'est pourquoi le panneau est lié à
> `127.0.0.1` et le port BitTorrent à `TORRENT_BIND_IP` : vérifiez ces deux valeurs plutôt
> que de compter sur le pare-feu de l'hôte.

## Confidentialité : WARP ou VPN

Sans protection, les pairs et les trackers voient l'**adresse réelle du serveur**. C'est le
fonctionnement normal de BitTorrent. Nimbus propose deux options, chacune avec
coupe-circuit : si le tunnel tombe, qBittorrent perd tout accès à Internet et l'adresse du
serveur ne fuit jamais.

| | Option WARP | Option VPN |
|---|---|---|
| Coût | Gratuit | Abonnement (4 à 10 € par mois) |
| Fournisseur | Cloudflare (client officiel) | Des dizaines, via [Gluetun](https://github.com/qdm12/gluetun-wiki) |
| Connexions entrantes | Non : partage plus limité | Oui, si le fournisseur propose la redirection de port |
| Choix du pays | Non : centre Cloudflare le plus proche | Oui |
| Suivi dans le panneau | État vérifié toutes les 30 s | Indiqué « non vérifié » |

### Option WARP (gratuite)

Activée à l'installation par `--warp`, ou ensuite en ajoutant cette ligne à `.env` puis en
lançant `docker compose up -d --build` :

```bash
COMPOSE_FILE=docker-compose.yml:docker-compose.warp.yml
```

```
qBittorrent (uid 1000) ─┐ même espace réseau
                        ▼
              conteneur warp ── tunnel WARP ──► Cloudflare ──► pairs / trackers
              (nftables : sortie hors tunnel réservée au démon WARP, root)
```

- **Client officiel** : le conteneur `warp` (`deploy/warp/`) installe le paquet
  `cloudflare-warp` depuis `pkg.cloudflareclient.com`, après vérification de l'empreinte de
  la clé de signature. Un appareil WARP gratuit est créé au premier démarrage et conservé
  dans `data/warp/`.
- **Activation permanente** : grâce à `COMPOSE_FILE`, un simple `docker compose up -d`
  inclut toujours WARP. Ne retirez pas cette ligne par erreur, et n'indiquez pas les
  fichiers à la main avec `-f` : qBittorrent repartirait avec l'IP du serveur.
- **Coupe-circuit** : les règles nftables sont posées avant le démarrage du démon. Si le
  tunnel tombe, qBittorrent n'a plus aucun accès à Internet (IPv4, IPv6, TCP et UDP) ; le
  panneau continue de l'atteindre par le réseau interne. Le démon est relancé sur place
  s'il s'arrête, sans recréer l'espace réseau.
- **Liaison au tunnel** : qBittorrent est lié à l'interface `CloudflareWARP`. libtorrent
  n'ouvre ses sockets que sur le tunnel : c'est une seconde protection contre les fuites,
  et elle est indispensable au DHT.
- **Affichage dans le panneau** : la barre latérale indique à chaque utilisateur si l'IP
  est masquée (« IP masquée · WARP », « Tunnel WARP coupé »…). Le tableau de bord des
  administrateurs affiche l'IP vue par les pairs (IPv4 et IPv6), la sortie Cloudflare et
  l'heure de la dernière vérification. Les utilisateurs ordinaires ne reçoivent jamais
  ces adresses.
- **Contrôle de santé** : le conteneur `warp` n'est sain que si un utilisateur non root sort
  bien par WARP (`warp=on` sur `https://www.cloudflare.com/cdn-cgi/trace`).

Vérifier l'IP vue de l'extérieur, puis le coupe-circuit :

```bash
docker exec -u 1000 nimbus-qbittorrent-1 curl -s https://www.cloudflare.com/cdn-cgi/trace | grep -E '^(ip|warp)='
docker exec nimbus-warp-1 warp-cli --accept-tos disconnect      # simule une panne
docker exec -u 1000 nimbus-qbittorrent-1 curl -s -m 5 https://1.1.1.1 || echo "bloqué ✅"
docker exec nimbus-warp-1 warp-cli --accept-tos connect
```

Mise à jour du client : la version suit celle de Nimbus (voir [Mise à jour](#mise-à-jour)). Ne figez `WARP_VERSION` dans `.env` qu'en cas de besoin :
Cloudflare retire les anciennes versions de son dépôt, et le build s'arrête alors en listant les
versions disponibles.

### Option VPN

```bash
# dans .env : VPN_SERVICE_PROVIDER, VPN_TYPE, WIREGUARD_PRIVATE_KEY, WIREGUARD_ADDRESSES…
docker compose -f docker-compose.yml -f docker-compose.vpn.yml up -d
```

Pour les connexions entrantes, choisissez un fournisseur qui propose la redirection de
port (ProtonVPN, Private Internet Access, AirVPN… ; Mullvad ne la propose plus).

## Applications et intégrations

### Sonarr, Radarr, Prowlarr

Nimbus se présente à ces programmes comme un qBittorrent. Dans *Paramètres › Applications*,
créez un jeton d’accès (usage « Applications »), puis dans le
programme ajoutez un client de téléchargement **qBittorrent** :

| Champ | Valeur |
|---|---|
| Hôte / port / SSL | ceux de votre panneau (ex. `seedbox.example.com`, `443`, SSL activé) |
| Base d'URL | `/qbittorrent` |
| Identifiant | votre nom d'utilisateur Nimbus |
| Mot de passe | le jeton (jamais le mot de passe du compte) |

Le programme ne voit et ne gère que les torrents de ce compte ; ses catégories (`tv`,
`movies`…) deviennent des sous-dossiers de l'espace de l'utilisateur, et les ajouts suivent
les mêmes règles que l'interface (quota, liens vérifiés, journal d'audit). Si le programme
tourne sur une autre machine, faites correspondre les chemins (*Remote Path Mapping*) : la
page *Applications* indique le dossier à utiliser.

### Jellyfin ou Plex

Dans *Paramètres › Applications*, un administrateur indique l'adresse du serveur multimédia et
une clé d'API (Jellyfin) ou un jeton (Plex). Sa bibliothèque est actualisée une trentaine de
secondes après la fin d'un téléchargement ou d'une extraction. Le serveur multimédia doit avoir
son propre accès au dossier des téléchargements (`DOWNLOADS_PATH`), en lecture seule si vous
le souhaitez.

### Métriques Prometheus et Grafana

Un administrateur crée un jeton d'usage « Métriques », puis Prometheus interroge
`https://seedbox.example.com/metrics` avec ce jeton (`Authorization: Bearer …`). Exemple de
configuration : [`deploy/prometheus/prometheus.yml`](deploy/prometheus/prometheus.yml) ;
tableau de bord prêt à importer : [`deploy/grafana/nimbus-dashboard.json`](deploy/grafana/nimbus-dashboard.json).
Débits, torrents par état, espace disque, état de qBittorrent et de la protection, usage par
utilisateur, sauvegardes, envois vers le cloud : uniquement des nombres, aucun nom de torrent
ni adresse IP.

### Envoi vers le cloud (rclone)

```bash
./scripts/install.sh … --cloud            # nouvelle installation
docker compose run --rm rclone config     # créer un « remote » (Google Drive, S3, SFTP…)
docker compose up -d
```

Sur une installation existante, ajoutez `RCLONE_RC_PASS=…` (chaîne aléatoire) à `.env`,
ajoutez `docker-compose.rclone.yml` à `COMPOSE_FILE`, puis créez le dossier `data/rclone`.
Choisissez ensuite le remote et le dossier dans *Paramètres › Cloud*. Chaque téléchargement
est copié dans `<remote>:<dossier>/<utilisateur>/…`, automatiquement à la fin du
téléchargement ou par *Envoyer vers le cloud* dans le menu d'un torrent. Les fichiers restent
sur la seedbox (les règles de partage décident de leur suppression). rclone n'est joignable
que par le panneau, avec un mot de passe, et ne voit les téléchargements qu'en lecture seule.

### Notifications push

Dans *Paramètres › Notifications*, chacun active les notifications de son appareil
(ordinateur, Android ; sur iPhone et iPad, depuis l'appli ajoutée à l'écran d'accueil). Chaque
utilisateur reçoit la fin de ses propres téléchargements ; les administrateurs peuvent aussi
recevoir les alertes du serveur. Aucun compte chez un service tiers : les messages sont
chiffrés de bout en bout pour l'appareil (Web Push, RFC 8291) et le panneau doit être servi
en HTTPS. Brave coupe le service push par défaut : activez *Utiliser les services Google pour
la messagerie push* dans `brave://settings/privacy`.

## Configuration

Toutes les variables sont dans `.env` (modèle commenté : `.env.example`).

| Variable | Par défaut | Rôle |
|---|---|---|
| `PUBLIC_URL` | — | URL publique exacte (CSRF, cookies `Secure`, liens de partage, passkeys) |
| `APP_NAME` | `Nimbus` | Nom affiché (marque blanche) |
| `NIMBUS_VERSION` | `latest` | Version des images publiées (ex. `1.4.0` pour la figer) |
| `NIMBUS_BUILD` | — | `1` : l'assistant de mise à jour reconstruit les images sur le serveur au lieu de les télécharger (posé par `install.sh --build`) |
| `UPDATE_REPO` | `ThePharaohOps/nimbus-seedbox` | Dépôt GitHub consulté pour les nouvelles versions (un fork, par exemple) |
| `PANEL_BIND` / `PANEL_PORT` | `127.0.0.1` / `8080` | Écoute du panneau côté hôte |
| `APP_SECRET` | généré | Clé maîtresse : chiffrement des secrets 2FA et des jetons de partage |
| `QBT_USERNAME` / `QBT_PASSWORD` | `nimbus` / généré | Compte interne panneau → qBittorrent |
| `INITIAL_ADMIN_USERNAME` / `INITIAL_ADMIN_PASSWORD` | `admin` / généré | Premier compte, utilisé uniquement si la base est vide (le mot de passe peut être retiré de `.env` une fois changé) |
| `DOWNLOADS_PATH` | `./data/downloads` | Dossier des téléchargements sur l'hôte |
| `PUID` / `PGID` | votre UID / GID | Propriétaire des fichiers |
| `TORRENT_PORT` / `TORRENT_BIND_IP` | `6881` / `0.0.0.0` | Port BitTorrent entrant et adresse d'écoute sur l'hôte (sans effet avec WARP ou VPN) |
| `COMPOSE_FILE` | — | Options incluses par tout `docker compose …` : `docker-compose.yml:docker-compose.warp.yml` (WARP), `…:docker-compose.rclone.yml` (cloud) |
| `RCLONE_RC_PASS` | généré | Mot de passe de l'API de rclone (option cloud), joignable par le panneau seulement |
| `WARP_VERSION` | `2026.9.3927.0` | Version du client Cloudflare WARP |
| `SESSION_IDLE_HOURS` / `SESSION_MAX_DAYS` | `24` / `7` | Expiration des sessions (inactivité / durée absolue) |
| `MEDIA_CONVERSION` | `true` | Convertit à la volée les vidéos que les navigateurs ne savent pas lire |
| `MEDIA_CONVERSION_MAX` | `2` | Nombre de vidéos converties en même temps, pour tous les comptes |
| `SHARES_ENABLED` | `true` | Active les liens de partage publics |
| `AUDIT_RETENTION_DAYS` | `90` | Conservation du journal d'audit |
| `TRUST_PROXY` | `loopback,uniquelocal` | Proxys de confiance pour `X-Forwarded-For` |
| `LOG_LEVEL` | `info` | Verbosité des journaux |

Les variables `PRIVACY_MODE`, `WARP_STATUS_FILE`, `QBT_NETWORK_INTERFACE`, `RCLONE_URL` et
`RCLONE_PASS` sont fixées par les fichiers `docker-compose.warp.yml`, `docker-compose.vpn.yml`
et `docker-compose.rclone.yml` : inutile de les renseigner.

> **Changer `APP_SECRET`** rend illisibles les secrets 2FA, les liens de partage et les
> réglages de notification existants, et désabonne les appareils des notifications push.
> Conservez-le précieusement avec vos sauvegardes.

## Exploitation

### Commandes courantes

```bash
docker compose ps                       # état des services
docker compose logs -f app              # journaux du panneau
docker compose restart qbittorrent      # redémarrer le moteur
docker compose down                     # tout arrêter (les données sont conservées)
```

### Outil d'administration (secours)

```bash
docker compose exec app node server/dist/cli.js list-users
docker compose exec app node server/dist/cli.js reset-password admin   # nouveau mot de passe temporaire
docker compose exec app node server/dist/cli.js disable-2fa alice      # téléphone perdu (retire aussi les passkeys)
docker compose exec app node server/dist/cli.js create-user bob --admin
docker compose exec app node server/dist/cli.js enable-user alice
docker compose exec app node server/dist/cli.js delete-user bob          # compte sans fichiers
docker compose exec app node server/dist/cli.js backup                   # sauvegarde de la base
docker compose exec app node server/dist/cli.js restore <sauvegarde>     # puis docker compose restart app
```

### Mise à jour

**Depuis l'interface.** *Paramètres › Mises à jour* affiche la version installée, interroge
GitHub deux fois par jour pour savoir si une nouvelle version est sortie (seule l'adresse IP du
serveur est transmise, et la vérification peut être coupée) et prévient les administrateurs.
Pour installer les mises à jour en un clic, installez une fois l'assistant de mise à jour sur le
serveur, depuis le dossier de Nimbus :

```bash
sudo ./scripts/update.sh --install-service     # retrait : sudo ./scripts/update.sh --uninstall-service
```

Il ajoute trois unités systemd : `nimbus-update.path` lance l'assistant dès qu'un administrateur
clique sur *Mettre à jour maintenant*, et `nimbus-update.timer` le lance chaque nuit vers 4 h
(il n'installe rien si *Installer automatiquement* est désactivé). L'assistant tourne sur
l'hôte, sous le propriétaire du dossier de Nimbus : le panneau lui-même n'a jamais accès à
Docker. Sans systemd (NAS…), une tâche cron fait le même travail :
`* * * * * /chemin/vers/nimbus/scripts/update.sh --service`.

**Depuis un terminal.** `./scripts/update.sh` installe tout de suite la dernière version
(`./scripts/update.sh --check` indique seulement s'il y en a une). Chaque mise à jour :

1. sauvegarde la base dans `data/app/backups/` (les 5 plus récentes sont gardées) ;
2. place les fichiers de configuration sur le tag de la version (`git fetch` et avance rapide
   uniquement : elle s'arrête si vous avez modifié des fichiers suivis) ;
3. télécharge les nouvelles images (ou les reconstruit si `NIMBUS_BUILD=1`), sans rien arrêter ;
4. arrête proprement qBittorrent et redémarre les conteneurs ;
5. attend que le panneau réponde avec la nouvelle version.

Si l'étape 4 ou 5 échoue, la version précédente (fichiers et images) est rétablie
automatiquement, et *Paramètres › Mises à jour* indique ce qui s'est passé, avec le journal
complet. Une version qui a échoué n'est pas retentée automatiquement. Les étapes manuelles
équivalentes restent :

```bash
git pull                                 # nouvelle version de Nimbus (fichiers de configuration)
docker compose pull                      # images publiées : panneau, WARP, qBittorrent
docker compose stop qbittorrent          # qBittorrent réécrit sa configuration en s'arrêtant
docker compose up -d                     # redémarre avec les nouvelles versions
```

Les migrations de la base sont appliquées automatiquement au démarrage. Si vous construisez
les images vous-même, remplacez la dernière ligne par `docker compose up -d --build`. Le
[CHANGELOG](CHANGELOG.md) (en anglais) détaille les changements de chaque version.

### Sauvegarde

**Depuis l'interface.** *Paramètres › Sauvegardes* (administrateurs) crée une copie cohérente
de la base (comptes, réglages, jetons, règles, journal d'audit) en un clic, et chaque jour
automatiquement (les 7 plus récentes sont gardées, nombre réglable). Une sauvegarde se
télécharge ou se restaure après confirmation du mot de passe ; on peut aussi restaurer un
fichier téléchargé auparavant. La restauration sauvegarde d'abord la base actuelle, puis
redémarre le panneau : tout le monde doit se reconnecter.

**Depuis un terminal**, même chose :

```bash
docker compose exec app node server/dist/cli.js backup                # data/app/backups/nimbus-manual-<version>-<date>.db
docker compose exec app node server/dist/cli.js restore <sauvegarde>  # nom ou chemin du fichier
docker compose restart app                                            # applique la restauration
```

Les copies ne sont lisibles que par leur propriétaire (elles contiennent les empreintes des
mots de passe et les secrets chiffrés avec `APP_SECRET`). Une sauvegarde de la base ne
contient pas les fichiers : pour une sauvegarde complète, ajoutez `./data/qbittorrent` (état
des torrents), `./data/warp` et `./data/rclone` (facultatifs), le fichier `.env` et le dossier
des téléchargements.

### Vérifier une installation

Utilisez un administrateur jetable, pour ne pas toucher à vos vrais comptes :

```bash
docker compose exec app node server/dist/cli.js create-user smoke --admin   # affiche un mot de passe
node scripts/smoke-test.mjs --url http://localhost:8080 --admin smoke --password '…'
docker compose exec app node server/dist/cli.js delete-user smoke
```

Ce test de bout en bout crée des comptes temporaires et fabrique un torrent privé local,
sans aucun trafic pair à pair (trackers en `.invalid`). Il vérifie une soixantaine de points
(ajout, cloisonnement, trackers, streaming, ZIP, partages, confidentialité, CSRF, audit…),
puis nettoie derrière lui. Ses actions restent visibles dans le journal d'audit.

## Sécurité

Résumé : réseau segmenté, qBittorrent jamais exposé, Argon2id, passkeys, 2FA TOTP, sessions
serveur révocables (cookie `__Host-`, `HttpOnly`, `SameSite=Strict`), triple protection
CSRF, CSP stricte sans `unsafe-inline`, fichiers servis en bac à sable, confinement des
chemins (y compris liens symboliques), secrets chiffrés au repos (AES-256-GCM), limitation
des tentatives, journal d'audit, conteneurs en lecture seule sans capacités, coupe-circuit
réseau pour les options WARP et VPN.

Le détail du modèle de menace et des mesures est dans **[SECURITY.fr.md](SECURITY.fr.md)**, avec
la procédure pour signaler une vulnérabilité.

## Développement

Prérequis : Node.js 24.7 ou plus récent.

```bash
npm install
cp .env.dev.example .env.dev          # renseignez QBT_PASSWORD (celui de .env)
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d qbittorrent
npm run dev                           # API sur :8080, interface sur http://localhost:5173
```

| Commande | Effet |
|---|---|
| `npm run dev` | API (rechargement à chaud, TypeScript exécuté nativement par Node) et interface (Vite) |
| `npm test` | 292 tests : vecteurs RFC 6238 et RFC 8291 (chiffrement Web Push), passkeys WebAuthn (authentificateur logiciel, tentatives de fraude), Argon2, ZIP validé par Python, traversée de chemins, validation anti-SSRF des trackers, état du tunnel WARP, traduction des messages de l’API, lecture et conversion des vidéos, extraction d'archives, rangement des fichiers, invitations, notifications, cloisonnement RSS, vérification des versions et assistant de mise à jour (réussite, retour arrière, dépôt divergent), API compatible qBittorrent, sauvegarde et restauration, règles de partage, répartition des débits, envois vers le cloud, métriques Prometheus, intégration de l'API (authentification, 2FA, CSRF, cloisonnement, partages) |
| `npm run typecheck` | Vérification TypeScript stricte du serveur et de l'interface |
| `npm run format:check` | Vérification du formatage (Prettier) |
| `npm run build` | Build de production (interface + serveur) |

L'intégration continue (`.github/workflows/ci.yml`) exécute ces vérifications et construit
les images Docker à chaque push et pull request.

```
nimbus/
├── server/src/
│   ├── routes/        auth, users, invitations, torrents, rss, files, media, shares, stats, admin, updates,
│   │                  backups, cloud, push, seeding, torrent-creator, media-library, api-tokens,
│   │                  qbittorrent-compat, metrics
│   ├── services/      qbittorrent (client), torrent-sync, rss, notifications, push, cloud + rclone, backups,
│   │                  seeding-rules, speed-limiter, privacy, sessions, updates, files, file-manager, storage,
│   │                  extractor, media (conversion), playback, media-library, labels, invitations…
│   ├── lib/           password (Argon2id), totp, webauthn + cbor, web-push, crypto (AES-GCM), zip (ZIP64),
│   │                  prometheus, http-file, archives (7-Zip), process (outils externes)
│   ├── plugins/       security (CSP, CSRF), auth (sessions, gardes)
│   ├── cli.ts         outil d'administration + préparation de qBittorrent.conf
│   └── index.ts       démarrage
├── server/test/       tests unitaires et d'intégration (Vitest)
├── web/src/
│   ├── pages/         tableau de bord, torrents, fichiers, RSS, partages, paramètres, connexion
│   ├── components/    interface (ui/), torrents/, files/, graphique des débits, confidentialité
│   └── lib/           client API, requêtes, formatage, thème, traductions (i18n), notifications push
├── deploy/
│   ├── nginx/         vhosts (accès direct et derrière Cloudflare)
│   ├── caddy/         Caddyfile (HTTPS automatique)
│   ├── prometheus/    exemple de configuration (métriques)
│   ├── grafana/       tableau de bord prêt à importer
│   └── warp/          conteneur Cloudflare WARP (client officiel, coupe-circuit)
├── docs/              logo, éléments graphiques et captures d'écran
├── scripts/           install.sh, update.sh, smoke-test.mjs, dev.mjs
├── Dockerfile
└── docker-compose*.yml
```

## Limites connues

- Les utilisateurs partagent une même instance de qBittorrent : ajouter un torrent déjà
  présent chez un autre utilisateur est refusé (« déjà présent »).
- Le quota est vérifié à l'ajout : un dernier torrent peut le dépasser.
- Depuis l'interface, seuls les liens magnet et les fichiers `.torrent` sont acceptés (pas
  d'URL http(s), par sécurité) ; le RSS accepte les liens vers des adresses publiques.
- qBittorrent lit les flux RSS toutes les 30 minutes : « Actualiser » en force la lecture.
- Convertir une vidéo demande du processeur : un petit serveur s'en sort en 1080p, mais peut ne
  pas suivre en 4K HEVC (c'est le processeur qui travaille, pas une carte graphique). Les
  couleurs HDR paraissent délavées une fois converties. Quand seul le son est à convertir,
  l'image est recopiée telle quelle et ne coûte presque rien. Le bouton « Télécharger » reste
  disponible pour VLC ou mpv.
- Les sous-titres intégrés à une vidéo ne sont pas affichés ; les fichiers `.srt` et `.vtt`
  placés à côté le sont.
- Les archives protégées par un mot de passe ne sont pas extraites.
- L'API compatible qBittorrent couvre ce dont se servent Sonarr, Radarr, Prowlarr et les
  programmes semblables, pas l'intégralité de l'API de qBittorrent.
- L'envoi vers le cloud copie les fichiers sans les retirer de la seedbox ; une copie
  interrompue par un redémarrage de rclone est à relancer (les fichiers déjà copiés sont
  ignorés).
- Avec WARP, aucune connexion entrante n'est possible : qBittorrent apparaît « derrière un
  pare-feu » et partage moins qu'avec un VPN à redirection de port. Les conditions
  d'utilisation de WARP pour le pair à pair sont à vérifier de votre côté.

## Communauté

Une question, une idée, une installation à montrer ? Rejoignez
[r/NimbusSeedbox](https://www.reddit.com/r/NimbusSeedbox/) sur Reddit (en anglais).
Pour un bug confirmé, ouvrez plutôt un [ticket sur GitHub](https://github.com/ThePharaohOps/nimbus-seedbox/issues).

## Licence

Distribué sous licence [MIT](LICENSE). qBittorrent, FFmpeg, 7-Zip, Cloudflare WARP et
Gluetun restent soumis à leurs propres licences et conditions d'utilisation.
