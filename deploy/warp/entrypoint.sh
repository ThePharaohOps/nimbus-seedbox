#!/bin/sh
# Démarrage du conteneur WARP :
#   1. coupe-circuit nftables AVANT toute connexion (aucune fuite possible au démarrage) ;
#   2. démon WARP officiel (warp-svc) ;
#   3. enregistrement gratuit (une seule fois, conservé dans /var/lib/cloudflare-warp),
#      mode tunnel complet, connexion.
# Si warp-svc s'arrête, le conteneur s'arrête : qBittorrent, qui partage ce réseau,
# perd alors tout accès (comportement voulu).
set -eu

log() { echo "[nimbus-warp] $*"; }

# ── 1. Coupe-circuit ────────────────────────────────────────────────────────────
# Sous-réseaux Docker directement connectés (le panneau joint la WebUI de qBittorrent
# par le réseau « backend ») : seuls réseaux joignables hors tunnel.
LOCAL_NETS="$(ip -4 route show scope link | awk '{print $1}' | paste -sd, -)"
if [ -z "$LOCAL_NETS" ]; then
  log "aucun réseau local détecté, arrêt" >&2
  exit 1
fi
log "réseaux locaux autorisés : $LOCAL_NETS"
WEBUI_PORT="${WEBUI_PORT:-8080}"

nft -f - <<EOF
table inet nimbus_killswitch
delete table inet nimbus_killswitch
table inet nimbus_killswitch {
  chain output {
    type filter hook output priority filter; policy drop;
    oifname "lo" accept
    # Tout ce qui passe par le tunnel WARP est autorisé.
    oifname "CloudflareWARP" accept
    # Le démon WARP (root) doit joindre Cloudflare hors tunnel pour établir le tunnel.
    # qBittorrent tourne en uid 1000 : il n'a donc AUCUNE sortie hors tunnel.
    meta skuid 0 accept
    # Réponses de la WebUI au panneau. qBittorrent n'ouvre jamais lui-même de connexion vers
    # les réseaux Docker (panneau, passerelle de l'hôte) : un lien malveillant (flux RSS,
    # redirection) ne peut pas lui faire contacter le réseau interne.
    ct state established,related accept
  }
  chain input {
    type filter hook input priority filter; policy drop;
    iifname "lo" accept
    ct state established,related accept
    iifname "CloudflareWARP" accept
    ip saddr { $LOCAL_NETS } tcp dport $WEBUI_PORT accept
    # ICMP (1) et ICMPv6 (58), indispensables à la découverte du MTU.
    meta l4proto { 1, 58 } accept
  }
}
EOF
log "coupe-circuit actif"

# ── 2. Démon WARP ───────────────────────────────────────────────────────────────
mkdir -p /run/dbus
rm -f /run/dbus/pid
dbus-daemon --system --fork >/dev/null 2>&1 || log "dbus indisponible (non bloquant)"

cli() { warp-cli --accept-tos "$@"; }

# ── Statut lu par le panneau (fichier JSON, aucun port réseau supplémentaire) ─────
# Vérifié par un utilisateur NON root, donc par le même chemin que qBittorrent :
# « tunnel » n'est vrai que si Cloudflare confirme « warp=on ».
STATUS_DIR="${STATUS_DIR:-/nimbus-status}"
STATUS_INTERVAL="${STATUS_INTERVAL:-30}"

trace() {
  setpriv --reuid=65534 --regid=65534 --clear-groups \
    curl "$1" -fsS --max-time 6 https://www.cloudflare.com/cdn-cgi/trace 2>/dev/null || true
}
# Valeur d'un champ « clé=valeur », réduite à une liste blanche de caractères (JSON sûr).
field() { printf '%s\n' "$1" | sed -n "s/^$2=//p" | head -n 1 | tr -cd "$3" | cut -c1-64; }
json_str() { if [ -n "$1" ]; then printf '"%s"' "$1"; else printf 'null'; fi; }

write_status() {
  [ -d "$STATUS_DIR" ] || return 0
  service="$(cli status 2>/dev/null | sed -n 's/^Status update: //p' | head -n 1 | tr -cd 'A-Za-z ' | cut -c1-32)"
  t4="$(trace -4)"
  t6="$(trace -6)"
  ip4="$(field "$t4" ip '0-9.')"
  ip6="$(field "$t6" ip '0-9a-fA-F:')"
  both="$(printf '%s\n%s\n' "$t4" "$t6")"
  colo="$(field "$both" colo 'A-Z')"
  loc="$(field "$both" loc 'A-Z')"
  tunnel=false
  if printf '%s\n' "$both" | grep -qx 'warp=on'; then tunnel=true; fi
  tmp="$STATUS_DIR/.status.json.tmp"
  printf '{"version":1,"checkedAt":"%s","service":%s,"tunnel":%s,"ipv4":%s,"ipv6":%s,"colo":%s,"loc":%s}\n' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(json_str "$service")" "$tunnel" \
    "$(json_str "$ip4")" "$(json_str "$ip6")" "$(json_str "$colo")" "$(json_str "$loc")" >"$tmp"
  chmod 0644 "$tmp"
  mv -f "$tmp" "$STATUS_DIR/status.json"
}

status_loop() {
  while :; do
    write_status || true
    sleep "$STATUS_INTERVAL"
  done
}
status_loop &
STATUS_PID=$!

SVC_PID=
STOPPING=
trap 'STOPPING=1; kill "$STATUS_PID" 2>/dev/null; [ -n "$SVC_PID" ] && kill -TERM "$SVC_PID" 2>/dev/null' TERM INT

# Le démon est relancé sur place s'il s'arrête : le conteneur (et donc l'espace réseau
# partagé avec qBittorrent, avec son coupe-circuit) reste en place. Sans cela,
# qBittorrent resterait coupé du réseau jusqu'à son propre redémarrage.
while :; do
  warp-svc --accept-tos &
  SVC_PID=$!

  i=0
  until cli status >/dev/null 2>&1; do
    i=$((i + 1))
    if [ "$i" -gt 60 ] || ! kill -0 "$SVC_PID" 2>/dev/null; then
      log "le démon WARP ne répond pas" >&2
      break
    fi
    sleep 1
  done

  # ── 3. Enregistrement et connexion ────────────────────────────────────────────
  if cli status >/dev/null 2>&1; then
    if cli registration show >/dev/null 2>&1; then
      log "appareil WARP déjà enregistré"
    else
      log "enregistrement d'un nouvel appareil WARP (gratuit)"
      cli registration new
    fi
    cli mode warp >/dev/null
    cli connect >/dev/null
    log "connexion demandée"
  fi

  wait "$SVC_PID" || true
  [ -n "$STOPPING" ] && exit 0
  log "warp-svc s'est arrêté, relance dans 5 s" >&2
  kill -TERM "$SVC_PID" 2>/dev/null || true
  sleep 5
done
