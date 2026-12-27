import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, KeyRound, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '../../components/ui/button.tsx';
import { Code, CodeBlock } from '../../components/ui/code.tsx';
import { useConfirm } from '../../components/ui/confirm.tsx';
import { CopyButton } from '../../components/ui/copy.tsx';
import { Badge, Banner, Skeleton } from '../../components/ui/feedback.tsx';
import { Checkbox, Field, Input, PasswordInput, Select } from '../../components/ui/form.tsx';
import { Modal } from '../../components/ui/modal.tsx';
import { Panel } from '../../components/ui/panel.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { formatDate, relativeTime } from '../../lib/format.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';
import { queryKeys, useMe } from '../../lib/queries.ts';
import type { ApiToken, TokenScope } from '../../lib/types.ts';
import { MediaLibraryPanel } from './MediaLibraryPanel.tsx';

const EXPIRY_CHOICES = ['30', '90', '365', 'never'] as const;
type Expiry = (typeof EXPIRY_CHOICES)[number];

const messages = defineMessages({
  fr: {
    tokens: 'Jetons d’accès',
    tokensText:
      'Un jeton permet à un programme (Sonarr, Radarr, Prometheus…) d’utiliser votre compte sans votre mot de passe. Il n’agit que sur vos torrents et se révoque à tout moment.',
    newToken: 'Nouveau jeton',
    noTokens: 'Aucun jeton pour le moment.',
    scope: { torrents: 'Applications', metrics: 'Métriques' } satisfies Record<TokenScope, string>,
    createdOn: (date: string) => `Créé le ${date}`,
    usedWhen: (when: string, ip: string | null) => `utilisé ${when}${ip ? ` depuis ${ip}` : ''}`,
    neverUsed: 'jamais utilisé',
    expiresOn: (date: string) => `expire le ${date}`,
    noExpiry: 'sans expiration',
    expired: 'Expiré',
    revoke: 'Révoquer',
    revokeTitle: (name: string) => `Révoquer le jeton « ${name} » ?`,
    revokeText: 'Les programmes qui l’utilisent perdront aussitôt l’accès.',
    revoked: 'Jeton révoqué',
    actionFailed: 'Action impossible',
    // Création
    createTitle: 'Nouveau jeton d’accès',
    createText: 'Donnez-lui le nom du programme qui va l’utiliser, pour le reconnaître plus tard.',
    name: 'Nom',
    namePlaceholder: 'Sonarr',
    usages: 'Usages',
    usageTorrents: 'Applications compatibles qBittorrent',
    usageTorrentsHint: 'Sonarr, Radarr, Prowlarr, Lidarr… : vos torrents uniquement.',
    usageMetrics: 'Métriques Prometheus',
    usageMetricsHint: 'Statistiques de toute la seedbox, sans noms de fichiers ni adresses IP.',
    expiry: 'Validité',
    expiryChoice: { '30': '30 jours', '90': '90 jours', '365': '1 an', never: 'Sans expiration' } satisfies Record<
      Expiry,
      string
    >,
    password: 'Votre mot de passe',
    passwordHint: 'Un jeton donne un accès durable : votre mot de passe est redemandé.',
    create: 'Créer le jeton',
    createdTitle: 'Copiez votre jeton',
    createdText: 'Il ne sera plus jamais affiché. Si vous le perdez, révoquez-le et créez-en un autre.',
    copyToken: 'Copier le jeton',
    done: 'Terminé',
    // Applications
    compatTitle: 'Connecter Sonarr, Radarr ou Prowlarr',
    compatText:
      'Ajoutez un client de téléchargement de type « qBittorrent » avec ces réglages. Le programme ne verra que vos torrents.',
    client: 'Client',
    host: 'Hôte',
    port: 'Port',
    ssl: 'Utiliser SSL',
    yes: 'Oui',
    no: 'Non',
    urlBase: 'Base d’URL',
    username: 'Nom d’utilisateur',
    passwordField: 'Mot de passe',
    passwordValue: 'un jeton « Applications »',
    categoryTitle: 'Catégories',
    categoryText: (example: ReactNode) => (
      <>Gardez une catégorie par programme ({example}…) : Nimbus la crée dans un sous-dossier de votre espace.</>
    ),
    pathsTitle: 'Chemins des fichiers',
    pathsText: (path: ReactNode) => (
      <>
        qBittorrent enregistre vos téléchargements dans {path}. Si le programme voit ce dossier sous un autre chemin,
        ajoutez une correspondance (« Remote Path Mappings » dans ses paramètres).
      </>
    ),
    // Métriques
    metricsTitle: 'Métriques Prometheus',
    metricsText:
      'Débits, torrents, espace disque et comptes, au format Prometheus. Créez un jeton « Métriques », puis ajoutez cette collecte à Prometheus.',
    metricsUrl: 'Adresse',
    grafana: (file: ReactNode) => <>Un tableau de bord Grafana prêt à importer est fourni : {file}.</>,
  },
  en: {
    tokens: 'Access tokens',
    tokensText:
      'A token lets a program (Sonarr, Radarr, Prometheus…) use your account without your password. It only acts on your torrents and can be revoked at any time.',
    newToken: 'New token',
    noTokens: 'No tokens yet.',
    scope: { torrents: 'Applications', metrics: 'Metrics' } satisfies Record<TokenScope, string>,
    createdOn: (date: string) => `Created on ${date}`,
    usedWhen: (when: string, ip: string | null) => `used ${when}${ip ? ` from ${ip}` : ''}`,
    neverUsed: 'never used',
    expiresOn: (date: string) => `expires on ${date}`,
    noExpiry: 'no expiry',
    expired: 'Expired',
    revoke: 'Revoke',
    revokeTitle: (name: string) => `Revoke the token “${name}”?`,
    revokeText: 'Programs using it will lose access immediately.',
    revoked: 'Token revoked',
    actionFailed: 'Action failed',
    createTitle: 'New access token',
    createText: 'Name it after the program that will use it, so you can recognise it later.',
    name: 'Name',
    namePlaceholder: 'Sonarr',
    usages: 'Usages',
    usageTorrents: 'qBittorrent-compatible applications',
    usageTorrentsHint: 'Sonarr, Radarr, Prowlarr, Lidarr…: your torrents only.',
    usageMetrics: 'Prometheus metrics',
    usageMetricsHint: 'Statistics for the whole seedbox, without file names or IP addresses.',
    expiry: 'Validity',
    expiryChoice: { '30': '30 days', '90': '90 days', '365': '1 year', never: 'No expiry' } satisfies Record<
      Expiry,
      string
    >,
    password: 'Your password',
    passwordHint: 'A token grants lasting access, so your password is required.',
    create: 'Create token',
    createdTitle: 'Copy your token',
    createdText: 'It will never be shown again. If you lose it, revoke it and create a new one.',
    copyToken: 'Copy token',
    done: 'Done',
    compatTitle: 'Connect Sonarr, Radarr or Prowlarr',
    compatText: 'Add a “qBittorrent” download client with these settings. The program will only see your torrents.',
    client: 'Client',
    host: 'Host',
    port: 'Port',
    ssl: 'Use SSL',
    yes: 'Yes',
    no: 'No',
    urlBase: 'URL base',
    username: 'Username',
    passwordField: 'Password',
    passwordValue: 'an “Applications” token',
    categoryTitle: 'Categories',
    categoryText: (example: ReactNode) => (
      <>Keep one category per program ({example}…): Nimbus creates it in a subfolder of your space.</>
    ),
    pathsTitle: 'File paths',
    pathsText: (path: ReactNode) => (
      <>
        qBittorrent saves your downloads in {path}. If the program sees this folder under another path, add a mapping
        (“Remote Path Mappings” in its settings).
      </>
    ),
    metricsTitle: 'Prometheus metrics',
    metricsText:
      'Speeds, torrents, disk space and accounts, in the Prometheus format. Create a “Metrics” token, then add this scrape job to Prometheus.',
    metricsUrl: 'Address',
    grafana: (file: ReactNode) => <>A ready-to-import Grafana dashboard is provided: {file}.</>,
  },
});

