# Nimbus security

🇬🇧 **English** · 🇫🇷 [Français](SECURITY.fr.md)

This document describes Nimbus's threat model, the protections in place, and the
operator's responsibilities.

## Threat model

| Actor | Assumed capability | Goal to prevent |
|---|---|---|
| Anonymous visitor on the Internet | Can reach the reverse proxy | Access the panel, qBittorrent or the files; guess passwords or share links |
| Malicious third-party site | Can run code in a signed-in user's browser | Act on their behalf (CSRF), frame the panel (clickjacking) |
| Authenticated non-admin user | Has a regular account | Read or change another user's data, become an administrator, reach the internal network or the file system outside their space |
| Malicious content | Booby-trapped file in a torrent (HTML, SVG, symbolic link…) | Run script on the panel's origin, read files outside the user's space |
| Database leak | A copy of `nimbus.db` | Recover passwords, 2FA secrets, usable share links or notification tokens |

Out of scope: compromise of the host server or of the Docker daemon, and a malicious
administrator (by design, they have access to everything).

## Measures in place

### Network and containers

- qBittorrent's WebUI is **never published**. Only the panel reaches it, over the
  `backend` Docker network declared `internal` (no Internet access). It signs in with a
  dedicated account (PBKDF2-SHA512 hash written to `qBittorrent.conf` by an init
  container).
- The panel listens on `127.0.0.1`: it can only be reached through the TLS reverse proxy.
- The panel container runs as an unprivileged user, with a read-only root file system,
  `cap_drop: ALL`, `no-new-privileges` and a memory limit. The init container has no
  network.
- UPnP disabled, libtorrent's SSRF mitigation enabled (`ssrf_mitigation`).
- VPN option with a kill-switch (Gluetun): without the tunnel, qBittorrent has no network
  access at all.
- WARP option (official Cloudflare client): nftables kill-switch per uid — only the WARP
  daemon (root) may go out outside the tunnel, never qBittorrent (uid 1000) — and
  qBittorrent bound to the tunnel interface. The tunnel status is checked every 30 s and
  shown in the panel (addresses are only shown to administrators).
- Cloud option (rclone): its API is never published, only the panel reaches it over the
  `backend` network, with a generated password (`RCLONE_RC_PASS`). Downloads are mounted
  read-only; same hardening as the panel (read-only, no capabilities, unprivileged user).

### Authentication

- Passwords hashed with **Argon2id** (64 MiB, 3 passes, 4 lanes: second recommendation of
  RFC 9106) in PHC format, with automatic re-hashing if the parameters change.
- Password policy inspired by NIST SP 800-63B: at least 10 characters, no composition
  rules, common passwords and passwords containing the username are refused.
- Identical response and constant time whether the account exists or not (dummy
  verification): no account enumeration.
- **TOTP two-factor authentication** (RFC 6238), ±30 s tolerance, **replay protection** (a
  code already used is refused), 10 single-use recovery codes stored hashed.
- **Passkeys (WebAuthn)**, verified by the server itself, with no third-party library:
  ES256, EdDSA and RS256, discoverable credentials, attestation not requested. User
  verification (biometrics or device PIN) is required when the passkey is created and at
  every sign-in, so a passkey counts as two factors on its own and replaces both the
  password and the 2FA code. The server checks the challenge (random, single-use, valid
  5 minutes to create a passkey and 10 minutes to sign in), the origin (`PUBLIC_URL`, so a
  phishing site cannot use the passkey), the RP ID hash, the presence and verification
  flags and the signature. A signature counter that does not increase is refused (cloned
  authenticator). Adding a passkey requires the current password, only the public key is
  stored, and each user can have at most 20. Passkeys are disabled while `PUBLIC_URL` is
  not set. Resetting 2FA (administrator or CLI) also removes the user's passkeys, and
  failed passkey sign-ins count towards the per-IP limit.
- Rate limiting: 10 failures per IP in 15 minutes and 20 failures per account in one hour
  trigger a 15-minute block. Each 2FA challenge allows at most 5 attempts and expires
  after 5 minutes. A global limiter comes on top (20 requests per minute on the
  authentication routes).
