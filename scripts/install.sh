#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  Nimbus Seedbox — installation
#  Génère .env avec des secrets aléatoires, prépare les dossiers, construit et
#  démarre la pile Docker, puis affiche les identifiants administrateur.
#
#  Usage : ./scripts/install.sh [--url https://seedbox.example.com] [--admin admin]
#                               [--downloads /chemin] [--torrent-port 6881]
#                               [--panel-port 8080] [--warp] [--cloud] [--build]
#                               [--no-start] [--force]
#
#  --warp  : fait sortir le trafic BitTorrent par Cloudflare WARP (gratuit, avec
#            coupe-circuit) pour ne jamais exposer l'IP du serveur aux pairs.
#  --cloud : ajoute rclone, pour copier les téléchargements vers un stockage cloud.
#  --build : construit les images sur le serveur au lieu de télécharger celles publiées.
# ─────────────────────────────────────────────────────────────────────────────
set -Eeuo pipefail
cd "$(dirname "$0")/.."

if [[ -t 1 ]]; then
  B=$'\e[1m'; D=$'\e[2m'; G=$'\e[32m'; Y=$'\e[33m'; R=$'\e[31m'; C=$'\e[36m'; N=$'\e[0m'
else
  B=''; D=''; G=''; Y=''; R=''; C=''; N=''
fi
info() { printf '%s›%s %s\n' "$C" "$N" "$*"; }
ok()   { printf '%s✔%s %s\n' "$G" "$N" "$*"; }
warn() { printf '%s!%s %s\n' "$Y" "$N" "$*"; }
die()  { printf '%s✖ %s%s\n' "$R" "$*" "$N" >&2; exit 1; }

URL=""; ADMIN="admin"; DOWNLOADS="./data/downloads"; TORRENT_PORT="6881"; PANEL_PORT="8080"
START=1; FORCE=0; WARP=0; CLOUD=0; BUILD=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --url) URL="${2:?}"; shift 2 ;;
    --admin) ADMIN="${2:?}"; shift 2 ;;
    --downloads) DOWNLOADS="${2:?}"; shift 2 ;;
    --torrent-port) TORRENT_PORT="${2:?}"; shift 2 ;;
    --panel-port) PANEL_PORT="${2:?}"; shift 2 ;;
    --warp) WARP=1; shift ;;
    --cloud) CLOUD=1; shift ;;
    --build) BUILD=1; shift ;;
    --no-start) START=0; shift ;;
    --force) FORCE=1; shift ;;
    -h|--help) sed -n '2,16p' "$0"; exit 0 ;;
    *) die "Option inconnue : $1" ;;
  esac
done

printf '\n%s  Nimbus Seedbox — installation%s\n\n' "$B" "$N"

command -v docker >/dev/null || die "Docker est requis : https://docs.docker.com/engine/install/"
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 est requis (commande « docker compose »)."
docker info >/dev/null 2>&1 || die "Impossible de joindre Docker (droits ? essayez avec un utilisateur du groupe docker)."

if [[ -f .env && $FORCE -ne 1 ]]; then
  die ".env existe déjà. Relancez avec --force pour le régénérer (les secrets actuels seront perdus)."
fi

if [[ -z "$URL" ]]; then
  if [[ -t 0 ]]; then
    read -r -p "URL publique du panneau [http://localhost:${PANEL_PORT}] : " URL
  fi
  URL="${URL:-http://localhost:${PANEL_PORT}}"
