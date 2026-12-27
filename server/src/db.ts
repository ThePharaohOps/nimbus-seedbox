import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type Database = DatabaseSync;

/**
 * Migrations versionnées (PRAGMA user_version). Ne jamais modifier une migration déjà
 * publiée : en ajouter une nouvelle à la fin du tableau.
 */
const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE users (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    username            TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    password_hash       TEXT    NOT NULL,
    role                TEXT    NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
    disabled            INTEGER NOT NULL DEFAULT 0,
    must_change_password INTEGER NOT NULL DEFAULT 0,
    totp_secret         TEXT,
    totp_pending_secret TEXT,
    totp_last_step      INTEGER NOT NULL DEFAULT 0,
    quota_bytes         INTEGER,
    created_at          INTEGER NOT NULL,
    updated_at          INTEGER NOT NULL,
    password_changed_at INTEGER NOT NULL,
    last_login_at       INTEGER,
    last_login_ip       TEXT
  );

  CREATE TABLE recovery_codes (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_hash TEXT    NOT NULL,
    used_at   INTEGER
  );
  CREATE INDEX recovery_codes_user ON recovery_codes(user_id);

  CREATE TABLE sessions (
    id           TEXT    PRIMARY KEY,          -- SHA-256 du jeton (le jeton brut n'est jamais stocké)
    public_id    TEXT    NOT NULL UNIQUE,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at   INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    expires_at   INTEGER NOT NULL,
    ip           TEXT,
    user_agent   TEXT
  );
  CREATE INDEX sessions_user ON sessions(user_id);
  CREATE INDEX sessions_expires ON sessions(expires_at);

  CREATE TABLE shares (
    id               TEXT    PRIMARY KEY,
    token_hash       TEXT    NOT NULL UNIQUE,
    token_enc        TEXT    NOT NULL,          -- jeton chiffré (AES-256-GCM) pour pouvoir recopier le lien
    user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    path             TEXT    NOT NULL,
    name             TEXT    NOT NULL,
    is_dir           INTEGER NOT NULL DEFAULT 0,
    created_at       INTEGER NOT NULL,
    expires_at       INTEGER,
    max_downloads    INTEGER,
    download_count   INTEGER NOT NULL DEFAULT 0,
    last_download_at INTEGER
  );
  CREATE INDEX shares_user ON shares(user_id);

  CREATE TABLE audit_log (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    ts       INTEGER NOT NULL,
    user_id  INTEGER,
    username TEXT,
    action   TEXT    NOT NULL,
    target   TEXT,
    ip       TEXT,
    details  TEXT
  );
  CREATE INDEX audit_ts ON audit_log(ts);
  `,
  // v2 : réglages du panneau (clé → valeur JSON, chiffrée quand elle contient des secrets).
  `
  CREATE TABLE settings (
    key        TEXT PRIMARY KEY,
    value      TEXT    NOT NULL,
    updated_at INTEGER NOT NULL
  );
  `,
  // v3 : passkeys (WebAuthn). webauthn_id : identifiant opaque de l'utilisateur auprès des
  // authentificateurs (ne révèle ni son nom ni son numéro).
  `
  ALTER TABLE users ADD COLUMN webauthn_id TEXT;
  CREATE TABLE passkeys (
    id           TEXT PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name         TEXT    NOT NULL,
    public_key   TEXT    NOT NULL,
    alg          INTEGER NOT NULL,
    sign_count   INTEGER NOT NULL DEFAULT 0,
    transports   TEXT    NOT NULL DEFAULT '[]',
    aaguid       TEXT,
    backed_up    INTEGER NOT NULL DEFAULT 0,
    created_at   INTEGER NOT NULL,
    last_used_at INTEGER
  );
  CREATE INDEX passkeys_user ON passkeys(user_id);
  `,
  // v4 : jetons d'accès personnels (applications compatibles qBittorrent, métriques). Seule
  // l'empreinte SHA-256 du jeton est stockée ; `scopes` : liste séparée par des virgules.
  `
  CREATE TABLE api_tokens (
    id           TEXT    PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name         TEXT    NOT NULL,
    token_hash   TEXT    NOT NULL UNIQUE,
    scopes       TEXT    NOT NULL,
    created_at   INTEGER NOT NULL,
    expires_at   INTEGER,
    last_used_at INTEGER,
    last_used_ip TEXT
  );
  CREATE INDEX api_tokens_user ON api_tokens(user_id);
  `,
  // v5 : règles de partage de chaque utilisateur (arrêter ou supprimer ses torrents terminés
  // à un ratio ou après une durée). NULL : critère non utilisé.
  `
  CREATE TABLE seeding_rules (
    user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    enabled    INTEGER NOT NULL DEFAULT 0,
    ratio      REAL,
    days       INTEGER,
    action     TEXT    NOT NULL CHECK (action IN ('stop', 'delete', 'delete_files')),
    updated_at INTEGER NOT NULL
  );
  `,
  // v6 : débit maximal de chaque utilisateur, en octets/s (NULL : illimité).
  `
  ALTER TABLE users ADD COLUMN download_limit INTEGER;
  ALTER TABLE users ADD COLUMN upload_limit INTEGER;
  `,
  // v7 : envois vers le cloud (rclone). `source` : chemin relatif au dossier des
  // téléchargements ; `destination` : « remote:chemin » ; `job_id` : tâche rclone en cours.
  `
  CREATE TABLE cloud_uploads (
    id          INTEGER PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    hash        TEXT    NOT NULL,
    name        TEXT    NOT NULL,
    source      TEXT    NOT NULL,
    is_dir      INTEGER NOT NULL,
    destination TEXT    NOT NULL,
    origin      TEXT    NOT NULL CHECK (origin IN ('auto', 'manual')),
    state       TEXT    NOT NULL CHECK (state IN ('queued', 'running', 'done', 'failed', 'cancelled')),
    job_id      INTEGER,
    bytes       INTEGER NOT NULL DEFAULT 0,
    total_bytes INTEGER NOT NULL DEFAULT 0,
    error       TEXT,
    created_at  INTEGER NOT NULL,
    started_at  INTEGER,
    finished_at INTEGER
  );
  CREATE INDEX cloud_uploads_state ON cloud_uploads(state);
  CREATE INDEX cloud_uploads_user ON cloud_uploads(user_id, created_at);
  `,
  // v8 : appareils abonnés aux notifications push (Web Push). `endpoint` : adresse fournie par
  // le service push du navigateur ; `events` : liste séparée par des virgules.
  `
  CREATE TABLE push_subscriptions (
    id              INTEGER PRIMARY KEY,
    user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint        TEXT    NOT NULL UNIQUE,
    p256dh          TEXT    NOT NULL,
    auth            TEXT    NOT NULL,
    events          TEXT    NOT NULL,
    lang            TEXT    NOT NULL CHECK (lang IN ('fr', 'en')),
    device          TEXT,
    created_at      INTEGER NOT NULL,
    last_success_at INTEGER
  );
  CREATE INDEX push_subscriptions_user ON push_subscriptions(user_id);
  `,
  // v9 : reprise de lecture, invitations et extraction d'archives. Les chemins sont relatifs au
  // dossier des téléchargements. `position` et `duration` : en secondes.
  `
  CREATE TABLE playback (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    path       TEXT    NOT NULL,
    position   REAL    NOT NULL DEFAULT 0,
    duration   REAL    NOT NULL DEFAULT 0,
    watched    INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, path)
  ) WITHOUT ROWID;
  CREATE INDEX playback_recent ON playback(user_id, updated_at);

  CREATE TABLE invitations (
    id             TEXT    PRIMARY KEY,
    token_hash     TEXT    NOT NULL UNIQUE,
    token_enc      TEXT    NOT NULL,            -- jeton chiffré (AES-256-GCM) pour pouvoir recopier le lien
    created_by     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    note           TEXT    NOT NULL DEFAULT '',
    quota_bytes    INTEGER,
    download_limit INTEGER,
    upload_limit   INTEGER,
    created_at     INTEGER NOT NULL,
    expires_at     INTEGER NOT NULL,
    accepted_at    INTEGER,
    accepted_by    TEXT
  );

  CREATE TABLE extractions (
    id          INTEGER PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source      TEXT    NOT NULL,
    destination TEXT,
    origin      TEXT    NOT NULL CHECK (origin IN ('auto', 'manual')),
    state       TEXT    NOT NULL CHECK (state IN ('queued', 'running', 'done', 'failed')),
    bytes       INTEGER NOT NULL DEFAULT 0,
    error       TEXT,
    created_at  INTEGER NOT NULL,
    finished_at INTEGER
  );
  CREATE INDEX extractions_user ON extractions(user_id, state);
  `,
];

/** Version du schéma de la base (nombre de migrations). */
export const SCHEMA_VERSION = MIGRATIONS.length;

function migrate(db: DatabaseSync): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let version = row.user_version; version < MIGRATIONS.length; version++) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(MIGRATIONS[version]!);
      db.exec(`PRAGMA user_version = ${version + 1}`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
}

export function openDatabase(file: string): DatabaseSync {
  if (file !== ':memory:') {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  }
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
  `);
  migrate(db);
  if (file !== ':memory:') {
    // La base contient des empreintes de mots de passe et des secrets chiffrés : lecture
    // réservée au propriétaire.
    for (const f of [file, `${file}-wal`, `${file}-shm`]) {
      try {
        fs.chmodSync(f, 0o600);
      } catch {
        /* fichier absent : rien à faire */
      }
    }
  }
  return db;
}

/** Exécute `fn` dans une transaction. */
export function transaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