- Temporary initial password: the API stays locked until it has been changed.

### Sessions

- Server-side sessions. The cookie only holds a random 256-bit token; the database only
  stores its SHA-256 hash.
- `__Host-nimbus_session` cookie: `Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/`, no
  `Domain` (it cannot be set or overwritten by a subdomain).
- Two expiries: inactivity (24 h) and absolute lifetime (7 days), both configurable.
- New token at every sign-in (no session fixation). Server-side sign-out.
- Changing a password, enabling 2FA, disabling or demoting an account revokes the other
  sessions concerned. Every user can list and revoke their sessions.

### Cross-site requests and browser

- **CSRF**, three barriers: `SameSite=Strict` cookie, checks of `Sec-Fetch-Site` and of the
  `Origin` header against `PUBLIC_URL`, and a mandatory custom `X-Nimbus-Request` header. A
  third-party form cannot send it, and a cross-origin request would be blocked by the CORS
  preflight, which is not enabled.
- **Strict CSP**: `default-src 'self'`, `script-src 'self'` and `style-src 'self'` without
  `unsafe-inline` (the theme initialization script is an external file),
  `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`.
- HSTS (2 years) over HTTPS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy` and
  `Cross-Origin-Resource-Policy`, restrictive `Permissions-Policy`.
- `noindex` and `robots.txt`: the seedbox is not indexed by search engines.

### Files

- **Path confinement**: lexical normalization, then a check after resolving symbolic links
  (`realpath`), the downloads root included. A user never leaves `users/<name>`. Symbolic
  links pointing outside the space are ignored.
- **No active content served inline**: only whitelisted media (video, audio, raster
  images) and text, forced to `text/plain`, are displayed in the browser. HTML, SVG, XML,
  JavaScript and PDF are always downloaded (`application/octet-stream`). Every response
  carrying a user file also has `Content-Security-Policy: sandbox` and `nosniff`.
- File names are encoded per RFC 6266 (no header injection).

### Torrents and internal network

- From the interface, only magnet links and `.torrent` files are accepted: an http(s) URL
  would make qBittorrent download an arbitrary resource from the internal network (SSRF).
- **Tracker URLs are checked**: qBittorrent contacts trackers from the server and accepts
  any string. The panel only allows `http`, `https`, `udp` and `ws(s)` to public hosts.
  Loopback, private, CGNAT and link-local addresses, names without a domain (`app`,
  `qbittorrent`, `localhost`) and local suffixes are refused. Disguised forms (`127.1`,
  decimal or hexadecimal IP, IPv4-mapped IPv6) are normalized before the check. The same
  rule applies to the trackers and sources of magnet links.
- Passkeys in announce URLs are masked on screen (last 4 characters). Bulk replacements
  only log counters, never URLs.
- `.torrent` files limited to 10 MB (50 per upload), structure checked.
- Every action on a torrent is checked **against qBittorrent** (the source of truth): the
  torrent must belong to the user's category. Someone else's torrent answers "not found"
  rather than "forbidden", so nothing is revealed.
- The qBittorrent settings editable from the panel are a strict whitelist: the WebUI, the
  port and the paths are not exposed.
- A magnet link opened with the panel (link handler, sharing to the installed app) only
  pre-fills the add dialog: nothing is added without the user's confirmation.

### RSS feeds

- **Isolation**: a user's feeds sit in their own qBittorrent RSS folder, and their URL
  carries a `#nimbus-<user>` fragment (never sent to the site). A rule can only target its
  owner's feeds and downloads into their category and folder, exactly like a manual
  addition.
- **Downloads made by the panel, never by qBittorrent's auto-downloader**, which would
  follow an article's link without any check. qBittorrent reads the feeds and computes the
  matches; the panel checks every link (manual or automatic) before adding it: magnet links
  and their trackers must be public, and a `.torrent` link must resolve to public addresses
  only, the DNS answer being checked at connection time (no rebinding, names such as
  `127.0.0.1.nip.io` are refused) and every redirect checked again. In direct mode the panel
  downloads the file itself (10 MB and 20 s max.); with WARP or a VPN, qBittorrent downloads
  it through the tunnel so the server's IP stays hidden.
