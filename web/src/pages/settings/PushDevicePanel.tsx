import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, Send } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/button.tsx';
import { Banner, Skeleton } from '../../components/ui/feedback.tsx';
import { Switch } from '../../components/ui/form.tsx';
import { Panel } from '../../components/ui/panel.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import { api } from '../../lib/api.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { eventMessages } from '../../lib/messages.ts';
import { queryKeys } from '../../lib/queries.ts';
import { PushError, disablePush, enablePush, pushSupport, thisDevice } from '../../lib/push.ts';
import type { NotificationEvent } from '../../lib/types.ts';

const messages = defineMessages({
  fr: {
    title: 'Cet appareil',
    text: 'Notifications push de ce navigateur, même panneau fermé. La déconnexion désabonne l’appareil.',
    receive: 'Recevoir les notifications sur cet appareil',
    devices: (n: number) =>
      n === 0
        ? 'Aucun appareil abonné pour le moment.'
        : `${n} appareil${n > 1 ? 's' : ''} abonné${n > 1 ? 's' : ''} à votre compte.`,
    events: 'Sur cet appareil',
    test: 'Envoyer un test',
    testSent: 'Notification envoyée : elle devrait apparaître dans quelques secondes',
    enabled: 'Notifications activées sur cet appareil',
    disabled: 'Notifications désactivées sur cet appareil',
    failed: 'Action impossible',
    denied: 'Notifications refusées : autorisez-les dans les réglages du navigateur pour ce site.',
    service:
      'Le service push du navigateur ne répond pas. Sur Brave, activez « Utiliser les services Google pour la messagerie push » (brave://settings/privacy).',
    blocked: 'Les notifications sont bloquées pour ce site dans les réglages du navigateur.',
    insecure: 'Les notifications push demandent une connexion HTTPS.',
    install:
      'Sur iPhone et iPad, ajoutez d’abord le panneau à l’écran d’accueil (Partager › Sur l’écran d’accueil), puis ouvrez-le depuis l’icône.',
    unsupported: 'Ce navigateur ne prend pas en charge les notifications push.',
  },
  en: {
    title: 'This device',
    text: 'Push notifications in this browser, even with the panel closed. Signing out unsubscribes the device.',
    receive: 'Receive notifications on this device',
    devices: (n: number) =>
      n === 0 ? 'No device subscribed yet.' : `${n} device${n > 1 ? 's' : ''} subscribed to your account.`,
    events: 'On this device',
    test: 'Send a test',
    testSent: 'Notification sent: it should appear within a few seconds',
    enabled: 'Notifications turned on for this device',
    disabled: 'Notifications turned off for this device',
    failed: 'Action failed',
    denied: 'Notifications refused: allow them for this site in the browser settings.',
    service:
      'The browser’s push service is not responding. In Brave, turn on “Use Google services for push messaging” (brave://settings/privacy).',
    blocked: 'Notifications are blocked for this site in the browser settings.',
    insecure: 'Push notifications require an HTTPS connection.',
    install:
      'On iPhone and iPad, first add the panel to the Home Screen (Share › Add to Home Screen), then open it from the icon.',
    unsupported: 'This browser does not support push notifications.',
  },
});

const errorMessage = (error: unknown, t: Record<PushError['reason'], string>) =>
  error instanceof PushError ? t[error.reason] : error instanceof Error ? error.message : undefined;

/** Abonnement de l'appareil courant aux notifications push (tous les comptes). */
export function PushDevicePanel() {
  const t = useMessages(messages);
  const support = pushSupport();
  const title = (
    <span className="inline-flex items-center gap-2">
      <BellRing className="size-4 text-ink-3" />
      {t.title}
    </span>
  );
  return (
    <Panel title={title} description={t.text}>
      {support === 'supported' ? (
        <DeviceSettings />
      ) : (
        <Banner tone={support === 'install' ? 'info' : 'warning'}>{t[support]}</Banner>
      )}
    </Panel>
  );
}

function DeviceSettings() {
  const t = useMessages(messages);
  const e = useMessages(eventMessages);
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data: info } = useQuery({ queryKey: queryKeys.push, queryFn: api.pushInfo });
  const { data: current, isPending } = useQuery({ queryKey: queryKeys.pushDevice, queryFn: thisDevice });
  const [busy, setBusy] = useState<'toggle' | 'events' | 'test' | null>(null);

  if (!info || isPending) return <Skeleton className="h-16 rounded-xl" />;

  const act = async (kind: 'toggle' | 'events' | 'test', action: () => Promise<string | null>) => {
    setBusy(kind);
    try {
      const done = await action();
      if (done) toast.success(done);
    } catch (error) {
      toast.error(t.failed, errorMessage(error, t));
    } finally {
      setBusy(null);
      // Préfixe commun : informations du compte et abonnement de l'appareil.
      void queryClient.invalidateQueries({ queryKey: queryKeys.push });
    }
  };

  const toggle = (on: boolean) =>
    act('toggle', async () => {
      if (!on) {
        await disablePush();
        return t.disabled;
      }
      await enablePush(info.publicKey, info.events);
      return t.enabled;
    });

  const setEvent = (event: NotificationEvent, on: boolean) =>
    act('events', async () => {
      const events = info.events.filter((name) => (name === event ? on : current?.device.events.includes(name)));
      await enablePush(info.publicKey, events);
      return null;
    });

  const test = () =>
    act('test', async () => {
      if (current) await api.testPush(current.endpoint);
      return t.testSent;
    });

  return (
    <div className="space-y-5">
      {Notification.permission === 'denied' && <Banner tone="warning">{t.blocked}</Banner>}
      <Switch
        checked={current !== null}
        onChange={(on) => void toggle(on)}
        disabled={busy !== null}
        label={t.receive}
        description={t.devices(info.devices)}
      />
      {current && info.events.length > 1 && (
        <fieldset className="space-y-4 border-t border-line pt-5" disabled={busy !== null}>
          <legend className="sr-only">{t.events}</legend>
          {info.events.map((event) => (
            <Switch
              key={event}
              checked={current.device.events.includes(event)}
              onChange={(on) => void setEvent(event, on)}
              label={e.labels[event]}
              description={e.hints[event]}
            />
          ))}
        </fieldset>
      )}
      {current && (
        <div className="flex justify-end">
          <Button icon={<Send className="size-4" />} onClick={() => void test()} loading={busy === 'test'}>
            {t.test}
          </Button>
        </div>
      )}
    </div>
  );
}
