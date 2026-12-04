import { beforeEach, describe, expect, it } from 'vitest';
import { QbtError, type QBittorrentClient, type QbtRssRule, type QbtRssTree } from '../src/services/qbittorrent.ts';
import { RssService, type RssRuleInput } from '../src/services/rss.ts';

/** qBittorrent RSS simulé en mémoire (mêmes conventions : séparateur « \ », 409 si doublon). */
class FakeQbt {
  tree: QbtRssTree = {};
  rules: Record<string, QbtRssRule> = {};
  prefs: Record<string, unknown> = {};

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
    const parent = this.#folder(parts.slice(0, -1).join('\\') || parts[0]!, true);
    if (parts.length > 1 && parent[parts.at(-1)!]) throw new QbtError('existe', 409);
    if (parts.length === 1 && Object.keys(parent).length) throw new QbtError('existe', 409);
    if (parts.length > 1) parent[parts.at(-1)!] = {};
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
          title: 'Ubuntu 26.04',
          date: 'Fri, 04 Dec 2026 10:00:00 +0000',
          torrentURL: 'https://exemple.org/u.torrent',
        },
        { id: 'a2', title: 'Debian 13', date: 'Fri, 04 Dec 2026 12:00:00 +0000', link: 'magnet:?xt=urn:btih:abc' },
      ],
    };
  }
  async rssRemoveItem(path: string) {
    const parts = path.split('\\');
    delete this.#folder(parts.slice(0, -1).join('\\'))[parts.at(-1)!];
  }
  async rssRefreshItem() {}
  async rssMarkAsRead() {}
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
    return { Flux: ['Ubuntu 26.04'] };
  }
  async setPreferences(prefs: Record<string, unknown>) {
    Object.assign(this.prefs, prefs);
  }
}

let qbt: FakeQbt;
let rss: RssService;
const target = (user: string) => ({ category: `nimbus-${user}`, savePath: `/downloads/users/${user}` });
const rule = (overrides: Partial<RssRuleInput> = {}): RssRuleInput => ({
  enabled: true,
  mustContain: 'ubuntu',
  mustNotContain: '',
  useRegex: false,
  episodeFilter: '',
  smartFilter: false,
  feeds: ['Distros'],
  addPaused: false,
  ...overrides,
});

beforeEach(() => {
  qbt = new FakeQbt();
  rss = new RssService(qbt as unknown as QBittorrentClient);
});

describe('RSS : cloisonnement par utilisateur', () => {
  it('active le RSS et le téléchargement automatique dans qBittorrent', async () => {
    await rss.enable();
    expect(qbt.prefs).toMatchObject({ rss_processing_enabled: true, rss_auto_downloading_enabled: true });
  });

  it('range les flux par utilisateur et permet à deux comptes de suivre le même flux', async () => {
    await rss.addFeed('alice', 'Distros', 'https://exemple.org/rss');
    await rss.addFeed('bob', 'Distros', 'https://exemple.org/rss');
    const alice = await rss.list('alice');
    expect(alice.feeds).toHaveLength(1);
    // L'URL affichée n'a pas l'ancre ajoutée par Nimbus ; les articles sont triés, récents d'abord.
    expect(alice.feeds[0]).toMatchObject({ name: 'Distros', url: 'https://exemple.org/rss' });
    expect(alice.feeds[0]!.articles.map((a) => a.title)).toEqual(['Debian 13', 'Ubuntu 26.04']);
    expect((await rss.list('carol')).feeds).toEqual([]);
  });

  it('refuse les doublons et les URL qui visent le réseau interne', async () => {
    await rss.addFeed('alice', 'Distros', 'https://exemple.org/rss');
    await expect(rss.addFeed('alice', 'Autre', 'https://exemple.org/rss')).rejects.toThrow('déjà ce flux');
    await expect(rss.addFeed('alice', 'Distros', 'https://exemple.org/autre')).rejects.toThrow('déjà un flux');
    await expect(rss.addFeed('alice', 'Interne', 'http://192.168.1.10/rss')).rejects.toThrow('Flux refusé');
    await expect(rss.addFeed('alice', 'Fichier', 'file:///etc/passwd')).rejects.toThrow('Flux refusé');
  });

  it('crée des règles qui téléchargent dans l’espace de leur propriétaire', async () => {
    await rss.addFeed('alice', 'Distros', 'https://exemple.org/rss');
    await rss.saveRule('alice', 'Ubuntu', rule(), target('alice'));
    const stored = qbt.rules['nimbus:alice:Ubuntu']!;
    expect(stored.affectedFeeds).toEqual(['https://exemple.org/rss#nimbus-alice']);
    expect(stored.torrentParams).toMatchObject({ category: 'nimbus-alice', save_path: '/downloads/users/alice' });
    // bob ne voit pas la règle d'alice et ne peut pas viser son flux.
    expect((await rss.list('bob')).rules).toEqual([]);
    await expect(rss.saveRule('bob', 'Vol', rule(), target('bob'))).rejects.toThrow('Flux introuvable');
    expect((await rss.list('alice')).rules[0]).toMatchObject({ name: 'Ubuntu', feeds: ['Distros'], enabled: true });
  });

  it('valide les expressions régulières', async () => {
    await rss.addFeed('alice', 'Distros', 'https://exemple.org/rss');
    await expect(
      rss.saveRule('alice', 'R', rule({ useRegex: true, mustContain: '(' }), target('alice')),
    ).rejects.toThrow('Expression régulière invalide');
  });

  it('retire un flux supprimé des règles qui le visaient', async () => {
    await rss.addFeed('alice', 'Distros', 'https://exemple.org/rss');
    await rss.saveRule('alice', 'Ubuntu', rule(), target('alice'));
    await rss.removeFeed('alice', 'Distros');
    expect(qbt.rules['nimbus:alice:Ubuntu']!.affectedFeeds).toEqual([]);
  });

  it('donne l’URL d’un article et désactive les règles (quota atteint)', async () => {
    await rss.addFeed('alice', 'Distros', 'https://exemple.org/rss');
    expect(await rss.articleUrl('alice', 'Distros', 'a1')).toBe('https://exemple.org/u.torrent');
    expect(await rss.articleUrl('alice', 'Distros', 'a2')).toBe('magnet:?xt=urn:btih:abc');
    await expect(rss.articleUrl('bob', 'Distros', 'a1')).rejects.toThrow('Article introuvable');
    await rss.saveRule('alice', 'Ubuntu', rule(), target('alice'));
    expect(await rss.disableRules('alice')).toBe(1);
    expect(qbt.rules['nimbus:alice:Ubuntu']!.enabled).toBe(false);
    expect(await rss.disableRules('alice')).toBe(0);
  });

  it('supprime flux et règles avec le compte', async () => {
    await rss.addFeed('alice', 'Distros', 'https://exemple.org/rss');
    await rss.saveRule('alice', 'Ubuntu', rule(), target('alice'));
    await rss.removeUser('alice');
    expect(await rss.list('alice')).toEqual({ feeds: [], rules: [] });
  });
});