- **WARP firewall**: qBittorrent cannot open any connection to the Docker networks (panel,
  host gateway), only answer the panel. Even a redirect cannot reach the internal network.
- Residual risk, direct and VPN modes: feeds (and, with a VPN, `.torrent` links) are read
  by qBittorrent, which follows redirects. A malicious feed could make it send a blind GET
  request to an internal address (the answer is only shown if it is a valid RSS feed). The
  addresses themselves must resolve to public IPs. The WARP option rules this out
  completely, thanks to its firewall.
- **Quota and disabled accounts**: the automatic rules of a user who reached their quota
  are disabled (and cannot be enabled again while they exceed it); disabling an account
  disables its rules, and nothing is downloaded for a disabled account.
- Regular expressions are validated before being sent to qBittorrent. Deleting an account
  deletes its feeds and rules.

### Share links

- 256-bit tokens, impossible to guess. The database stores their hash for lookups, and an
  AES-256-GCM encrypted copy so the link can be copied again.
- Expiry, maximum number of downloads (atomic counter) and instant revocation. Access is
  checked again at every download: owner still active, path still inside their space.
- Tokens are masked in the logs. Dedicated limiter: 60 requests per minute and per IP.

### Invitations

- Administrators only. Single-use 256-bit links, valid for 30 days at most and revocable;
  stored hashed, with an encrypted copy, and masked in the logs, like share links.
- The account created is always a regular user, with the limits set by the administrator. The
  link stops working if its author is disabled or no longer an administrator.

### Video conversion and archives

- FFmpeg and 7-Zip process files that come from torrents, so untrusted ones. They run inside
  the panel's container (unprivileged, read-only system, no capabilities), without a shell and
  without the panel's environment variables (`APP_SECRET`, passwords).
- Residual risk: they run as the same user as the panel. A flaw in one of them, exploited by a
  booby-trapped file, would give access to what the panel can read, but not to the host. Keep the
  image up to date; `MEDIA_CONVERSION=false` turns conversion off.
- FFmpeg only opens local files, and only real audio and video containers: a playlist disguised
  as a video cannot make it read other files or contact an address. Conversions are limited in
  number and stop when playback stops.
- Archives are extracted into a hidden folder, stripped of symbolic links and special files,
  then put in place without overwriting anything. Free space and the user's quota are checked
  beforehand. 7-Zip is the official binary, pinned by checksum.

### Media server

- Address and key set by administrators; the key is encrypted at rest, never sent back to the
  interface, never sent to another address than its own, and redirects are refused.

### Apps and access tokens

- Apps (Sonarr, Radarr…, Prometheus metrics) never use the account password, which is
  protected by two-factor authentication, but a **personal token**: created after confirming
  the password, shown only once, and only its SHA-256 hash is stored. Each token has a limited
  usage (apps or metrics), an optional expiry, and can be revoked in one click; its last use
  (date, IP) is shown.
- A rejected token counts as a failed sign-in (same per-IP limiter, same alert); a disabled
  account, or one that must change its password, loses token access.
- The qBittorrent-compatible API only gives access to the account's torrents; app categories
  stay subfolders of the user's space, and additions follow the interface's rules (quota,
  links checked against SSRF, audit log).
- Metrics (`/metrics`) require a token with the "metrics" usage, which only administrators can
  create, and contain numbers only: no torrent or file names, no IP addresses.

### Backups

- Administrators only. Files with `600` permissions in a `700` folder: they contain password
  hashes and encrypted secrets.
- Downloading or restoring a backup requires confirming your password (rate-limited) and is
  recorded in the audit log, flagged as sensitive.
- A restored database is checked first (SQLite integrity, schema version, an active
  administrator); the replaced database is backed up beforehand. The restore is applied at
  restart, before the database is opened.

### Secrets at rest

- TOTP secrets, share tokens, notification settings (webhook URLs, Telegram bot token,
  ntfy token) and the push notification private key (VAPID) encrypted with **AES-256-GCM**
  using a key derived from `APP_SECRET`
  (HKDF-SHA256): a database leak alone does not expose them. Notification secrets are
  never sent back to the interface.
