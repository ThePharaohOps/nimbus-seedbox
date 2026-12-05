# Changelog

All notable changes to Nimbus. The format follows [Keep a Changelog](https://keepachangelog.com/),
and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed

- The WARP container is based on Ubuntu 26.04 LTS (supported until 2031) and uses the
  Cloudflare repository matching its Ubuntu release. Dependabot now only proposes LTS
  releases for it: Cloudflare does not publish a repository for interim releases.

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

[Unreleased]: https://github.com/ThePharaohOps/nimbus-seedbox/compare/v1.2.0...HEAD
[1.2.0]: https://github.com/ThePharaohOps/nimbus-seedbox/releases/tag/v1.2.0
[1.1.0]: https://github.com/ThePharaohOps/nimbus-seedbox/releases/tag/v1.1.0
[1.0.0]: https://github.com/ThePharaohOps/nimbus-seedbox/tree/2d228d6
