import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { HttpError, badRequest, conflict, notFound, parse } from '../errors.ts';
import { requestLang, translate } from '../lib/i18n.ts';
import { magnetSourcesError, trackerUrlError } from '../lib/trackers.ts';
import { currentUser, requireUser, type AuthUser } from '../plugins/auth.ts';
import { QbtError, type QbtTorrent } from '../services/qbittorrent.ts';
import { toTorrentDto } from '../services/torrent-view.ts';
import { categoryFor } from '../services/users.ts';

const HASH_RE = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const MAGNET_RE = /^magnet:\?(?:.*&)?xt=urn:bt(?:ih|mh):[a-z0-9]+/i;

const HashParams = z.object({ hash: z.string().toLowerCase().regex(HASH_RE, 'Identifiant de torrent invalide') });

const ActionBody = z.object({
  hashes: z.array(z.string().toLowerCase().regex(HASH_RE, 'Identifiant de torrent invalide')).min(1).max(500),
  action: z.enum(['start', 'stop', 'recheck', 'reannounce', 'delete']),
  deleteFiles: z.boolean().default(false),
});

const PriorityBody = z.object({
  indexes: z.array(z.number().int().min(0)).min(1).max(10_000),
  priority: z.union([z.literal(0), z.literal(1), z.literal(6), z.literal(7)]),
});

const TrackerUrls = z.array(z.string().trim().min(1, 'URL vide').max(2048)).min(1).max(50);
const AddTrackersBody = z.object({ urls: TrackerUrls });
const RemoveTrackersBody = z.object({ urls: TrackerUrls });
const EditTrackerBody = z.object({
  url: z.string().min(1).max(2048),
  newUrl: z.string().trim().min(1, 'Nouvelle URL requise').max(2048),
});
const ReplaceTrackersBody = z.object({
  hashes: z
    .array(z.string().toLowerCase().regex(HASH_RE, 'Identifiant de torrent invalide'))
    .min(1)
    .max(5000)
    .nullable()
    .default(null),
  find: z.string().min(3, 'Saisissez au moins 3 caractères à rechercher').max(2048),
  replace: z.string().max(2048),
  apply: z.boolean().default(false),
});

const isPseudoTracker = (url: string) => url.startsWith('** [');

function assertTrackerUrls(urls: string[]): void {
  for (const url of urls) {
    const error = trackerUrlError(url);
    if (error) throw badRequest(`Tracker refusé (${url.slice(0, 120)}) : ${error}`, 'INVALID_TRACKER');
  }
}

/** Exécute `fn` sur chaque élément avec au plus `limit` appels simultanés. */
async function eachLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]!);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

