<p align="center">
  <img src="docs/nimbus-logo.jpg" alt="Nimbus — Seedbox Solution, open source" width="560">
</p>

<p align="center">
  <img alt="Licence MIT" src="https://img.shields.io/badge/licence-MIT-2f81f7">
  <img alt="Node.js 26" src="https://img.shields.io/badge/Node.js-26-339933?logo=nodedotjs&logoColor=white">
  <img alt="qBittorrent 5.3" src="https://img.shields.io/badge/qBittorrent-5.3-2f67ba?logo=qbittorrent&logoColor=white">
  <img alt="Docker Compose" src="https://img.shields.io/badge/Docker-Compose-2496ed?logo=docker&logoColor=white">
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
  <img src="docs/screenshots/fr/dashboard-dark.png" alt="Tableau de bord : débits en direct, activité, stockage et état de la confidentialité (thème sombre)" width="100%">
  <br><sub>Tableau de bord : débits en direct, activité, stockage et état de la confidentialité (thème sombre)</sub>
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/fr/torrents.png" alt="Torrents : filtres, recherche, propriétaire de chaque torrent et actions groupées"><br><sub>Torrents : filtres, recherche, propriétaire de chaque torrent et actions groupées</sub></td>
    <td width="50%"><img src="docs/screenshots/fr/torrent-details.png" alt="Détails d’un torrent : statistiques, fichiers, trackers et pairs"><br><sub>Détails d’un torrent : statistiques, fichiers, trackers et pairs</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/fr/player.jpg" alt="Lecture dans le navigateur avec sous-titres"><br><sub>Lecture dans le navigateur avec sous-titres</sub></td>
    <td width="50%"><img src="docs/screenshots/fr/users.png" alt="Multi-utilisateur : espaces cloisonnés et quotas"><br><sub>Multi-utilisateur : espaces cloisonnés et quotas</sub></td>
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
7. [Configuration](#configuration)
8. [Exploitation](#exploitation)
9. [Sécurité](#sécurité)
10. [Développement](#développement)
11. [Limites connues](#limites-connues)
12. [Licence](#licence)

---

## Fonctionnalités

| Domaine | Ce que propose Nimbus |
|---|---|
| **Tableau de bord** | Débits en direct et sur 15 minutes (graphique interactif, vue tableau), activité, ratio, stockage, état du moteur, mode « vitesse réduite » |
| **Torrents** | Ajout par liens magnet ou fichiers `.torrent` (glisser-déposer n'importe où), filtres, recherche, tri, actions groupées, téléchargement séquentiel, panneau de détails (fichiers et priorités, trackers, pairs) |
| **Trackers** | Modification des URL d'annonce (ajout, édition, retrait) et remplacement en lot d'un domaine ou d'une passkey, avec aperçu ; passkeys masquées à l'affichage |
| **Fichiers** | Explorateur, lecture vidéo et audio dans le navigateur avec sous-titres `.srt`/`.vtt`, visionneuse d'images, aperçu des textes et NFO, téléchargements avec reprise, dossiers en ZIP générés à la volée (fichiers de plus de 4 Go pris en charge) |
| **Partage** | Liens publics avec expiration, nombre de téléchargements limité et révocation immédiate |
| **RSS** | Flux propres à chaque utilisateur, téléchargement d'un article en un clic, règles automatiques (doit contenir / ne doit pas contenir, expressions régulières, filtre intelligent d'épisodes, ajout en pause) avec aperçu des correspondances |
| **Notifications** | ntfy, Discord, Telegram ou webhook JSON : téléchargement terminé, tunnel WARP coupé ou rétabli, espace disque faible, connexions bloquées après trop d'échecs |
| **Confidentialité** | Trafic BitTorrent par Cloudflare WARP (gratuit) ou par un VPN, coupe-circuit, état de la protection visible par tous, IP vue par les pairs affichée aux administrateurs |
| **Multi-utilisateur** | Espaces cloisonnés (chacun ne voit que ses torrents et ses fichiers), quotas, rôles administrateur / utilisateur |
| **Sécurité** | Argon2id, passkeys (Face ID, Touch ID, Windows Hello, téléphone, clé de sécurité), double authentification TOTP et codes de secours, sessions révocables, protection CSRF, CSP stricte, journal d'audit (détail dans [SECURITY.fr.md](SECURITY.fr.md)) |
| **Interface** | Français et anglais, au choix depuis la page de connexion, le menu utilisateur ou les paramètres du compte (les messages d’erreur de l’API suivent la langue choisie) ; thème clair, sombre ou celui du système ; responsive ; application installable (PWA) qui ouvre les liens magnet |
| **Administration** | Gestion des comptes, réglages de qBittorrent (limites, file d'attente, ratio, confidentialité), journal d'audit filtrable, outil en ligne de commande de secours |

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
| Conteneurs | Docker Compose : réseaux séparés, système de fichiers en lecture seule, aucune capacité Linux, utilisateur non privilégié |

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

Mise à jour du client : la version suit celle de Nimbus (`git pull`, puis
`docker compose up -d --build`). Ne figez `WARP_VERSION` dans `.env` qu'en cas de besoin :
Cloudflare retire les anciennes versions de son dépôt, et le build s'arrête alors en listant les
versions disponibles.

### Option VPN

```bash
# dans .env : VPN_SERVICE_PROVIDER, VPN_TYPE, WIREGUARD_PRIVATE_KEY, WIREGUARD_ADDRESSES…
docker compose -f docker-compose.yml -f docker-compose.vpn.yml up -d
```

Pour les connexions entrantes, choisissez un fournisseur qui propose la redirection de
port (ProtonVPN, Private Internet Access, AirVPN… ; Mullvad ne la propose plus).

## Configuration

Toutes les variables sont dans `.env` (modèle commenté : `.env.example`).

| Variable | Par défaut | Rôle |
|---|---|---|
| `PUBLIC_URL` | — | URL publique exacte (CSRF, cookies `Secure`, liens de partage, passkeys) |
| `APP_NAME` | `Nimbus` | Nom affiché (marque blanche) |
| `NIMBUS_VERSION` | `latest` | Version des images publiées (ex. `1.1.0` pour la figer) |
| `PANEL_BIND` / `PANEL_PORT` | `127.0.0.1` / `8080` | Écoute du panneau côté hôte |
| `APP_SECRET` | généré | Clé maîtresse : chiffrement des secrets 2FA et des jetons de partage |
| `QBT_USERNAME` / `QBT_PASSWORD` | `nimbus` / généré | Compte interne panneau → qBittorrent |
| `INITIAL_ADMIN_USERNAME` / `INITIAL_ADMIN_PASSWORD` | `admin` / généré | Premier compte, utilisé uniquement si la base est vide (le mot de passe peut être retiré de `.env` une fois changé) |
| `DOWNLOADS_PATH` | `./data/downloads` | Dossier des téléchargements sur l'hôte |
| `PUID` / `PGID` | votre UID / GID | Propriétaire des fichiers |
| `TORRENT_PORT` / `TORRENT_BIND_IP` | `6881` / `0.0.0.0` | Port BitTorrent entrant et adresse d'écoute sur l'hôte (sans effet avec WARP ou VPN) |
| `COMPOSE_FILE` | — | `docker-compose.yml:docker-compose.warp.yml` pour activer WARP en permanence |
| `WARP_VERSION` | `2026.9.3927.0` | Version du client Cloudflare WARP |
| `SESSION_IDLE_HOURS` / `SESSION_MAX_DAYS` | `24` / `7` | Expiration des sessions (inactivité / durée absolue) |
| `SHARES_ENABLED` | `true` | Active les liens de partage publics |
| `AUDIT_RETENTION_DAYS` | `90` | Conservation du journal d'audit |
| `TRUST_PROXY` | `loopback,uniquelocal` | Proxys de confiance pour `X-Forwarded-For` |
| `LOG_LEVEL` | `info` | Verbosité des journaux |

Les variables `PRIVACY_MODE`, `WARP_STATUS_FILE` et `QBT_NETWORK_INTERFACE` sont fixées par
les fichiers `docker-compose.warp.yml` et `docker-compose.vpn.yml` : inutile de les
renseigner.

> **Changer `APP_SECRET`** rend illisibles les secrets 2FA et les liens de partage
> existants. Conservez-le précieusement avec vos sauvegardes.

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
```

### Mise à jour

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

Les données à sauvegarder sont dans `./data/app` (comptes, sessions, partages, audit),
`./data/qbittorrent` (état des torrents), `./data/warp` (appareil WARP, facultatif) et le
fichier `.env`. La base SQLite est en mode WAL. Pour en faire une copie cohérente à chaud :

```bash
docker compose exec app node -e "new (require('node:sqlite').DatabaseSync)('/data/nimbus.db').exec(\"VACUUM INTO '/data/backup.db'\")"
chmod 600 data/app/backup.db   # elle contient les empreintes des mots de passe
```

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
| `npm test` | 153 tests : vecteurs RFC 6238, passkeys WebAuthn (authentificateur logiciel, tentatives de fraude), Argon2, ZIP validé par Python, traversée de chemins, validation anti-SSRF des trackers, état du tunnel WARP, traduction des messages de l’API, notifications, cloisonnement RSS, intégration de l'API (authentification, 2FA, CSRF, cloisonnement, partages) |
| `npm run typecheck` | Vérification TypeScript stricte du serveur et de l'interface |
| `npm run format:check` | Vérification du formatage (Prettier) |
| `npm run build` | Build de production (interface + serveur) |

L'intégration continue (`.github/workflows/ci.yml`) exécute ces vérifications et construit
les images Docker à chaque push et pull request.

```
nimbus/
├── server/src/
│   ├── routes/        auth, users, torrents, rss, files, shares, stats, admin
│   ├── services/      qbittorrent (client), torrent-sync, rss, notifications, privacy, sessions, files…
│   ├── lib/           password (Argon2id), totp, webauthn + cbor, crypto (AES-GCM), zip (ZIP64), http-file
│   ├── plugins/       security (CSP, CSRF), auth (sessions, gardes)
│   ├── cli.ts         outil d'administration + préparation de qBittorrent.conf
│   └── index.ts       démarrage
├── server/test/       tests unitaires et d'intégration (Vitest)
├── web/src/
│   ├── pages/         tableau de bord, torrents, fichiers, partages, paramètres, connexion
│   ├── components/    interface (ui/), torrents/, files/, graphique des débits, confidentialité
│   └── lib/           client API, requêtes, formatage, thème, traductions (i18n)
├── deploy/
│   ├── nginx/         vhosts (accès direct et derrière Cloudflare)
│   ├── caddy/         Caddyfile (HTTPS automatique)
│   └── warp/          conteneur Cloudflare WARP (client officiel, coupe-circuit)
├── docs/              logo, éléments graphiques et captures d'écran
├── scripts/           install.sh, smoke-test.mjs, dev.mjs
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
- La lecture dans le navigateur dépend des codecs qu'il prend en charge : H.264/AAC en MP4
  ou MKV fonctionne partout, HEVC ou DTS rarement. Le bouton « Télécharger » reste
  disponible pour VLC ou mpv.
- Avec WARP, aucune connexion entrante n'est possible : qBittorrent apparaît « derrière un
  pare-feu » et partage moins qu'avec un VPN à redirection de port. Les conditions
  d'utilisation de WARP pour le pair à pair sont à vérifier de votre côté.

## Licence

Distribué sous licence [MIT](LICENSE). qBittorrent, Cloudflare WARP et Gluetun restent
soumis à leurs propres licences et conditions d'utilisation.
