import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppContext } from '../context.ts';
import { HttpError, badRequest, conflict, forbidden, notFound } from '../errors.ts';
import { randomToken } from '../lib/crypto.ts';
import { translate } from '../lib/i18n.ts';
import { currentUser, toAuthUser, type AuthUser } from '../plugins/auth.ts';
import { APP_CATEGORY_RE, appCategoryFor, appCategoryOf, categoryFor, ownsCategory } from '../services/ownership.ts';
import { QbtError, type QbtTorrent } from '../services/qbittorrent.ts';
import {
  addTorrentFromUrl,
  addTorrentsForUser,
  assertMagnet,
  torrentUpload,
  userTarget,
  type AddOptions,
} from '../services/torrent-add.ts';
import { isStopped, statusOf } from '../services/torrent-view.ts';
import { authLimit } from './auth.ts';

/**
 * API compatible qBittorrent (WebUI API v2), pour Sonarr, Radarr, Prowlarr et les autres
 * programmes qui savent piloter qBittorrent. Montée sous /qbittorrent : dans l'application,
 * choisir « qBittorrent », l'adresse du panneau et la base d'URL « /qbittorrent ».
 *
 * - Identifiant : le nom d'utilisateur Nimbus ; mot de passe : un jeton d'accès de portée
 *   « torrents » (jamais le mot de passe du compte, protégé par la double authentification).
 * - Chaque programme ne voit et ne modifie que les torrents de ce compte. Ses catégories
 *   (`tv`, `movies`…) deviennent des sous-catégories de l'utilisateur, avec leur sous-dossier.
 * - Ajouts soumis aux mêmes règles que l'interface : quota, liens vérifiés, journal d'audit.
 */

export const COMPAT_PREFIX = '/qbittorrent';

const SESSION_IDLE_MS = 60 * 60_000;
const MAX_SESSIONS = 1000;
const MAX_APP_CATEGORIES = 50;
const TEXT = 'text/plain; charset=UTF-8';

/** Sessions des applications (cookie SID), en mémoire : un redémarrage impose une reconnexion. */
class AppSessions {
  readonly #sessions = new Map<string, { tokenId: string; lastSeen: number }>();

  open(tokenId: string): string {
    if (this.#sessions.size >= MAX_SESSIONS) this.#prune();
    const sid = randomToken(32);
    this.#sessions.set(sid, { tokenId, lastSeen: Date.now() });
    return sid;
  }

  tokenOf(sid: string): string | null {
    const session = this.#sessions.get(sid);
    if (!session) return null;
    if (Date.now() - session.lastSeen > SESSION_IDLE_MS) {
      this.#sessions.delete(sid);
      return null;
    }
    session.lastSeen = Date.now();
    return session.tokenId;
  }

  close(sid: string): void {
    this.#sessions.delete(sid);
  }

  #prune(): void {
    const sorted = [...this.#sessions].sort((a, b) => a[1].lastSeen - b[1].lastSeen);
    for (const [sid] of sorted.slice(0, Math.ceil(MAX_SESSIONS / 10))) this.#sessions.delete(sid);
  }
}

type Params = Record<string, string | undefined>;

/** Paramètres d'une requête : requête GET ou formulaire (comme qBittorrent). */
function paramsOf(request: FastifyRequest): Params {
  const body = request.body && typeof request.body === 'object' ? (request.body as Params) : {};
  return { ...(request.query as Params), ...body };
}

const parseBool = (value: string | undefined) => value === 'true' || value === '1';

const compare = (a: unknown, b: unknown) => {
  const [x, y] = [a ?? 0, b ?? 0] as [number | string, number | string];
  return x < y ? -1 : x > y ? 1 : 0;
};

/** Filtres de `torrents/info` (états de qBittorrent v4 et v5). */
const FILTERS: Record<string, (t: QbtTorrent) => boolean> = {
  all: () => true,
  downloading: (t) => t.progress < 1 && !isStopped(t.state),
  seeding: (t) => statusOf(t.state) === 'seeding',
  uploading: (t) => statusOf(t.state) === 'seeding',
  completed: (t) => t.progress >= 1,
  stopped: (t) => isStopped(t.state),
  paused: (t) => isStopped(t.state),
  running: (t) => !isStopped(t.state),
  resumed: (t) => !isStopped(t.state),
  active: (t) => t.dlspeed > 0 || t.upspeed > 0,
  inactive: (t) => t.dlspeed === 0 && t.upspeed === 0,
  stalled: (t) => t.state === 'stalledUP' || t.state === 'stalledDL',
  stalled_uploading: (t) => t.state === 'stalledUP',
  stalled_downloading: (t) => t.state === 'stalledDL',
  checking: (t) => statusOf(t.state) === 'checking',
  moving: (t) => t.state === 'moving',
  errored: (t) => statusOf(t.state) === 'error',
};

/** Préférences de qBittorrent utiles aux applications (pas de chemin ni de secret du serveur). */
const SHARED_PREFERENCES = [
  'max_ratio_enabled',
  'max_ratio',
  'max_seeding_time_enabled',
  'max_seeding_time',
  'max_inactive_seeding_time_enabled',
  'max_inactive_seeding_time',
  'max_ratio_act',
  'queueing_enabled',
  'max_active_downloads',
  'max_active_uploads',
  'max_active_torrents',
  'dht',
  'pex',
  'lsd',
  'encryption',
  'torrent_content_layout',
  'add_stopped_enabled',
  'start_paused_enabled',
];

export async function qbittorrentCompatRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { qbt, sync, tokens, audit, limits } = ctx;
  const sessions = new AppSessions();

