<p align="center">
  <img src="docs/nimbus-logo.jpg" alt="Nimbus — Seedbox Solution, open source" width="560">
</p>

<p align="center">
  <img alt="MIT License" src="https://img.shields.io/badge/license-MIT-2f81f7">
  <img alt="Node.js 26" src="https://img.shields.io/badge/Node.js-26-339933?logo=nodedotjs&logoColor=white">
  <img alt="qBittorrent 5.3" src="https://img.shields.io/badge/qBittorrent-5.3-2f67ba?logo=qbittorrent&logoColor=white">
  <img alt="Docker Compose" src="https://img.shields.io/badge/Docker-Compose-2496ed?logo=docker&logoColor=white">
  <a href="https://www.reddit.com/r/NimbusSeedbox/"><img alt="Reddit community" src="https://img.shields.io/badge/Reddit-r%2FNimbusSeedbox-ff4500?logo=reddit&logoColor=white"></a>
</p>

<p align="center">
  🇬🇧 <b>English</b> · 🇫🇷 <a href="README.fr.md">Français</a>
</p>

# Nimbus — a private, secure and elegant seedbox

Nimbus is a self-hosted seedbox. It pairs the proven **qBittorrent** engine with a
**modern web panel** built from scratch with security in mind, and deploys in a single
command with Docker.

- **Engine**: qBittorrent 5.3, isolated on an internal Docker network. It is never exposed.
- **Panel**: Node.js (Fastify) API + React interface, in a single hardened image.
- **Privacy**: free **WARP** option or **VPN**, with a kill-switch: the server's address is
  never revealed to peers, and the panel shows, live, the IP peers actually see.
- **Automation**: RSS feeds with automatic download rules, notifications to ntfy, Discord,
  Telegram or a webhook.
- **Interface**: in English and French (switch at any time), light and dark themes, responsive,
  keyboard-accessible, installable as an app.

---

## Screenshots

<p align="center">
  <img src="docs/screenshots/en/dashboard-dark.png" alt="Dashboard: live transfer rates, continue watching, activity, storage and privacy status (dark theme)" width="100%">
  <br><sub>Dashboard: live transfer rates, continue watching, activity, storage and privacy status (dark theme)</sub>
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/en/torrents.png" alt="Torrents: filters, labels, search, per-user ownership and bulk actions"><br><sub>Torrents: filters, labels, search, per-user ownership and bulk actions</sub></td>
    <td width="50%"><img src="docs/screenshots/en/torrent-details.png" alt="Torrent details: stats, files, trackers and peers"><br><sub>Torrent details: stats, files, trackers and peers</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/en/create-torrent.png" alt="Create a .torrent from a file or folder and seed it right away"><br><sub>Create a .torrent from a file or folder and seed it right away</sub></td>
    <td width="50%"><img src="docs/screenshots/en/player.jpg" alt="In-browser playback with subtitles"><br><sub>In-browser playback with subtitles</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/en/formats.jpg" alt="Any format: HEVC and DTS converted on the fly, audio track choice, resume where you stopped"><br><sub>Any format: HEVC and DTS converted on the fly, audio track choice, resume where you stopped</sub></td>
    <td width="50%"><img src="docs/screenshots/en/files.png" alt="Files: rename, move, mark as watched, playback progress"><br><sub>Files: rename, move, mark as watched, playback progress</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/en/move.png" alt="Move a file: its torrent keeps seeding and its share links still work"><br><sub>Move a file: its torrent keeps seeding and its share links still work</sub></td>
    <td width="50%"><img src="docs/screenshots/en/extraction.png" alt="RAR, ZIP, 7z and TAR extraction, on demand or automatic"><br><sub>RAR, ZIP, 7z and TAR extraction, on demand or automatic</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/en/cleanup.png" alt="Disk cleanup: what takes up space, and files without a torrent"><br><sub>Disk cleanup: what takes up space, and files without a torrent</sub></td>
    <td width="50%"><img src="docs/screenshots/en/media-library.png" alt="Jellyfin or Plex library refreshed after each download"><br><sub>Jellyfin or Plex library refreshed after each download</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/en/invitations.png" alt="Invitation links, with a quota and an expiry date"><br><sub>Invitation links, with a quota and an expiry date</sub></td>
    <td width="50%"><img src="docs/screenshots/en/invite.png" alt="The invited person creates their own account"><br><sub>The invited person creates their own account</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/en/users.png" alt="Multi-user: isolated spaces, quotas and per-user speed limits"><br><sub>Multi-user: isolated spaces, quotas and per-user speed limits</sub></td>
    <td width="50%"><img src="docs/screenshots/en/server.png" alt="Speed limits and reduced-speed scheduling"><br><sub>Speed limits and reduced-speed scheduling</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/en/applications.png" alt="Apps: access tokens for Sonarr, Radarr, Prowlarr and Prometheus"><br><sub>Apps: access tokens for Sonarr, Radarr, Prowlarr and Prometheus</sub></td>
    <td width="50%"><img src="docs/screenshots/en/cloud.png" alt="Cloud upload with rclone, automatic or on demand"><br><sub>Cloud upload with rclone, automatic or on demand</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/en/backups.png" alt="Database backups: manual, daily and before every update"><br><sub>Database backups: manual, daily and before every update</sub></td>
    <td width="50%"><img src="docs/screenshots/en/updates.png" alt="Updates from the interface, with automatic rollback"><br><sub>Updates from the interface, with automatic rollback</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/en/dashboard-light.png" alt="Light theme"><br><sub>Light theme</sub></td>
    <td width="50%"><img src="docs/screenshots/en/login.png" alt="Login page"><br><sub>Login page</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/en/mobile-dashboard.png" alt="Dashboard on mobile" width="260">
  &nbsp;&nbsp;
  <img src="docs/screenshots/en/mobile-torrents.png" alt="Torrent list on mobile" width="260">
  <br><sub>Responsive on mobile</sub>
