import { beforeEach, describe, expect, it } from 'vitest';
import { UnsafeUrlError, fetchTorrentFile, publicLookup } from '../src/lib/safe-fetch.ts';
import { QbtError, type QBittorrentClient, type QbtRssRule, type QbtRssTree } from '../src/services/qbittorrent.ts';
import { RssService, episodeName, smartEpisode, type RssRuleInput, type SmartSettings } from '../src/services/rss.ts';

// Adresse publique littérale : aucun accès réseau ni DNS pendant les tests.
const FEED = 'https://93.184.215.14/rss';

/** qBittorrent RSS simulé en mémoire (mêmes conventions : séparateur « \ », 409 si doublon). */
class FakeQbt {
  tree: QbtRssTree = {};
  rules: Record<string, QbtRssRule> = {};
  prefs: Record<string, unknown> = {
    rss_smart_episode_filters: 's(\\d+)e(\\d+)\n(\\d+)x(\\d+)',
    rss_download_repack_proper_episodes: true,
  };
  read: string[] = [];
  matching: Record<string, string[]> = {};

  #folder(path: string, create = false): QbtRssTree {
    let node = this.tree;
    for (const part of path.split('\\')) {
      if (!node[part]) {
        if (!create) throw new QbtError('introuvable', 404);
        node[part] = {};
      }
      node = node[part] as QbtRssTree;
    }
    return node;
  }

  #urls(node: QbtRssTree = this.tree): string[] {
    return Object.values(node).flatMap((child) =>
      typeof (child as { uid?: string }).uid === 'string'
        ? [(child as { url: string }).url]
        : this.#urls(child as QbtRssTree),
    );
  }

  async rssItems(): Promise<QbtRssTree> {
    return structuredClone(this.tree);
  }
  async rssAddFolder(path: string) {
    const parts = path.split('\\');
    const name = parts.pop()!;
    const parent = parts.length ? this.#folder(parts.join('\\')) : this.tree;
    if (parent[name]) throw new QbtError('existe', 409);
    parent[name] = {};
  }
  async rssAddFeed(url: string, path: string) {
    if (this.#urls().includes(url)) throw new QbtError('RSS feed with given URL already exists', 409);
    const parts = path.split('\\');
    this.#folder(parts.slice(0, -1).join('\\'))[parts.at(-1)!] = {
      uid: `{${parts.at(-1)}}`,
      url,
      title: 'Flux',
      articles: [
        {
          id: 'a1',
          title: 'Série S01E01 1080p',
          date: 'Fri, 04 Dec 2026 10:00:00 +0000',
          torrentURL: 'https://93.184.215.14/1.torrent',
        },
        {
          id: 'a2',
          title: 'Série S01E01 720p',
          date: 'Fri, 04 Dec 2026 11:00:00 +0000',
          link: 'magnet:?xt=urn:btih:abc',
        },
        {
          id: 'a3',
          title: 'Série S01E02',
          date: 'Fri, 04 Dec 2026 12:00:00 +0000',
          torrentURL: 'https://93.184.215.14/2.torrent',
        },
        {
          id: 'a4',
          title: 'Annonce',
          date: 'Fri, 04 Dec 2026 13:00:00 +0000',
          link: 'https://93.184.215.14/article/4',
        },
      ],
    };
  }
  async rssRemoveItem(path: string) {
    const parts = path.split('\\');
    delete this.#folder(parts.slice(0, -1).join('\\'))[parts.at(-1)!];
  }
  async rssRefreshItem() {}
  async rssMarkAsRead(itemPath: string, articleId: string) {
    this.read.push(`${itemPath}#${articleId}`);
  }
  async rssRules() {
    return structuredClone(this.rules);
  }
  async rssSetRule(name: string, rule: QbtRssRule) {
    this.rules[name] = structuredClone(rule);
  }
  async rssRemoveRule(name: string) {
    delete this.rules[name];
  }
  async rssMatchingArticles() {
    return structuredClone(this.matching);
  }
  async preferences() {
    return this.prefs;
  }
  async setPreferences(prefs: Record<string, unknown>) {
    Object.assign(this.prefs, prefs);
  }
}

