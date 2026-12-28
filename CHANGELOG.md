# Changelog

All notable changes to Nimbus. The format follows [Keep a Changelog](https://keepachangelog.com/),
and versions follow [Semantic Versioning](https://semver.org/).

## [1.4.1] - 2026-12-29

Maintenance release: updated libraries, no new feature. Nothing to change in your
configuration when updating from 1.4.0.

### Changed

- Interface fonts updated to version 6 (Inter and JetBrains Mono). The "→" and "∞" symbols are
  now drawn with the interface font instead of a system font.
- Dependencies updated, including Vite 8.4.6, React Query 5.108.9 and
  `@fastify/rate-limit` 11.3.1.

## [1.4.0] - 2026-12-27

### Added

- **Resume playback.** Videos (and long audio files) resume where you stopped, on any device.
  *Continue watching* on the dashboard, progress bar and *Watched* mark in *Files*.
- **Play every format.** Videos the browser cannot read (HEVC, DTS, AC-3, AVI, WMV…) are
  converted on the fly with FFmpeg, with normal seeking and nothing written to disk. When the
  picture is already readable it is copied as is, so only the sound is converted. Audio track
  menu when a video has several. `MEDIA_CONVERSION` turns it off, `MEDIA_CONVERSION_MAX` sets
  how many videos are converted at once (2 by default).
- **Invitation links** (*Settings › Users*): the person creates their own account, with the
  quota and speed limits you chose. Single use, expiring, revocable.
- **Disk cleanup** (*Files › Clean up disk*): breakdown by type, largest files, and files that
  no longer belong to any torrent, which can be deleted in bulk.
- **Archive extraction** (RAR including multi-volume, ZIP, 7z, TAR) from the file menu, or
  automatically when a download completes (*Settings › Server*, off by default). The archive
  stays in place and keeps seeding; extracted files count towards the quota.
- **Create folders, rename and move** files and folders. Torrents are moved through qBittorrent
  and keep seeding; share links and playback positions follow.
- **Labels** to classify and filter torrents, one by one or in bulk.
- **Jellyfin or Plex** (*Settings › Applications*): the library is refreshed when a download or
  an extraction completes.

### Changed

- The Docker image now includes FFmpeg and 7-Zip, and is larger. The panel's memory limit goes
  from 768 MB to 2 GB, for video conversion.
- nginx configurations in `deploy/nginx`: invitation tokens are masked in the logs. If you copied
  one of these files, copy the new `map` line.

## [1.3.2] - 2026-12-27

### Fixed

- *Files* button of a torrent: when the torrent is a single file, only that file is shown,
  instead of the whole folder it sits in. A link opens the full folder.

### Changed

- Dependencies updated, including Fastify 5.12.10 and React Router 8.5.5.

## [1.3.1] - 2026-12-11

### Fixed

- Speed scheduler: changing only the hour of a time (20:00 → 19:00) was ignored by
  qBittorrent, which only applies a time when the hour and minutes arrive together.
- English interface: the cron example in *Settings › Updates* showed a French path.

## [1.3.0] - 2026-12-11

### Added

- **Updates from the interface.** *Settings › Updates* (administrators) shows the installed
  version, checks GitHub twice a day for a new release and displays its notes. Administrators
  are notified (new *Updates* notification event) when a version comes out, and when an update
  succeeds or fails. The check can be turned off; only the server's IP address is sent.
- **Update assistant** (`scripts/update.sh`). Installs the latest release in five steps:
  database backup, configuration files moved to the release tag (fast-forward only), images
  downloaded (or rebuilt with `NIMBUS_BUILD=1`), clean restart, health check. If the new
  version does not start, the previous one is restored automatically. Run it by hand, or
  install it once with `sudo ./scripts/update.sh --install-service` to update with one click
  from the interface and, optionally, automatically every night. The panel itself never gets
  access to Docker.
- **Apps: qBittorrent-compatible API.** Sonarr, Radarr, Prowlarr and other programs that
  drive qBittorrent connect to Nimbus (URL base `/qbittorrent`) with the user's name and a
  **personal access token** (*Settings › Applications*: created after confirming the
  password, shown once, limited usage, optional expiry, revocable). Each program only sees
  its account's torrents; its categories become subfolders of the user's space.
- **Prometheus metrics** on `/metrics` (token with the "metrics" usage, administrators):
  rates, torrents by state, disk, qBittorrent and protection status, per-user usage, backups,
  cloud uploads. Example Prometheus configuration and a ready-to-import Grafana dashboard in
  `deploy/`.
- **Seeding rules** (*Settings › Seeding*): each user can stop or remove their finished
  torrents at a ratio or after a number of days of seeding, with a preview of the torrents
  already affected.
- **Speed scheduler and per-user limits.** Reduced speed at set hours and days
  (*Settings › Server*), and a maximum download/upload rate per user, shared fairly between
  their active torrents (*Settings › Users*).
- **Backups from the interface** (*Settings › Backups*): one-click and daily automatic
  database backups, download and restore (password confirmation, integrity checks, current
  database backed up first, automatic restart), restore of a previously downloaded file.
  New `restore` command in the administration tool, next to `backup`.
- **Cloud upload with rclone** (`docker-compose.rclone.yml`, `install.sh --cloud`): finished
  downloads are copied to Google Drive, OneDrive, S3, SFTP… automatically or with *Upload to
  cloud* in a torrent's menu, with progress tracking in *Settings › Cloud*.
- **.torrent creation** from a file or folder of the user's space (*Files* menu, qBittorrent 5
  or later): private flag, trackers, comment, and optional immediate seeding.
- **Push notifications** on desktop and phone, with no third-party service
  (*Settings › Notifications › This device*, now open to every user): each user gets their
  own finished downloads, administrators can also get server alerts. Messages are end-to-end
  encrypted for the device (Web Push, RFC 8291 and RFC 8292).
- New `UPDATE_REPO` setting to follow a fork. `install.sh --build` records `NIMBUS_BUILD=1`
  so updates rebuild the images instead of downloading them.

### Changed

- Backups are named after their kind (`nimbus-manual-…`, `nimbus-auto-…`,
  `nimbus-pre-update-…`) and each kind keeps its own number of copies.
- The database is migrated automatically on startup (tables for access tokens, seeding rules,
  cloud uploads and push subscriptions; per-user speed limits).
- Upgrading from 1.2.0: run `git pull` then `./scripts/update.sh` from the Nimbus folder (or
  follow the usual manual steps). For one-click updates afterwards, install the update service
  once with `sudo ./scripts/update.sh --install-service`.
- The WARP container is based on Ubuntu 26.04 LTS (supported until 2031) and uses the
  Cloudflare repository matching its Ubuntu release. Dependabot now only proposes LTS
  releases for it: Cloudflare does not publish a repository for interim releases.

### Fixed

- A tab left open during an update reloads itself when it opens a page of the new version,
  instead of failing to load it. Missing interface files now get a real 404 instead of the home
  page.

## [1.2.0] - 2026-12-05

### Added

- **Passkeys (WebAuthn).** Sign in with Face ID, Touch ID, Windows Hello, a phone or a
  security key, with no password or 2FA code: the device checks the user (biometrics or
  PIN) and the passkey only works on the panel's address, so it resists phishing. Add and
  remove them in **Settings › Security** (current password required); the sign-in page
  offers them directly in the username field. Verified by the server without any new
  dependency (ES256, EdDSA, RS256; challenge, origin, flags, signature and counter
  checked). Available when `PUBLIC_URL` is set.

### Changed

- Resetting two-factor authentication (administrator or `disable-2fa` command) also
  removes the user's passkeys. The user list shows who has passkeys.
- The database is migrated automatically on startup (new `passkeys` table): follow the
  usual update procedure in the README, nothing else to do.

### Fixed

- A small monospace font subset was inlined as `data:` in the CSS and blocked by the
  Content Security Policy: assets are no longer inlined.

## [1.1.0] - 2026-12-04

### Added

- **RSS with automatic download.** Follow feeds, download an article in one click, and
  create rules (must / must not contain, regular expressions, smart episode filter, add
  paused) with a preview of the matching articles. Feeds and rules are isolated per user,
  every link is checked by the panel before anything is added (public addresses only,
  DNS checked at connection time, redirects checked again), and rules are disabled when
  their owner reaches their quota or their account is disabled.
- **Notifications** to ntfy, Discord, Telegram or a JSON webhook: download complete,
  WARP tunnel down or restored, low disk space, sign-ins blocked after too many failures.
  Settings are encrypted at rest.
- **English interface**, alongside French: switch from the sign-in page, the user menu or
  the account settings. API error messages follow the chosen language.
- **Installable app (PWA)**, and magnet links opened directly in the panel (browser link
  handler, share target on mobile). The add dialog always asks for confirmation.
- **Prebuilt Docker images** for amd64 and arm64 on GitHub Container Registry
  (`ghcr.io/thepharaohops/nimbus-seedbox` and `nimbus-warp`): installation downloads them
  instead of building, `--build` builds locally.
- Dependabot for npm packages, Docker images and GitHub Actions; CI on Node.js 24 and 26.

### Changed

- Node.js 26 LTS in the panel image, qBittorrent 5.3.1 (libtorrent 2.1.3), Cloudflare WARP
  client 2026.9, all npm dependencies up to date.
- The installer no longer pins the WARP client version in `.env`: it follows Nimbus
  releases. If a pinned version is no longer available from Cloudflare, the build stops
  with the list of available versions.
- English README and security document by default, French versions alongside.
- WARP option: qBittorrent can no longer open connections to the Docker networks (panel,
  host gateway), only answer the panel.

### Fixed

- Disk size was wrong on FUSE and virtiofs mounts (mergerfs, rclone, Docker Desktop):
  the free and total space now come from `df -P`.
- A downloads folder reached through a symbolic link made share creation fail and could
  produce wrong save paths for qBittorrent.
- On mobile, the torrent status badge was shown twice and names were cut mid-word.

### Upgrading from 1.0.0

1. If `.env` contains `WARP_VERSION=2026.8.2115.0` (written by `install.sh --warp`),
   remove that line: Cloudflare no longer serves that version.
2. `git pull`, then `docker compose pull`, `docker compose stop qbittorrent` and
   `docker compose up -d`. Database migrations run automatically.

## [1.0.0] - 2026-11-22

First public release: panel for qBittorrent with dashboard, torrents, trackers, files,
in-browser playback, share links, multi-user isolation and quotas, Argon2id, TOTP 2FA,
audit log, and the WARP and VPN privacy options.

[1.4.1]: https://github.com/ThePharaohOps/nimbus-seedbox/releases/tag/v1.4.1
[1.4.0]: https://github.com/ThePharaohOps/nimbus-seedbox/releases/tag/v1.4.0
[1.3.2]: https://github.com/ThePharaohOps/nimbus-seedbox/releases/tag/v1.3.2
[1.3.1]: https://github.com/ThePharaohOps/nimbus-seedbox/releases/tag/v1.3.1
[1.3.0]: https://github.com/ThePharaohOps/nimbus-seedbox/releases/tag/v1.3.0
[1.2.0]: https://github.com/ThePharaohOps/nimbus-seedbox/releases/tag/v1.2.0
[1.1.0]: https://github.com/ThePharaohOps/nimbus-seedbox/releases/tag/v1.1.0
[1.0.0]: https://github.com/ThePharaohOps/nimbus-seedbox/tree/2d228d6