fi
[[ "$URL" =~ ^https?://[^/]+$ ]] || die "URL invalide « $URL » (ex. https://seedbox.example.com, sans chemin)."
[[ "$ADMIN" =~ ^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$ ]] || die "Nom d'administrateur invalide : 3 à 32 caractères a-z, 0-9, . _ -"
[[ "$URL" == https://* ]] || warn "PUBLIC_URL n'est pas en HTTPS : à réserver aux tests locaux."
[[ "$DOWNLOADS" != *[\|\&\\]* ]] || die "Le chemin des téléchargements ne doit contenir ni « | », ni « & », ni « \\ »."
[[ "$TORRENT_PORT" =~ ^[0-9]+$ && "$PANEL_PORT" =~ ^[0-9]+$ ]] || die "Les ports doivent être numériques."

# Chaîne aléatoire alphanumérique (sans SIGPIPE avec pipefail).
rand() {
  local n=$1 out=""
  while [[ ${#out} -lt $n ]]; do out+=$(head -c 96 /dev/urandom | LC_ALL=C tr -dc 'A-Za-z0-9'); done
  printf '%s' "${out:0:$n}"
}

PUID="${SUDO_UID:-$(id -u)}"; PGID="${SUDO_GID:-$(id -g)}"
if [[ "$PUID" == "0" ]]; then PUID=1000; PGID=1000; warn "Exécuté en root : les fichiers appartiendront à l'UID 1000."; fi

APP_SECRET=$(rand 64)
QBT_PASSWORD=$(rand 32)
ADMIN_PASSWORD=$(rand 20)
RCLONE_RC_PASS=$(rand 32)

umask 077
sed \
  -e "s|^PUBLIC_URL=.*|PUBLIC_URL=${URL}|" \
  -e "s|^PANEL_PORT=.*|PANEL_PORT=${PANEL_PORT}|" \
  -e "s|^APP_SECRET=.*|APP_SECRET=${APP_SECRET}|" \
  -e "s|^QBT_PASSWORD=.*|QBT_PASSWORD=${QBT_PASSWORD}|" \
  -e "s|^RCLONE_RC_PASS=.*|RCLONE_RC_PASS=${RCLONE_RC_PASS}|" \
  -e "s|^INITIAL_ADMIN_USERNAME=.*|INITIAL_ADMIN_USERNAME=${ADMIN}|" \
  -e "s|^INITIAL_ADMIN_PASSWORD=.*|INITIAL_ADMIN_PASSWORD=${ADMIN_PASSWORD}|" \
  -e "s|^DOWNLOADS_PATH=.*|DOWNLOADS_PATH=${DOWNLOADS}|" \
  -e "s|^PUID=.*|PUID=${PUID}|" \
  -e "s|^PGID=.*|PGID=${PGID}|" \
  -e "s|^TORRENT_PORT=.*|TORRENT_PORT=${TORRENT_PORT}|" \
  .env.example > .env
# Options retenues par COMPOSE_FILE : incluses par tout `docker compose …`. La version du client
# WARP n'est pas figée dans .env : elle suit les mises à jour de Nimbus (Cloudflare retire les
# anciennes versions de son dépôt).
COMPOSE_FILES="docker-compose.yml"
if [[ $WARP -eq 1 ]]; then COMPOSE_FILES+=":docker-compose.warp.yml"; fi
if [[ $CLOUD -eq 1 ]]; then COMPOSE_FILES+=":docker-compose.rclone.yml"; fi
if [[ "$COMPOSE_FILES" != "docker-compose.yml" ]]; then
  sed -i.bak -e "s|^# COMPOSE_FILE=.*|COMPOSE_FILE=${COMPOSE_FILES}|" .env && rm -f .env.bak
fi
chmod 600 .env
ok "Fichier .env généré (permissions 600)"

umask 022
mkdir -p data/app data/qbittorrent "$DOWNLOADS/users"
chmod 700 data/app
if [[ $WARP -eq 1 ]]; then
  mkdir -p data/warp data/warp-status && chmod 700 data/warp && chmod 755 data/warp-status
  ok "Option WARP activée : le trafic BitTorrent sortira par Cloudflare WARP"
fi
if [[ $CLOUD -eq 1 ]]; then
  mkdir -p data/rclone && chmod 700 data/rclone
  ok "Option cloud activée : créez un remote avec « docker compose run --rm rclone config »"
fi
if [[ "$(id -u)" == "0" ]]; then chown -R "$PUID:$PGID" data "$DOWNLOADS"; fi
ok "Dossiers prêts (données : ./data, téléchargements : $DOWNLOADS)"

# NIMBUS_BUILD=1 indique à scripts/update.sh de reconstruire plutôt que de télécharger.
use_build() { grep -q '^NIMBUS_BUILD=' .env || printf 'NIMBUS_BUILD=1\n' >>.env; }
if [[ $BUILD -eq 1 ]]; then use_build; fi

if [[ $START -eq 0 ]]; then
  info "Démarrage ignoré (--no-start). Lancez : docker compose up -d"
  exit 0
fi

# Images publiées (amd64, arm64) par défaut ; construction locale sur demande ou en repli.
if [[ $BUILD -eq 1 ]]; then
  info "Construction et démarrage des conteneurs (quelques minutes la première fois)…"
  docker compose up -d --build
else
  info "Téléchargement des images…"
  if docker compose pull --quiet; then
    docker compose up -d
  else
    warn "Images publiées indisponibles : construction locale (quelques minutes)…"
    use_build
    docker compose up -d --build
  fi
fi

info "Attente du panneau…"
for _ in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:${PANEL_PORT}/api/health" >/dev/null 2>&1; then break; fi
  sleep 2
done
curl -fsS "http://127.0.0.1:${PANEL_PORT}/api/health" >/dev/null 2>&1 || die "Le panneau ne répond pas : docker compose logs app"
ok "Nimbus est en ligne"

cat <<EOF

  ${B}Connexion${N}
  ─────────────────────────────────────────────────────
  URL            : ${B}${URL}${N}
  Identifiant    : ${B}${ADMIN}${N}
  Mot de passe   : ${B}${ADMIN_PASSWORD}${N}   ${D}(temporaire)${N}
  ─────────────────────────────────────────────────────
  ${D}Le changement de mot de passe sera exigé à la première connexion.
  Activez ensuite la double authentification dans Paramètres › Sécurité.${N}

  Prochaine étape : placer un reverse proxy TLS devant 127.0.0.1:${PANEL_PORT}
  (exemples : deploy/nginx/seedbox.conf ou docker-compose.caddy.yml).

  Mises à jour depuis l'interface (Paramètres › Mises à jour) : installez une fois
  l'assistant avec ${B}sudo ./scripts/update.sh --install-service${N}

EOF
