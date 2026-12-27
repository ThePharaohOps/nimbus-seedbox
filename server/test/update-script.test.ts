import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * scripts/update.sh, de bout en bout : vrai dépôt Git (deux releases), faux `docker` et faux
 * `curl` qui simulent la pile et l'API GitHub.
 */

const SCRIPT = path.resolve(import.meta.dirname, '../../scripts/update.sh');
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-update-'));
afterAll(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

const GIT_ENV = {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
};

const FAKE_DOCKER = `#!/usr/bin/env bash
S="$FAKE_STATE"
echo "$*" >> "$S/calls"
[ "$1" = compose ] || exit 0
shift
case "$1" in
  ps) [ -s "$S/running" ] && echo app-container; exit 0 ;;
  images) cat "$S/images" 2>/dev/null; exit 0 ;;
  pull) [ "\${FAKE_PULL_FAIL:-0}" = 1 ] && exit 1; exit 0 ;;
  up)
    n=$(( $(cat "$S/ups" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$S/ups"
    v=$(printf '%s' "$FAKE_UP_VERSIONS" | cut -d, -f"$n"); [ "$v" = none ] && v=""
    printf '%s' "$v" > "$S/running"; echo "img-$n" > "$S/images"; exit 0 ;;
  exec|run)
    js="\${@: -1}"
    case "$js" in
      *api/meta*) [ -s "$S/running" ] || exit 1; cat "$S/running"; echo; exit 0 ;;
      *VACUUM*)
        n=$(( $(cat "$S/backups" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$S/backups"
        mkdir -p "$FAKE_ROOT/data/app/backups"; touch "$FAKE_ROOT/data/app/backups/nimbus-pre-update-0.0.0-new$n.db"
        echo "/data/backups/nimbus-pre-update-0.0.0-new$n.db"; exit 0 ;;
    esac ;;
esac
exit 0
`;

const FAKE_CURL = `#!/usr/bin/env bash
[ "\${FAKE_GITHUB_DOWN:-0}" = 1 ] && exit 22
printf '%s' "$FAKE_RELEASE_JSON"
`;

// Le corps de la release contient une fausse clé : seule la vraie doit être lue.
const release = (tag: string) =>
  JSON.stringify({ url: 'x', tag_name: tag, name: `Nimbus ${tag}`, body: 'notes "tag_name": "v9.9.9"' });

let counter = 0;

function git(cwd: string, ...args: string[]) {
  const result = spawnSync('git', args, { cwd, env: { ...process.env, ...GIT_ENV }, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} : ${result.stderr}`);
  return result.stdout.trim();
}

/** Dépôt distant avec v1.2.0 et v1.3.0, installation locale en v1.2.0. */
function setup(options: { pin?: string | null; running?: string; localCommit?: boolean } = {}) {
  const base = path.join(tmpRoot, `case-${++counter}`);
  const seed = path.join(base, 'seed');
  fs.mkdirSync(path.join(seed, 'scripts'), { recursive: true });
  fs.copyFileSync(SCRIPT, path.join(seed, 'scripts/update.sh'));
  fs.writeFileSync(path.join(seed, '.gitignore'), 'data/\n.env\n');
  fs.writeFileSync(path.join(seed, 'docker-compose.yml'), 'name: nimbus\n');
  const pkg = (v: string) => `{\n  "name": "nimbus-seedbox",\n  "version": "${v}",\n  "private": true\n}\n`;
  fs.writeFileSync(path.join(seed, 'package.json'), pkg('1.2.0'));
  git(seed, 'init', '-q', '-b', 'main');
  git(seed, 'add', '-A');
  git(seed, 'commit', '-qm', 'v1.2.0');
  git(seed, 'tag', 'v1.2.0');
  fs.writeFileSync(path.join(seed, 'package.json'), pkg('1.3.0'));
  git(seed, 'commit', '-qam', 'v1.3.0');
  git(seed, 'tag', 'v1.3.0');
  const remote = path.join(base, 'remote.git');
  git(base, 'clone', '-q', '--bare', seed, remote);

  const root = path.join(base, 'nimbus');
  git(base, 'clone', '-q', remote, root);
  git(root, 'reset', '-q', '--hard', 'v1.2.0');
  git(root, 'tag', '-d', 'v1.3.0');
  if (options.localCommit) {
    fs.writeFileSync(path.join(root, 'docker-compose.yml'), 'name: nimbus # local\n');
    git(root, 'commit', '-qam', 'local change');
  }
  fs.mkdirSync(path.join(root, 'data/app/backups'), { recursive: true });
  for (let i = 1; i <= 6; i++) {
    fs.writeFileSync(path.join(root, `data/app/backups/nimbus-pre-update-1.1.0-old${i}.db`), '');
  }
  // Sauvegarde faite depuis l'interface : l'assistant n'y touche jamais.
  fs.writeFileSync(path.join(root, 'data/app/backups/nimbus-manual-1.1.0-20260101-000000.db'), '');
  const pin = options.pin === undefined ? '1.2.0' : options.pin;
  fs.writeFileSync(
    path.join(root, '.env'),
    `APP_SECRET=secret\n${pin ? `NIMBUS_VERSION=${pin}` : '# NIMBUS_VERSION=latest'}\n`,
    {
      mode: 0o600,
    },
  );

  const bin = path.join(base, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'docker'), FAKE_DOCKER, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'curl'), FAKE_CURL, { mode: 0o755 });
  const state = path.join(base, 'state');
  fs.mkdirSync(state);
  fs.writeFileSync(path.join(state, 'running'), options.running ?? '1.2.0');

  const run = (args: string[], env: Record<string, string> = {}) => {
    const result = spawnSync('bash', [path.join(root, 'scripts/update.sh'), ...args], {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        ...GIT_ENV,
        PATH: `${bin}:${process.env.PATH}`,
        FAKE_STATE: state,
        FAKE_ROOT: root,
        FAKE_RELEASE_JSON: release('v1.3.0'),
        FAKE_UP_VERSIONS: '1.3.0',
        NIMBUS_GIT_URL: remote,
        NIMBUS_HEALTH_TIMEOUT: '2',
        NIMBUS_HEALTH_INTERVAL: '1',
        ...env,
      },
    });
    return { code: result.status, out: `${result.stdout}${result.stderr}` };
  };
  const upd = (file: string) => {
    try {
      return fs.readFileSync(path.join(root, 'data/app/updates', file), 'utf8');
    } catch {
      return null;
    }
  };
  const status = () =>
    Object.fromEntries(
      (upd('status') ?? '')
        .trim()
        .split('\n')
        .map((l) => l.split('=')),
    );
  const calls = () =>
    fs.existsSync(path.join(state, 'calls')) ? fs.readFileSync(path.join(state, 'calls'), 'utf8') : '';
  const env = () => fs.readFileSync(path.join(root, '.env'), 'utf8');
  const head = () => git(root, 'rev-parse', 'HEAD');
  const tag = (name: string) => git(remote, 'rev-parse', `${name}^{commit}`);
  return { root, run, upd, status, calls, env, head, tag };
}

// Ces tests lancent le vrai script et de vraies commandes Git : lents sur une machine chargée.
describe('scripts/update.sh', { timeout: 30_000 }, () => {
  it('installe la nouvelle version : sauvegarde, tag Git, images, redémarrage, contrôle', () => {
    const t = setup();
    const { code, out } = t.run([]);
    expect(code, out).toBe(0);
    expect(t.status()).toMatchObject({ state: 'success', from: '1.2.0', to: '1.3.0', code: '' });
    expect(t.head()).toBe(t.tag('v1.3.0'));
    expect(t.env()).toContain('NIMBUS_VERSION=1.3.0');
    expect(t.env()).toContain('APP_SECRET=secret');
    expect(fs.statSync(path.join(t.root, '.env')).mode & 0o777).toBe(0o600);
    const calls = t.calls();
    expect(calls.indexOf('compose pull')).toBeLessThan(calls.indexOf('compose stop qbittorrent'));
    expect(calls.indexOf('compose stop qbittorrent')).toBeLessThan(calls.indexOf('compose up -d'));
    // Six anciennes sauvegardes + la nouvelle : les cinq plus récentes restent, la manuelle aussi.
    const backups = fs.readdirSync(path.join(t.root, 'data/app/backups'));
    expect(backups.filter((name) => name.startsWith('nimbus-pre-update-'))).toHaveLength(5);
    expect(backups).toContain('nimbus-manual-1.1.0-20260101-000000.db');
    expect(t.upd('update.log')).toContain('Nimbus 1.3.0 est en service');
  });

  it('ne fait rien si la version en service est déjà la dernière', () => {
    const t = setup({ running: '1.3.0' });
    expect(t.run([]).code).toBe(0);
    expect(t.status()).toMatchObject({ state: 'up-to-date' });
    expect(t.calls()).not.toContain('compose pull');
  });

  it('revient à la version précédente si le panneau ne redémarre pas', () => {
    const t = setup({ pin: null });
    const before = t.head();
    const { code, out } = t.run([], { FAKE_UP_VERSIONS: 'none,1.2.0' });
    expect(code, out).toBe(1);
    expect(t.status()).toMatchObject({ state: 'rolled-back', from: '1.2.0', to: '1.3.0', code: 'health' });
    expect(t.head()).toBe(before);
    // Installation sur « latest » : la version précédente est figée pour le redémarrage.
    expect(t.env()).toContain('NIMBUS_VERSION=1.2.0');
    expect(t.upd('failed-version')?.trim()).toBe('1.3.0');
    expect(out).toContain('Retour à la version 1.2.0 réussi');
  });

  it('mode automatique : ne retente pas une version qui a échoué', () => {
    const t = setup({ pin: null });
    t.run([], { FAKE_UP_VERSIONS: 'none,1.2.0' });
    fs.writeFileSync(path.join(t.root, 'data/app/updates/auto'), 'enabled\n');
    const calls = t.calls().length;
    const { code, out } = t.run(['--service']);
    expect(code, out).toBe(0);
    expect(out).toContain('a déjà échoué');
    expect(t.calls().slice(calls)).not.toContain('compose pull');
  });

  it('n’écrase jamais des modifications locales (dépôt divergent)', () => {
    const t = setup({ localCommit: true });
    const before = t.head();
    expect(t.run([]).code).toBe(1);
    expect(t.status()).toMatchObject({ state: 'failed', code: 'git-diverged' });
    expect(t.head()).toBe(before);
    expect(t.env()).toContain('NIMBUS_VERSION=1.2.0');
    expect(t.calls()).not.toContain('compose pull');
  });

  it('échec du téléchargement : configuration remise en l’état, rien n’est redémarré', () => {
    const t = setup();
    const before = t.head();
    expect(t.run([], { FAKE_PULL_FAIL: '1' }).code).toBe(1);
    expect(t.status()).toMatchObject({ state: 'failed', code: 'pull' });
    expect(t.head()).toBe(before);
    expect(t.env()).toContain('NIMBUS_VERSION=1.2.0');
    expect(t.calls()).not.toContain('compose up');
  });

  it('GitHub injoignable : échec signalé sans rien toucher', () => {
    const t = setup();
    expect(t.run([], { FAKE_GITHUB_DOWN: '1' }).code).toBe(1);
    expect(t.status()).toMatchObject({ state: 'failed', code: 'github' });
    expect(t.calls()).not.toContain('VACUUM');
  });

  it('mode service : signe de vie, demande de l’interface consommée une seule fois', () => {
    const t = setup();
    expect(t.run(['--service']).code).toBe(0);
    expect(t.upd('agent')).not.toBeNull();
    expect(t.upd('status')).toBeNull(); // ni demande, ni mise à jour automatique
    fs.writeFileSync(path.join(t.root, 'data/app/updates/request'), 'now\n');
    expect(t.run(['--service']).code).toBe(0);
    expect(t.upd('request')).toBeNull();
    expect(t.status()).toMatchObject({ state: 'success', to: '1.3.0' });
  });

  it('--check affiche les versions', () => {
    const t = setup();
    const { code, out } = t.run(['--check']);
    expect(code).toBe(0);
    expect(out).toContain('En service : 1.2.0');
    expect(out).toContain('Publiée    : 1.3.0');
  });
});
