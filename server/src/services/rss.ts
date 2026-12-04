import type { FastifyBaseLogger } from 'fastify';
import { badRequest, conflict, notFound } from '../errors.ts';
import { publicHttpUrlError } from '../lib/trackers.ts';
import {
  QbtError,
  type QBittorrentClient,
  type QbtRssArticle,
  type QbtRssFeed,
  type QbtRssRule,
  type QbtRssTree,
} from './qbittorrent.ts';

/**
 * Flux RSS et règles de téléchargement automatique, stockés dans qBittorrent et cloisonnés
 * par utilisateur :
 *
 * - les flux d'un utilisateur vivent dans le dossier RSS `nimbus\<utilisateur>` ;
 * - leur URL porte l'ancre `#nimbus-<utilisateur>` (jamais envoyée au site) : qBittorrent
 *   refusant deux flux de même URL, deux utilisateurs peuvent ainsi suivre le même flux, et
 *   une règle ne peut viser que les flux de son propriétaire ;
 * - les règles s'appellent `nimbus:<utilisateur>:<nom>` et téléchargent dans la catégorie et
 *   le dossier de l'utilisateur, comme un ajout manuel.
 */

const ROOT = 'nimbus';
const SEP = '\\';
const MAX_ARTICLES = 40;

/** Nom de flux ou de règle : 1 à 64 caractères, sans barre oblique (séparateurs) ni saut de ligne. */
export const NAME_RE = /^[^\\/\r\n\t]{1,64}$/;

export interface RssArticle {
  id: string;
  title: string;
  date: number | null;
  url: string | null;
  isRead: boolean;
}

export interface RssFeed {
  name: string;
  url: string;
  title: string;
  lastBuildDate: number | null;
  isLoading: boolean;
  hasError: boolean;
  articles: RssArticle[];
}

export interface RssRule {
  name: string;
  enabled: boolean;
  mustContain: string;
  mustNotContain: string;
  useRegex: boolean;
  episodeFilter: string;
  smartFilter: boolean;
  feeds: string[];
  addPaused: boolean;
  lastMatch: number | null;
}

export type RssRuleInput = Omit<RssRule, 'name' | 'lastMatch'>;

const userFolder = (username: string) => `${ROOT}${SEP}${username}`;
const feedPath = (username: string, name: string) => `${userFolder(username)}${SEP}${name}`;
const rulePrefix = (username: string) => `${ROOT}:${username}:`;
const ruleKey = (username: string, name: string) => `${rulePrefix(username)}${name}`;

/** URL enregistrée dans qBittorrent : l'ancre identifie le propriétaire. */
function ownedUrl(url: string, username: string): string {
  const parsed = new URL(url);
  parsed.hash = `nimbus-${username}`;
  return parsed.toString();
}

