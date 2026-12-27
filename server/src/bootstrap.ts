import fs from 'node:fs';
import path from 'node:path';
import type { FastifyBaseLogger } from 'fastify';
import type { AppContext } from './context.ts';
import { generatePassword, hashPassword, passwordPolicyError } from './lib/password.ts';
import { categoryFor } from './services/ownership.ts';
import { USERNAME_RE } from './services/users.ts';

/** Prépare l'environnement au démarrage : dossiers, compte administrateur initial. */
export async function bootstrap(ctx: AppContext, log: FastifyBaseLogger): Promise<void> {
  try {
    await fs.promises.mkdir(path.join(ctx.files.root, 'users'), { recursive: true });
    await fs.promises.access(ctx.files.root, fs.constants.W_OK);
  } catch {
    log.error(
      { dir: ctx.files.root },
      'Le dossier des téléchargements n’est pas accessible en écriture (vérifiez PUID/PGID)',
    );
  }

  if (ctx.users.count() === 0) {
    const username = ctx.config.initialAdmin.username;
    if (!USERNAME_RE.test(username)) throw new Error(`INITIAL_ADMIN_USERNAME invalide : « ${username} »`);
    const provided = ctx.config.initialAdmin.password;
    if (provided) {
      const policy = passwordPolicyError(provided, username);
      if (policy) throw new Error(`INITIAL_ADMIN_PASSWORD refusé : ${policy}`);
    }
    const password = provided ?? generatePassword(20);
    ctx.users.create({
      username,
      passwordHash: await hashPassword(password),
      role: 'admin',
      quotaBytes: null,
      mustChangePassword: true,
    });
    if (provided) {
      log.info({ username }, 'Compte administrateur initial créé (mot de passe défini par INITIAL_ADMIN_PASSWORD)');
    } else {
      log.warn(
        `\n\n  ┌──────────────────────────────────────────────────────┐\n` +
          `  │  Compte administrateur initial créé                  │\n` +
          `  │  Identifiant  : ${username.padEnd(37)}│\n` +
          `  │  Mot de passe : ${password.padEnd(37)}│\n` +
          `  │  Il vous sera demandé de le changer à la connexion.  │\n` +
          `  └──────────────────────────────────────────────────────┘\n`,
      );
    }
  }

  for (const user of ctx.users.list()) {
    await ctx.files.ensureUserDir(user.username).catch((error: unknown) => {
      log.error({ err: error, user: user.username }, 'Impossible de créer le dossier utilisateur');
    });
  }
}

/** Appelé à chaque (re)connexion à qBittorrent : catégories et réglages de référence. */
export async function onQbittorrentConnected(ctx: AppContext, log: FastifyBaseLogger): Promise<void> {
  for (const user of ctx.users.list()) {
    await ctx.qbt.ensureCategory(categoryFor(user.username), ctx.files.toQbtPath(ctx.files.userDir(user.username)));
  }
  // Réglages imposés : pas d'UPnP (inutile et risqué dans Docker), port d'écoute aligné
  // sur la publication Docker, protection SSRF et protections de la WebUI interne.
  await ctx.qbt.setPreferences({
    upnp: false,
    web_ui_upnp: false,
    random_port: false,
    ssrf_mitigation: true,
    web_ui_csrf_protection_enabled: true,
    web_ui_clickjacking_protection_enabled: true,
    save_path: ctx.files.qbtRoot,
    ...(ctx.config.torrentPort ? { listen_port: ctx.config.torrentPort } : {}),
  });
  // Flux RSS et téléchargement automatique (désactivés par défaut dans qBittorrent).
  await ctx.rss.enable();
  log.info({ users: ctx.users.count() }, 'qBittorrent configuré');
}

/** Une vidéo laissée de côté depuis un an ne sera pas reprise. */
const PLAYBACK_RETENTION_DAYS = 365;

/** Tâches périodiques de nettoyage. */
export function runMaintenance(ctx: AppContext, log: FastifyBaseLogger): void {
  try {
    const sessions = ctx.sessions.purgeExpired();
    const tokens = ctx.tokens.purgeExpired();
    const shares = ctx.shares.purgeExpired();
    const audit = ctx.audit.purgeOlderThan(ctx.config.auditRetentionDays);
    const invitations = ctx.invitations.purge();
    const playback = ctx.playback.purgeOlderThan(PLAYBACK_RETENTION_DAYS);
    const extractions = ctx.extractor.purge();
    const removed = { sessions, tokens, shares, audit, invitations, playback, extractions };
    if (Object.values(removed).some(Boolean)) log.info(removed, 'Nettoyage effectué');
  } catch (error) {
    log.error({ err: error }, 'Échec du nettoyage périodique');
  }
}
