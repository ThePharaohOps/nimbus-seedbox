import { badRequest, conflict, notFound } from '../errors.ts';
import { UnsafeUrlError, assertPublicUrl } from '../lib/safe-fetch.ts';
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
 * - les règles s'appellent `nimbus:<utilisateur>:<nom>`.
 *
 * qBittorrent lit les flux et calcule les correspondances des règles, mais ne télécharge
 * rien lui-même (son téléchargeur automatique est désactivé) : c'est le panneau qui ajoute
 * les articles retenus (voir rss-downloader.ts), après avoir vérifié chaque lien. Sinon,
 * un flux malveillant pourrait faire contacter le réseau interne par qBittorrent (SSRF).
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

/** Réglages du filtre intelligent d'épisodes, repris de qBittorrent. */
export interface SmartSettings {
  regex: RegExp | null;
  downloadRepacks: boolean;
}

/** Article à ajouter pour le compte d'une règle (téléchargement automatique). */
export interface PendingDownload {
  rule: string;
  feed: string;
  article: RssArticle & { url: string };
  addPaused: boolean;
  /** Épisodes à mémoriser dans la règle une fois l'article ajouté (filtre intelligent). */
  episodes: string[];
}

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

/** Date au format RFC 2822, celui que qBittorrent attend pour `lastMatch`. */
const rfc2822 = (ms: number) => new Date(ms).toUTCString().replace(/GMT$/, '+0000');

const isFeed = (node: QbtRssTree | QbtRssFeed): node is QbtRssFeed =>
  typeof (node as QbtRssFeed).uid === 'string' && typeof (node as QbtRssFeed).url === 'string';

function toArticle(article: QbtRssArticle): RssArticle {
  // torrentURL : lien du .torrent ou lien magnet ; à défaut, le lien de l'article (certains
  // flux n'en ont pas d'autre, ex. download.php?id=…). Il est vérifié avant tout ajout, et
  // un contenu qui n'est pas un .torrent est refusé.
  const link = article.link && /^(?:magnet:\?|https?:\/\/)/i.test(article.link) ? article.link : null;
  return {
    id: article.id,
    title: article.title || article.id,
    date: parseDate(article.date),
    url: article.torrentURL || link,
    isRead: article.isRead === true,
  };
}

/** Identifiant d'épisode, calculé comme qBittorrent (captures jointes par « x », nombres normalisés). */
export function episodeName(title: string, regex: RegExp | null): string {
  const match = regex?.exec(title);
  if (!match) return '';
  return match
    .slice(1)
    .filter((capture): capture is string => Boolean(capture))
    .map((capture) => (/^[+-]?\d+$/.test(capture) ? String(Number.parseInt(capture, 10)) : capture))
    .join('x');
}

/**
 * Filtre intelligent d'épisodes (même logique que qBittorrent) : un épisode n'est téléchargé
 * qu'une fois, sauf ses éditions REPACK ou PROPER si qBittorrent les accepte.
 */
