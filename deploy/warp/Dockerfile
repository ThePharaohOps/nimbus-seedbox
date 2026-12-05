# syntax=docker/dockerfile:1.7
# Conteneur « warp » : client Cloudflare WARP officiel (dépôt pkg.cloudflareclient.com)
# en mode tunnel complet, avec coupe-circuit nftables. qBittorrent partage son réseau
# (network_mode: service:warp) : ses pairs voient une IP Cloudflare, jamais celle du serveur.

# Ubuntu LTS uniquement : Cloudflare publie un dépôt WARP par version LTS, pas pour les
# versions intermédiaires (9 mois de support).
FROM ubuntu:26.04

# Version épinglée du client ; mettre à jour ici puis reconstruire (voir README, « Option WARP »).
ARG WARP_VERSION=2026.9.3927.0
# Empreinte de la clé de signature du dépôt Cloudflare, vérifiée avant toute installation.
ARG WARP_KEY_FINGERPRINT=C068A2B5771775193CBE1F2F6E2DD2174FA1C3BA

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl gnupg nftables iproute2 dbus util-linux \
 && curl -fsSL https://pkg.cloudflareclient.com/pubkey.gpg -o /tmp/warp.asc \
 && FPR="$(gpg --show-keys --with-colons /tmp/warp.asc | awk -F: '$1=="fpr"{print $10; exit}')" \
 && echo "Empreinte de la clé Cloudflare WARP : $FPR" \
 && if [ -n "${WARP_KEY_FINGERPRINT}" ] && [ "$FPR" != "${WARP_KEY_FINGERPRINT}" ]; then \
      echo "Empreinte inattendue (attendue : ${WARP_KEY_FINGERPRINT})" >&2; exit 1; fi \
 && gpg --dearmor -o /usr/share/keyrings/cloudflare-warp.gpg /tmp/warp.asc \
 && rm /tmp/warp.asc \
 && . /etc/os-release \
 && echo "deb [signed-by=/usr/share/keyrings/cloudflare-warp.gpg] https://pkg.cloudflareclient.com/ ${VERSION_CODENAME} main" \
      > /etc/apt/sources.list.d/cloudflare-client.list \
 && apt-get update \
 && if ! apt-cache madison cloudflare-warp | grep -qF " ${WARP_VERSION} "; then \
      echo "Version ${WARP_VERSION} du client WARP indisponible dans le dépôt Cloudflare (les anciennes" >&2; \
      echo "versions en sont retirées). Versions disponibles :" >&2; \
      apt-cache madison cloudflare-warp | awk '{print "  " $3}' >&2; \
      echo "Retirez WARP_VERSION de .env (la version suit alors Nimbus) ou indiquez-en une disponible." >&2; \
      exit 1; fi \
 && apt-get install -y --no-install-recommends "cloudflare-warp=${WARP_VERSION}" \
 && apt-get clean \
 && rm -rf /var/lib/apt/lists/*

COPY --chmod=0755 entrypoint.sh /usr/local/bin/nimbus-warp
COPY --chmod=0755 healthcheck.sh /usr/local/bin/nimbus-warp-health

# Vérifie que le trafic d'un utilisateur NON root (comme qBittorrent) sort bien par WARP.
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 CMD ["/usr/local/bin/nimbus-warp-health"]

ENTRYPOINT ["/usr/local/bin/nimbus-warp"]