</p>

<sub>Screenshots of the English interface (the French version is in [README.fr.md](README.fr.md)). Demo data: open movies from the Blender Foundation (Sintel, Big Buck Bunny, Tears of Steel, Cosmos Laundromat) and official Ubuntu and Debian images, downloaded through the WARP option.</sub>

---

## Contents

1. [Screenshots](#screenshots)
2. [Features](#features)
3. [Architecture](#architecture)
4. [Installation](#installation)
5. [Going live over HTTPS](#going-live-over-https)
6. [Privacy: WARP or VPN](#privacy-warp-or-vpn)
7. [Apps and integrations](#apps-and-integrations)
8. [Configuration](#configuration)
9. [Operations](#operations)
10. [Security](#security)
11. [Development](#development)
12. [Known limitations](#known-limitations)
13. [Community](#community)
14. [License](#license)

---

## Features

| Area | What Nimbus offers |
|---|---|
| **Dashboard** | *Continue watching*, live and 15-minute transfer rates (interactive chart, table view), activity, ratio, storage, engine status, "reduced speed" mode |
| **Torrents** | Add magnet links or `.torrent` files (drag and drop anywhere), filters, labels, search, sorting, bulk actions, sequential download, details panel (files and priorities, trackers, peers), create a `.torrent` from a file or folder (and seed it right away) |
| **Seeding rules** | Per user: stop or remove finished torrents at a ratio or after a seeding time, with a preview of the torrents affected |
| **Speed** | Scheduler (reduced speed at set hours and days) and a maximum rate per user, shared fairly between their active torrents |
| **Trackers** | Edit announce URLs (add, edit, remove) and bulk-replace a domain or a passkey, with a preview; passkeys are masked on screen |
| **Playback** | Videos and audio in the browser with `.srt`/`.vtt` subtitles; formats the browser cannot read (HEVC, DTS, AC-3, AVI…) are converted on the fly with FFmpeg; choice of audio track; playback resumes where you stopped, on any device |
| **Files** | File browser, new folders, rename and move without breaking seeding torrents, RAR/ZIP/7z/TAR extraction (on demand or when a download completes), disk cleanup (largest files, files without a torrent), image viewer, text and NFO preview, resumable downloads, folders zipped on the fly (files over 4 GB supported) |
| **Sharing** | Public links with expiry, download limits and instant revocation |
| **RSS** | Per-user feeds, one-click download of an article, automatic rules (must / must not contain, regular expressions, smart episode filter, add paused) with a preview of the matches |
| **Notifications** | Push notifications on desktop and phone, with no third-party service (everyone gets their own finished downloads); for the team, ntfy, Discord, Telegram or JSON webhook: download complete, WARP tunnel down or restored, low disk space, sign-ins blocked after too many failures, new Nimbus version |
| **Apps** | qBittorrent-compatible API for Sonarr, Radarr, Prowlarr and the like, with personal access tokens; Prometheus metrics and a ready-to-import Grafana dashboard; Jellyfin or Plex library refreshed when a download completes |
| **Cloud** | Copies finished downloads to Google Drive, OneDrive, Dropbox, S3, SFTP… with rclone, automatically or on demand, with progress tracking |
| **Privacy** | BitTorrent traffic through Cloudflare WARP (free) or a VPN, kill-switch, protection status visible to everyone, IP seen by peers shown to administrators |
| **Multi-user** | Isolated spaces (each user only sees their own torrents and files), quotas, administrator / user roles, single-use invitation links |
| **Security** | Argon2id, passkeys (Face ID, Touch ID, Windows Hello, phone, security key), TOTP two-factor authentication with recovery codes, revocable sessions, CSRF protection, strict CSP, audit log (details in [SECURITY.md](SECURITY.md)) |
| **Interface** | English and French, switchable from the sign-in page, the user menu or the account settings (API error messages follow the chosen language); light, dark or system theme; responsive; installable app (PWA) that opens magnet links |
| **Administration** | Account management, qBittorrent settings (limits, queueing, ratio, privacy), filterable audit log, database backup and restore from the interface (automatic every day), emergency command-line tool |
| **Updates** | Checks GitHub for new releases, one-click install from the interface or automatic nightly install, with a database backup and automatic rollback |

## Architecture

```
             Internet
                │  HTTPS
     ┌──────────▼───────────┐
     │ TLS reverse proxy     │  existing nginx, or Caddy (docker-compose.caddy.yml)
     └──────────┬───────────┘
                │  http://127.0.0.1:8080
     ┌──────────▼───────────┐   "backend" network    ┌──────────────────┐
     │ app (Nimbus panel)   │ ─────── internal ────► │ qBittorrent 5.3  │ ──► BitTorrent peers
     │ Fastify + React      │    (no Internet)       │ WebUI unpublished│   (directly, or through
     └──────────┬───────────┘                        └────────┬─────────┘    WARP / VPN, optional)
                │ /data (SQLite)                              │
                └──────────────── /downloads ─────────────────┘
                     users/<name>/…  (one folder per user)
```

| Layer | Technologies |
|---|---|
| Server | Node.js 26 LTS (native Argon2, SQLite and CRC32, no compiled dependencies), Fastify 5, Zod |
| Interface | React 19, React Router, TanStack Query, Tailwind CSS 4, Vite, self-hosted fonts (Inter, JetBrains Mono) |
| Engine | qBittorrent-nox 5.3 / libtorrent 2.1 (linuxserver.io image) |
| Privacy | Official Cloudflare WARP client or Gluetun (VPN), nftables kill-switch |
| Media | FFmpeg (on-the-fly conversion) and 7-Zip (archives), run by the panel at low priority |
| Containers | Docker Compose: separate networks, read-only file systems, no Linux capabilities, unprivileged user |
| Cloud (optional) | rclone 1.76 in its own container: reachable by the panel only, downloads mounted read-only |

The panel tracks qBittorrent's state through its incremental sync API (`sync/maindata`):
a single lightweight request every two seconds, no matter how many users are logged in.

## Installation

**Requirements**: a Linux server with Docker 24+ and Docker Compose v2. For remote access,
a domain name pointing to the server.

```bash
git clone https://github.com/ThePharaohOps/nimbus-seedbox.git nimbus && cd nimbus
./scripts/install.sh --url https://seedbox.example.com --warp
```

The script:

1. generates `.env` with random secrets (permissions `600`);
2. prepares `./data` (database, qBittorrent configuration, downloads);
3. downloads the published images (amd64 or arm64) and starts the containers;
4. prints the username and the **temporary administrator password**. It must be changed
   at first login.

| Option | Effect |
|---|---|
| `--url https://…` | Public URL of the panel (`PUBLIC_URL`) |
| `--warp` | BitTorrent traffic through Cloudflare WARP: the server's IP is never exposed ([details](#warp-option-free)) |
| `--cloud` | Adds rclone to copy downloads to cloud storage ([details](#cloud-upload-rclone)) |
| `--downloads /mnt/disk/seedbox` | Downloads folder |
| `--torrent-port 51413` / `--panel-port 8080` | BitTorrent and panel ports |
| `--admin name` | Name of the first administrator |
| `--build` | Builds the images on the server instead of downloading the published ones |
| `--no-start` | Prepares everything without starting |

> The panel listens on `127.0.0.1` only: you need a TLS reverse proxy to reach it from
> outside (next section). For a local trial, open `http://localhost:8080`, or forward that
> port over SSH or VS Code.

After your first login, add a passkey or enable two-factor authentication in
**Settings › Security**.

## Going live over HTTPS

### Option A — nginx already installed on the server

1. Copy `deploy/nginx/seedbox.conf` to `/etc/nginx/sites-available/` and adjust
   `server_name` and the certificate paths.
2. Get a certificate: `sudo certbot --nginx -d seedbox.example.com`.
3. Enable the site: `sudo ln -s /etc/nginx/sites-available/seedbox.conf /etc/nginx/sites-enabled/`
   then `sudo nginx -t && sudo systemctl reload nginx`.

`PUBLIC_URL` in `.env` must match the public URL **exactly**
(e.g. `https://seedbox.example.com`). After any change: `docker compose up -d`.
Passkeys are tied to this domain: if it changes, users have to create new ones.

**Behind Cloudflare**: use `deploy/nginx/seedbox-cloudflare.conf` instead. It only accepts
Cloudflare addresses, restores the visitors' real IP (`CF-Connecting-IP`), which the
per-IP login limits rely on, and masks share tokens in the logs. On the Cloudflare side:

- create an **Origin certificate** (SSL/TLS › Origin Server, valid for 15 years), then set
  the SSL mode to **Full (strict)**;
- keep Rocket Loader **disabled**: it rewrites scripts, which the panel's CSP blocks;
- uploads are limited to 100 MB per request (free plan);
- Cloudflare's free CDN terms exclude heavy video and large-file delivery: for sustained
  use, plan another access path.

### Option B — dedicated server, no reverse proxy

Caddy obtains and renews the Let's Encrypt certificate on its own:

```bash
# in .env: DOMAIN=seedbox.example.com, ACME_EMAIL=you@example.com,
#          PUBLIC_URL=https://seedbox.example.com
docker compose -f docker-compose.yml -f docker-compose.caddy.yml up -d
```

### Firewall

Only these need to be open: `443` (and `80` for the redirect and the ACME challenge), plus
the BitTorrent port (`6881` TCP and UDP by default) if you accept incoming peer
connections without WARP or a VPN. Never publish port 8080.

> Docker publishes its ports by bypassing `ufw`. That is why the panel is bound to
> `127.0.0.1` and the BitTorrent port to `TORRENT_BIND_IP`: check these two values rather
> than relying on the host firewall.

## Privacy: WARP or VPN

Without protection, peers and trackers see the **server's real address**. That is how
BitTorrent normally works. Nimbus offers two options, each with a kill-switch: if the
tunnel goes down, qBittorrent loses all Internet access and the server's address never
leaks.

| | WARP option | VPN option |
|---|---|---|
| Cost | Free | Subscription (€4 to €10 per month) |
| Provider | Cloudflare (official client) | Dozens, through [Gluetun](https://github.com/qdm12/gluetun-wiki) |
| Incoming connections | No: more limited seeding | Yes, if the provider offers port forwarding |
| Choice of country | No: nearest Cloudflare data center | Yes |
| Status in the panel | Checked every 30 s | Shown as "not verified" |

### WARP option (free)

Enabled at install time with `--warp`, or later by adding this line to `.env` and running
`docker compose up -d --build`:

```bash
COMPOSE_FILE=docker-compose.yml:docker-compose.warp.yml
```

```
qBittorrent (uid 1000) ─┐ same network namespace
                        ▼
              warp container ── WARP tunnel ──► Cloudflare ──► peers / trackers
              (nftables: traffic outside the tunnel reserved for the WARP daemon, root)
```

- **Official client**: the `warp` container (`deploy/warp/`) installs the `cloudflare-warp`
  package from `pkg.cloudflareclient.com`, after checking the signing key's fingerprint. A
  free WARP device is registered on first start and kept in `data/warp/`.
- **Always on**: thanks to `COMPOSE_FILE`, a plain `docker compose up -d` always includes
  WARP. Don't remove that line by mistake, and don't list the files by hand with `-f`:
  qBittorrent would restart with the server's IP.
- **Kill-switch**: the nftables rules are set before the daemon starts. If the tunnel goes
  down, qBittorrent has no Internet access at all (IPv4, IPv6, TCP and UDP); the panel
  still reaches it over the internal network. The daemon is restarted in place if it
  stops, without recreating the network namespace.
- **Bound to the tunnel**: qBittorrent is bound to the `CloudflareWARP` interface. libtorrent
  only opens its sockets on the tunnel: a second line of defense against leaks, and
  essential for DHT.
- **Shown in the panel**: the sidebar tells every user whether the IP is masked
  ("IP masquée · WARP", "Tunnel WARP coupé"…). The administrators' dashboard shows the IP
  seen by peers (IPv4 and IPv6), the Cloudflare exit and the time of the last check.
  Regular users never receive these addresses.
- **Health check**: the `warp` container is only healthy if a non-root user really exits
  through WARP (`warp=on` on `https://www.cloudflare.com/cdn-cgi/trace`).

Check the IP seen from outside, then the kill-switch:

```bash
docker exec -u 1000 nimbus-qbittorrent-1 curl -s https://www.cloudflare.com/cdn-cgi/trace | grep -E '^(ip|warp)='
docker exec nimbus-warp-1 warp-cli --accept-tos disconnect      # simulate an outage
docker exec -u 1000 nimbus-qbittorrent-1 curl -s -m 5 https://1.1.1.1 || echo "blocked ✅"
docker exec nimbus-warp-1 warp-cli --accept-tos connect
```

Updating the client: the version follows Nimbus releases (see [Updating](#updating)). Only pin `WARP_VERSION` in `.env` if you have to: Cloudflare
removes old versions from its repository, and the build then stops with the list of available
versions.

### VPN option

```bash
# in .env: VPN_SERVICE_PROVIDER, VPN_TYPE, WIREGUARD_PRIVATE_KEY, WIREGUARD_ADDRESSES…
docker compose -f docker-compose.yml -f docker-compose.vpn.yml up -d
```

For incoming connections, pick a provider that offers port forwarding (ProtonVPN, Private
Internet Access, AirVPN…; Mullvad no longer does).

## Apps and integrations

### Sonarr, Radarr, Prowlarr

Nimbus presents itself to these programs as a qBittorrent. In *Settings › Applications*,
create an access token (usage "Applications"), then add a **qBittorrent** download client in
the program:

| Field | Value |
|---|---|
| Host / port / SSL | those of your panel (e.g. `seedbox.example.com`, `443`, SSL on) |
| URL base | `/qbittorrent` |
| Username | your Nimbus username |
| Password | the token (never the account password) |

The program only sees and manages this account's torrents; its categories (`tv`, `movies`…)
become subfolders of the user's space, and additions follow the same rules as the interface
(quota, checked links, audit log). If the program runs on another machine, map the paths
(*Remote Path Mapping*): the *Applications* page shows the folder to use.

### Jellyfin or Plex

In *Settings › Applications*, an administrator enters the address of the media server and an
API key (Jellyfin) or token (Plex). Its library is refreshed about thirty seconds after a
download or an extraction completes. The media server needs its own access to the downloads
folder (`DOWNLOADS_PATH`), read-only if you like.

### Prometheus metrics and Grafana

An administrator creates a token with the "Metrics" usage, then Prometheus scrapes
`https://seedbox.example.com/metrics` with it (`Authorization: Bearer …`). Example
configuration: [`deploy/prometheus/prometheus.yml`](deploy/prometheus/prometheus.yml);
ready-to-import dashboard: [`deploy/grafana/nimbus-dashboard.json`](deploy/grafana/nimbus-dashboard.json).
Transfer rates, torrents by state, disk space, qBittorrent and protection status, per-user
usage, backups, cloud uploads: numbers only, no torrent names or IP addresses.

### Cloud upload (rclone)

```bash
./scripts/install.sh … --cloud            # new installation
docker compose run --rm rclone config     # create a "remote" (Google Drive, S3, SFTP…)
docker compose up -d
```

On an existing installation, add `RCLONE_RC_PASS=…` (a random string) to `.env`, add
`docker-compose.rclone.yml` to `COMPOSE_FILE`, then create the `data/rclone` folder. Then pick
the remote and folder in *Settings › Cloud*. Each download is copied to
`<remote>:<folder>/<user>/…`, automatically when it finishes or with *Upload to cloud* in a
torrent's menu. Files stay on the seedbox (seeding rules decide when they are removed). rclone
is only reachable by the panel, with a password, and only sees the downloads read-only.

### Push notifications

In *Settings › Notifications*, everyone can turn on notifications for their device (desktop,
Android; on iPhone and iPad, from the app added to the Home Screen). Each user gets their own
finished downloads; administrators can also receive server alerts. No third-party account:
messages are end-to-end encrypted for the device (Web Push, RFC 8291) and the panel must be
served over HTTPS. Brave turns off the push service by default: enable *Use Google services
for push messaging* in `brave://settings/privacy`.

## Configuration

All variables live in `.env` (commented template: `.env.example`).

| Variable | Default | Purpose |
|---|---|---|
| `PUBLIC_URL` | — | Exact public URL (CSRF, `Secure` cookies, share links, passkeys) |
| `APP_NAME` | `Nimbus` | Displayed name (white label) |
| `NIMBUS_VERSION` | `latest` | Version of the published images (e.g. `1.4.0` to pin it) |
| `NIMBUS_BUILD` | — | `1`: the update assistant rebuilds the images on the server instead of downloading them (set by `install.sh --build`) |
| `UPDATE_REPO` | `ThePharaohOps/nimbus-seedbox` | GitHub repository checked for new versions (a fork, for instance) |
| `PANEL_BIND` / `PANEL_PORT` | `127.0.0.1` / `8080` | Panel listening address on the host |
| `APP_SECRET` | generated | Master key: encrypts 2FA secrets and share tokens |
| `QBT_USERNAME` / `QBT_PASSWORD` | `nimbus` / generated | Internal panel → qBittorrent account |
| `INITIAL_ADMIN_USERNAME` / `INITIAL_ADMIN_PASSWORD` | `admin` / generated | First account, only used when the database is empty (the password can be removed from `.env` once changed) |
| `DOWNLOADS_PATH` | `./data/downloads` | Downloads folder on the host |
| `PUID` / `PGID` | your UID / GID | Owner of the files |
| `TORRENT_PORT` / `TORRENT_BIND_IP` | `6881` / `0.0.0.0` | Incoming BitTorrent port and listening address on the host (no effect with WARP or VPN) |
| `COMPOSE_FILE` | — | Options included by every `docker compose …`: `docker-compose.yml:docker-compose.warp.yml` (WARP), `…:docker-compose.rclone.yml` (cloud) |
| `RCLONE_RC_PASS` | generated | Password of the rclone API (cloud option), reachable by the panel only |
| `WARP_VERSION` | `2026.9.3927.0` | Cloudflare WARP client version |
| `SESSION_IDLE_HOURS` / `SESSION_MAX_DAYS` | `24` / `7` | Session expiry (inactivity / absolute lifetime) |
| `MEDIA_CONVERSION` | `true` | Converts on the fly the videos browsers cannot read |
| `MEDIA_CONVERSION_MAX` | `2` | Videos converted at the same time, for all accounts |
| `SHARES_ENABLED` | `true` | Enables public share links |
| `AUDIT_RETENTION_DAYS` | `90` | Audit log retention |
| `TRUST_PROXY` | `loopback,uniquelocal` | Trusted proxies for `X-Forwarded-For` |
| `LOG_LEVEL` | `info` | Log verbosity |

The `PRIVACY_MODE`, `WARP_STATUS_FILE`, `QBT_NETWORK_INTERFACE`, `RCLONE_URL` and `RCLONE_PASS`
variables are set by `docker-compose.warp.yml`, `docker-compose.vpn.yml` and
`docker-compose.rclone.yml`: no need to fill them in.

> **Changing `APP_SECRET`** makes existing 2FA secrets, share links and notification settings
> unreadable, and unsubscribes devices from push notifications. Keep it safe along with your
> backups.

## Operations

### Common commands

```bash
docker compose ps                       # service status
docker compose logs -f app              # panel logs
docker compose restart qbittorrent      # restart the engine
docker compose down                     # stop everything (data is kept)
```

### Administration tool (emergency)

```bash
docker compose exec app node server/dist/cli.js list-users
docker compose exec app node server/dist/cli.js reset-password admin   # new temporary password
docker compose exec app node server/dist/cli.js disable-2fa alice      # lost phone (also removes passkeys)
docker compose exec app node server/dist/cli.js create-user bob --admin
docker compose exec app node server/dist/cli.js enable-user alice
docker compose exec app node server/dist/cli.js delete-user bob          # account without files
docker compose exec app node server/dist/cli.js backup                   # database backup
docker compose exec app node server/dist/cli.js restore <backup>         # then docker compose restart app
```

### Updating

**From the interface.** *Settings › Updates* shows the installed version, checks GitHub twice
a day for a new release (only the server's IP address is sent, and it can be turned off) and
notifies administrators. To install updates with one click, set up the update assistant once
on the server, from the Nimbus folder:

```bash
sudo ./scripts/update.sh --install-service     # remove: sudo ./scripts/update.sh --uninstall-service
```

It adds three systemd units: `nimbus-update.path` starts the assistant as soon as an
administrator clicks *Update now*, and `nimbus-update.timer` runs it every night around 4 a.m.
(it only installs something if *Install automatically* is on). The assistant runs on the host,
as the owner of the Nimbus folder: the panel itself is never given access to Docker. Without
systemd (NAS…), a cron job does the same: `* * * * * /path/to/nimbus/scripts/update.sh --service`.

**From a terminal.** `./scripts/update.sh` installs the latest release right away
(`./scripts/update.sh --check` only tells you whether there is one). Each update:

1. backs up the database to `data/app/backups/` (the 5 most recent are kept);
2. moves the configuration files to the release tag (`git fetch` and fast-forward only: it
   stops if you changed tracked files locally);
3. downloads the new images (or rebuilds them when `NIMBUS_BUILD=1`), with nothing stopped yet;
4. stops qBittorrent cleanly and restarts the containers;
5. waits until the panel answers with the new version.

If step 4 or 5 fails, the previous version (files and images) is brought back automatically,
and *Settings › Updates* shows what happened along with the full log. A version that failed is
not retried automatically. The equivalent manual steps are still:

```bash
git pull                                 # new Nimbus version (configuration files)
docker compose pull                      # published images: panel, WARP, qBittorrent
docker compose stop qbittorrent          # qBittorrent rewrites its configuration when stopping
docker compose up -d                     # restarts with the new versions
```

Database migrations are applied automatically at startup. If you build the images
yourself, replace the last line with `docker compose up -d --build`. See the
[CHANGELOG](CHANGELOG.md) for what changes from one version to the next.

### Backups

**From the interface.** *Settings › Backups* (administrators) takes a consistent copy of the
database (accounts, settings, tokens, rules, audit log) in one click, and automatically every
day (the 7 most recent are kept, adjustable). A backup can be downloaded or restored after
confirming your password; a previously downloaded file can be restored too. Restoring first
backs up the current database, then restarts the panel: everyone has to sign in again.

**From a terminal**, same thing:

```bash
docker compose exec app node server/dist/cli.js backup             # data/app/backups/nimbus-manual-<version>-<date>.db
docker compose exec app node server/dist/cli.js restore <backup>   # backup name or file path
docker compose restart app                                         # applies the restore
```

Backups are only readable by their owner (they contain password hashes and secrets encrypted
with `APP_SECRET`). A database backup does not include files: for a full backup, add
`./data/qbittorrent` (torrent state), `./data/warp` and `./data/rclone` (optional), the `.env`
file and the downloads folder.

### Checking an installation

Use a throwaway administrator so your real accounts stay untouched:

```bash
docker compose exec app node server/dist/cli.js create-user smoke --admin   # prints a password
node scripts/smoke-test.mjs --url http://localhost:8080 --admin smoke --password '…'
docker compose exec app node server/dist/cli.js delete-user smoke
```

This end-to-end test creates temporary accounts and builds a local private torrent, with
no peer-to-peer traffic at all (`.invalid` trackers). It checks about sixty points
(adding, isolation, trackers, streaming, ZIP, shares, privacy, CSRF, audit…), then cleans
up after itself. Its actions remain visible in the audit log.

## Security

In short: segmented network, qBittorrent never exposed, Argon2id, passkeys, TOTP 2FA, revocable
server-side sessions (`__Host-` cookie, `HttpOnly`, `SameSite=Strict`), triple CSRF
protection, strict CSP without `unsafe-inline`, files served in a sandbox, path
confinement (symbolic links included), secrets encrypted at rest (AES-256-GCM), rate
limiting, audit log, read-only containers without capabilities, network kill-switch for
the WARP and VPN options.

The full threat model and the measures taken are in **[SECURITY.md](SECURITY.md)**, along
with the procedure to report a vulnerability.

## Development

Requirements: Node.js 24.7 or newer.

```bash
npm install
cp .env.dev.example .env.dev          # fill in QBT_PASSWORD (the one from .env)
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d qbittorrent
npm run dev                           # API on :8080, interface on http://localhost:5173
```

| Command | Effect |
|---|---|
| `npm run dev` | API (hot reload, TypeScript run natively by Node) and interface (Vite) |
| `npm test` | 292 tests: RFC 6238 and RFC 8291 (Web Push encryption) vectors, WebAuthn passkeys (software authenticator, tampering attempts), Argon2, ZIP validated by Python, path traversal, anti-SSRF tracker validation, WARP tunnel status, API message translation, playback and video conversion, archive extraction, file management, invitations, notifications, RSS isolation, update checks and the update assistant (success, rollback, diverged repository), qBittorrent-compatible API, backup and restore, seeding rules, rate sharing, cloud uploads, Prometheus metrics, API integration (authentication, 2FA, CSRF, isolation, shares) |
| `npm run typecheck` | Strict TypeScript check of the server and the interface |
| `npm run format:check` | Formatting check (Prettier) |
| `npm run build` | Production build (interface + server) |

Continuous integration (`.github/workflows/ci.yml`) runs these checks and builds the
Docker images on every push and pull request.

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
│   │                  prometheus, http-file, archives (7-Zip), process (external tools)
│   ├── plugins/       security (CSP, CSRF), auth (sessions, guards)
│   ├── cli.ts         admin tool + qBittorrent.conf preparation
│   └── index.ts       startup
├── server/test/       unit and integration tests (Vitest)
├── web/src/
│   ├── pages/         dashboard, torrents, files, RSS, shares, settings, login
│   ├── components/    interface (ui/), torrents/, files/, rate chart, privacy
│   └── lib/           API client, queries, formatting, theme, translations (i18n), push notifications
├── deploy/
│   ├── nginx/         vhosts (direct access and behind Cloudflare)
│   ├── caddy/         Caddyfile (automatic HTTPS)
│   ├── prometheus/    example configuration (metrics)
│   ├── grafana/       ready-to-import dashboard
│   └── warp/          Cloudflare WARP container (official client, kill-switch)
├── docs/              logo, artwork and screenshots
├── scripts/           install.sh, update.sh, smoke-test.mjs, dev.mjs
├── Dockerfile
└── docker-compose*.yml
```

## Known limitations

- Users share a single qBittorrent instance: adding a torrent another user already has is
  refused ("already present").
- The quota is checked when adding: one last torrent can exceed it.
- Only magnet links and `.torrent` files are accepted from the interface (no http(s) URLs,
  for security); RSS accepts links to public addresses.
- qBittorrent reads RSS feeds every 30 minutes: use "Refresh" to read one right away.
- Converting a video takes processor power: a small server handles 1080p, but may not keep up
  with 4K HEVC (the processor does the work, not a graphics card). HDR colors look washed out
  once converted. When only the sound needs converting, the video is copied as is and costs
  almost nothing. The "Download" button is always there for VLC or mpv.
- Subtitles embedded in a video are not displayed; `.srt` and `.vtt` files next to it are.
- Password-protected archives are not extracted.
- The qBittorrent-compatible API covers what Sonarr, Radarr, Prowlarr and similar programs use,
  not the whole qBittorrent API.
- Cloud upload copies files without removing them from the seedbox; a copy interrupted by an
  rclone restart has to be started again (files already copied are skipped).
- With WARP, no incoming connections are possible: qBittorrent shows up as "firewalled"
  and seeds less than with a port-forwarding VPN. Check WARP's terms of use regarding
  peer-to-peer traffic on your side.

## Community

Questions, ideas, or a setup to show? Join [r/NimbusSeedbox](https://www.reddit.com/r/NimbusSeedbox/) on Reddit.
For a confirmed bug, please open an [issue on GitHub](https://github.com/ThePharaohOps/nimbus-seedbox/issues).

## License

Released under the [MIT](LICENSE) license. qBittorrent, FFmpeg, 7-Zip, Cloudflare WARP and
Gluetun remain subject to their own licenses and terms of use.
