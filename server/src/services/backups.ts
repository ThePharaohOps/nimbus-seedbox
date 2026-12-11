import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyBaseLogger } from 'fastify';
import { SCHEMA_VERSION, type Database } from '../db.ts';
import { HttpError, badRequest, notFound } from '../errors.ts';
import { PeriodicTask } from '../lib/periodic.ts';
import { readSetting, writeSetting } from './settings.ts';

/**
 * Sauvegardes de la base (comptes, réglages, jetons, journal…) dans `<données>/backups`.
 * Les fichiers téléchargés ne sont pas concernés : seule la base l'est.
 *
 * Nom : `nimbus-<sorte>-<version>-<AAAAMMJJ-HHMMSS>.db` (heure UTC), où la sorte est :
 * - manual : à la demande (interface ou `cli.js backup`) ;
 * - auto : sauvegarde quotidienne, si elle est activée ;
 * - pre-update : avant une mise à jour (assistant scripts/update.sh) ;
 * - pre-restore : base remplacée par une restauration.
 *
 * Chaque fichier contient les empreintes des mots de passe : créé en 0600, dossier en 0700.
 */

export const BACKUP_KINDS = ['manual', 'auto', 'pre-update', 'pre-restore'] as const;
export type BackupKind = (typeof BACKUP_KINDS)[number];

export interface BackupInfo {
  name: string;
  kind: BackupKind;
  version: string;
  createdAt: number;
  size: number;
}

export interface BackupSettings {
  /** Sauvegarde automatique quotidienne. */
  auto: boolean;
  /** Sauvegardes automatiques conservées. */
  keep: number;
}

/** Ce qu'il faut savoir d'une restauration préparée, pour la consigner après le redémarrage. */
export interface RestoreRecord {
  username: string;
  ip: string | null;
  source: string;
}

const NAME_RE = /^nimbus-(manual|auto|pre-update|pre-restore)-([0-9.]{1,20})-(\d{8})-(\d{6})\.db$/;
const SETTINGS_KEY = 'backups';
const DEFAULTS: BackupSettings = { auto: true, keep: 7 };
/** Limite des sauvegardes conservées, par sorte (les automatiques suivent le réglage). */
const KEEP: Record<Exclude<BackupKind, 'auto'>, number> = { manual: 20, 'pre-update': 5, 'pre-restore': 3 };
const DAY_MS = 24 * 60 * 60_000;
export const MAX_RESTORE_BYTES = 100 * 1024 * 1024;

const RESTORE_FILE = 'restore.db';
const RESTORE_RECORD = 'restore.json';

const backupDir = (dataDir: string) => path.join(dataDir, 'backups');

function parseName(name: string): Omit<BackupInfo, 'size'> | null {
  const match = NAME_RE.exec(name);
  if (!match) return null;
  const [, kind, version, day, time] = match as unknown as [string, BackupKind, string, string, string];
  const iso = `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}T${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4)}Z`;
  return { name, kind, version, createdAt: Date.parse(iso) };
}

/** Sauvegardes présentes, de la plus récente à la plus ancienne. */
export function listBackups(dataDir: string): BackupInfo[] {
  let names: string[];
  try {
    names = fs.readdirSync(backupDir(dataDir));
  } catch {
    return [];
  }
  return names
    .flatMap((name) => {
      const info = parseName(name);
      if (!info) return [];
      try {
        return [{ ...info, size: fs.statSync(path.join(backupDir(dataDir), name)).size }];
      } catch {
        return [];
      }
    })
    .sort((a, b) => b.createdAt - a.createdAt || b.name.localeCompare(a.name));
}

/**
 * Copie cohérente de la base, même pendant que le panneau tourne (VACUUM INTO, mode WAL),
 * puis suppression des plus anciennes sauvegardes de la même sorte au-delà de `keep`.
 */