/** URL affichée : sans l'ancre ajoutée par Nimbus. */
const displayUrl = (url: string) => url.replace(/#nimbus-[^#]*$/, '');

const parseDate = (value: string | undefined): number | null => {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
};

const isFeed = (node: QbtRssTree | QbtRssFeed): node is QbtRssFeed =>
  typeof (node as QbtRssFeed).uid === 'string' && typeof (node as QbtRssFeed).url === 'string';

function toArticle(article: QbtRssArticle): RssArticle {
  // torrentURL : lien direct vers le .torrent ou lien magnet ; sinon, le lien de l'article.
  const url = article.torrentURL || article.link || null;
  return {
    id: article.id,
    title: article.title || article.id,
    date: parseDate(article.date),
    url,
    isRead: article.isRead === true,
  };
}

function assertName(name: string, kind: 'feed' | 'rule'): void {
  if (!NAME_RE.test(name) || name !== name.trim()) {
    throw badRequest(
      kind === 'feed' ? 'Nom de flux invalide (1 à 64 caractères)' : 'Nom de règle invalide (1 à 64 caractères)',
      'INVALID_NAME',
    );
  }
}

function assertPattern(value: string, useRegex: boolean): void {
  if (!useRegex || !value) return;
  try {
    new RegExp(value);
  } catch {
    throw badRequest('Expression régulière invalide', 'INVALID_REGEX');
  }
}

export class RssService {
  readonly #qbt: QBittorrentClient;

  constructor(qbt: QBittorrentClient) {
    this.#qbt = qbt;
  }

  /** Active le traitement RSS et le téléchargement automatique (appelé à chaque connexion). */
  enable(): Promise<void> {
    return this.#qbt.setPreferences({ rss_processing_enabled: true, rss_auto_downloading_enabled: true });
  }

  async #userFeeds(username: string, withData: boolean): Promise<[string, QbtRssFeed][]> {
    const tree = await this.#qbt.rssItems(withData);
    const root = tree[ROOT];
    const folder = root && !isFeed(root) ? root[username] : undefined;
    if (!folder || isFeed(folder)) return [];
    return Object.entries(folder).filter((entry): entry is [string, QbtRssFeed] => isFeed(entry[1]));
  }

  async #userRules(username: string): Promise<[string, QbtRssRule][]> {
    const prefix = rulePrefix(username);
    const rules = await this.#qbt.rssRules();
    return Object.entries(rules)
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, rule]) => [key.slice(prefix.length), rule]);
  }

  async list(username: string): Promise<{ feeds: RssFeed[]; rules: RssRule[] }> {
    const [feeds, rules] = await Promise.all([this.#userFeeds(username, true), this.#userRules(username)]);
    const nameByUrl = new Map(feeds.map(([name, feed]) => [feed.url, name]));
    return {
      feeds: feeds
        .map(([name, feed]) => ({
          name,
          url: displayUrl(feed.url),
          title: feed.title ?? '',
          lastBuildDate: parseDate(feed.lastBuildDate),
          isLoading: feed.isLoading === true,
          hasError: feed.hasError === true,
          articles: (feed.articles ?? [])
            .map(toArticle)
            .sort((a, b) => (b.date ?? 0) - (a.date ?? 0))
            .slice(0, MAX_ARTICLES),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      rules: rules
        .map(([name, rule]) => ({
          name,
          enabled: rule.enabled,
          mustContain: rule.mustContain ?? '',
          mustNotContain: rule.mustNotContain ?? '',
          useRegex: rule.useRegex === true,
          episodeFilter: rule.episodeFilter ?? '',
          smartFilter: rule.smartFilter === true,
          feeds: (rule.affectedFeeds ?? []).flatMap((url) => nameByUrl.get(url) ?? []),
          addPaused: rule.torrentParams?.stopped ?? rule.addPaused ?? false,
          lastMatch: parseDate(rule.lastMatch),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  async addFeed(username: string, name: string, url: string): Promise<void> {
    assertName(name, 'feed');
    const urlError = publicHttpUrlError(url);
    if (urlError) throw badRequest(`Flux refusé : ${urlError}`, 'INVALID_FEED');
    const feeds = await this.#userFeeds(username, false);
    if (feeds.some(([existing]) => existing === name)) throw conflict('Vous avez déjà un flux de ce nom');
    const target = ownedUrl(url.trim(), username);
    if (feeds.some(([, feed]) => feed.url === target)) throw conflict('Vous suivez déjà ce flux');
    // Dossiers créés au besoin (qBittorrent répond 409 s'ils existent déjà).
    for (const path of [ROOT, userFolder(username)]) {
      await this.#qbt.rssAddFolder(path).catch((error: unknown) => {
        if (!(error instanceof QbtError && error.status === 409)) throw error;
      });
    }
    await this.#qbt.rssAddFeed(target, feedPath(username, name));
  }

  async removeFeed(username: string, name: string): Promise<void> {
    const feeds = await this.#userFeeds(username, false);
    const feed = feeds.find(([existing]) => existing === name)?.[1];
    if (!feed) throw notFound('Flux introuvable');
    await this.#qbt.rssRemoveItem(feedPath(username, name));
    // Les règles qui visaient ce flux ne le référencent plus.
    for (const [ruleName, rule] of await this.#userRules(username)) {
      if (!rule.affectedFeeds?.includes(feed.url)) continue;
      await this.#qbt.rssSetRule(ruleKey(username, ruleName), {
        ...rule,
        affectedFeeds: rule.affectedFeeds.filter((url) => url !== feed.url),
      });
    }
  }

  async refreshFeed(username: string, name: string): Promise<void> {
    const feeds = await this.#userFeeds(username, false);
    if (!feeds.some(([existing]) => existing === name)) throw notFound('Flux introuvable');
    await this.#qbt.rssRefreshItem(feedPath(username, name));
  }

  /** URL de téléchargement d'un article (lien magnet ou .torrent), marqué comme lu. */
  async articleUrl(username: string, feedName: string, articleId: string): Promise<string> {
    const feed = (await this.#userFeeds(username, true)).find(([name]) => name === feedName)?.[1];
    const article = feed?.articles?.find((a) => a.id === articleId);
    const url = article ? toArticle(article).url : null;
    if (!url) throw notFound('Article introuvable ou sans lien de téléchargement');
    await this.#qbt.rssMarkAsRead(feedPath(username, feedName), articleId).catch(() => undefined);
    return url;
  }

  async saveRule(
    username: string,
    name: string,
    input: RssRuleInput,
    target: { category: string; savePath: string },
  ): Promise<void> {
    assertName(name, 'rule');
    assertPattern(input.mustContain, input.useRegex);
    assertPattern(input.mustNotContain, input.useRegex);
    const feeds = await this.#userFeeds(username, false);
    const urls = input.feeds.map((feedName) => {
      const feed = feeds.find(([existing]) => existing === feedName)?.[1];
      if (!feed) throw badRequest(`Flux introuvable : ${feedName}`, 'INVALID_FEED');
      return feed.url;
    });
    await this.#qbt.rssSetRule(ruleKey(username, name), {
      enabled: input.enabled,
      mustContain: input.mustContain,
      mustNotContain: input.mustNotContain,
      useRegex: input.useRegex,
      episodeFilter: input.episodeFilter,
      smartFilter: input.smartFilter,
      affectedFeeds: urls,
      // Format qBittorrent 5 (torrentParams) et champs historiques pour les versions 4.x.
      torrentParams: {
        category: target.category,
        save_path: target.savePath,
        use_auto_tmm: false,
        stopped: input.addPaused,
      },
      assignedCategory: target.category,
      savePath: target.savePath,
      addPaused: input.addPaused,
    });
  }

  async removeRule(username: string, name: string): Promise<void> {
    const rules = await this.#userRules(username);
    if (!rules.some(([existing]) => existing === name)) throw notFound('Règle introuvable');
    await this.#qbt.rssRemoveRule(ruleKey(username, name));
  }

  /** Titres des articles déjà présents qui correspondent à la règle. */
  async matches(username: string, name: string): Promise<string[]> {
    const rules = await this.#userRules(username);
    if (!rules.some(([existing]) => existing === name)) throw notFound('Règle introuvable');
    const result = await this.#qbt.rssMatchingArticles(ruleKey(username, name));
    return [...new Set(Object.values(result).flat())].slice(0, 100);
  }

  /** Désactive les règles actives d'un utilisateur ; renvoie leur nombre. */
  async disableRules(username: string): Promise<number> {
    let count = 0;
    for (const [name, rule] of await this.#userRules(username)) {
      if (!rule.enabled) continue;
      await this.#qbt.rssSetRule(ruleKey(username, name), { ...rule, enabled: false });
      count += 1;
    }
    return count;
  }

  /** Supprime tous les flux et règles d'un utilisateur (suppression du compte). */
  async removeUser(username: string): Promise<void> {
    for (const [name] of await this.#userRules(username)) await this.#qbt.rssRemoveRule(ruleKey(username, name));
    await this.#qbt.rssRemoveItem(userFolder(username)).catch(() => undefined);
  }

  /**
   * Garde-fou du quota : les règles d'un utilisateur qui a atteint son quota sont désactivées
   * (un ajout automatique contournerait sinon la vérification faite à l'ajout manuel).
   */
  startQuotaGuard(log: FastifyBaseLogger, overQuotaUsers: () => string[], intervalMs = 60_000): () => void {
    const timer = setInterval(() => {
      void (async () => {
        for (const username of overQuotaUsers()) {
          const disabled = await this.disableRules(username);
          if (disabled) log.info({ user: username, rules: disabled }, 'Règles RSS désactivées : quota atteint');
        }
      })().catch((error: unknown) => log.warn({ err: error }, 'Garde-fou RSS du quota'));
    }, intervalMs);
    timer.unref();
    return () => clearInterval(timer);
  }
}