  // Les applications envoient des formulaires (comme à qBittorrent).
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_request, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(body as string)));
  });

  // Réponses en texte, comme qBittorrent ; messages en anglais, la langue des applications.
  app.setErrorHandler((error, request, reply) => {
    const send = (status: number, message: string) => reply.code(status).type(TEXT).send(message);
    if (error instanceof HttpError) return send(error.statusCode, translate(error.message, 'en'));
    if (error instanceof QbtError) {
      request.log.warn({ reason: error.message, status: error.status }, 'Erreur qBittorrent (API compatible)');
      return error.status && error.status < 500 ? send(error.status, error.message) : send(502, 'Bad Gateway');
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) return send(status, 'Bad Request');
    request.log.error({ err: error }, 'Erreur interne (API compatible qBittorrent)');
    return send(500, 'Internal Server Error');
  });
  app.setNotFoundHandler((_request, reply) => reply.code(404).type(TEXT).send('Not Found'));

  // Protection CSRF (comme qBittorrent) : une page web tierce ne peut pas piloter l'API.
  app.addHook('onRequest', async (request) => {
    const site = request.headers['sec-fetch-site'];
    const origin = request.headers.origin;
    const expected = ctx.config.publicOrigin ?? `${request.protocol}://${request.host}`;
    if ((site && site !== 'same-origin' && site !== 'none') || (origin && origin !== expected)) {
      throw forbidden('Requête inter-sites refusée', 'CSRF_REJECTED');
    }
  });

  const ok = (reply: FastifyReply) => reply.type(TEXT).send('Ok.');

  // --- Authentification -------------------------------------------------------------------

  app.post('/auth/login', { config: authLimit }, async (request, reply) => {
    const { username = '', password = '' } = paramsOf(request);
    const ipKey = `ip:${request.ip}`;
    if (limits.ip.retryAfter(ipKey) > 0) {
      return reply
        .code(403)
        .type(TEXT)
        .send('Your IP address has been banned after too many failed authentication attempts.');
    }
    const result = tokens.authenticate(password, 'torrents', request.ip);
    if (!result || result.user.username !== username.trim().toLowerCase()) {
      if (limits.ip.fail(ipKey)) ctx.notifications.loginBlocked(request.ip, null);
      audit.record({
        action: 'auth.login_failed',
        userId: result?.user.id ?? null,
        username: username.slice(0, 64),
        ip: request.ip,
        details: { reason: 'token' },
      });
      return reply.type(TEXT).send('Fails.');
    }
    reply.setCookie('SID', sessions.open(result.token.id), {
      path: COMPAT_PREFIX,
      httpOnly: true,
      secure: ctx.config.cookieSecure,
      sameSite: 'strict',
    });
    return ok(reply);
  });

  app.post('/auth/logout', async (request, reply) => {
    const sid = request.cookies.SID;
    if (sid) sessions.close(sid);
    return ok(reply);
  });

  // --- Routes protégées -------------------------------------------------------------------

  await app.register(async (api) => {
    // Le jeton est revérifié à chaque requête : une révocation coupe l'accès aussitôt.
    api.addHook('preHandler', async (request) => {
      const sid = request.cookies.SID;
      const tokenId = sid ? sessions.tokenOf(sid) : null;
      const result = tokenId ? tokens.recheck(tokenId, 'torrents') : null;
      if (!result) {
        if (sid) sessions.close(sid);
        throw new HttpError(403, 'Forbidden', 'FORBIDDEN');
      }
      request.user = toAuthUser(result.user);
    });

    const own = (user: AuthUser) => sync.list(categoryFor(user.username));

    /** Torrents désignés par `hashes` (« all » ou liste séparée par « | »), limités au compte. */
    function selected(user: AuthUser, value: string | undefined): string[] {
      if (!value) throw badRequest('Paramètre « hashes » manquant');
      const mine = own(user).map((t) => t.hash);
      if (value === 'all') return mine;
      const wanted = new Set(value.toLowerCase().split('|'));
      return mine.filter((hash) => wanted.has(hash));
    }

    function ownedHash(user: AuthUser, value: string | undefined): string {
      const hash = value?.toLowerCase() ?? '';
      const torrent = sync.torrents.get(hash);
      if (!torrent || !ownsCategory(user.username, torrent.category)) throw notFound('Torrent introuvable');
      return hash;
    }

    /** Catégorie complète (qBittorrent) d'une catégorie d'application existante du compte. */
    function existingCategory(user: AuthUser, name: string): string {
      if (!name) return categoryFor(user.username);
      const full = appCategoryFor(user.username, name);
      if (!APP_CATEGORY_RE.test(name) || !sync.categories.has(full)) throw conflict('Catégorie inconnue');
      return full;
    }

    const appCategories = (user: AuthUser) => {
      const prefix = `${categoryFor(user.username)}/`;
      return [...sync.categories.values()].filter((c) => c.name.startsWith(prefix));
    };

    /** Vue d'un torrent pour l'application : sa catégorie sans le préfixe du compte. */
    const view = (user: AuthUser, t: QbtTorrent) => ({ ...t, category: appCategoryOf(user.username, t.category) });

    // Application
    api.get('/app/version', async (_request, reply) => reply.type(TEXT).send(sync.appVersion ?? 'v5.0.0'));
    api.get('/app/webapiVersion', async (_request, reply) => reply.type(TEXT).send(sync.apiVersion ?? '2.11.0'));
    api.get('/app/preferences', async (request) => {
      const user = currentUser(request);
      const prefs = await qbt.preferences();
      const savePath = ctx.files.toQbtPath(ctx.files.userDir(user.username));
      return {
        ...Object.fromEntries(SHARED_PREFERENCES.filter((key) => key in prefs).map((key) => [key, prefs[key]])),
        save_path: savePath,
        temp_path_enabled: false,
        auto_tmm_enabled: false,
      };
    });

    api.get('/transfer/info', async (request) => {
      const mine = own(currentUser(request));
      const sum = (pick: (t: QbtTorrent) => number) => mine.reduce((total, t) => total + (pick(t) ?? 0), 0);
      return {
        dl_info_speed: sum((t) => t.dlspeed),
        up_info_speed: sum((t) => t.upspeed),
        dl_info_data: sum((t) => t.downloaded),
        up_info_data: sum((t) => t.uploaded),
        dl_rate_limit: 0,
        up_rate_limit: 0,
        dht_nodes: sync.server.dht_nodes ?? 0,
        connection_status: sync.server.connection_status ?? 'disconnected',
      };
    });

    // Catégories
    api.get('/torrents/categories', async (request) => {
      const user = currentUser(request);
      return Object.fromEntries(
        appCategories(user).map((c) => {
          const name = appCategoryOf(user.username, c.name);
          return [name, { name, savePath: c.savePath }];
        }),
      );
    });

    // Le dossier est imposé (sous-dossier de l'utilisateur) : `savePath` est ignoré.
    api.post('/torrents/createCategory', async (request, reply) => {
      const user = currentUser(request);
      const name = (paramsOf(request).category ?? '').trim();
      if (!APP_CATEGORY_RE.test(name)) throw badRequest('Nom de catégorie invalide');
      if (!sync.categories.has(appCategoryFor(user.username, name))) {
        if (appCategories(user).length >= MAX_APP_CATEGORIES) throw conflict('Trop de catégories');
        await userTarget(ctx, user.username, name);
        await sync.refresh();
      }
      return ok(reply);
    });

    api.post('/torrents/editCategory', async (request, reply) => {
      existingCategory(currentUser(request), (paramsOf(request).category ?? '').trim());
      return ok(reply);
    });

    // qBittorrent retire la catégorie des torrents concernés : ils reviennent d'abord dans
    // la catégorie de l'utilisateur, sinon ils n'appartiendraient plus à personne.
    api.post('/torrents/removeCategories', async (request, reply) => {
      const user = currentUser(request);
      const names = (paramsOf(request).categories ?? '').split('\n').map((name) => name.trim());
      const full = names
        .filter((name) => APP_CATEGORY_RE.test(name))
        .map((name) => appCategoryFor(user.username, name))
        .filter((name) => sync.categories.has(name));
      if (full.length) {
        const moved = own(user).filter((t) => full.includes(t.category));
        if (moved.length)
          await qbt.setCategory(
            moved.map((t) => t.hash),
            categoryFor(user.username),
          );
        await qbt.removeCategories(full);
        await sync.refresh();
      }
      return ok(reply);
    });

    api.post('/torrents/setCategory', async (request, reply) => {
      const user = currentUser(request);
      const params = paramsOf(request);
      const category = existingCategory(user, (params.category ?? '').trim());
      const hashes = selected(user, params.hashes);
      if (hashes.length) await qbt.setCategory(hashes, category);
      return ok(reply);
    });

    // Torrents
    api.get('/torrents/info', async (request) => {
      const user = currentUser(request);
      const params = paramsOf(request);
      let list = own(user).filter(FILTERS[params.filter ?? 'all'] ?? FILTERS.all!);
      if (params.category !== undefined) {
        list = list.filter((t) => appCategoryOf(user.username, t.category) === params.category);
      }
      if (params.hashes) {
        const wanted = new Set(params.hashes.toLowerCase().split('|'));
        list = list.filter((t) => wanted.has(t.hash));
      }
      const key = params.sort as keyof QbtTorrent | undefined;
      if (key) list.sort((a, b) => compare(a[key], b[key]));
      if (parseBool(params.reverse)) list.reverse();
      const offset = Math.max(0, Number(params.offset) || 0);
      const limit = Number(params.limit) > 0 ? Number(params.limit) : undefined;
      return list.slice(offset, limit === undefined ? undefined : offset + limit).map((t) => view(user, t));
    });

    api.get('/torrents/properties', async (request) =>
      qbt.properties(ownedHash(currentUser(request), paramsOf(request).hash)),
    );
    api.get('/torrents/files', async (request) => qbt.files(ownedHash(currentUser(request), paramsOf(request).hash)));
    api.get('/torrents/trackers', async (request) =>
      qbt.trackers(ownedHash(currentUser(request), paramsOf(request).hash)),
    );

    api.post('/torrents/add', async (request, reply) => {
      const user = currentUser(request);
      const { fields, uploads } = await readAddRequest(request);
      // Un fichier invalide est écarté sans empêcher l'ajout des autres.
      const files = uploads.flatMap((upload) => {
        try {
          return [torrentUpload(upload.name, upload.data)];
        } catch {
          return [];
        }
      });
      let invalidTorrent = files.length < uploads.length;
      const appCategory = (fields.category ?? '').trim();
      if (appCategory && !APP_CATEGORY_RE.test(appCategory)) throw badRequest('Nom de catégorie invalide');
      const options: AddOptions = {
        stopped: parseBool(fields.stopped ?? fields.paused),
        sequential: parseBool(fields.sequentialDownload),
        appCategory,
      };
      const meta = { ip: request.ip, source: 'api' as const };
      const urls = (fields.urls ?? '')
        .split('\n')
        .map((url) => url.trim())
        .filter(Boolean);
      const magnets = urls.filter((url) => url.toLowerCase().startsWith('magnet:'));
      magnets.forEach(assertMagnet);

      // Chaque groupe est tenté : un ajout refusé n'empêche pas les autres.
      const attempts: (() => Promise<{ added: number }>)[] = [];
      if (magnets.length || files.length) {
        attempts.push(() => addTorrentsForUser(ctx, user, { ...options, urls: magnets, files }, meta));
      }
      for (const url of urls.filter((u) => !magnets.includes(u))) {
        attempts.push(() => addTorrentFromUrl(ctx, user, url, options, meta));
      }
      let added = 0;
      for (const attempt of attempts) {
        try {
          added += (await attempt()).added;
        } catch (error) {
          if (!(error instanceof HttpError)) throw error;
          invalidTorrent ||= error.code === 'INVALID_TORRENT';
          request.log.info({ reason: error.message, user: user.username }, 'Ajout refusé (API compatible)');
        }
      }
      if (added > 0) return ok(reply);
      if (invalidTorrent) return reply.code(415).type(TEXT).send('Torrent file is not valid.');
      return reply.type(TEXT).send('Fails.');
    });

    api.post('/torrents/delete', async (request, reply) => {
      const user = currentUser(request);
      const params = paramsOf(request);
      const hashes = selected(user, params.hashes);
      if (hashes.length) {
        const deleteFiles = parseBool(params.deleteFiles);
        const names = hashes.slice(0, 5).map((hash) => sync.torrents.get(hash)?.name ?? hash);
        await qbt.deleteTorrents(hashes, deleteFiles);
        audit.record({
          action: 'torrent.deleted',
          userId: user.id,
          username: user.username,
          ip: request.ip,
          target: names.join(', '),
          details: { count: hashes.length, deleteFiles, source: 'api' },
        });
        await sync.refresh();
      }
      return ok(reply);
    });

    for (const [paths, action] of [
      [['/torrents/start', '/torrents/resume'], 'start'],
      [['/torrents/stop', '/torrents/pause'], 'stop'],
      [['/torrents/recheck'], 'recheck'],
      [['/torrents/reannounce'], 'reannounce'],
    ] as const) {
      for (const path of paths) {
        api.post(path, async (request, reply) => {
          const hashes = selected(currentUser(request), paramsOf(request).hashes);
          if (hashes.length) await qbt.control(action, hashes);
          return ok(reply);
        });
      }
    }

    for (const action of ['topPrio', 'bottomPrio', 'increasePrio', 'decreasePrio'] as const) {
      api.post(`/torrents/${action}`, async (request, reply) => {
        const hashes = selected(currentUser(request), paramsOf(request).hashes);
        if (hashes.length) await qbt.queue(action, hashes);
        return ok(reply);
      });
    }

    api.post('/torrents/setForceStart', async (request, reply) => {
      const params = paramsOf(request);
      const hashes = selected(currentUser(request), params.hashes);
      if (hashes.length) await qbt.setForceStart(hashes, parseBool(params.value));
      return ok(reply);
    });

    api.post('/torrents/setShareLimits', async (request, reply) => {
      const params = paramsOf(request);
      const hashes = selected(currentUser(request), params.hashes);
      const limit = (value: string | undefined) =>
        Number.isFinite(Number(value)) && value !== '' ? Number(value) : -2;
      if (hashes.length) {
        await qbt.setShareLimits(hashes, {
          ratioLimit: limit(params.ratioLimit),
          seedingTimeLimit: limit(params.seedingTimeLimit),
          inactiveSeedingTimeLimit: limit(params.inactiveSeedingTimeLimit),
        });
      }
      return ok(reply);
    });
  });
}

/** Formulaire d'ajout : champs et fichiers .torrent (multipart), ou simple formulaire. */
async function readAddRequest(
  request: FastifyRequest,
): Promise<{ fields: Params; uploads: { name: string; data: Buffer }[] }> {
  if (!request.isMultipart()) return { fields: paramsOf(request), uploads: [] };
  const fields: Params = {};
  const uploads: { name: string; data: Buffer }[] = [];
  // Les applications envoient de nombreux champs facultatifs (limites, étiquettes…).
  for await (const part of request.parts({ limits: { fields: 40 } })) {
    if (part.type === 'file') {
      const data = await part.toBuffer();
      if (part.fieldname === 'torrents') uploads.push({ name: part.filename, data });
    } else if (typeof part.value === 'string') {
      fields[part.fieldname] = part.value;
    }
  }
  return { fields, uploads };
}