export function createBackup(
  db: Database,
  dataDir: string,
  options: { version: string; kind: BackupKind; keep: number },
): BackupInfo {
  const dir = backupDir(dataDir);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const version = /^[0-9.]{1,20}$/.test(options.version) ? options.version : '0.0.0';
  let name: string;
  let file: string;
  // Deux sauvegardes dans la même seconde : la seconde attend son tour plutôt que d'écraser.
  for (let attempt = 0; ; attempt++) {
    const stamp = new Date(Date.now() + attempt * 1000).toISOString().replace(/[-:]/g, '').replace('T', '-');
    name = `nimbus-${options.kind}-${version}-${stamp.slice(0, 15)}.db`;
    file = path.join(dir, name);
    try {
      // Créé vide en 0600 d'abord : la copie n'est jamais lisible par d'autres, même un instant.
      fs.closeSync(fs.openSync(file, 'wx', 0o600));
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || attempt >= 5) throw error;
    }
  }
  try {
    db.prepare('VACUUM INTO ?').run(file);
  } catch (error) {
    fs.rmSync(file, { force: true });
    throw error;
  }
  fs.chmodSync(file, 0o600);
  const sameKind = listBackups(dataDir).filter((b) => b.kind === options.kind);
  for (const old of sameKind.slice(options.keep)) fs.rmSync(path.join(dir, old.name), { force: true });
  return { ...parseName(name)!, size: fs.statSync(file).size };
}

/** Vérifie qu'un fichier est une base Nimbus restaurable (intègre, compatible, avec un administrateur). */
export function inspectBackup(file: string): { schema: number; users: number } {
  let db: DatabaseSync;
  try {
    db = new DatabaseSync(file, { readOnly: true });
  } catch {
    throw badRequest('Ce fichier n’est pas une sauvegarde Nimbus', 'INVALID_BACKUP');
  }
  try {
    const check = db.prepare('PRAGMA quick_check').get() as { quick_check: string } | undefined;
    if (check?.quick_check !== 'ok') throw badRequest('Sauvegarde endommagée', 'INVALID_BACKUP');
    const schema = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
    if (schema < 1) throw badRequest('Ce fichier n’est pas une sauvegarde Nimbus', 'INVALID_BACKUP');
    if (schema > SCHEMA_VERSION) {
      throw badRequest(
        'Sauvegarde faite par une version plus récente de Nimbus : mettez d’abord à jour',
        'INVALID_BACKUP',
      );
    }
    const counts = db
      .prepare("SELECT COUNT(*) AS users, SUM(role = 'admin' AND disabled = 0) AS admins FROM users")
      .get() as { users: number; admins: number | null };
    if (!counts.admins) throw badRequest('Cette sauvegarde ne contient aucun administrateur actif', 'INVALID_BACKUP');
    return { schema, users: counts.users };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw badRequest('Ce fichier n’est pas une sauvegarde Nimbus', 'INVALID_BACKUP');
  } finally {
    db.close();
  }
}

/**
 * Au démarrage, avant d'ouvrir la base : remplace la base par une restauration préparée.
 * La base remplacée est d'abord sauvegardée (sorte « pre-restore »). La restauration est
 * ensuite mise au schéma actuel par les migrations, comme après une mise à jour.
 */
export function applyPendingRestore(dataDir: string, version: string): RestoreRecord | null {
  const staged = path.join(dataDir, RESTORE_FILE);
  if (!fs.existsSync(staged)) return null;
  const recordFile = path.join(dataDir, RESTORE_RECORD);
  let record: RestoreRecord = { username: 'system', ip: null, source: RESTORE_FILE };
  try {
    record = JSON.parse(fs.readFileSync(recordFile, 'utf8')) as RestoreRecord;
  } catch {
    // Restauration préparée à la main (fichier copié) : origine inconnue.
  }
  const target = path.join(dataDir, 'nimbus.db');
  if (fs.existsSync(target)) {
    const current = new DatabaseSync(target);
    try {
      createBackup(current, dataDir, { version, kind: 'pre-restore', keep: KEEP['pre-restore'] });
    } finally {
      current.close();
    }
  }
  for (const suffix of ['-wal', '-shm']) fs.rmSync(`${target}${suffix}`, { force: true });
  fs.renameSync(staged, target);
  fs.rmSync(recordFile, { force: true });
  return record;
}