export function ApplicationsPage() {
  const { data: me } = useMe();
  const { data, isLoading } = useQuery({ queryKey: queryKeys.apiTokens, queryFn: api.apiTokens });
  const admin = me?.user.role === 'admin';
  return (
    <div className="space-y-6">
      <TokensPanel tokens={data?.tokens} loading={isLoading} admin={admin} />
      {me && data && <CompatGuide username={me.user.username} {...data.compat} />}
      {admin && <MediaLibraryPanel />}
      {admin && <MetricsGuide />}
    </div>
  );
}

function TokensPanel({ tokens, loading, admin }: { tokens?: ApiToken[]; loading: boolean; admin: boolean }) {
  const t = useMessages(messages);
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [creating, setCreating] = useState(false);

  const revoke = async (token: ApiToken) => {
    const { confirmed } = await confirm({
      title: t.revokeTitle(token.name),
      message: t.revokeText,
      confirmLabel: t.revoke,
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.revokeApiToken(token.id);
      toast.success(t.revoked);
    } catch (error) {
      toast.error(t.actionFailed, error instanceof ApiError ? error.message : undefined);
    }
    void queryClient.invalidateQueries({ queryKey: queryKeys.apiTokens });
  };

  return (
    <Panel
      title={t.tokens}
      description={t.tokensText}
      padded={false}
      action={
        <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>
          {t.newToken}
        </Button>
      }
    >
      {loading ? (
        <div className="px-5 pb-5 sm:px-6">
          <Skeleton className="h-14" />
        </div>
      ) : tokens?.length ? (
        <ul className="divide-y divide-line border-t border-line">
          {tokens.map((token) => (
            <TokenRow key={token.id} token={token} onRevoke={() => void revoke(token)} />
          ))}
        </ul>
      ) : (
        <p className="border-t border-line px-5 py-4 text-sm text-ink-3 sm:px-6">{t.noTokens}</p>
      )}
      <CreateTokenDialog open={creating} admin={admin} onClose={() => setCreating(false)} />
    </Panel>
  );
}

function TokenRow({ token, onRevoke }: { token: ApiToken; onRevoke: () => void }) {
  const t = useMessages(messages);
  const expired = token.expiresAt !== null && token.expiresAt <= Date.now();
  const usage = token.lastUsedAt ? t.usedWhen(relativeTime(token.lastUsedAt), token.lastUsedIp) : t.neverUsed;
  const expiry = token.expiresAt === null ? t.noExpiry : t.expiresOn(formatDate(token.expiresAt));
  return (
    <li className="flex items-center gap-4 px-5 py-3.5 sm:px-6">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-ink-2 ring-1 ring-line">
        <KeyRound className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
          <span className="min-w-0 truncate">{token.name}</span>
          {token.scopes.map((scope) => (
            <Badge key={scope} tone={scope === 'metrics' ? 'neutral' : 'brand'}>
              {t.scope[scope]}
            </Badge>
          ))}
          {expired && <Badge tone="critical">{t.expired}</Badge>}
        </p>
        <p className="mt-0.5 truncate text-xs text-ink-3">
          {t.createdOn(formatDate(token.createdAt))} · {usage} · {expiry}
        </p>
      </div>
      <Button
        size="sm"
        variant="ghost"
        className="text-critical-ink hover:bg-critical/10 hover:text-critical-ink"
        icon={<Trash2 className="size-4" />}
        onClick={onRevoke}
      >
        {t.revoke}
      </Button>
    </li>
  );
}

function CreateTokenDialog({ open, admin, onClose }: { open: boolean; admin: boolean; onClose: () => void }) {
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<TokenScope[]>(['torrents']);
  const [expiry, setExpiry] = useState<Expiry>('365');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName('');
    setScopes(['torrents']);
    setExpiry('365');
    setPassword('');
    setError(null);
    setCreated(null);
  }, [open]);

  const toggle = (scope: TokenScope, checked: boolean) =>
    setScopes((current) => (checked ? [...current, scope] : current.filter((s) => s !== scope)));

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const { token } = await api.createApiToken({
        name: name.trim(),
        scopes,
        expiresInDays: expiry === 'never' ? null : Number(expiry),
        password,
      });
      setCreated(token);
      void queryClient.invalidateQueries({ queryKey: queryKeys.apiTokens });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.actionFailed);
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    return (
      <Modal
        open={open}
        onClose={onClose}
        width="sm"
        icon={<KeyRound />}
        title={t.createdTitle}
        description={t.createdText}
        footer={
          <Button variant="primary" onClick={onClose}>
            {t.done}
          </Button>
        }
      >
        <div className="flex items-center gap-2">
          <Input readOnly value={created} className="font-mono text-[13px]" onFocus={(e) => e.target.select()} />
          <CopyButton value={created} label={t.copyToken} />
        </div>
      </Modal>
    );
  }

  const usages: { scope: TokenScope; label: string; hint: string }[] = [
    { scope: 'torrents', label: t.usageTorrents, hint: t.usageTorrentsHint },
    ...(admin ? [{ scope: 'metrics' as const, label: t.usageMetrics, hint: t.usageMetricsHint }] : []),
  ];
  const ready = name.trim().length > 0 && scopes.length > 0 && password.length > 0;
  return (
    <Modal
      open={open}
      onClose={onClose}
      locked={busy}
      width="sm"
      icon={<KeyRound />}
      title={t.createTitle}
      description={t.createText}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {c.cancel}
          </Button>
          <Button variant="primary" onClick={submit} loading={busy} disabled={!ready}>
            {t.create}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Banner tone="critical">{error}</Banner>}
        <Field label={t.name}>
          {(id) => (
            <Input
              id={id}
              value={name}
              maxLength={60}
              placeholder={t.namePlaceholder}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          )}
        </Field>
        <fieldset className="space-y-2.5">
          <legend className="mb-1.5 text-[13px] font-medium text-ink-2">{t.usages}</legend>
          {usages.map(({ scope, label, hint }) => (
            <label key={scope} className="flex items-start gap-3">
              <Checkbox
                className="mt-0.5"
                checked={scopes.includes(scope)}
                onChange={(e) => toggle(scope, e.target.checked)}
              />
              <span>
                <span className="block text-sm font-medium text-ink">{label}</span>
                <span className="block text-[13px] text-ink-3">{hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <Field label={t.expiry}>
          {(id) => (
            <Select id={id} value={expiry} onChange={(e) => setExpiry(e.target.value as Expiry)}>
              {EXPIRY_CHOICES.map((choice) => (
                <option key={choice} value={choice}>
                  {t.expiryChoice[choice]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t.password} hint={t.passwordHint}>
          {(id, describedBy) => (
            <PasswordInput
              id={id}
              aria-describedby={describedBy}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && ready && void submit()}
              autoComplete="current-password"
            />
          )}
        </Field>
      </div>
    </Modal>
  );
}

/** Réglage à recopier dans un autre programme : libellé, valeur, bouton de copie. */
function Setting({ label, value, copy = true }: { label: string; value: string; copy?: boolean }) {
  return (
    <div className="flex items-center gap-3 px-5 py-2.5 sm:px-6">
      <dt className="w-36 shrink-0 text-[13px] text-ink-3">{label}</dt>
      <dd className="min-w-0 flex-1 truncate font-mono text-[13px] text-ink">{value}</dd>
      {copy && <CopyButton value={value} compact />}
    </div>
  );
}

function CompatGuide({ username, basePath, savePath }: { username: string; basePath: string; savePath: string }) {
  const t = useMessages(messages);
  const { protocol, hostname, port } = window.location;
  const ssl = protocol === 'https:';
  return (
    <Panel title={t.compatTitle} description={t.compatText} padded={false}>
      <dl className="divide-y divide-line border-y border-line">
        <Setting label={t.client} value="qBittorrent" copy={false} />
        <Setting label={t.host} value={hostname} />
        <Setting label={t.port} value={port || (ssl ? '443' : '80')} />
        <Setting label={t.ssl} value={ssl ? t.yes : t.no} copy={false} />
        <Setting label={t.urlBase} value={basePath} />
        <Setting label={t.username} value={username} />
        <Setting label={t.passwordField} value={t.passwordValue} copy={false} />
      </dl>
      <div className="space-y-3 px-5 py-4 text-[13px] text-ink-2 sm:px-6">
        <p>
          <span className="font-medium text-ink">{t.categoryTitle} · </span>
          {t.categoryText(
            <>
              <Code>tv</Code>, <Code>movies</Code>
            </>,
          )}
        </p>
        <p>
          <span className="font-medium text-ink">{t.pathsTitle} · </span>
          {t.pathsText(<Code>{savePath}</Code>)}
        </p>
      </div>
    </Panel>
  );
}

function MetricsGuide() {
  const t = useMessages(messages);
  const { protocol, host, origin } = window.location;
  const url = `${origin}/metrics`;
  const config = [
    'scrape_configs:',
    '  - job_name: nimbus',
    `    scheme: ${protocol.replace(':', '')}`,
    '    metrics_path: /metrics',
    '    authorization:',
    '      type: Bearer',
    '      credentials_file: /etc/prometheus/nimbus-token',
    '    static_configs:',
    `      - targets: ['${host}']`,
  ].join('\n');
  return (
    <Panel title={t.metricsTitle} description={t.metricsText}>
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <span className="text-[13px] text-ink-3">{t.metricsUrl}</span>
          <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-ink">{url}</span>
          <CopyButton value={url} compact />
        </div>
        <CodeBlock value={config} />
        <p className="flex items-start gap-2 text-[13px] text-ink-3">
          <Activity className="mt-0.5 size-4 shrink-0" />
          <span>{t.grafana(<Code>deploy/grafana/nimbus-dashboard.json</Code>)}</span>
        </p>
      </div>
    </Panel>
  );
}