let qbt: FakeQbt;
let rss: RssService;
const rule = (overrides: Partial<RssRuleInput> = {}): RssRuleInput => ({
  enabled: true,
  mustContain: 'série',
  mustNotContain: '',
  useRegex: false,
  episodeFilter: '',
  smartFilter: false,
  feeds: ['Séries'],
  addPaused: false,
  ...overrides,
});

beforeEach(() => {
  qbt = new FakeQbt();
  rss = new RssService(qbt as unknown as QBittorrentClient);
});

describe('RSS : cloisonnement par utilisateur', () => {
  it('active la lecture des flux mais pas le téléchargeur de qBittorrent', async () => {
    await rss.enable();
    expect(qbt.prefs).toMatchObject({ rss_processing_enabled: true, rss_auto_downloading_enabled: false });
  });

  it('range les flux par utilisateur et permet à deux comptes de suivre le même flux', async () => {
    await rss.addFeed('alice', 'Séries', FEED);
    await rss.addFeed('bob', 'Séries', FEED);
    const alice = await rss.list('alice');
    expect(alice.feeds).toHaveLength(1);
    // URL affichée sans l'ancre de Nimbus ; articles récents d'abord.
    expect(alice.feeds[0]).toMatchObject({ name: 'Séries', url: FEED });
    expect(alice.feeds[0]!.articles.map((a) => a.id)).toEqual(['a4', 'a3', 'a2', 'a1']);
    // Sans lien de torrent, le lien de l'article sert de repli (vérifié au téléchargement).
    expect(alice.feeds[0]!.articles.find((a) => a.id === 'a4')!.url).toBe('https://93.184.215.14/article/4');
    expect((await rss.list('carol')).feeds).toEqual([]);
  });

  it('refuse les doublons et les adresses non publiques', async () => {
    await rss.addFeed('alice', 'Séries', FEED);
    await expect(rss.addFeed('alice', 'Autre', FEED)).rejects.toThrow('déjà ce flux');
    await expect(rss.addFeed('alice', 'Séries', 'https://93.184.215.14/autre')).rejects.toThrow('déjà un flux');
    await expect(rss.addFeed('alice', 'Interne', 'http://192.168.1.10/rss')).rejects.toThrow('Flux refusé');
    await expect(rss.addFeed('alice', 'Local', 'http://localhost/rss')).rejects.toThrow('Flux refusé');
    await expect(rss.addFeed('alice', 'Fichier', 'file:///etc/passwd')).rejects.toThrow('Flux refusé');
  });

  it('ne laisse une règle viser que les flux de son propriétaire', async () => {
    await rss.addFeed('alice', 'Séries', FEED);
    await rss.saveRule('alice', 'Ma série', rule({ addPaused: true }), true);
    const stored = qbt.rules['nimbus:alice:Ma série']!;
    expect(stored.affectedFeeds).toEqual([`${FEED}#nimbus-alice`]);
    expect(stored.torrentParams?.stopped).toBe(true);
    expect((await rss.list('bob')).rules).toEqual([]);
    await expect(rss.saveRule('bob', 'Vol', rule(), true)).rejects.toThrow('Flux introuvable');
  });

  it('refuse d’écraser une règle existante à la création et garde son historique à la modification', async () => {
    await rss.addFeed('alice', 'Séries', FEED);
    await rss.saveRule('alice', 'Ma série', rule({ smartFilter: true }), true);
    qbt.rules['nimbus:alice:Ma série']!.previouslyMatchedEpisodes = ['1x1'];
    await expect(rss.saveRule('alice', 'Ma série', rule(), true)).rejects.toThrow('déjà ce nom');
    await rss.saveRule('alice', 'Ma série', rule({ smartFilter: true, enabled: false }), false);
    expect(qbt.rules['nimbus:alice:Ma série']).toMatchObject({ enabled: false, previouslyMatchedEpisodes: ['1x1'] });
    await expect(rss.saveRule('alice', 'Inconnue', rule(), false)).rejects.toThrow('Règle introuvable');
  });

  it('valide les expressions régulières', async () => {
    await rss.addFeed('alice', 'Séries', FEED);
    await expect(rss.saveRule('alice', 'R', rule({ useRegex: true, mustContain: '(' }), true)).rejects.toThrow(
      'Expression régulière invalide',
    );
  });

  it('retire un flux supprimé des règles, désactive et supprime les règles d’un compte', async () => {
    await rss.addFeed('alice', 'Séries', FEED);
    await rss.saveRule('alice', 'Ma série', rule(), true);
    expect(await rss.disableRules('alice')).toBe(1);
    expect(await rss.disableRules('alice')).toBe(0);
    await rss.removeFeed('alice', 'Séries');
    expect(qbt.rules['nimbus:alice:Ma série']!.affectedFeeds).toEqual([]);
    await rss.removeUser('alice');
    expect(await rss.list('alice')).toEqual({ feeds: [], rules: [] });
  });
});

