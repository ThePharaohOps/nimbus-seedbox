import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Download,
  Ellipsis,
  ListChecks,
  Pencil,
  Plus,
  RefreshCw,
  Rss,
  Trash2,
  TriangleAlert,
  Wand2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { PageHeader } from '../components/layout/AppShell.tsx';
import { Button, IconButton } from '../components/ui/button.tsx';
import { useConfirm } from '../components/ui/confirm.tsx';
import { Badge, Banner, EmptyState, Skeleton, Spinner } from '../components/ui/feedback.tsx';
import { Checkbox, Field, Input, Switch } from '../components/ui/form.tsx';
import { Menu } from '../components/ui/menu.tsx';
import { Modal } from '../components/ui/modal.tsx';
import { Panel } from '../components/ui/panel.tsx';
import { useToast } from '../components/ui/toast.tsx';
import { ApiError, api } from '../lib/api.ts';
import { cn } from '../lib/cn.ts';
import { formatDate, relativeTime } from '../lib/format.ts';
import { defineMessages, useMessages } from '../lib/i18n.tsx';
import { commonMessages } from '../lib/messages.ts';
import { queryKeys } from '../lib/queries.ts';
import type { RssFeed, RssRule, RssRuleInput } from '../lib/types.ts';

const messages = defineMessages({
  fr: {
    title: 'RSS',
    subtitle: 'Suivez des flux et laissez Nimbus télécharger automatiquement ce qui vous intéresse.',
    addFeed: 'Ajouter un flux',
    newRule: 'Nouvelle règle',
    quota: 'Quota atteint : les règles automatiques sont désactivées',
    quotaText: 'Libérez de l’espace pour les réactiver. Les ajouts manuels restent refusés jusque-là.',
    feeds: 'Flux',
    noFeeds: 'Aucun flux',
    noFeedsText: 'Ajoutez l’adresse d’un flux RSS de torrents (site de distributions, tracker…).',
    loading: 'Chargement…',
    feedError: 'Erreur de lecture',
    articlesCount: (n: number) => `${n} article${n > 1 ? 's' : ''}`,
    updated: (when: string) => `mis à jour ${when}`,
    refresh: 'Actualiser',
    remove: 'Supprimer…',
    actions: (name: string) => `Actions pour ${name}`,
    articles: 'Articles',
    selectFeed: 'Choisissez un flux pour voir ses articles.',
    noArticles: 'Aucun article pour le moment',
    noArticlesText: 'Le flux est lu toutes les 30 minutes ; actualisez-le pour forcer une lecture.',
    download: 'Télécharger',
    noLink: 'Sans lien',
    added: 'Ajouté à vos torrents',
    addFailed: 'Ajout impossible',
    rules: 'Téléchargement automatique',
    rulesText: 'Chaque nouvel article qui correspond à une règle active est ajouté à vos torrents.',
    noRules: 'Aucune règle',
    noRulesText: 'Créez une règle pour télécharger automatiquement, par exemple, chaque nouvelle version d’Ubuntu.',
    contains: (v: string) => `contient « ${v} »`,
    excludes: (v: string) => `exclut « ${v} »`,
    regex: 'regex',
    onFeeds: (names: string) => `sur ${names}`,
    noFeedSelected: 'aucun flux choisi',
    lastMatch: (when: string) => `dernier ajout ${when}`,
    enable: (name: string) => `Activer ${name}`,
    edit: 'Modifier',
    matches: 'Correspondances',
    removeFeedTitle: (name: string) => `Supprimer le flux « ${name} » ?`,
    removeFeedText: 'Les règles qui l’utilisent ne le surveilleront plus. Les torrents déjà ajoutés sont conservés.',
    removeRuleTitle: (name: string) => `Supprimer la règle « ${name} » ?`,
    removeRuleText: 'Plus aucun téléchargement automatique ne sera fait par cette règle.',
    removeConfirm: 'Supprimer',
    feedAdded: 'Flux ajouté',
    feedAddedText: 'Ses articles apparaîtront dans quelques secondes.',
    feedRemoved: 'Flux supprimé',
    ruleSaved: 'Règle enregistrée',
    ruleRemoved: 'Règle supprimée',
    actionFailed: 'Action impossible',
    feedName: 'Nom',
    feedNameHint: 'Pour vous y retrouver, par exemple « Distributions ».',
    feedUrl: 'Adresse du flux',
    feedUrlHint: 'Adresse http(s) publique d’un flux RSS ou Atom.',
    add: 'Ajouter',
    ruleTitleNew: 'Nouvelle règle',
    ruleTitleEdit: (name: string) => `Modifier « ${name} »`,
    ruleName: 'Nom de la règle',
    ruleFeeds: 'Flux surveillés',
    ruleNoFeeds: 'Ajoutez d’abord un flux.',
    mustContain: 'Doit contenir',
    mustContainHint: 'Mots séparés par des espaces (tous requis), « | » pour « ou », « * » et « ? » comme jokers.',
    mustNotContain: 'Ne doit pas contenir',
    useRegex: 'Expressions régulières',
    useRegexText: 'Les deux champs ci-dessus sont lus comme des expressions régulières.',
    smartFilter: 'Filtre intelligent d’épisodes',
    smartFilterText: 'Ne télécharge qu’une fois chaque épisode (S01E02, 1x02…), même s’il est publié plusieurs fois.',
    episodeFilter: 'Filtre d’épisodes (facultatif)',
    episodeFilterHint: 'Exemple : 1x01-; pour toute la saison 1 à partir de l’épisode 1.',
    addPaused: 'Ajouter en pause',
    enabled: 'Règle active',
    enabledText:
      'Les articles qui correspondent sont ajoutés à vos torrents, y compris ceux déjà présents et non lus. Les flux sont vérifiés toutes les 2 minutes.',
    save: 'Enregistrer',
    matchesTitle: (name: string) => `Articles correspondant à « ${name} »`,
    matchesText: 'Parmi les articles déjà présents dans les flux surveillés.',
    noMatches: 'Aucun article ne correspond pour le moment.',
  },
  en: {
    title: 'RSS',
    subtitle: 'Follow feeds and let Nimbus automatically download what interests you.',
    addFeed: 'Add a feed',
    newRule: 'New rule',
    quota: 'Quota reached: automatic rules are disabled',
    quotaText: 'Free up space to enable them again. Manual additions are refused until then.',
    feeds: 'Feeds',
    noFeeds: 'No feeds',
    noFeedsText: 'Add the address of a torrent RSS feed (a distribution site, a tracker…).',
    loading: 'Loading…',
    feedError: 'Read error',
    articlesCount: (n: number) => `${n} article${n === 1 ? '' : 's'}`,
    updated: (when: string) => `updated ${when}`,
    refresh: 'Refresh',
    remove: 'Delete…',
    actions: (name: string) => `Actions for ${name}`,
    articles: 'Articles',
    selectFeed: 'Choose a feed to see its articles.',
    noArticles: 'No articles yet',
    noArticlesText: 'The feed is read every 30 minutes; refresh it to read it now.',
    download: 'Download',
    noLink: 'No link',
    added: 'Added to your torrents',
    addFailed: 'Could not add',
    rules: 'Automatic download',
    rulesText: 'Every new article that matches an active rule is added to your torrents.',
    noRules: 'No rules',
    noRulesText: 'Create a rule to download automatically, for example, every new Ubuntu release.',
    contains: (v: string) => `contains “${v}”`,
    excludes: (v: string) => `excludes “${v}”`,
    regex: 'regex',
    onFeeds: (names: string) => `on ${names}`,
    noFeedSelected: 'no feed selected',
    lastMatch: (when: string) => `last added ${when}`,
    enable: (name: string) => `Enable ${name}`,
    edit: 'Edit',
    matches: 'Matches',
    removeFeedTitle: (name: string) => `Delete the “${name}” feed?`,
    removeFeedText: 'Rules using it will stop watching it. Torrents already added are kept.',
    removeRuleTitle: (name: string) => `Delete the “${name}” rule?`,
    removeRuleText: 'This rule will no longer download anything automatically.',
    removeConfirm: 'Delete',
    feedAdded: 'Feed added',
    feedAddedText: 'Its articles will show up in a few seconds.',
    feedRemoved: 'Feed deleted',
    ruleSaved: 'Rule saved',
    ruleRemoved: 'Rule deleted',
    actionFailed: 'Action failed',
    feedName: 'Name',
    feedNameHint: 'To find your way around, for example “Distributions”.',
    feedUrl: 'Feed address',
    feedUrlHint: 'Public http(s) address of an RSS or Atom feed.',
    add: 'Add',
    ruleTitleNew: 'New rule',
    ruleTitleEdit: (name: string) => `Edit “${name}”`,
    ruleName: 'Rule name',
    ruleFeeds: 'Watched feeds',
    ruleNoFeeds: 'Add a feed first.',
    mustContain: 'Must contain',
    mustContainHint: 'Words separated by spaces (all required), “|” for “or”, “*” and “?” as wildcards.',
    mustNotContain: 'Must not contain',
    useRegex: 'Regular expressions',
    useRegexText: 'Both fields above are read as regular expressions.',
    smartFilter: 'Smart episode filter',
    smartFilterText: 'Downloads each episode (S01E02, 1x02…) only once, even if it is published several times.',
    episodeFilter: 'Episode filter (optional)',
    episodeFilterHint: 'Example: 1x01-; for all of season 1 from episode 1.',
    addPaused: 'Add paused',
    enabled: 'Rule enabled',
    enabledText:
      'Matching articles are added to your torrents, including unread ones already in the feeds. Feeds are checked every 2 minutes.',
    save: 'Save',
    matchesTitle: (name: string) => `Articles matching “${name}”`,
    matchesText: 'Among the articles already in the watched feeds.',
    noMatches: 'No article matches yet.',
  },
});

