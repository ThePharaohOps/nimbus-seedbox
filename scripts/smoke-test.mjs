#!/usr/bin/env node
/**
 * Test de bout en bout d'une installation Nimbus en fonctionnement.
 *
 *   node scripts/smoke-test.mjs --url http://localhost:8080 --admin admin --password '…' \
 *        --downloads ./data/downloads [--new-password '…'] [--keep]
 *
 * Crée deux utilisateurs de test, fabrique localement un torrent PRIVÉ sans tracker à partir
 * de fichiers déposés dans l'espace de l'utilisateur (aucun trafic réseau pair à pair), puis
 * vérifie : ajout, synchronisation, cloisonnement, fichiers, ZIP, lecture par plages,
 * partages publics, actions, protections CSRF et traversée de chemins, journal d'audit.
 */
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values: opts } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:8080' },
    admin: { type: 'string', default: 'admin' },
    password: { type: 'string' },
    'new-password': { type: 'string' },
    downloads: { type: 'string', default: './data/downloads' },
    keep: { type: 'boolean', default: false },
  },
});

const BASE = opts.url.replace(/\/$/, '');
let failures = 0;
const ok = (msg) => console.log(`  \x1b[32m✔\x1b[0m ${msg}`);
const ko = (msg, extra) => {
  failures++;
  console.log(`  \x1b[31m✖ ${msg}\x1b[0m${extra ? `\n      ${extra}` : ''}`);
};
const check = (cond, msg, extra) => (cond ? ok(msg) : ko(msg, extra));
const section = (title) => console.log(`\n\x1b[1m${title}\x1b[0m`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- Mini-client HTTP avec cookie de session ---------------------------------------
function client() {
  let cookie = '';
  return async function call(method, url, body, headers = {}) {
    const h = { ...headers };
    if (cookie) h.cookie = cookie;
    if (method !== 'GET' && method !== 'HEAD' && !('x-nimbus-request' in h)) h['x-nimbus-request'] = '1';
    let payload;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) {
      h['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(BASE + url, { method, headers: h, body: payload, redirect: 'manual' });
    const set = res.headers.getSetCookie().find((c) => c.includes('nimbus_session='));
    if (set) {
      const value = set.split(';')[0];
      cookie = value.endsWith('=') ? '' : value;
    }
    const type = res.headers.get('content-type') ?? '';
    const data = type.includes('application/json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, headers: res.headers, data };
  };
}

// --- Bencode + création d'un .torrent ------------------------------------------------
function bencode(value) {
  if (Buffer.isBuffer(value)) return Buffer.concat([Buffer.from(`${value.length}:`), value]);
  if (typeof value === 'string') return bencode(Buffer.from(value));
  if (typeof value === 'number') return Buffer.from(`i${Math.trunc(value)}e`);
  if (Array.isArray(value)) return Buffer.concat([Buffer.from('l'), ...value.map(bencode), Buffer.from('e')]);
  const keys = Object.keys(value).sort();
  return Buffer.concat([Buffer.from('d'), ...keys.flatMap((k) => [bencode(k), bencode(value[k])]), Buffer.from('e')]);
}

function makeTorrent(rootDir, name, files) {
  const pieceLength = 256 * 1024;
  const data = Buffer.concat(files.map((f) => fs.readFileSync(path.join(rootDir, name, ...f.split('/')))));
  const pieces = [];
  for (let i = 0; i < data.length; i += pieceLength)
    pieces.push(
      createHash('sha1')
        .update(data.subarray(i, i + pieceLength))
        .digest(),
    );
  const info = {
    name,
    'piece length': pieceLength,
    pieces: Buffer.concat(pieces),
    private: 1,
    files: files.map((f) => ({
      length: fs.statSync(path.join(rootDir, name, ...f.split('/'))).size,
      path: f.split('/'),
    })),
  };
  const hash = createHash('sha1').update(bencode(info)).digest('hex');
  return {
    torrent: bencode({ info, 'created by': 'Nimbus smoke test', 'creation date': Math.floor(Date.now() / 1000) }),
    hash,
  };
}

async function login(call, username, password) {
  const res = await call('POST', '/api/auth/login', { username, password });
  if (res.status !== 200)
    throw new Error(`Connexion de ${username} impossible : ${res.status} ${JSON.stringify(res.data)}`);
  return res.data;
}

async function main() {
  console.log(`\nNimbus — test de bout en bout sur ${BASE}`);
  if (!opts.password) throw new Error('--password est obligatoire');

  section('1. Santé et en-têtes de sécurité');
  const health = await fetch(`${BASE}/api/health`).then((r) => r.json());
  check(
    health.status === 'ok' && health.qbittorrent === 'up',
    'API en ligne et qBittorrent connecté',
    JSON.stringify(health),
  );
  const home = await fetch(`${BASE}/`);
  const csp = home.headers.get('content-security-policy') ?? '';
  check(home.status === 200 && (await home.text()).includes('<div id="root">'), 'Interface web servie');
  check(csp.includes("script-src 'self'") && !csp.includes('unsafe-inline'), 'CSP stricte sans unsafe-inline', csp);
  check(
    home.headers.get('x-frame-options') === 'DENY' && home.headers.get('x-content-type-options') === 'nosniff',
    'Anti-clickjacking et nosniff',
  );
  const spa = await fetch(`${BASE}/torrents?filter=error`);
  check(
    spa.status === 200 && spa.headers.get('content-type')?.includes('text/html'),
    'Repli SPA sur les routes du client',
  );

  section('2. Compte administrateur');
  const admin = client();
  let me = await login(admin, opts.admin, opts.password);
  let adminPassword = opts.password;
  if (me.user?.mustChangePassword) {
    const blocked = await admin('GET', '/api/torrents');
    check(
      blocked.status === 403 && blocked.data.error === 'PASSWORD_CHANGE_REQUIRED',
      'API bloquée tant que le mot de passe initial n’est pas changé',
    );
    adminPassword = opts['new-password'] ?? `Smoke-${randomBytes(9).toString('base64url')}`;
    const changed = await admin('POST', '/api/auth/password', {
      currentPassword: opts.password,
      newPassword: adminPassword,
    });
    check(changed.status === 200, 'Mot de passe administrateur changé');
    console.log(`      nouveau mot de passe administrateur : ${adminPassword}`);
  } else {
    ok('Mot de passe administrateur déjà personnalisé');
  }

  section('3. Utilisateurs de test');
  const suffix = randomBytes(3).toString('hex');
  const names = { alice: `alice-${suffix}`, bob: `bob-${suffix}` };
  const ids = {};
  const sessions = {};
  for (const [key, username] of Object.entries(names)) {
    const temp = `Temp-${randomBytes(8).toString('base64url')}`;
    const created = await admin('POST', '/api/users', {
      username,
      password: temp,
      role: 'user',
      quotaBytes: key === 'bob' ? 1024 ** 3 : null,
    });
    check(created.status === 200, `Utilisateur ${username} créé`, JSON.stringify(created.data));
    ids[key] = created.data.user?.id;
    const call = client();
    await login(call, username, temp);
    const final = `Final-${randomBytes(9).toString('base64url')}`;
    check(
      (await call('POST', '/api/auth/password', { currentPassword: temp, newPassword: final })).status === 200,
      `${username} a choisi son mot de passe`,
    );
    sessions[key] = call;
  }
  const alice = sessions.alice;
  const bob = sessions.bob;

  section('4. Ajout d’un torrent (privé, sans tracker : aucun trafic réseau)');
  const aliceDir = path.resolve(opts.downloads, 'users', names.alice);
  const torrentName = 'Nimbus Démo (2026)';
  fs.mkdirSync(path.join(aliceDir, torrentName, 'Bonus'), { recursive: true });
  fs.writeFileSync(path.join(aliceDir, torrentName, 'demo.mp4'), randomBytes(3 * 1024 * 1024 + 12345));
  fs.writeFileSync(
    path.join(aliceDir, torrentName, 'Bonus', 'lisez-moi.txt'),
    'Fichier de démonstration généré par le test de bout en bout.\n',
  );
  const { torrent, hash } = makeTorrent(aliceDir, torrentName, ['demo.mp4', 'Bonus/lisez-moi.txt']);
  const form = new FormData();
  form.append('torrents', new Blob([torrent]), 'demo.torrent');
  const added = await alice('POST', '/api/torrents', form);
  check(added.status === 200 && added.data.added === 1, 'Torrent ajouté via le panneau', JSON.stringify(added.data));

  let t;
  for (let i = 0; i < 30; i++) {
    const list = await alice('GET', '/api/torrents');
    t = list.data.torrents?.find((x) => x.hash === hash);
    if (t && t.progress >= 1 && t.status === 'seeding') break;
    await sleep(1000);
  }
  check(t?.progress === 1, 'Données vérifiées à 100 % par qBittorrent', JSON.stringify(t));
  check(t?.status === 'seeding' && t?.isPrivate === true, `Statut « ${t?.status} », torrent privé`);
  check(t?.folder === torrentName, 'Dossier du torrent relatif à l’espace de l’utilisateur', String(t?.folder));

  const magnet = new FormData();
  magnet.append('magnets', 'http://169.254.169.254/latest/meta-data');
  check((await alice('POST', '/api/torrents', magnet)).status === 400, 'URL http(s) refusée (anti-SSRF)');

  section('5. Cloisonnement entre utilisateurs');
  check(((await bob('GET', '/api/torrents')).data.torrents ?? []).length === 0, 'Bob ne voit pas les torrents d’Alice');
  check((await bob('GET', `/api/torrents/${hash}`)).status === 404, 'Bob ne peut pas consulter le torrent d’Alice');
  check(
    (await bob('POST', '/api/torrents/action', { hashes: [hash], action: 'stop' })).status === 404,
    'Bob ne peut pas agir sur le torrent d’Alice',
  );
  check(
    (await bob('GET', `/api/files/download?path=${encodeURIComponent(`../${names.alice}/${torrentName}/demo.mp4`)}`))
      .status === 404,
    'Traversée de répertoire bloquée',
  );
  const adminView = (await admin('GET', '/api/torrents')).data.torrents?.find((x) => x.hash === hash);
  check(adminView?.owner === names.alice, 'L’administrateur voit le torrent avec son propriétaire');

  section('6. Détails du torrent');
  const details = await alice('GET', `/api/torrents/${hash}`);
  const totalBytes = ['demo.mp4', 'Bonus/lisez-moi.txt'].reduce(
    (sum, f) => sum + fs.statSync(path.join(aliceDir, torrentName, ...f.split('/'))).size,
    0,
  );
  check(
    details.status === 200 && details.data.details.piecesNum === Math.ceil(totalBytes / (256 * 1024)),
    'Propriétés (pièces, hash…)',
    JSON.stringify(details.data.details),
  );
  const files = await alice('GET', `/api/torrents/${hash}/files`);
  check(files.data.files?.length === 2, 'Liste des fichiers du torrent');
  check((await alice('GET', `/api/torrents/${hash}/trackers`)).status === 200, 'Trackers');
  check((await alice('GET', `/api/torrents/${hash}/peers`)).status === 200, 'Pairs');
  check(
    (await alice('POST', `/api/torrents/${hash}/files/priority`, { indexes: [1], priority: 6 })).status === 200,
    'Priorité de fichier modifiée',
  );

  section('6 bis. Trackers (URL d’annonce)');
  // Domaines en .invalid (RFC 6761) : ils ne résolvent jamais, aucune requête ne sort réellement.
  const T1 = 'https://old-tracker.invalid/announce/0123456789abcdef0123456789abcdef';
  const T2 = 'udp://backup-tracker.invalid:6969/announce';
  const trackerUrls = async (call = alice) =>
    ((await call('GET', `/api/torrents/${hash}/trackers`)).data.trackers ?? [])
      .map((x) => x.url)
      .filter((u) => !u.startsWith('** ['));
  check((await alice('POST', `/api/torrents/${hash}/trackers`, { urls: [T1, T2] })).status === 200, 'Trackers ajoutés');
  check((await trackerUrls()).sort().join('|') === [T1, T2].sort().join('|'), 'Les deux trackers sont présents');
  const T1b = T1.replace('0123456789abcdef', 'fedcba9876543210');
  check(
    (await alice('PATCH', `/api/torrents/${hash}/trackers`, { url: T1, newUrl: T1b })).status === 200,
    'URL d’annonce modifiée (nouvelle passkey)',
  );
  check(
    (await trackerUrls()).includes(T1b) && !(await trackerUrls()).includes(T1),
    'La nouvelle URL remplace l’ancienne',
  );
  const dup = await alice('PATCH', `/api/torrents/${hash}/trackers`, { url: T1b, newUrl: T2 });
  check(dup.status === 409, 'Doublon refusé (409)');
  const ssrf = await alice('PATCH', `/api/torrents/${hash}/trackers`, {
    url: T1b,
    newUrl: 'http://172.17.0.1:3000/announce',
  });
  check(ssrf.status === 400 && ssrf.data.error === 'INVALID_TRACKER', 'Tracker visant le réseau interne refusé');
  check(
    (await bob('POST', `/api/torrents/${hash}/trackers`, { urls: [T2] })).status === 404,
    'Bob ne peut pas modifier les trackers d’Alice',
  );
  const preview = await alice('POST', '/api/torrents/trackers/replace', {
    hashes: [hash],
    find: 'old-tracker.invalid',
    replace: 'new-tracker.invalid',
  });
  check(
    preview.status === 200 && preview.data.trackers === 1 && preview.data.torrents === 1,
    'Aperçu du remplacement en lot (1 URL, 1 torrent)',
  );
  check((await trackerUrls()).includes(T1b), 'L’aperçu ne modifie rien');
  const bad = await alice('POST', '/api/torrents/trackers/replace', {
    hashes: [hash],
    find: 'old-tracker.invalid',
    replace: 'localhost',
    apply: true,
  });
  check(bad.status === 400, 'Remplacement produisant une URL locale refusé');
  const applied = await alice('POST', '/api/torrents/trackers/replace', {
    hashes: null,
    find: 'old-tracker.invalid',
    replace: 'new-tracker.invalid',
    apply: true,
  });
  check(
    applied.status === 200 && applied.data.trackers === 1,
    'Remplacement appliqué sur tous les torrents de l’utilisateur',
  );
  check((await trackerUrls()).includes(T1b.replace('old-tracker', 'new-tracker')), 'Nouveau domaine en place');
  check(
    (await alice('POST', `/api/torrents/${hash}/trackers/remove`, { urls: [T2] })).status === 200,
    'Tracker retiré',
  );
  check((await trackerUrls()).length === 1, 'Il reste un seul tracker');

  section('7. Fichiers, ZIP et lecture en streaming');
  const root = await alice('GET', '/api/files/list');
  check(
    root.data.entries?.some((e) => e.name === torrentName && e.type === 'dir'),
    'Le dossier du torrent apparaît dans Fichiers',
  );
  const inner = await alice('GET', `/api/files/list?path=${encodeURIComponent(torrentName)}`);
  check(
    inner.data.entries?.map((e) => e.name).join('|') === 'Bonus|demo.mp4',
    'Contenu du dossier (dossiers d’abord, tri naturel)',
  );
  const ranged = await alice(
    'GET',
    `/api/files/stream?path=${encodeURIComponent(`${torrentName}/demo.mp4`)}`,
    undefined,
    { range: 'bytes=1000-1999' },
  );
  check(
    ranged.status === 206 && ranged.data.length === 1000 && ranged.headers.get('content-type') === 'video/mp4',
    'Lecture vidéo par plages (206)',
  );
  const zip = await alice('GET', `/api/files/download?path=${encodeURIComponent(torrentName)}`);
  check(
    zip.status === 200 && zip.data.subarray(0, 4).toString('hex') === '504b0304',
    `Archive ZIP générée à la volée (${(zip.data.length / 1024 / 1024).toFixed(2)} Mo)`,
  );
  const zipPath = path.join(process.env.TMPDIR ?? '/tmp', `nimbus-smoke-${suffix}.zip`);
  fs.writeFileSync(zipPath, zip.data);
  const { execFileSync } = await import('node:child_process');
  try {
    const out = execFileSync(
      'python3',
      [
        '-I',
        '-c',
        'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip() or "OK", len(z.namelist()))',
        zipPath,
      ],
      { encoding: 'utf8' },
    ).trim();
    check(out.startsWith('OK'), `ZIP valide (CRC vérifiés, ${out.split(' ')[1]} entrées)`, out);
  } catch (error) {
    ko('Validation du ZIP impossible', String(error));
  } finally {
    fs.rmSync(zipPath, { force: true });
  }

  section('8. Liens de partage publics');
  const share = await alice('POST', '/api/shares', {
    path: `${torrentName}/demo.mp4`,
    expiresIn: 3600,
    maxDownloads: 1,
  });
  check(
    share.status === 200 && /\/s\/[A-Za-z0-9_-]{43}$/.test(share.data.share?.url ?? ''),
    'Lien créé (jeton de 256 bits)',
  );
  const token = share.data.share.url.split('/s/')[1];
  const pub = await fetch(`${BASE}/api/public/shares/${token}`).then((r) => r.json());
  check(pub.name === 'demo.mp4' && pub.downloadsLeft === 1, 'Métadonnées publiques');
  const dl = await fetch(`${BASE}/api/public/shares/${token}/download`);
  check(
    dl.status === 200 && (await dl.arrayBuffer()).byteLength === 3 * 1024 * 1024 + 12345,
    'Téléchargement public sans compte',
  );
  check(
    (await fetch(`${BASE}/api/public/shares/${token}/download`)).status === 404,
    'Limite de téléchargements respectée',
  );

  section('9. Statistiques et actions');
  const stats = await alice('GET', '/api/stats');
  check(stats.data.counts?.seeding === 1 && stats.data.usage?.torrents === 1, 'Statistiques propres à l’utilisateur');
  check(Array.isArray(stats.data.history) && stats.data.history.length > 0, 'Historique des débits disponible');
  const userPrivacy = stats.data.privacy ?? {};
  check(
    typeof userPrivacy.state === 'string' && !('externalIp' in userPrivacy) && !('tunnel' in userPrivacy),
    `Protection de l’IP visible par l’utilisateur, sans les adresses (état : ${userPrivacy.state})`,
  );
  const adminPrivacy = (await admin('GET', '/api/stats')).data.privacy ?? {};
  check(
    'externalIp' in adminPrivacy,
    `Adresses vues par les pairs réservées à l’administrateur (mode : ${adminPrivacy.mode}, état : ${adminPrivacy.state})`,
  );
  check(
    (await alice('POST', '/api/torrents/action', { hashes: [hash], action: 'stop' })).status === 200,
    'Mise en pause',
  );
  // L'arrêt envoie d'abord une annonce « stopped » aux trackers : on attend la transition.
  let stopped;
  for (let i = 0; i < 20; i++) {
    await sleep(750);
    stopped = (await alice('GET', '/api/torrents')).data.torrents.find((x) => x.hash === hash);
    if (stopped?.status === 'completed') break;
  }
  check(stopped?.status === 'completed', `État après pause : ${stopped?.status}`);
  check(
    (await alice('POST', '/api/torrents/action', { hashes: [hash], action: 'start' })).status === 200,
    'Redémarrage',
  );

  section('10. Protections');
  const csrf = await alice(
    'POST',
    '/api/torrents/action',
    { hashes: [hash], action: 'stop' },
    { 'x-nimbus-request': '0' },
  );
  check(csrf.status === 403 && csrf.data.error === 'CSRF_REJECTED', 'Requête sans en-tête anti-CSRF rejetée');
  const evil = await alice(
    'POST',
    '/api/torrents/action',
    { hashes: [hash], action: 'stop' },
    { origin: 'https://evil.example' },
  );
  check(evil.status === 403, 'Origine étrangère rejetée');
  check((await bob('GET', '/api/users')).status === 403, 'Un utilisateur ne peut pas administrer');
  const anonymous = await fetch(`${BASE}/api/files/list`);
  check(anonymous.status === 401, 'Accès anonyme refusé');

  section('11. Journal d’audit');
  const audit = await admin('GET', '/api/admin/audit?limit=100');
  const actions = new Set((audit.data.entries ?? []).map((e) => e.action));
  check(
    [
      'auth.login',
      'user.created',
      'torrent.added',
      'torrent.trackers_updated',
      'torrent.trackers_replaced',
      'share.created',
      'share.downloaded',
    ].every((a) => actions.has(a)),
    'Évènements tracés',
    [...actions].join(', '),
  );

  if (!opts.keep) {
    section('12. Nettoyage');
    check(
      (await alice('POST', '/api/torrents/action', { hashes: [hash], action: 'delete', deleteFiles: true })).status ===
        200,
      'Torrent et fichiers supprimés',
    );
    for (const key of ['alice', 'bob'])
      check((await admin('DELETE', `/api/users/${ids[key]}`)).status === 200, `Utilisateur ${names[key]} supprimé`);
  } else {
    console.log(`\n  (--keep) utilisateurs conservés : ${names.alice}, ${names.bob}`);
  }

  console.log(
    failures === 0
      ? '\n\x1b[32m\x1b[1mTous les contrôles sont passés.\x1b[0m\n'
      : `\n\x1b[31m\x1b[1m${failures} contrôle(s) en échec.\x1b[0m\n`,
  );
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(`\n\x1b[31m✖ ${error.message}\x1b[0m`);
  process.exit(1);
});