describe('RSS : téléchargement automatique', () => {
  const smart: SmartSettings = { regex: /s(\d+)e(\d+)|(\d+)x(\d+)/i, downloadRepacks: true };

  it('identifie les épisodes comme qBittorrent', () => {
    expect(episodeName('Série S01E02 1080p', smart.regex)).toBe('1x2');
    expect(episodeName('Série 3x07', smart.regex)).toBe('3x7');
    expect(episodeName('Ubuntu 26.04', smart.regex)).toBe('');
  });

  it('applique le filtre intelligent (une fois par épisode, éditions REPACK et PROPER à part)', () => {
    const seen = new Set(['1x2']);
    expect(smartEpisode('Série S01E03', seen, smart)).toEqual({ allowed: true, episodes: ['1x3'] });
    expect(smartEpisode('Série S01E02 720p', seen, smart)).toEqual({ allowed: false, episodes: [] });
    expect(smartEpisode('Série S01E02 REPACK', seen, smart)).toEqual({ allowed: true, episodes: ['1x2-REPACK'] });
    expect(smartEpisode('Série S01E02 REPACK', seen, { ...smart, downloadRepacks: false }).allowed).toBe(false);
    expect(smartEpisode('Film sans épisode', seen, smart)).toEqual({ allowed: true, episodes: [] });
  });

  it('retient les articles non lus des règles actives, un seul par épisode', async () => {
    await rss.addFeed('alice', 'Séries', FEED);
    await rss.saveRule('alice', 'Ma série', rule({ smartFilter: true }), true);
    qbt.matching = { Séries: ['Série S01E01 1080p', 'Série S01E01 720p', 'Série S01E02'] };
    const pending = await rss.pending('alice', await rss.smartSettings());
    // S01E01 en deux qualités : seule la plus ancienne est retenue.
    expect(pending.map((p) => p.article.id)).toEqual(['a1', 'a3']);
    expect(pending.map((p) => p.episodes)).toEqual([['1x1'], ['1x2']]);
    // Règle désactivée ou flux d'un autre compte : rien.
    expect(await rss.pending('bob', await rss.smartSettings())).toEqual([]);
    await rss.disableRules('alice');
    expect(await rss.pending('alice', await rss.smartSettings())).toEqual([]);
  });

  it('marque l’article lu et mémorise l’épisode après un ajout', async () => {
    await rss.addFeed('alice', 'Séries', FEED);
    await rss.saveRule('alice', 'Ma série', rule({ smartFilter: true }), true);
    qbt.matching = { Séries: ['Série S01E02'] };
    const [download] = await rss.pending('alice', await rss.smartSettings());
    await rss.recordDownload('alice', download!);
    expect(qbt.read).toEqual(['nimbus\\alice\\Séries#a3']);
    expect(qbt.rules['nimbus:alice:Ma série']).toMatchObject({ previouslyMatchedEpisodes: ['1x2'] });
    expect(qbt.rules['nimbus:alice:Ma série']!.lastMatch).toMatch(/\+0000$/);
  });
});

describe('téléchargement sûr des fichiers .torrent', () => {
  it('ne contacte jamais une adresse locale ou privée', async () => {
    await expect(fetchTorrentFile('http://127.0.0.1:9/x.torrent')).rejects.toBeInstanceOf(UnsafeUrlError);
    await expect(fetchTorrentFile('http://[::1]/x.torrent')).rejects.toBeInstanceOf(UnsafeUrlError);
    await expect(fetchTorrentFile('ftp://93.184.215.14/x.torrent')).rejects.toBeInstanceOf(UnsafeUrlError);
  });

  it('refuse à la résolution DNS un nom qui pointe vers une adresse locale', async () => {
    const error = await new Promise<Error | null>((resolve) => publicLookup('localhost', {}, (err) => resolve(err)));
    expect(error).toBeInstanceOf(UnsafeUrlError);
  });
});
