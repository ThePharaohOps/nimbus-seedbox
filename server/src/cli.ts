import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadConfig } from './config.ts';
import { createContext } from './context.ts';
import { openDatabase } from './db.ts';
import { generatePassword, hashPassword } from './lib/password.ts';
import {
  applyNetworkInterface,
  initialQbtConfig,
  qbtPasswordHash,
  qbtVerifyPassword,
  readIniValue,
  upsertIniValues,
} from './qbt-config.ts';
import { createBackup } from './services/backups.ts';
import { USERNAME_RE } from './services/users.ts';

const HELP = `Nimbus — outils d'administration

Usage : node server/dist/cli.js <commande> [options]

  list-users                       Liste les comptes
  create-user <nom> [--admin]      Crée un compte (mot de passe aléatoire affiché)
  reset-password <nom>             Génère un nouveau mot de passe et déconnecte le compte
  disable-2fa <nom>                Désactive la double authentification et les passkeys d'un compte
  enable-user <nom>                Réactive un compte désactivé
  delete-user <nom>                Supprime un compte sans fichiers (sinon : interface web)
  backup [--keep 20]               Sauvegarde la base dans /data/backups (garde les N dernières)
  restore <sauvegarde>             Prépare la restauration d'une sauvegarde (appliquée au redémarrage)
  qbt-init                         Prépare qBittorrent.conf (utilisé par docker compose)
`;

function fail(message: string): never {
  console.error(`✖ ${message}`);
  process.exit(1);
}