export function smartEpisode(
  title: string,
  previous: ReadonlySet<string>,
  smart: SmartSettings,
): { allowed: boolean; episodes: string[] } {
  const episode = episodeName(title, smart.regex);
  if (!episode) return { allowed: true, episodes: [] };
  if (!previous.has(episode)) return { allowed: true, episodes: [episode] };
  const repack = /repack/i.test(title);
  const proper = /proper/i.test(title);
  if (!smart.downloadRepacks || (!repack && !proper)) return { allowed: false, episodes: [] };
  const full = `${episode}${repack ? '-REPACK' : ''}${proper ? '-PROPER' : ''}`;
  if (previous.has(full)) return { allowed: false, episodes: [] };
  return {
    allowed: true,
    episodes: repack && proper ? [full, `${episode}-REPACK`, `${episode}-PROPER`] : [full],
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

  /**
   * Active la lecture des flux, mais pas le téléchargeur automatique de qBittorrent : il
   * suivrait les liens des articles sans contrôle (appelé à chaque connexion).
   */
  enable(): Promise<void> {
    return this.#qbt.setPreferences({ rss_processing_enabled: true, rss_auto_downloading_enabled: false });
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
    try {
      await assertPublicUrl(url);
    } catch (error) {
      if (error instanceof UnsafeUrlError) throw badRequest(`Flux refusé : ${error.message}`, 'INVALID_FEED');
      throw error;
    }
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

  /** Lien de téléchargement d'un article (lien magnet ou .torrent). */
  async articleUrl(username: string, feedName: string, articleId: string): Promise<string> {
    const feed = (await this.#userFeeds(username, true)).find(([name]) => name === feedName)?.[1];
    const article = feed?.articles?.find((a) => a.id === articleId);
    const url = article ? toArticle(article).url : null;
    if (!url) throw notFound('Article introuvable ou sans lien de téléchargement');
    return url;
  }

  /** Marque un article comme lu (il ne sera plus proposé au téléchargement automatique). */
  markRead(username: string, feedName: string, articleId: string): Promise<void> {
    return this.#qbt.rssMarkAsRead(feedPath(username, feedName), articleId).catch(() => undefined);
  }

  /**
   * Crée (`create`) ou modifie une règle. À la modification, l'historique tenu par
   * qBittorrent (épisodes déjà téléchargés, dernier ajout) est conservé.
   */
  async saveRule(username: string, name: string, input: RssRuleInput, create: boolean): Promise<void> {
    assertName(name, 'rule');
    assertPattern(input.mustContain, input.useRegex);
    assertPattern(input.mustNotContain, input.useRegex);
    const [feeds, rules] = await Promise.all([this.#userFeeds(username, false), this.#userRules(username)]);
    const existing = rules.find(([ruleName]) => ruleName === name)?.[1];
    if (create && existing) throw conflict('Une règle porte déjà ce nom');
    if (!create && !existing) throw notFound('Règle introuvable');
    const urls = input.feeds.map((feedName) => {
      const feed = feeds.find(([found]) => found === feedName)?.[1];
      if (!feed) throw badRequest(`Flux introuvable : ${feedName}`, 'INVALID_FEED');
      return feed.url;
    });
    await this.#qbt.rssSetRule(ruleKey(username, name), {
      ...existing,
      enabled: input.enabled,
      mustContain: input.mustContain,
      mustNotContain: input.mustNotContain,
      useRegex: input.useRegex,
      episodeFilter: input.episodeFilter,
      smartFilter: input.smartFilter,
      affectedFeeds: urls,
      // Les torrents sont ajoutés par le panneau (catégorie et dossier de l'utilisateur) :
      // seule l'option « en pause » est utile ici.
      addPaused: input.addPaused,
      torrentParams: { ...existing?.torrentParams, stopped: input.addPaused },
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

  /** La règle existe-t-elle et est-elle toujours active ? */
  async ruleEnabled(username: string, name: string): Promise<boolean> {
    const rules = await this.#qbt.rssRules();
    return rules[ruleKey(username, name)]?.enabled === true;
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

  // --- Téléchargement automatique ------------------------------------------------------

  /** Réglages du filtre intelligent d'épisodes, lus dans qBittorrent. */
  async smartSettings(): Promise<SmartSettings> {
    const prefs = await this.#qbt.preferences();
    const filters = String(prefs.rss_smart_episode_filters ?? '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    let regex: RegExp | null = null;
    try {
      regex = filters.length ? new RegExp(filters.join('|'), 'i') : null;
    } catch {
      regex = null; // expression propre à qBittorrent non reconnue : pas de dédoublonnage
    }
    return { regex, downloadRepacks: prefs.rss_download_repack_proper_episodes !== false };
  }

  /**
   * Articles non lus qui correspondent aux règles actives d'un utilisateur (correspondances
   * calculées par qBittorrent), dédoublonnés et filtrés par épisode, du plus ancien au plus récent.
   */
  async pending(username: string, smart: SmartSettings): Promise<PendingDownload[]> {
    const rules = (await this.#userRules(username)).filter(([, rule]) => rule.enabled);
    if (rules.length === 0) return [];
    const feeds = new Map(await this.#userFeeds(username, true));
    const nameByUrl = new Map([...feeds].map(([name, feed]) => [feed.url, name]));
    const taken = new Set<string>();
    const result: PendingDownload[] = [];
    for (const [ruleName, rule] of rules) {
      const matching = await this.#qbt.rssMatchingArticles(ruleKey(username, ruleName));
      const previous = new Set(rule.previouslyMatchedEpisodes ?? []);
      const ownFeeds = new Set((rule.affectedFeeds ?? []).flatMap((url) => nameByUrl.get(url) ?? []));
      for (const [feedName, titles] of Object.entries(matching)) {
        // qBittorrent indexe par nom de flux : seuls les flux de l'utilisateur visés par la règle.
        const feed = ownFeeds.has(feedName) ? feeds.get(feedName) : undefined;
        if (!feed) continue;
        const wanted = new Set(titles);
        const articles = (feed.articles ?? [])
          .map(toArticle)
          .filter((a): a is RssArticle & { url: string } => !a.isRead && a.url !== null && wanted.has(a.title))
          .sort((a, b) => (a.date ?? 0) - (b.date ?? 0));
        for (const article of articles) {
          const key = `${feedName}${SEP}${article.id}`;
          if (taken.has(key)) continue;
          const decision = rule.smartFilter
            ? smartEpisode(article.title, previous, smart)
            : { allowed: true, episodes: [] };
          if (!decision.allowed) continue;
          for (const episode of decision.episodes) previous.add(episode);
          taken.add(key);
          result.push({
            rule: ruleName,
            feed: feedName,
            article,
            addPaused: rule.torrentParams?.stopped ?? rule.addPaused ?? false,
            episodes: decision.episodes,
          });
        }
      }
    }
    return result;
  }

  /** Après un ajout automatique : article lu, épisodes et date mémorisés dans la règle. */
  async recordDownload(username: string, download: PendingDownload): Promise<void> {
    await this.markRead(username, download.feed, download.article.id);
    const rule = (await this.#userRules(username)).find(([name]) => name === download.rule)?.[1];
    if (!rule) return;
    await this.#qbt.rssSetRule(ruleKey(username, download.rule), {
      ...rule,
      previouslyMatchedEpisodes: [...new Set([...(rule.previouslyMatchedEpisodes ?? []), ...download.episodes])],
      lastMatch: rfc2822(download.article.date ?? Date.now()),
    });
  }
}
