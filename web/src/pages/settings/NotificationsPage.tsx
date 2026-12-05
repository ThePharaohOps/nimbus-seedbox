import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Save, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../../components/ui/button.tsx';
import { Banner, Skeleton } from '../../components/ui/feedback.tsx';
import { Checkbox, Field, Input, PasswordInput, Select, Switch } from '../../components/ui/form.tsx';
import { Panel } from '../../components/ui/panel.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';
import { queryKeys } from '../../lib/queries.ts';
import type {
  NotificationChannel,
  NotificationEvent,
  NotificationInput,
  NotificationSettings,
} from '../../lib/types.ts';

const CHANNELS: NotificationChannel[] = ['ntfy', 'discord', 'telegram', 'webhook'];
const EVENTS: NotificationEvent[] = ['torrentCompleted', 'tunnel', 'diskLow', 'loginBlocked'];

const messages = defineMessages({
  fr: {
    title: 'Notifications',
    subtitle: 'Soyez prévenu sur votre téléphone ou votre serveur Discord quand il se passe quelque chose.',
    channel: 'Canal',
    off: 'Désactivées',
    channels: { ntfy: 'ntfy', discord: 'Discord', telegram: 'Telegram', webhook: 'Webhook (JSON)' } as Record<
      NotificationChannel,
      string
    >,
    ntfyUrl: 'URL du sujet ntfy',
    ntfyUrlHint: 'Par exemple https://ntfy.sh/un-nom-difficile-a-deviner, ou votre propre serveur ntfy.',
    ntfyToken: 'Jeton d’accès (facultatif)',
    ntfyTokenHint: 'Seulement si votre sujet est protégé.',
    discordUrl: 'URL du webhook Discord',
    discordUrlHint: 'Salon Discord › Modifier › Intégrations › Webhooks › Copier l’URL.',
    telegramToken: 'Jeton du bot Telegram',
    telegramTokenHint: 'Créé avec @BotFather.',
    telegramChat: 'Identifiant de la conversation',
    telegramChatHint: 'Votre identifiant numérique (via @userinfobot) ou le nom d’un canal (@mon_canal).',
    webhookUrl: 'URL du webhook',
    webhookUrlHint: 'Reçoit un POST JSON : { app, title, message, timestamp }.',
    keepSecret: (hint: string) => `Enregistré (${hint}) : laissez vide pour le conserver`,
    keepToken: 'Enregistré : laissez vide pour le conserver',
    clearToken: 'Supprimer le jeton enregistré',
    events: 'Évènements',
    eventLabels: {
      torrentCompleted: 'Téléchargement terminé',
      tunnel: 'Tunnel WARP coupé ou rétabli',
      diskLow: 'Espace disque faible',
      loginBlocked: 'Connexions bloquées après trop d’échecs',
    } as Record<NotificationEvent, string>,
    eventHints: {
      torrentCompleted: 'Les fins rapprochées sont regroupées en un seul message.',
      tunnel: 'Uniquement avec l’option WARP.',
      diskLow: 'Une seule alerte, jusqu’à ce que l’espace se libère.',
      loginBlocked: 'Signale une tentative d’intrusion probable.',
    } as Record<NotificationEvent, string>,
    threshold: 'Seuil d’alerte (% d’espace libre)',
    saved: 'Notifications enregistrées',
    saveFailed: 'Enregistrement impossible',
    test: 'Envoyer un test',
    testSent: 'Notification de test envoyée',
    testFailed: 'Test impossible',
    unavailable: 'Réglages indisponibles',
  },
  en: {
    title: 'Notifications',
    subtitle: 'Get notified on your phone or your Discord server when something happens.',
    channel: 'Channel',
    off: 'Disabled',
    channels: { ntfy: 'ntfy', discord: 'Discord', telegram: 'Telegram', webhook: 'Webhook (JSON)' },
    ntfyUrl: 'ntfy topic URL',
    ntfyUrlHint: 'For example https://ntfy.sh/a-hard-to-guess-name, or your own ntfy server.',
    ntfyToken: 'Access token (optional)',
    ntfyTokenHint: 'Only if your topic is protected.',
    discordUrl: 'Discord webhook URL',
    discordUrlHint: 'Discord channel › Edit › Integrations › Webhooks › Copy URL.',
    telegramToken: 'Telegram bot token',
    telegramTokenHint: 'Created with @BotFather.',
    telegramChat: 'Chat ID',
    telegramChatHint: 'Your numeric ID (via @userinfobot) or a channel name (@my_channel).',
    webhookUrl: 'Webhook URL',
    webhookUrlHint: 'Receives a JSON POST: { app, title, message, timestamp }.',
    keepSecret: (hint: string) => `Saved (${hint}): leave empty to keep it`,
    keepToken: 'Saved: leave empty to keep it',
    clearToken: 'Remove the saved token',
    events: 'Events',
    eventLabels: {
      torrentCompleted: 'Download complete',
      tunnel: 'WARP tunnel down or restored',
      diskLow: 'Low disk space',
      loginBlocked: 'Sign-ins blocked after too many failures',
    },
    eventHints: {
      torrentCompleted: 'Downloads finishing close together are grouped into one message.',
      tunnel: 'Only with the WARP option.',
      diskLow: 'A single alert, until space is freed.',
      loginBlocked: 'Flags a likely intrusion attempt.',
    },
    threshold: 'Alert threshold (% free space)',
    saved: 'Notifications saved',
    saveFailed: 'Could not save',
    test: 'Send a test',
    testSent: 'Test notification sent',
    testFailed: 'Test failed',
    unavailable: 'Settings unavailable',
  },
});

