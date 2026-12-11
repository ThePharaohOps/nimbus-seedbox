#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  Nimbus Seedbox — mise à jour
#
#  Usage : ./scripts/update.sh                    installe la dernière version publiée si
#                                                 elle est plus récente que celle en service
#          ./scripts/update.sh --check            versions en service et publiée
#          ./scripts/update.sh --force            réinstalle même si la version est à jour
#          sudo ./scripts/update.sh --install-service
#                                                 installe l'assistant (systemd) : mises à jour
#                                                 depuis l'interface et, si activées, la nuit
#          sudo ./scripts/update.sh --uninstall-service
#          ./scripts/update.sh --service          point d'entrée de systemd ou cron
#
#  Étapes : sauvegarde de la base, fichiers de configuration (tag Git de la release),
#  images publiées, redémarrage, contrôle du panneau. En cas d'échec au démarrage, retour
#  automatique à la version précédente.
# ─────────────────────────────────────────────────────────────────────────────
set -Euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd -P)"
UPD="$ROOT/data/app/updates"
API="${NIMBUS_UPDATE_API:-https://api.github.com}"
HEALTH_TIMEOUT="${NIMBUS_HEALTH_TIMEOUT:-240}"
HEALTH_INTERVAL="${NIMBUS_HEALTH_INTERVAL:-5}"
KEEP_BACKUPS=5
VERSION_RE='^[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}$'

REPO="" RUN_ID="" FROM="" TO="" STARTED="" OLD_HEAD="" OLD_PIN="" PIN_CHANGED=0

say() { printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"; }
die() {
  say "✖ $*" >&2
  exit 1
}
usage() { sed -n '2,19p' "$0" | sed 's/^# \{0,1\}//'; }
is_version() { printf '%s' "$1" | grep -Eq "$VERSION_RE"; }

# ── .env ─────────────────────────────────────────────────────────────────────
env_get() {
  [ -r .env ] || return 0
  sed -n "s/^$1=//p" .env | tail -n 1
}
# Réécrit .env en place (même fichier : droits et propriétaire inchangés).
env_set() {
  local key=$1 value=$2 tmp
  tmp=$(mktemp)
  if grep -q "^$key=" .env; then
    sed "s|^$key=.*|$key=$value|" .env >"$tmp"
  elif grep -q "^# *$key=" .env; then
    sed "s|^# *$key=.*|$key=$value|" .env >"$tmp"
  else
    { cat .env; printf '%s=%s\n' "$key" "$value"; } >"$tmp"
  fi
  cat "$tmp" >.env
  rm -f "$tmp"
}

# ── Git (lancé avec le compte propriétaire du dépôt : jamais de fichiers root dans .git) ─
owner_of() { stat -c %U "$1" 2>/dev/null || stat -f %Su "$1"; }
uid_of() { stat -c %u "$1" 2>/dev/null || stat -f %u "$1"; }
git_() {
  local owner
  owner=$(owner_of "$ROOT")
  if [ "$(id -u)" = 0 ] && [ "$owner" != root ]; then
    if command -v runuser >/dev/null 2>&1; then runuser -u "$owner" -- git "$@"; else sudo -u "$owner" git "$@"; fi
  else
    git "$@"
  fi
}
is_git() { [ -d .git ] && git_ rev-parse --is-inside-work-tree >/dev/null 2>&1; }

# Dépôt suivi : UPDATE_REPO (.env), sinon le dépôt GitHub d'origine, sinon le dépôt officiel.
repo_slug() {
  local slug url
  slug=$(env_get UPDATE_REPO)
  if [ -z "$slug" ]; then
    url=$(git_ remote get-url origin 2>/dev/null || true)
    case "$url" in
      https://github.com/* | git@github.com:* | ssh://git@github.com/*)
        slug=$(printf '%s' "$url" | sed -E 's#^(https://github\.com/|git@github\.com:|ssh://git@github\.com/)##; s#\.git$##; s#/$##')
        ;;
    esac
  fi
  slug=${slug:-ThePharaohOps/nimbus-seedbox}
  printf '%s' "$slug" | grep -Eq '^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$' || die "Dépôt GitHub invalide : $slug"
  printf '%s' "$slug"
}

# Dernière release publiée (créée par la CI une fois les images en ligne).
latest_version() {
  local json tag
  json=$(curl -fsS --max-time 20 -H 'Accept: application/vnd.github+json' \
    -H 'User-Agent: nimbus-seedbox-updater' "$API/repos/$REPO/releases/latest") || return 1
  tag=$(printf '%s\n' "$json" | grep -o '"tag_name": *"[^"]*"' | head -n 1 | sed -E 's/.*"v?([^"]*)"$/\1/')
  is_version "$tag" || return 1
  printf '%s' "$tag"
}

# $1 > $2 ?
ver_gt() {
  local IFS=. i x y
  local -a a b
  read -r -a a <<<"$1"
  read -r -a b <<<"$2"
  for i in 0 1 2; do
    x=$((10#${a[i]:-0}))
    y=$((10#${b[i]:-0}))
    [ "$x" -gt "$y" ] && return 0
    [ "$x" -lt "$y" ] && return 1
  done
  return 1
}

# ── Docker ───────────────────────────────────────────────────────────────────
compose() { docker compose "$@"; }
app_running() { [ -n "$(compose ps --status running -q app 2>/dev/null)" ]; }
# Script Node dans le conteneur du panneau (en service, sinon conteneur éphémère).
app_node() {
  if app_running; then compose exec -T app node -e "$1"; else compose run --rm --no-deps -T app node -e "$1"; fi
}
running_version() {
  app_running || return 1
  compose exec -T app node -e 'fetch("http://127.0.0.1:"+(process.env.PORT||8080)+"/api/meta").then(r=>r.json()).then(m=>console.log(m.version)).catch(()=>process.exit(1))' 2>/dev/null |
    tr -d '\r' | tail -n 1
}
package_version() { sed -n -E 's/^  "version": "([0-9.]+)",?$/\1/p' package.json 2>/dev/null | head -n 1; }
current_version() {
  local v
  v=$(running_version || true)
  is_version "$v" || v=$(package_version)
  printf '%s' "$v"
}
project_images() { compose images -q 2>/dev/null | sort -u; }

wait_healthy() {
  local deadline v
  deadline=$(($(date +%s) + HEALTH_TIMEOUT))
  while [ "$(date +%s)" -lt "$deadline" ]; do
    v=$(running_version || true)
    [ "$v" = "$1" ] && return 0
    sleep "$HEALTH_INTERVAL"
  done
  return 1
}

# ── Dossier partagé avec le panneau (data/app/updates) ───────────────────────
ensure_dir() {
  [ -d "$ROOT/data/app" ] || die "Dossier data/app introuvable : lancez d'abord ./scripts/install.sh"
  if [ ! -d "$UPD" ]; then
    mkdir -p "$UPD"
    if [ "$(id -u)" = 0 ]; then chown "$(uid_of "$ROOT/data/app")" "$UPD"; fi
    chmod 700 "$UPD"
  fi
}

write_status() {
  local tmp="$UPD/.status.$$"
  {
    printf 'id=%s\nstate=%s\nfrom=%s\nto=%s\nstarted=%s\n' "$RUN_ID" "$1" "$FROM" "$TO" "$STARTED"
    [ "$1" = running ] || printf 'finished=%s\n' "$(date +%s)"
    printf 'code=%s\n' "${2:-}"
  } >"$tmp"
  chmod 644 "$tmp"
  mv -f "$tmp" "$UPD/status"
}

LOCK="$UPD/.lock"
take_lock() {
  if ! mkdir "$LOCK" 2>/dev/null; then
    # Verrou abandonné (assistant interrompu) : repris après deux heures.
    [ -n "$(find "$LOCK" -maxdepth 0 -mmin +120 2>/dev/null)" ] || return 1
    rm -rf "$LOCK"
    mkdir "$LOCK" 2>/dev/null || return 1
  fi
  trap 'rmdir "$LOCK" 2>/dev/null || true' EXIT
}

# ── Mise à jour ──────────────────────────────────────────────────────────────
backup_db() {
  local stamp out
  stamp=$(date -u +%Y%m%d-%H%M%S)
  # Version et date validées : aucune donnée extérieure dans le script Node.
  out=$(app_node "const fs=require('node:fs');const {DatabaseSync}=require('node:sqlite');const d='/data/backups';fs.mkdirSync(d,{recursive:true,mode:0o700});const f=d+'/nimbus-pre-update-$1-$stamp.db';fs.closeSync(fs.openSync(f,'wx',0o600));const db=new DatabaseSync('/data/nimbus.db');try{db.exec(\"VACUUM INTO '\"+f+\"'\")}finally{db.close()}console.log(f)") || return 1
  say "  base sauvegardée : data/app/backups/$(basename "$(printf '%s' "$out" | tr -d '\r' | tail -n 1)")"
  # Seules les sauvegardes de l'assistant sont élaguées (celles de l'interface ont leurs propres règles).
  # shellcheck disable=SC2012 # noms maîtrisés (nimbus-pre-update-<version>-<date>.db)
  ls -1t "$ROOT"/data/app/backups/nimbus-pre-update-*.db 2>/dev/null | tail -n +$((KEEP_BACKUPS + 1)) | while read -r f; do rm -f "$f"; done
}

restore_files() {
  if [ -n "$OLD_HEAD" ]; then git_ reset --keep --quiet "$OLD_HEAD" || say "! git : retour au commit $OLD_HEAD impossible"; fi
  if [ "$PIN_CHANGED" = 1 ]; then env_set NIMBUS_VERSION "$OLD_PIN"; fi
}

fail() {
  write_status failed "$1"
  say "✖ $2"
  return 1
}

rollback() {
  local code=$1
  say "✖ Échec à l'étape « $code » : retour à la version ${FROM}…"
  restore_files
  # Images de la version précédente, figées pour ne pas repartir sur « latest ».
  if [ "$(env_get NIMBUS_BUILD)" = 1 ]; then
    compose build
  else
    env_set NIMBUS_VERSION "$FROM"
    compose pull --quiet
  fi
  compose stop qbittorrent >/dev/null 2>&1 || true
  if compose up -d && wait_healthy "$FROM"; then
    printf '%s\n' "$TO" >"$UPD/failed-version"
    write_status rolled-back "$code"
    say "Retour à la version $FROM réussi."
    [ "$(env_get NIMBUS_BUILD)" = 1 ] || say "NIMBUS_VERSION=$FROM est figé dans .env : la prochaine mise à jour le remplacera."
  else
    write_status failed "$code"
    say "✖ Le retour arrière a échoué : vérifiez « docker compose ps » et « docker compose logs app »."
  fi
  return 1
}

prune_images() {
  local id now
  now=$(project_images)
  for id in $1; do
    printf '%s\n' "$now" | grep -qx "$id" || docker image rm "$id" >/dev/null 2>&1 || true
  done
}

do_update() {
  local mode=$1 force=$2 latest current old_images
  REPO=$(repo_slug)
  RUN_ID=$(date -u +%Y%m%dT%H%M%SZ)
  STARTED=$(date +%s)
  current=$(current_version)
  is_version "$current" || current=0.0.0
  FROM=$current
  say "Nimbus en service : $current (dépôt $REPO)"
  latest=$(latest_version) || {
    TO=""
    fail github "Impossible de lire la dernière version publiée sur GitHub"
    return 1
  }
  TO=$latest
  say "Dernière version publiée : $latest"
  if [ "$force" != 1 ] && ! ver_gt "$latest" "$current"; then
    write_status up-to-date
    say "✔ Nimbus est à jour"
    return 0
  fi
  if [ "$mode" = auto ] && [ "$(cat "$UPD/failed-version" 2>/dev/null)" = "$latest" ]; then
    say "La version $latest a déjà échoué ici : pas de nouvel essai automatique (lancez-la depuis l'interface)."
    return 0
  fi
  write_status running

  say "1/5 Sauvegarde de la base…"
  backup_db "$current" || {
    fail backup "Sauvegarde impossible : mise à jour annulée"
    return 1
  }

  say "2/5 Fichiers de configuration (v$latest)…"
  if is_git; then
    OLD_HEAD=$(git_ rev-parse HEAD)
    git_ fetch --quiet --no-tags "${NIMBUS_GIT_URL:-https://github.com/$REPO.git}" "+refs/tags/v$latest:refs/tags/v$latest" || {
      fail git-fetch "Tag v$latest introuvable sur GitHub"
      return 1
    }
    # Avance rapide uniquement : des modifications locales ne sont jamais écrasées.
    git_ merge --ff-only --quiet "v$latest" || {
      OLD_HEAD=""
      fail git-diverged "Le dépôt local a divergé (commits ou modifications locales) : mettez-le à jour à la main (git status)"
      return 1
    }
  else
    say "  pas de dépôt Git : seules les images sont mises à jour"
  fi
  OLD_PIN=$(env_get NIMBUS_VERSION)
  if is_version "$OLD_PIN"; then
    env_set NIMBUS_VERSION "$latest"
    PIN_CHANGED=1
  fi

  say "3/5 Téléchargement…"
  old_images=$(project_images)
  if [ "$(env_get NIMBUS_BUILD)" = 1 ]; then
    compose build --pull || {
      restore_files
      fail build "Construction des images impossible"
      return 1
    }
  else
    compose pull --quiet || {
      restore_files
      fail pull "Téléchargement des images impossible"
      return 1
    }
  fi

  say "4/5 Redémarrage…"
  # qBittorrent réécrit sa configuration à l'arrêt : arrêt propre avant la recréation.
  compose stop qbittorrent >/dev/null 2>&1 || true
  compose up -d || {
    rollback start
    return 1
  }

  say "5/5 Contrôle du panneau…"
  wait_healthy "$latest" || {
    rollback health
    return 1
  }
  write_status success
  rm -f "$UPD/failed-version"
  prune_images "$old_images"
  say "✔ Nimbus $latest est en service"
}

run_logged() {
  take_lock || {
    say "Une mise à jour est déjà en cours"
    return 0
  }
  : >"$UPD/update.log"
  chmod 644 "$UPD/update.log"
  do_update "$@" 2>&1 | tee -a "$UPD/update.log"
  return "${PIPESTATUS[0]}"
}

# systemd (demande depuis l'interface, minuteur de la nuit) ou cron.
service_mode() {
  ensure_dir
  touch "$UPD/agent"
  if [ -f "$UPD/request" ]; then
    rm -f "$UPD/request"
    run_logged request 0
  elif [ -f "$UPD/auto" ]; then
    # Au plus un essai automatique toutes les 20 heures (cron peut appeler à la minute).
    [ -z "$(find "$UPD/.last-auto" -mmin -1200 2>/dev/null)" ] || return 0
    touch "$UPD/.last-auto"
    run_logged auto 0
    return
  fi
  return 0
}

check_mode() {
  local current latest
  REPO=$(repo_slug)
  current=$(current_version)
  latest=$(latest_version) || die "GitHub injoignable ($API/repos/$REPO)"
  printf 'En service : %s\nPubliée    : %s\n' "${current:-inconnue}" "$latest"
  if ver_gt "$latest" "${current:-0.0.0}"; then echo "→ Mise à jour disponible : ./scripts/update.sh"; else echo "✔ À jour"; fi
}

# ── Assistant systemd ────────────────────────────────────────────────────────
UNITS=/etc/systemd/system
install_service() {
  local owner user
  [ "$(id -u)" = 0 ] || die "Droits root requis : sudo $0 --install-service"
  command -v systemctl >/dev/null 2>&1 ||
    die "systemd introuvable. Avec cron : * * * * * $ROOT/scripts/update.sh --service"
  case "$ROOT" in *[!A-Za-z0-9/._-]*) die "Chemin non pris en charge par systemd : $ROOT" ;; esac
  [ -f .env ] || die ".env introuvable : lancez d'abord ./scripts/install.sh"
  ensure_dir
  # Compte d'exécution : le propriétaire du dépôt s'il peut piloter Docker et lire .env
  # (aucun nouveau droit), sinon root si le dépôt appartient à root.
  owner=$(owner_of "$ROOT")
  if [ "$owner" = root ]; then
    user=root
  elif runuser -u "$owner" -- docker info >/dev/null 2>&1 && runuser -u "$owner" -- test -r .env -a -w "$UPD"; then
    user=$owner
  else
    die "Le compte $owner (propriétaire du dépôt) doit pouvoir lancer Docker, lire .env et écrire dans data/app/updates."
  fi

  cat >"$UNITS/nimbus-update.service" <<EOF
[Unit]
Description=Nimbus Seedbox — mise à jour
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=$user
ExecStart=$ROOT/scripts/update.sh --service
TimeoutStartSec=45min
NoNewPrivileges=yes
PrivateTmp=yes
EOF
  cat >"$UNITS/nimbus-update.path" <<EOF
[Unit]
Description=Nimbus Seedbox — demandes de mise à jour depuis l'interface

[Path]
PathExists=$UPD/request
Unit=nimbus-update.service

[Install]
WantedBy=multi-user.target
EOF
  cat >"$UNITS/nimbus-update.timer" <<EOF
[Unit]
Description=Nimbus Seedbox — passage quotidien (mises à jour automatiques si activées)

[Timer]
OnCalendar=*-*-* 04:00:00
RandomizedDelaySec=1h
Persistent=true
Unit=nimbus-update.service

[Install]
WantedBy=timers.target
EOF
  chmod 644 "$UNITS"/nimbus-update.service "$UNITS"/nimbus-update.path "$UNITS"/nimbus-update.timer
  systemctl daemon-reload
  systemctl enable --now nimbus-update.path nimbus-update.timer
  if [ "$user" = root ]; then touch "$UPD/agent"; else runuser -u "$user" -- touch "$UPD/agent"; fi
  say "✔ Assistant installé (compte : $user). Mises à jour possibles depuis Paramètres › Mises à jour."
}

uninstall_service() {
  [ "$(id -u)" = 0 ] || die "Droits root requis : sudo $0 --uninstall-service"
  systemctl disable --now nimbus-update.path nimbus-update.timer 2>/dev/null || true
  rm -f "$UNITS"/nimbus-update.service "$UNITS"/nimbus-update.path "$UNITS"/nimbus-update.timer
  systemctl daemon-reload
  rm -f "$UPD/agent" "$UPD/request"
  say "✔ Assistant désinstallé"
}

main() {
  case "${1:-}" in
    "" | --force)
      ensure_dir
      docker info >/dev/null 2>&1 || die "Impossible de joindre Docker (droits ? essayez avec un utilisateur du groupe docker)."
      run_logged manual "$([ "${1:-}" = --force ] && echo 1 || echo 0)"
      ;;
    --check) check_mode ;;
    --service) service_mode ;;
    --install-service) install_service ;;
    --uninstall-service) uninstall_service ;;
    -h | --help) usage ;;
    *) die "Option inconnue : $1 (voir --help)" ;;
  esac
}

# Tout est lu avant de s'exécuter : la mise à jour peut remplacer ce fichier sans risque.
main "$@"
exit $?