const EMPTY_RULE: RssRuleInput = {
  enabled: true,
  mustContain: '',
  mustNotContain: '',
  useRegex: false,
  episodeFilter: '',
  smartFilter: false,
  feeds: [],
  addPaused: false,
};

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

const ruleInput = ({ name: _name, lastMatch: _lastMatch, ...input }: RssRule): RssRuleInput => input;

export function RssPage() {
  const t = useMessages(messages);
  const toast = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: queryKeys.rss,
    queryFn: api.rss,
    // Rafraîchi plus souvent tant qu'un flux est en cours de lecture (ajout récent).
    refetchInterval: (query) =>
      query.state.data?.feeds.some((f) => f.isLoading || (!f.title && !f.hasError && f.articles.length === 0))
        ? 3000
        : 30_000,
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [feedOpen, setFeedOpen] = useState(false);
  const [editing, setEditing] = useState<RssRule | 'new' | null>(null);
  const [matchesFor, setMatchesFor] = useState<string | null>(null);

  const feeds = data?.feeds ?? [];
  const rules = data?.rules ?? [];
  const current = feeds.find((f) => f.name === selected) ?? feeds[0] ?? null;
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.rss });

  const run = async (action: () => Promise<unknown>, success: string, description?: string) => {
    try {
      await action();
      toast.success(success, description);
      await refresh();
      return true;
    } catch (error) {
      toast.error(t.actionFailed, error instanceof ApiError ? error.message : undefined);
      return false;
    }
  };

  const removeFeed = async (feed: RssFeed) => {
    const { confirmed } = await confirm({
      title: t.removeFeedTitle(feed.name),
      message: t.removeFeedText,
      confirmLabel: t.removeConfirm,
      danger: true,
    });
    if (confirmed) await run(() => api.removeRssFeed(feed.name), t.feedRemoved);
  };

  const removeRule = async (rule: RssRule) => {
    const { confirmed } = await confirm({
      title: t.removeRuleTitle(rule.name),
      message: t.removeRuleText,
      confirmLabel: t.removeConfirm,
      danger: true,
    });
    if (confirmed) await run(() => api.removeRssRule(rule.name), t.ruleRemoved);
  };

  return (
    <>
      <PageHeader
        title={t.title}
        description={t.subtitle}
        actions={
          <>
            <Button icon={<Plus className="size-4" />} onClick={() => setFeedOpen(true)}>
              {t.addFeed}
            </Button>
            <Button
              variant="primary"
              icon={<Wand2 className="size-4" />}
              onClick={() => setEditing('new')}
              disabled={feeds.length === 0}
            >
              {t.newRule}
            </Button>
          </>
        }
      />

      {data?.quotaReached && (
        <Banner tone="warning" title={t.quota} className="mb-6">
          {t.quotaText}
        </Banner>
      )}

      {isLoading ? (
        <Skeleton className="h-96 rounded-2xl" />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <Panel title={t.feeds} padded={false}>
              {feeds.length === 0 ? (
                <EmptyState icon={<Rss />} title={t.noFeeds} description={t.noFeedsText} className="py-10" />
              ) : (
                <ul className="divide-y divide-line border-t border-line">
                  {feeds.map((feed) => (
                    <li key={feed.name} className="flex items-center gap-2 pr-3">
                      <button
                        type="button"
                        onClick={() => setSelected(feed.name)}
                        aria-current={current?.name === feed.name}
                        className={cn(
                          'min-w-0 flex-1 px-5 py-3 text-left transition-colors hover:bg-surface-2/60',
                          current?.name === feed.name && 'bg-surface-2/60',
                        )}
                      >
                        <span className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium text-ink">{feed.name}</span>
                          {feed.hasError && (
                            <Badge tone="critical" icon={<TriangleAlert className="size-3" />}>
                              {t.feedError}
                            </Badge>
                          )}
                          {feed.isLoading && <Spinner className="size-3.5" />}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-ink-3" title={feed.url}>
                          {hostOf(feed.url)} · {t.articlesCount(feed.articles.length)}
                          {feed.lastBuildDate ? ` · ${t.updated(relativeTime(feed.lastBuildDate))}` : ''}
                        </span>
                      </button>
                      <Menu
                        items={[
                          {
                            label: t.refresh,
                            icon: <RefreshCw />,
                            onSelect: () => void run(() => api.refreshRssFeed(feed.name), t.refresh),
                          },
                          'separator',
                          { label: t.remove, icon: <Trash2 />, onSelect: () => void removeFeed(feed), danger: true },
                        ]}
                        trigger={(props) => (
                          <IconButton label={t.actions(feed.name)} size="sm" {...props}>
                            <Ellipsis className="size-4" />
                          </IconButton>
                        )}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel title={current ? `${t.articles} · ${current.name}` : t.articles} padded={false}>
              {!current ? (
                <p className="border-t border-line px-5 py-10 text-center text-sm text-ink-3">{t.selectFeed}</p>
              ) : current.articles.length === 0 ? (
                <EmptyState
                  icon={current.isLoading ? <Spinner /> : <Rss />}
                  title={current.isLoading ? t.loading : t.noArticles}
                  description={current.isLoading ? undefined : t.noArticlesText}
                  className="py-10"
                />
              ) : (
                <ArticleList feed={current} onAdded={refresh} />
              )}
            </Panel>
          </div>

          <Panel title={t.rules} description={t.rulesText} padded={false}>
            {rules.length === 0 ? (
              <EmptyState icon={<Wand2 />} title={t.noRules} description={t.noRulesText} className="py-10" />
            ) : (
              <ul className="divide-y divide-line border-t border-line">
                {rules.map((rule) => (
                  <li key={rule.name} className="flex items-center gap-4 px-5 py-3.5 sm:px-6">
                    <Switch
                      checked={rule.enabled}
                      onChange={(enabled) =>
                        void run(() => api.saveRssRule(rule.name, { ...ruleInput(rule), enabled }), t.ruleSaved)
                      }
                      label={t.enable(rule.name)}
                      hideLabel
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-ink">{rule.name}</p>
                      <p className="mt-0.5 truncate text-xs text-ink-3">
                        {[
                          rule.mustContain && t.contains(rule.mustContain),
                          rule.mustNotContain && t.excludes(rule.mustNotContain),
                          rule.useRegex && t.regex,
                          rule.feeds.length ? t.onFeeds(rule.feeds.join(', ')) : t.noFeedSelected,
                          rule.lastMatch && t.lastMatch(relativeTime(rule.lastMatch)),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <Menu
                      items={[
                        { label: t.edit, icon: <Pencil />, onSelect: () => setEditing(rule) },
                        { label: t.matches, icon: <ListChecks />, onSelect: () => setMatchesFor(rule.name) },
                        'separator',
                        { label: t.remove, icon: <Trash2 />, onSelect: () => void removeRule(rule), danger: true },
                      ]}
                      trigger={(props) => (
                        <IconButton label={t.actions(rule.name)} size="sm" {...props}>
                          <Ellipsis className="size-4" />
                        </IconButton>
                      )}
                    />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}

      <FeedDialog
        open={feedOpen}
        onClose={() => setFeedOpen(false)}
        onSubmit={async (body) => {
          const ok = await run(() => api.addRssFeed(body), t.feedAdded, t.feedAddedText);
          if (ok) setSelected(body.name);
          return ok;
        }}
      />
      <RuleDialog
        rule={editing}
        feeds={feeds}
        onClose={() => setEditing(null)}
        onSubmit={(name, input) => run(() => api.saveRssRule(name, input, editing === 'new'), t.ruleSaved)}
      />
      <MatchesDialog name={matchesFor} onClose={() => setMatchesFor(null)} />
    </>
  );
}

function ArticleList({ feed, onAdded }: { feed: RssFeed; onAdded: () => void }) {
  const t = useMessages(messages);
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  const download = async (id: string) => {
    setBusy(id);
    try {
      await api.downloadRssArticle(feed.name, id);
      toast.success(t.added);
      onAdded();
    } catch (error) {
      toast.error(t.addFailed, error instanceof ApiError ? error.message : undefined);
    } finally {
      setBusy(null);
    }
  };

  return (
    <ul className="max-h-[28rem] divide-y divide-line overflow-y-auto border-t border-line">
      {feed.articles.map((article) => (
        <li key={article.id} className="flex items-center gap-3 px-5 py-2.5">
          <div className="min-w-0 flex-1">
            <p
              className={cn('truncate text-sm', article.isRead ? 'text-ink-3' : 'font-medium text-ink')}
              title={article.title}
            >
              {article.title}
            </p>
            {article.date && (
              <p className="text-xs text-ink-3" title={formatDate(article.date)}>
                {relativeTime(article.date)}
              </p>
            )}
          </div>
          {article.url ? (
            <Button
              size="sm"
              variant="ghost"
              icon={<Download className="size-4" />}
              loading={busy === article.id}
              disabled={busy !== null}
              onClick={() => download(article.id)}
            >
              {t.download}
            </Button>
          ) : (
            <span className="text-xs text-ink-3">{t.noLink}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

function FeedDialog({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (body: { name: string; url: string }) => Promise<boolean>;
}) {
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName('');
    setUrl('');
  }, [open]);

  const submit = async () => {
    setBusy(true);
    const ok = await onSubmit({ name: name.trim(), url: url.trim() });
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      locked={busy}
      icon={<Rss />}
      title={t.addFeed}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {c.cancel}
          </Button>
          <Button variant="primary" onClick={submit} loading={busy} disabled={!name.trim() || !url.trim()}>
            {t.add}
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && url.trim()) void submit();
        }}
      >
        <Field label={t.feedName} hint={t.feedNameHint}>
          {(id, describedBy) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={64}
              autoFocus
            />
          )}
        </Field>
        <Field label={t.feedUrl} hint={t.feedUrlHint}>
          {(id, describedBy) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://…"
              spellCheck={false}
              className="font-mono text-[13px]"
            />
          )}
        </Field>
        <button type="submit" className="sr-only" tabIndex={-1}>
          {t.add}
        </button>
      </form>
    </Modal>
  );
}

function RuleDialog({
  rule,
  feeds,
  onClose,
  onSubmit,
}: {
  rule: RssRule | 'new' | null;
  feeds: RssFeed[];
  onClose: () => void;
  onSubmit: (name: string, input: RssRuleInput) => Promise<boolean>;
}) {
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
  const editing = rule !== null && rule !== 'new' ? rule : null;
  const [name, setName] = useState('');
  const [input, setInput] = useState<RssRuleInput>(EMPTY_RULE);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (rule === null) return;
    setName(editing?.name ?? '');
    setInput(editing ? ruleInput(editing) : { ...EMPTY_RULE, feeds: feeds.length === 1 ? [feeds[0]!.name] : [] });
    // Réinitialisé à chaque ouverture (la liste des flux sert seulement de valeur initiale).
  }, [rule]);

  const set = (patch: Partial<RssRuleInput>) => setInput((current) => ({ ...current, ...patch }));
  const toggleFeed = (feed: string, checked: boolean) =>
    set({ feeds: checked ? [...input.feeds, feed] : input.feeds.filter((f) => f !== feed) });

  const submit = async () => {
    setBusy(true);
    const ok = await onSubmit(name.trim(), input);
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Modal
      open={rule !== null}
      onClose={onClose}
      locked={busy}
      width="lg"
      icon={<Wand2 />}
      title={editing ? t.ruleTitleEdit(editing.name) : t.ruleTitleNew}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {c.cancel}
          </Button>
          <Button variant="primary" onClick={submit} loading={busy} disabled={!name.trim()}>
            {t.save}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {!editing && (
          <Field label={t.ruleName}>
            {(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} maxLength={64} autoFocus />}
          </Field>
        )}

        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-medium text-ink">{t.ruleFeeds}</legend>
          {feeds.length === 0 ? (
            <p className="text-sm text-ink-3">{t.ruleNoFeeds}</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {feeds.map((feed) => (
                <label
                  key={feed.name}
                  className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-line bg-surface-2/50 px-3 py-2 text-sm text-ink-2"
                >
                  <Checkbox
                    checked={input.feeds.includes(feed.name)}
                    onChange={(e) => toggleFeed(feed.name, e.target.checked)}
                  />
                  <span className="truncate">{feed.name}</span>
                </label>
              ))}
            </div>
          )}
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t.mustContain} hint={input.useRegex ? undefined : t.mustContainHint}>
            {(id, describedBy) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                value={input.mustContain}
                onChange={(e) => set({ mustContain: e.target.value })}
                spellCheck={false}
                className="font-mono text-[13px]"
              />
            )}
          </Field>
          <Field label={t.mustNotContain}>
            {(id) => (
              <Input
                id={id}
                value={input.mustNotContain}
                onChange={(e) => set({ mustNotContain: e.target.value })}
                spellCheck={false}
                className="font-mono text-[13px]"
              />
            )}
          </Field>
        </div>

        <div className="space-y-4 rounded-xl border border-line bg-surface-2/40 p-4">
          <Switch
            checked={input.useRegex}
            onChange={(useRegex) => set({ useRegex })}
            label={t.useRegex}
            description={t.useRegexText}
          />
          <Switch
            checked={input.smartFilter}
            onChange={(smartFilter) => set({ smartFilter })}
            label={t.smartFilter}
            description={t.smartFilterText}
          />
          <Switch checked={input.addPaused} onChange={(addPaused) => set({ addPaused })} label={t.addPaused} />
          <Switch
            checked={input.enabled}
            onChange={(enabled) => set({ enabled })}
            label={t.enabled}
            description={t.enabledText}
          />
        </div>

        <Field label={t.episodeFilter} hint={t.episodeFilterHint}>
          {(id, describedBy) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              value={input.episodeFilter}
              onChange={(e) => set({ episodeFilter: e.target.value })}
              spellCheck={false}
              className="font-mono text-[13px] sm:w-60"
            />
          )}
        </Field>
      </div>
    </Modal>
  );
}

function MatchesDialog({ name, onClose }: { name: string | null; onClose: () => void }) {
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
  const { data, isLoading, error } = useQuery({
    queryKey: [...queryKeys.rss, 'matches', name],
    queryFn: () => api.rssRuleMatches(name!),
    enabled: name !== null,
  });

  return (
    <Modal
      open={name !== null}
      onClose={onClose}
      icon={<ListChecks />}
      title={name ? t.matchesTitle(name) : ''}
      description={t.matchesText}
      footer={
        <Button variant="primary" onClick={onClose}>
          {c.close}
        </Button>
      }
    >
      {isLoading ? (
        <div className="flex justify-center py-6">
          <Spinner />
        </div>
      ) : error ? (
        <Banner tone="critical">{error instanceof ApiError ? error.message : t.actionFailed}</Banner>
      ) : data?.titles.length ? (
        <ul className="max-h-80 divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {data.titles.map((title) => (
            <li key={title} className="truncate px-3.5 py-2 text-sm text-ink-2" title={title}>
              {title}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ink-3">{t.noMatches}</p>
      )}
    </Modal>
  );
}