export async function torrentRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { qbt, sync, users, files, audit } = ctx;
  app.addHook('preHandler', requireUser());

  const isAdmin = (user: AuthUser) => user.role === 'admin';

  function owners(): Map<string, string> {
    return new Map(users.list().map((u) => [categoryFor(u.username), u.username]));
  }

  function dtoMapper(user: AuthUser) {
    const base = files.baseFor(user);
    const ownerMap = owners();
    return (t: QbtTorrent) =>
      toTorrentDto(t, {
        owners: ownerMap,
        relativePath: (remote) => {
          const local = files.fromQbtPath(remote);
          return local === null ? null : files.relative(base, local);
        },
      });
  }

  /** Vérifie (auprès de qBittorrent, source de vérité) que les torrents appartiennent à l'utilisateur. */
  async function owned(user: AuthUser, hashes: string[]): Promise<QbtTorrent[]> {
    const torrents = await qbt.torrentsInfo(hashes);
    const found = new Map(torrents.map((t) => [t.hash, t]));
    const category = categoryFor(user.username);
    for (const hash of hashes) {
      const torrent = found.get(hash);
      if (!torrent || (!isAdmin(user) && torrent.category !== category)) throw notFound('Torrent introuvable');
    }
    return torrents;
  }

  function ensureConnected(): void {
    if (!sync.connected) throw new HttpError(503, 'qBittorrent est momentanément indisponible', 'QBITTORRENT_DOWN');
  }

  app.get('/', async (request) => {
    const user = currentUser(request);
    const list = sync.list(isAdmin(user) ? null : categoryFor(user.username));
    const map = dtoMapper(user);
    return {
      connected: sync.connected,
      torrents: list.map(map).sort((a, b) => b.addedOn - a.addedOn),
    };
  });

  app.post('/', async (request) => {
    const user = currentUser(request);
    ensureConnected();
    if (!request.isMultipart()) throw badRequest('Requête multipart attendue');

    const fields: Record<string, string> = {};
    const torrentFiles: { name: string; data: Buffer }[] = [];
    for await (const part of request.parts()) {
      if (part.type === 'file') {
        const data = await part.toBuffer();
        if (part.fieldname !== 'torrents') continue;
        if (data.length === 0 || data[0] !== 0x64 /* « d » : dictionnaire bencode */) {
          throw badRequest(`« ${part.filename} » n’est pas un fichier .torrent valide`, 'INVALID_TORRENT');
        }
        torrentFiles.push({ name: part.filename.replace(/[^\w.\- ]+/g, '_').slice(0, 200) || 'fichier.torrent', data });
      } else if (typeof part.value === 'string') {
        fields[part.fieldname] = part.value;
      }
    }

    const magnets: string[] = [];
    for (const line of (fields.magnets ?? '').split(/\r?\n/)) {
      const value = line.trim();
      if (!value) continue;
      // Seuls les liens magnet sont acceptés : une URL http(s) ferait télécharger à
      // qBittorrent une ressource arbitraire depuis le réseau interne (SSRF).
      if (value.length > 8192 || !MAGNET_RE.test(value)) {
        throw badRequest(
          'Lien invalide : seuls les liens magnet (magnet:?xt=urn:btih:…) sont acceptés',
          'INVALID_MAGNET',
        );
      }
      // Les trackers et sources contenus dans le lien ne doivent pas viser le réseau interne.
      const sourceError = magnetSourcesError(value);
      if (sourceError) throw badRequest(`Lien magnet refusé, ${sourceError}`, 'INVALID_MAGNET');
      magnets.push(value);
    }
    const count = magnets.length + torrentFiles.length;
    if (count === 0) throw badRequest('Ajoutez au moins un lien magnet ou un fichier .torrent');
    if (count > 50) throw badRequest('50 torrents maximum par ajout');

    if (user.quotaBytes !== null) {
      const used = sync.list(categoryFor(user.username)).reduce((sum, t) => sum + (t.size ?? 0), 0);
      if (used >= user.quotaBytes) {
        throw new HttpError(
          403,
          'Quota de stockage atteint : supprimez des torrents pour en ajouter de nouveaux',
          'QUOTA_EXCEEDED',
        );
      }
    }

    const category = categoryFor(user.username);
    const savePath = files.toQbtPath(await files.ensureUserDir(user.username));
    await qbt.ensureCategory(category, savePath);
    const sequential = fields.sequential === 'true';
    let result: { added: number; failed: number };
    try {
      result = await qbt.addTorrents({
        urls: magnets,
        files: torrentFiles,
        savePath,
        category,
        stopped: fields.paused === 'true',
        sequential,
        firstLastPiecePrio: sequential,
      });
    } catch (error) {
      if (error instanceof QbtError && error.status === 415) {
        throw badRequest('Ce fichier .torrent est invalide ou corrompu', 'INVALID_TORRENT');
      }
      throw error;
    }
    if (result.added === 0)
      throw badRequest('qBittorrent a refusé ces torrents (déjà présents ou invalides)', 'ADD_FAILED');
    audit.record({
      action: 'torrent.added',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      details: { count: result.added, failed: result.failed },
    });
    await sync.refresh();
    return result;
  });

  app.post('/action', async (request) => {
    const user = currentUser(request);
    ensureConnected();
    const body = parse(ActionBody, request.body);
    const hashes = [...new Set(body.hashes)];
    const torrents = await owned(user, hashes);
    if (body.action === 'delete') {
      await qbt.deleteTorrents(hashes, body.deleteFiles);
      audit.record({
        action: 'torrent.deleted',
        userId: user.id,
        username: user.username,
        ip: request.ip,
        target: torrents
          .slice(0, 5)
          .map((t) => t.name)
          .join(', '),
        details: { count: hashes.length, deleteFiles: body.deleteFiles },
      });
    } else {
      await qbt.control(body.action, hashes);
    }
    await sync.refresh();
    return { ok: true };
  });

  app.get('/:hash', async (request) => {
    const user = currentUser(request);
    const { hash } = parse(HashParams, request.params);
    const [torrent] = await owned(user, [hash]);
    const p = await qbt.properties(hash);
    const num = (key: string) => (typeof p[key] === 'number' ? (p[key] as number) : null);
    return {
      torrent: dtoMapper(user)(torrent!),
      details: {
        magnet: torrent!.magnet_uri ?? null,
        comment: (p.comment as string) || null,
        createdBy: (p.created_by as string) || null,
        creationDate: (num('creation_date') ?? -1) > 0 ? num('creation_date')! * 1000 : null,
        pieceSize: num('piece_size'),
        piecesNum: num('pieces_num'),
        piecesHave: num('pieces_have'),
        timeElapsed: num('time_elapsed'),
        seedingTime: num('seeding_time'),
        connections: num('nb_connections'),
        wasted: num('total_wasted'),
        dlSpeedAvg: num('dl_speed_avg'),
        upSpeedAvg: num('up_speed_avg'),
        lastSeen: (num('last_seen') ?? -1) > 0 ? num('last_seen')! * 1000 : null,
        infohashV1: (p.infohash_v1 as string) || null,
        infohashV2: (p.infohash_v2 as string) || null,
      },
    };
  });

  app.get('/:hash/files', async (request) => {
    const user = currentUser(request);
    const { hash } = parse(HashParams, request.params);
    await owned(user, [hash]);
    const list = await qbt.files(hash);
    return {
      files: list.map((f) => ({
        index: f.index,
        name: f.name,
        size: f.size,
        progress: f.progress,
        priority: f.priority,
        availability: f.availability,
      })),
    };
  });

  app.post('/:hash/files/priority', async (request) => {
    const user = currentUser(request);
    const { hash } = parse(HashParams, request.params);
    const body = parse(PriorityBody, request.body);
    await owned(user, [hash]);
    await qbt.setFilePriority(hash, body.indexes, body.priority);
    return { ok: true };
  });

  app.get('/:hash/trackers', async (request) => {
    const user = currentUser(request);
    const { hash } = parse(HashParams, request.params);
    await owned(user, [hash]);
    const list = await qbt.trackers(hash);
    return {
      trackers: list.map((t) => ({
        url: t.url,
        status: t.status,
        tier: t.tier,
        peers: t.num_peers,
        seeds: t.num_seeds,
        leeches: t.num_leeches,
        downloaded: t.num_downloaded,
        message: t.msg || null,
      })),
    };
  });

  // --- Modification des trackers (URL d'annonce) --------------------------------------

  app.post('/:hash/trackers', async (request) => {
    const user = currentUser(request);
    const { hash } = parse(HashParams, request.params);
    const urls = [...new Set(parse(AddTrackersBody, request.body).urls)];
    assertTrackerUrls(urls);
    ensureConnected();
    const [torrent] = await owned(user, [hash]);
    await qbt.addTrackers(hash, urls);
    audit.record({
      action: 'torrent.trackers_updated',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      target: torrent!.name,
      details: { added: urls.length },
    });
    return { ok: true };
  });

  app.patch('/:hash/trackers', async (request) => {
    const user = currentUser(request);
    const { hash } = parse(HashParams, request.params);
    const body = parse(EditTrackerBody, request.body);
    if (isPseudoTracker(body.url)) throw badRequest('Les sources DHT, PeX et LSD ne sont pas modifiables');
    assertTrackerUrls([body.newUrl]);
    ensureConnected();
    const [torrent] = await owned(user, [hash]);
    if (body.newUrl !== body.url) {
      try {
        await qbt.editTracker(hash, body.url, body.newUrl);
      } catch (error) {
        if (error instanceof QbtError && error.status === 409) {
          throw conflict(
            /exists/i.test(error.message)
              ? 'Ce tracker est déjà présent sur ce torrent'
              : 'Tracker introuvable : la liste a changé entre-temps, rechargez-la',
            'TRACKER_CONFLICT',
          );
        }
        throw error;
      }
    }
    audit.record({
      action: 'torrent.trackers_updated',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      target: torrent!.name,
      details: { edited: 1 },
    });
    return { ok: true };
  });

  app.post('/:hash/trackers/remove', async (request) => {
    const user = currentUser(request);
    const { hash } = parse(HashParams, request.params);
    const { urls } = parse(RemoveTrackersBody, request.body);
    if (urls.some((url) => url.includes('|') || isPseudoTracker(url))) throw badRequest('URL de tracker invalide');
    ensureConnected();
    const [torrent] = await owned(user, [hash]);
    await qbt.removeTrackers(hash, urls);
    audit.record({
      action: 'torrent.trackers_updated',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      target: torrent!.name,
      details: { removed: urls.length },
    });
    return { ok: true };
  });

  /**
   * Remplacement en lot dans les URL d'annonce (changement de domaine ou de passkey d'un
   * tracker privé). Sans `apply`, renvoie seulement un aperçu des modifications.
   */
  app.post('/trackers/replace', async (request) => {
    const user = currentUser(request);
    const body = parse(ReplaceTrackersBody, request.body);
    ensureConnected();
    const targets = body.hashes
      ? await owned(user, [...new Set(body.hashes)])
      : sync.list(isAdmin(user) ? null : categoryFor(user.username));

    const changes: { hash: string; name: string; from: string; to: string }[] = [];
    const invalid: { from: string; to: string; reason: string }[] = [];
    let duplicates = 0;
    await eachLimit(targets, 6, async (torrent) => {
      const list = await qbt.trackers(torrent.hash);
      const existing = new Set(list.map((t) => t.url));
      for (const tracker of list) {
        if (isPseudoTracker(tracker.url) || !tracker.url.includes(body.find)) continue;
        const to = tracker.url.split(body.find).join(body.replace);
        if (to === tracker.url) continue;
        if (existing.has(to)) {
          duplicates++;
          continue;
        }
        const reason = trackerUrlError(to);
        if (reason) invalid.push({ from: tracker.url, to, reason });
        else changes.push({ hash: torrent.hash, name: torrent.name, from: tracker.url, to });
      }
    });
    const torrentCount = new Set(changes.map((c) => c.hash)).size;

    if (!body.apply) {
      return {
        torrents: torrentCount,
        trackers: changes.length,
        duplicates,
        invalid: invalid.length,
        examples: changes.slice(0, 6).map(({ name, from, to }) => ({ name, from, to })),
        invalidExamples: invalid
          .slice(0, 3)
          .map((example) => ({ ...example, reason: translate(example.reason, requestLang(request.headers)) })),
      };
    }
    if (invalid.length > 0) {
      throw badRequest(
        `Le remplacement produirait ${invalid.length} URL invalide(s) : ${invalid[0]!.reason}`,
        'INVALID_TRACKER',
      );
    }
    let updated = 0;
    let failed = 0;
    await eachLimit(changes, 4, async (change) => {
      try {
        await qbt.editTracker(change.hash, change.from, change.to);
        updated++;
      } catch {
        failed++;
      }
    });
    // Seuls des compteurs sont journalisés : les URL peuvent contenir des passkeys.
    audit.record({
      action: 'torrent.trackers_replaced',
      userId: user.id,
      username: user.username,
      ip: request.ip,
      details: { torrents: torrentCount, trackers: updated, failed },
    });
    return { torrents: torrentCount, trackers: updated, failed };
  });

  app.get('/:hash/peers', async (request) => {
    const user = currentUser(request);
    const { hash } = parse(HashParams, request.params);
    await owned(user, [hash]);
    const list = await qbt.peers(hash);
    return {
      peers: list
        .map((p) => ({
          ip: p.ip,
          port: p.port,
          client: p.client,
          country: p.country,
          countryCode: p.country_code,
          connection: p.connection,
          flags: p.flags,
          progress: p.progress,
          dlSpeed: p.dl_speed,
          upSpeed: p.up_speed,
        }))
        .sort((a, b) => b.dlSpeed + b.upSpeed - (a.dlSpeed + a.upSpeed)),
    };
  });
}