interface Draft {
  channel: NotificationChannel | null;
  url: string;
  token: string;
  /** Effacer le jeton enregistré (ntfy : sujet devenu public). */
  clearToken: boolean;
  chatId: string;
  events: Record<NotificationEvent, boolean>;
  diskThreshold: string;
}

const toDraft = (s: NotificationSettings): Draft => ({
  channel: s.channel,
  url: '',
  token: '',
  clearToken: false,
  chatId: s.chatId,
  events: { ...s.events },
  diskThreshold: String(s.diskThreshold),
});

export function NotificationsPage() {
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: queryKeys.notifications, queryFn: api.notifications });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<'save' | 'test' | null>(null);

  useEffect(() => {
    if (data) setDraft(toDraft(data.settings));
  }, [data]);

  if (error) {
    return (
      <Banner tone="critical" title={t.unavailable}>
        {error instanceof ApiError ? error.message : null}
      </Banner>
    );
  }
  if (isLoading || !data || !draft) return <Skeleton className="h-96 rounded-2xl" />;

  const saved = data.settings;
  const sameChannel = draft.channel === saved.channel;
  // Le serveur ne réutilise le jeton enregistré que vers la même origine (même serveur ntfy).
  const draftOrigin = (() => {
    try {
      return draft.url.trim() ? new URL(draft.url.trim()).origin : saved.urlHint;
    } catch {
      return null;
    }
  })();
  const keepsToken = sameChannel && saved.hasToken && draftOrigin === saved.urlHint;
  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  // Secrets vides : le serveur conserve ceux déjà enregistrés pour ce canal.
  const body = (): NotificationInput => ({
    channel: draft.channel,
    url: draft.url.trim() || undefined,
    token: draft.clearToken ? '' : draft.token.trim() || undefined,
    chatId: draft.chatId.trim() || undefined,
    events: draft.events,
    diskThreshold: Math.min(50, Math.max(1, Math.round(Number(draft.diskThreshold) || 10))),
  });

  const run = async (kind: 'save' | 'test') => {
    setBusy(kind);
    try {
      if (kind === 'save') {
        const result = await api.saveNotifications(body());
        queryClient.setQueryData(queryKeys.notifications, result);
        toast.success(t.saved);
      } else {
        await api.testNotifications(body());
        toast.success(t.testSent);
      }
    } catch (err) {
      toast.error(kind === 'save' ? t.saveFailed : t.testFailed, err instanceof ApiError ? err.message : undefined);
    } finally {
      setBusy(null);
    }
  };

  const urlField = (label: string, hint: string, placeholder: string) => (
    <Field label={label} hint={sameChannel && saved.urlHint ? t.keepSecret(saved.urlHint) : hint}>
      {(id, describedBy) => (
        <Input
          id={id}
          aria-describedby={describedBy}
          type="url"
          value={draft.url}
          onChange={(e) => set({ url: e.target.value })}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          className="font-mono text-[13px]"
        />
      )}
    </Field>
  );

  const tokenField = (label: string, hint: string, removable: boolean) => (
    <Field label={label} hint={keepsToken ? t.keepToken : hint}>
      {(id, describedBy) => (
        <div className="space-y-2">
          <PasswordInput
            id={id}
            aria-describedby={describedBy}
            value={draft.token}
            onChange={(e) => set({ token: e.target.value, clearToken: false })}
            disabled={draft.clearToken}
            autoComplete="off"
            className="font-mono text-[13px]"
          />
          {removable && keepsToken && (
            <label className="flex cursor-pointer items-center gap-2 text-[13px] text-ink-2">
              <Checkbox checked={draft.clearToken} onChange={(e) => set({ clearToken: e.target.checked, token: '' })} />
              {t.clearToken}
            </label>
          )}
        </div>
      )}
    </Field>
  );

  return (
    <div className="space-y-6">
      <Panel
        title={
          <span className="inline-flex items-center gap-2">
            <Bell className="size-4 text-ink-3" />
            {t.title}
          </span>
        }
        description={t.subtitle}
      >
        <div className="max-w-xl space-y-4">
          <Field label={t.channel}>
            {(id) => (
              <Select
                id={id}
                value={draft.channel ?? ''}
                onChange={(e) =>
                  set({ channel: (e.target.value || null) as NotificationChannel | null, url: '', token: '' })
                }
              >
                <option value="">{t.off}</option>
                {CHANNELS.map((channel) => (
                  <option key={channel} value={channel}>
                    {t.channels[channel]}
                  </option>
                ))}
              </Select>
            )}
          </Field>

          {draft.channel === 'ntfy' && (
            <>
              {urlField(t.ntfyUrl, t.ntfyUrlHint, 'https://ntfy.sh/…')}
              {tokenField(t.ntfyToken, t.ntfyTokenHint, true)}
            </>
          )}
          {draft.channel === 'discord' &&
            urlField(t.discordUrl, t.discordUrlHint, 'https://discord.com/api/webhooks/…')}
          {draft.channel === 'telegram' && (
            <>
              {tokenField(t.telegramToken, t.telegramTokenHint, false)}
              <Field label={t.telegramChat} hint={t.telegramChatHint}>
                {(id, describedBy) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    value={draft.chatId}
                    onChange={(e) => set({ chatId: e.target.value })}
                    autoComplete="off"
                    spellCheck={false}
                    className="font-mono text-[13px]"
                  />
                )}
              </Field>
            </>
          )}
          {draft.channel === 'webhook' && urlField(t.webhookUrl, t.webhookUrlHint, 'https://…')}
        </div>
      </Panel>

      {draft.channel && (
        <Panel title={t.events}>
          <div className="max-w-xl space-y-5">
            {EVENTS.map((event) => (
              <Switch
                key={event}
                checked={draft.events[event]}
                onChange={(value) => set({ events: { ...draft.events, [event]: value } })}
                label={t.eventLabels[event]}
                description={t.eventHints[event]}
              />
            ))}
            {draft.events.diskLow && (
              <div className="sm:w-60">
                <Field label={t.threshold}>
                  {(id) => (
                    <Input
                      id={id}
                      type="number"
                      min={1}
                      max={50}
                      value={draft.diskThreshold}
                      onChange={(e) => set({ diskThreshold: e.target.value })}
                    />
                  )}
                </Field>
              </div>
            )}
          </div>
        </Panel>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        {draft.channel && (
          <Button
            icon={<Send className="size-4" />}
            onClick={() => run('test')}
            loading={busy === 'test'}
            disabled={busy !== null}
          >
            {t.test}
          </Button>
        )}
        <Button
          variant="primary"
          icon={<Save className="size-4" />}
          onClick={() => run('save')}
          loading={busy === 'save'}
          disabled={busy !== null}
        >
          {c.save}
        </Button>
      </div>
    </div>
  );
}
