import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SCHEMA_VERSION, openDatabase } from '../src/db.ts';
import { applyPendingRestore, createBackup, inspectBackup, listBackups } from '../src/services/backups.ts';
import { PASSWORD, createTestApp, createUser, json, type SessionClient, type TestApp } from './helpers/app.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-backups-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** Base Nimbus sur disque, avec un administrateur. */
function nimbusDb(dir: string): DatabaseSync {
  const db = openDatabase(path.join(dir, 'nimbus.db'));
  db.prepare(
    "INSERT INTO users (username, password_hash, role, created_at, updated_at, password_changed_at) VALUES (?, 'x', 'admin', 0, 0, 0)",
  ).run(`admin${Math.random().toString(36).slice(2, 8)}`);
  return db;
}

describe('fichiers de sauvegarde', () => {
  it('nomme, protège et élague les sauvegardes, sorte par sorte', () => {
    const dir = fs.mkdtempSync(path.join(tmp, 'create-'));
    const db = nimbusDb(dir);
    const first = createBackup(db, dir, { version: '1.3.0', kind: 'manual', keep: 2 });
    expect(first.name).toMatch(/^nimbus-manual-1\.3\.0-\d{8}-\d{6}\.db$/);
    expect(fs.statSync(path.join(dir, 'backups', first.name)).mode & 0o777).toBe(0o600);
    expect(fs.statSync(path.join(dir, 'backups')).mode & 0o777).toBe(0o700);
    createBackup(db, dir, { version: '1.3.0', kind: 'manual', keep: 2 });
    createBackup(db, dir, { version: '1.3.0', kind: 'auto', keep: 2 });
    createBackup(db, dir, { version: '1.3.0', kind: 'manual', keep: 2 });
    const list = listBackups(dir);
    expect(list.filter((b) => b.kind === 'manual')).toHaveLength(2);
    expect(list.filter((b) => b.kind === 'auto')).toHaveLength(1);
    expect(list.map((b) => b.name)).not.toContain(first.name);
    expect(list[0]!.createdAt).toBeGreaterThanOrEqual(list.at(-1)!.createdAt);
    db.close();
  });

  it('valide une sauvegarde avant de la restaurer', () => {
    const dir = fs.mkdtempSync(path.join(tmp, 'inspect-'));
    const db = nimbusDb(dir);
    const backup = createBackup(db, dir, { version: '1.3.0', kind: 'manual', keep: 5 });
    db.close();
    expect(inspectBackup(path.join(dir, 'backups', backup.name))).toMatchObject({ schema: SCHEMA_VERSION, users: 1 });

    const junk = path.join(dir, 'junk.db');
    fs.writeFileSync(junk, 'pas une base');
    expect(() => inspectBackup(junk)).toThrow('pas une sauvegarde');

    const newer = new DatabaseSync(path.join(dir, 'newer.db'));
    newer.exec(`CREATE TABLE users (role TEXT, disabled INTEGER); PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    newer.close();
    expect(() => inspectBackup(path.join(dir, 'newer.db'))).toThrow('plus récente');

    const noAdmin = new DatabaseSync(path.join(dir, 'noadmin.db'));
    noAdmin.exec(
      "CREATE TABLE users (role TEXT, disabled INTEGER); INSERT INTO users VALUES ('user', 0); PRAGMA user_version = 1",
    );
    noAdmin.close();
    expect(() => inspectBackup(path.join(dir, 'noadmin.db'))).toThrow('aucun administrateur');
  });

  it('applique une restauration préparée au démarrage, en gardant l’ancienne base', () => {
    const dir = fs.mkdtempSync(path.join(tmp, 'restore-'));
    const db = nimbusDb(dir);
    const backup = createBackup(db, dir, { version: '1.3.0', kind: 'manual', keep: 5 });
    db.prepare("UPDATE users SET username = 'apres'").run();
    db.close();
    fs.copyFileSync(path.join(dir, 'backups', backup.name), path.join(dir, 'restore.db'));
    fs.writeFileSync(
      path.join(dir, 'restore.json'),
      JSON.stringify({ username: 'chef', ip: '203.0.113.1', source: backup.name }),
    );

    expect(applyPendingRestore(dir, '1.3.0')).toEqual({ username: 'chef', ip: '203.0.113.1', source: backup.name });
    expect(fs.existsSync(path.join(dir, 'restore.db'))).toBe(false);
    expect(fs.existsSync(path.join(dir, 'restore.json'))).toBe(false);
    const reopened = openDatabase(path.join(dir, 'nimbus.db'));
    expect(reopened.prepare('SELECT username FROM users').get()).not.toMatchObject({ username: 'apres' });
    reopened.close();
    const saved = listBackups(dir).find((b) => b.kind === 'pre-restore')!;
    const previous = new DatabaseSync(path.join(dir, 'backups', saved.name), { readOnly: true });
    expect(previous.prepare('SELECT username FROM users').get()).toMatchObject({ username: 'apres' });
    previous.close();
    expect(applyPendingRestore(dir, '1.3.0')).toBeNull();
  });
});

describe('API des sauvegardes', () => {
  let t: TestApp;
  let admin: { id: number; call: SessionClient };
  let restarts = 0;

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t, 'chef', { role: 'admin' });
    t.ctx.backups.onRestart(() => restarts++);
  });

  afterAll(() => t.close());

  const restoreFile = () => path.join(t.ctx.config.dataDir, 'restore.db');

  it('est réservée aux administrateurs', async () => {
    const alice = await createUser(t, 'alice');
    expect((await alice.call('GET', '/api/admin/backups')).statusCode).toBe(403);
    expect((await alice.call('POST', '/api/admin/backups')).statusCode).toBe(403);
  });

  it('crée une sauvegarde à la demande et la note au journal', async () => {
    const res = await admin.call('POST', '/api/admin/backups');
    expect(res.statusCode).toBe(200);
    expect(json(res).backup).toMatchObject({ kind: 'manual' });
    const list = json(await admin.call('GET', '/api/admin/backups'));
    expect(list.backups).toHaveLength(1);
    expect(list.settings).toEqual({ auto: true, keep: 7 });
    expect(t.ctx.audit.list({ limit: 1, action: 'backup.created' })[0]).toMatchObject({ username: 'chef' });
  });

  it('enregistre les réglages de la sauvegarde automatique', async () => {
    expect((await admin.call('PUT', '/api/admin/backups/settings', { auto: false, keep: 0 })).statusCode).toBe(400);
    const res = await admin.call('PUT', '/api/admin/backups/settings', { auto: false, keep: 14 });
    expect(res.statusCode).toBe(200);
    expect(t.ctx.backups.settings()).toEqual({ auto: false, keep: 14 });
  });

  it('demande le mot de passe pour télécharger une sauvegarde', async () => {
    const [backup] = t.ctx.backups.list();
    const url = `/api/admin/backups/${backup!.name}/download`;
    expect((await admin.call('POST', url, { password: 'faux' })).statusCode).toBe(400);
    const res = await admin.call('POST', url, { password: PASSWORD });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toBe(`attachment; filename="${backup!.name}"`);
    expect(res.rawPayload.subarray(0, 15).toString()).toBe('SQLite format 3');
    expect(t.ctx.audit.list({ limit: 1, action: 'backup.downloaded' })[0]).toMatchObject({ target: backup!.name });
  });

  it('refuse les noms hors du dossier des sauvegardes', async () => {
    for (const name of ['..%2Fnimbus.db', 'nimbus.db', 'nimbus-manual-1.0.0-20260101-000000.db']) {
      const res = await admin.call('POST', `/api/admin/backups/${name}/download`, { password: PASSWORD });
      expect(res.statusCode).toBe(404);
    }
    expect((await admin.call('DELETE', '/api/admin/backups/..%2F..%2Fetc%2Fpasswd')).statusCode).toBe(404);
  });

  it('prépare la restauration d’une sauvegarde, puis redémarre', async () => {
    const [backup] = t.ctx.backups.list();
    const url = `/api/admin/backups/${backup!.name}/restore`;
    expect((await admin.call('POST', url, { password: 'faux' })).statusCode).toBe(400);
    expect(fs.existsSync(restoreFile())).toBe(false);
    const res = await admin.call('POST', url, { password: PASSWORD });
    expect(json(res)).toEqual({ ok: true, restarting: true });
    expect(fs.existsSync(restoreFile())).toBe(true);
    expect(restarts).toBe(1);
    fs.rmSync(restoreFile());
  });

  it('accepte un fichier envoyé, après le mot de passe, s’il est valide', async () => {
    const upload = async (password: string, content: Buffer) => {
      const form = new FormData();
      form.append('password', password);
      form.append('file', new Blob([new Uint8Array(content)]), 'sauvegarde.db');
      const request = new Request('http://x', { method: 'POST', body: form });
      return admin.call('POST', '/api/admin/backups/restore', Buffer.from(await request.arrayBuffer()), {
        'content-type': request.headers.get('content-type')!,
      });
    };
    const [backup] = t.ctx.backups.list();
    const valid = fs.readFileSync(t.ctx.backups.file(backup!.name));
    expect((await upload('faux', valid)).statusCode).toBe(400);
    const junk = await upload(PASSWORD, Buffer.from('pas une base'));
    expect(junk.statusCode).toBe(400);
    expect(json(junk).error).toBe('INVALID_BACKUP');
    expect(fs.existsSync(restoreFile())).toBe(false);
    expect((await upload(PASSWORD, valid)).statusCode).toBe(200);
    expect(fs.existsSync(restoreFile())).toBe(true);
    expect(restarts).toBe(2);
  });

  it('supprime une sauvegarde', async () => {
    const [backup] = t.ctx.backups.list();
    expect((await admin.call('DELETE', `/api/admin/backups/${backup!.name}`)).statusCode).toBe(200);
    expect(t.ctx.backups.list()).toHaveLength(0);
  });
});