export class BackupService {
  readonly #db: Database;
  readonly #dataDir: string;
  readonly #version: string;
  readonly #task: PeriodicTask;
  #restart: (() => void) | null = null;

  constructor(db: Database, options: { dataDir: string; version: string }) {
    this.#db = db;
    this.#dataDir = options.dataDir;
    this.#version = options.version;
    // Vérifiée toutes les heures : une sauvegarde par jour, même si le panneau redémarre souvent.
    this.#task = new PeriodicTask('Sauvegarde automatique', 60 * 60_000, async (log) => this.#autoBackup(log));
  }

  settings(): BackupSettings {
    return readSetting(this.#db, SETTINGS_KEY, DEFAULTS);
  }

  saveSettings(settings: BackupSettings): void {
    writeSetting(this.#db, SETTINGS_KEY, settings);
    const autos = this.list().filter((b) => b.kind === 'auto');
    for (const old of autos.slice(settings.keep)) this.remove(old.name);
  }

  list(): BackupInfo[] {
    return listBackups(this.#dataDir);
  }

  /** Date de la dernière sauvegarde (toutes sortes confondues), si elle existe. */
  lastBackupAt(): number | null {
    return this.list()[0]?.createdAt ?? null;
  }

  create(kind: 'manual' | 'auto' = 'manual'): BackupInfo {
    const keep = kind === 'auto' ? this.settings().keep : KEEP.manual;
    return createBackup(this.#db, this.#dataDir, { version: this.#version, kind, keep });
  }

  /** Chemin d'une sauvegarde existante (nom vérifié : aucun accès hors du dossier). */
  file(name: string): string {
    const file = path.join(backupDir(this.#dataDir), name);
    if (!parseName(name) || !fs.existsSync(file)) throw notFound('Sauvegarde introuvable');
    return file;
  }

  remove(name: string): void {
    fs.rmSync(this.file(name), { force: true });
  }

  /** Prépare la restauration d'une sauvegarde existante ; elle s'appliquera au redémarrage. */
  stageFromBackup(name: string, record: RestoreRecord): Promise<void> {
    const source = this.file(name);
    return this.#stage((part) => fs.promises.copyFile(source, part), record);
  }

  /** Prépare la restauration d'un fichier envoyé (sauvegarde téléchargée auparavant). */
  stageFromUpload(stream: Readable & { truncated?: boolean }, record: RestoreRecord): Promise<void> {
    return this.#stage(async (part) => {
      await pipeline(stream, fs.createWriteStream(part, { mode: 0o600 }));
      if (stream.truncated) throw new HttpError(413, 'Fichier trop volumineux (100 Mo maximum)', 'PAYLOAD_TOO_LARGE');
    }, record);
  }

  /** Redémarrage du panneau (Docker le relance) : appelé pour appliquer une restauration. */
  onRestart(handler: () => void): void {
    this.#restart = handler;
  }

  requestRestart(): void {
    this.#restart?.();
  }

  start(log: FastifyBaseLogger): void {
    this.#task.start(log, 5 * 60_000);
  }

  stop(): void {
    this.#task.stop();
  }

  async #stage(fill: (part: string) => Promise<void>, record: RestoreRecord): Promise<void> {
    const part = path.join(this.#dataDir, `${RESTORE_FILE}.part`);
    fs.rmSync(part, { force: true });
    try {
      await fill(part);
      fs.chmodSync(part, 0o600);
      inspectBackup(part);
      fs.writeFileSync(path.join(this.#dataDir, RESTORE_RECORD), JSON.stringify(record), { mode: 0o600 });
      fs.renameSync(part, path.join(this.#dataDir, RESTORE_FILE));
    } finally {
      fs.rmSync(part, { force: true });
    }
  }

  async #autoBackup(log: FastifyBaseLogger): Promise<void> {
    if (!this.settings().auto) return;
    const last = this.list().find((b) => b.kind === 'auto');
    if (last && Date.now() - last.createdAt < DAY_MS) return;
    const backup = this.create('auto');
    log.info({ backup: backup.name }, 'Sauvegarde automatique de la base');
  }
}