- SQLite database and `.env` with `600` permissions.

### Notifications

- Configured by administrators only. A failed delivery is logged without blocking the
  action that triggered it; redirects are refused.
- Discord: mentions disabled (`allowed_mentions`), so a torrent name or a username typed at
  sign-in containing "@everyone" notifies nobody.
- "Sign-ins blocked" alert when the limiter blocks an IP or an account after too many
  failures: a likely intrusion attempt.
- Push notifications: end-to-end encrypted for the device (RFC 8291); the browser's push
  service only sees an encrypted message, signed with the server's VAPID key (RFC 8292). Each
  user only gets their own torrents; server alerts only go to administrators. The panel only
  sends to public https addresses (DNS resolution checked at connection time, no redirects);
  a subscription only moves to another account with the same keys, and signing out
  unsubscribes the device.

### Cloud upload

- Destination picked by administrators among the remotes configured in rclone; storage
  credentials stay in rclone's configuration, never in the panel.
- Copied paths are computed by the server from the torrent (inside its owner's space): a user
  can neither upload someone else's files nor choose the source or destination.

### Updates

- The panel never gets access to Docker. An administrator's click (CSRF-protected) only
  creates an empty request file in `data/app/updates`; the update assistant runs on the host,
  as the owner of the Nimbus folder (root only if that folder belongs to root).
- The assistant ignores what the panel writes: it reads the latest published release from
  GitHub itself (drafts and pre-releases excluded), fetches the matching tag over HTTPS from
  the repository set in `.env` (`UPDATE_REPO`, which the panel cannot change) and only moves
  forward (`git merge --ff-only`): local changes are never overwritten. At worst, a
  compromised panel could trigger an update to the latest official release.
- Database backed up before each update (`600` permissions), automatic rollback if the new
  version does not start, and a failed version is not retried automatically.
- The panel checks `api.github.com` twice a day: only the server's IP address is sent. This
  can be turned off in *Settings › Updates*.

### Traceability

- Audit log: sign-ins (successful and failed, method used), password and 2FA changes,
  account management, torrents and files added and deleted, files renamed, moved or
  extracted, invitations, share links, RSS feeds and
  rules, settings (notifications, seeding rules, backups, cloud), access tokens created or
  revoked, backups created, downloaded, deleted or restored, updates requested, installed or
  failed. Each entry records the author, the target and the IP. Configurable retention, 90 days by default.
- Structured application logs (JSON). Cookies and authorization headers are masked.

### Quality

- Every input validated with schemas (Zod), strict TypeScript.
- Automated security tests: path traversal, symbolic links, CSRF, TOTP replay,
  single-use recovery codes, isolation (files and RSS), session revocation, headers,
  authenticated encryption, notification secrets, access tokens and isolation of the
  qBittorrent-compatible API, backup checks, Web Push encryption (RFC 8291 test vector).
- Dependencies watched by Dependabot (npm, Docker images, GitHub Actions); CI on Node.js 24
  and 26.

## Operator responsibilities

1. **Always** put the panel behind HTTPS and set `PUBLIC_URL` to `https://`.
2. Enable 2FA, at least on administrator accounts.
3. Only open 80, 443 and the BitTorrent port in the firewall.
4. Back up `./data` and `.env` (which holds `APP_SECRET`), off the server.
5. Update regularly: `git pull`, then `docker compose up -d --build` (Node.js, qBittorrent
   and WARP client versions included).
6. If the reverse proxy is not on the same machine, or if clients connect from a private
   network, restrict `TRUST_PROXY` to the proxy's exact address, so nobody can spoof its IP
   through `X-Forwarded-For`.
7. Check the audit log regularly ("Failed sign-ins" filter), or enable the "Sign-ins
   blocked" notification (Settings › Notifications).

## Reporting a vulnerability

Please do not open a public issue. Use **GitHub's private reporting** (the repository's
*Security* tab › *Report a vulnerability*) and describe the problem, its impact and the
steps to reproduce it. A first answer is given within 7 days.