/** Écrit ou met à jour qBittorrent.conf avant le démarrage de qBittorrent. */
function qbtInit(): void {
  const dir = process.env.QBT_CONFIG_DIR ?? '/qbt-config';
  const username = process.env.QBT_USERNAME ?? 'nimbus';
  const password = process.env.QBT_PASSWORD ?? fail('QBT_PASSWORD est obligatoire');
  const torrentPort = Number(process.env.TORRENT_PORT ?? 6881);
  // Interface réseau imposée (option WARP : « CloudflareWARP ») ; chaîne vide = aucune
  // liaison ; variable absente = réglage laissé tel quel.
  const iface = process.env.QBT_NETWORK_INTERFACE;
  const file = path.join(dir, 'qBittorrent', 'qBittorrent.conf');

  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    let initial = initialQbtConfig({ username, password, torrentPort });
    if (iface) initial = applyNetworkInterface(initial, iface);
    fs.writeFileSync(file, initial, { mode: 0o600 });
    console.log('✔ qBittorrent.conf créé');
    return;
  }
  const content = fs.readFileSync(file, 'utf8');
  let updated = content;
  const currentUser = readIniValue(content, 'WebUI', 'Username');
  const currentHash = readIniValue(content, 'WebUI', 'Password_PBKDF2');
  if (!(currentUser === username && currentHash && qbtVerifyPassword(password, currentHash))) {
    updated = upsertIniValues(updated, 'WebUI', {
      Username: username,
      Password_PBKDF2: `"${qbtPasswordHash(password)}"`,
    });
    console.log('✔ Identifiants de la WebUI qBittorrent mis à jour');
  }
  if (iface !== undefined && (readIniValue(updated, 'BitTorrent', 'Session\\Interface') ?? '') !== iface) {
    updated = applyNetworkInterface(updated, iface);
    console.log(iface ? `✔ qBittorrent lié à l'interface « ${iface} »` : '✔ Liaison d’interface retirée');
  }
  if (updated === content) {
    console.log('✔ qBittorrent.conf à jour');
    return;
  }
  fs.writeFileSync(file, updated, { mode: 0o600 });
}

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      admin: { type: 'boolean', default: false },
      keep: { type: 'string', default: '20' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  const [command, name] = positionals;
  if (!command || values.help) {
    console.log(HELP);
    return;
  }
  if (command === 'qbt-init') return qbtInit();

  const config = loadConfig();
  const db = openDatabase(path.join(config.dataDir, 'nimbus.db'));
  const ctx = createContext(config, db);
  const requireUser = () => {
    if (!name) fail('Nom d’utilisateur manquant');
    return ctx.users.findByUsername(name) ?? fail(`Utilisateur « ${name} » introuvable`);
  };

  switch (command) {
    case 'list-users': {
      const rows = ctx.users.list().map((u) => ({
        utilisateur: u.username,
        rôle: u.role,
        actif: u.disabled ? 'non' : 'oui',
        '2FA': u.totp_secret ? 'oui' : 'non',
        'dernière connexion': u.last_login_at ? new Date(u.last_login_at).toLocaleString('fr-FR') : '—',
      }));
      console.table(rows);
      break;
    }
    case 'create-user': {
      if (!name || !USERNAME_RE.test(name))
        fail('Nom invalide : 3 à 32 caractères parmi a-z, 0-9, « . », « _ », « - »');
      if (ctx.users.findByUsername(name)) fail('Ce nom est déjà pris');
      const password = generatePassword();
      const user = ctx.users.create({
        username: name,
        passwordHash: await hashPassword(password),
        role: values.admin ? 'admin' : 'user',
        quotaBytes: null,
        mustChangePassword: true,
      });
      await ctx.files.ensureUserDir(user.username);
      ctx.audit.record({
        action: 'user.created',
        username: 'cli',
        target: user.username,
        details: { role: user.role },
      });
      console.log(`✔ Compte « ${user.username} » (${user.role}) créé\n  Mot de passe temporaire : ${password}`);
      break;
    }
    case 'reset-password': {
      const user = requireUser();
      const password = generatePassword();
      ctx.users.update(user.id, {
        password_hash: await hashPassword(password),
        must_change_password: 1,
        password_changed_at: Date.now(),
      });
      ctx.sessions.revokeAllForUser(user.id);
      ctx.audit.record({
        action: 'user.updated',
        username: 'cli',
        target: user.username,
        details: { changes: ['password'] },
      });
      console.log(`✔ Mot de passe de « ${user.username} » réinitialisé\n  Mot de passe temporaire : ${password}`);
      break;
    }
    case 'disable-2fa': {
      const user = requireUser();
      ctx.users.update(user.id, { totp_secret: null, totp_pending_secret: null, totp_last_step: 0 });
      ctx.users.replaceRecoveryCodes(user.id, []);
      ctx.passkeys.deleteAll(user.id);
      ctx.audit.record({
        action: 'user.updated',
        username: 'cli',
        target: user.username,
        details: { changes: ['2fa_reset'] },
      });
      console.log(`✔ Double authentification et passkeys désactivées pour « ${user.username} »`);
      break;
    }
    case 'enable-user': {
      const user = requireUser();
      ctx.users.update(user.id, { disabled: 0 });
      ctx.audit.record({
        action: 'user.updated',
        username: 'cli',
        target: user.username,
        details: { changes: ['enabled'] },
      });
      console.log(`✔ Compte « ${user.username} » réactivé`);
      break;
    }
    case 'delete-user': {
      const user = requireUser();
      if (user.role === 'admin' && !user.disabled && ctx.users.countActiveAdmins() <= 1) {
        fail('Impossible de supprimer le dernier administrateur actif');
      }
      // Pas d'accès à qBittorrent ici : on refuse si le compte possède encore des fichiers,
      // pour ne jamais laisser de torrents orphelins. Utilisez l'interface web pour purger.
      const dir = ctx.files.userDir(user.username);
      const entries = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
      if (entries.length > 0) {
        fail(`« ${user.username} » possède encore des fichiers : supprimez le compte depuis l’interface web`);
      }
      ctx.users.delete(user.id);
      if (fs.existsSync(dir)) fs.rmdirSync(dir);
      ctx.audit.record({ action: 'user.deleted', username: 'cli', target: user.username });
      console.log(`✔ Compte « ${user.username} » supprimé`);
      break;
    }
    case 'backup': {
      const keep = Number(values.keep);
      if (!Number.isInteger(keep) || keep < 1 || keep > 100) fail('--keep : nombre entre 1 et 100');
      const backup = createBackup(db, config.dataDir, { version: config.version, kind: 'manual', keep });
      console.log(`✔ Base sauvegardée : ${path.join(config.dataDir, 'backups', backup.name)}`);
      break;
    }
    case 'restore': {
      // Nom d'une sauvegarde du dossier /data/backups, ou chemin d'un fichier.
      if (!name) fail('Sauvegarde manquante : nom (voir /data/backups) ou chemin du fichier');
      const record = { username: 'cli', ip: null, source: path.basename(name) };
      const known = ctx.backups.list().some((b) => b.name === name);
      if (known) await ctx.backups.stageFromBackup(name, record);
      else if (fs.existsSync(name)) await ctx.backups.stageFromUpload(fs.createReadStream(name), record);
      else fail(`Sauvegarde introuvable : ${name}`);
      console.log('✔ Restauration prête : redémarrez le panneau (docker compose restart app)');
      break;
    }
    default:
      console.log(HELP);
      fail(`Commande inconnue : ${command}`);
  }
  db.close();
}

main().catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)));
