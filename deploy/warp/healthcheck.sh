#!/bin/sh
# Sain seulement si un processus non root (même situation que qBittorrent, uid 1000)
# sort sur Internet par le tunnel WARP. Cloudflare répond « warp=on » dans ce cas.
set -eu
trace="$(setpriv --reuid=65534 --regid=65534 --clear-groups \
  curl -fsS --max-time 8 https://www.cloudflare.com/cdn-cgi/trace)" || exit 1
printf '%s\n' "$trace" | grep -qx 'warp=on'
