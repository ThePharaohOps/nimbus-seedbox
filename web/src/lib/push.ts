import { api } from './api.ts';
import { describeUserAgent } from './format.ts';
import type { NotificationEvent, PushDevice } from './types.ts';

/**
 * Notifications push de cet appareil : service worker (/sw.js) et Push API du navigateur.
 * L'abonnement est enregistré par le serveur, qui chiffre chaque message pour l'appareil.
 */

/**
 * - `install` : iPhone / iPad hors de l'appli installée (Safari n'y propose pas le push) ;
 * - `insecure` : page servie en HTTP (le push exige HTTPS).
 */
export type PushSupport = 'supported' | 'unsupported' | 'install' | 'insecure';

export function pushSupport(): PushSupport {
  if (!window.isSecureContext) return 'insecure';
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) return 'supported';
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return ios && !window.matchMedia('(display-mode: standalone)').matches ? 'install' : 'unsupported';
}

/**
 * Échec propre au navigateur :
 * - `denied` : notifications refusées pour ce site ;
 * - `service` : service push du navigateur injoignable ou désactivé (réglage par défaut de Brave).
 */
export class PushError extends Error {
  constructor(readonly reason: 'denied' | 'service') {
    super(reason);
  }
}

/** Abonnement push actuel du navigateur, ou null. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!('serviceWorker' in navigator)) return null;
  const registration = await navigator.serviceWorker.getRegistration('/');
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/** Abonnement de cet appareil pour le compte connecté (null s'il n'est pas abonné). */
export async function thisDevice(): Promise<{ endpoint: string; device: PushDevice } | null> {
  const subscription = await currentSubscription();
  if (!subscription) return null;
  const { device } = await api.pushDevice(subscription.endpoint);
  return device ? { endpoint: subscription.endpoint, device } : null;
}

/** Abonne cet appareil (ou met à jour ses évènements). */
export async function enablePush(publicKey: string, events: NotificationEvent[]): Promise<PushDevice> {
  if ((await Notification.requestPermission()) !== 'granted') throw new PushError('denied');
  const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  const serverKey = fromBase64Url(publicKey);
  let subscription = await registration.pushManager.getSubscription();
  // Abonnement lié à d'anciennes clés du serveur : recréé.
  if (subscription && !sameBytes(subscription.options.applicationServerKey, serverKey)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await subscribe(registration, serverKey);
  const { endpoint, keys } = subscription.toJSON();
  const ua = describeUserAgent(navigator.userAgent);
  const { device } = await api.subscribePush({
    endpoint: endpoint!,
    keys: { p256dh: keys!.p256dh!, auth: keys!.auth! },
    events,
    device: [ua.browser, ua.os].filter(Boolean).join(' · ').slice(0, 80) || null,
  });
  return device;
}

/** Désabonne cet appareil, auprès du serveur puis du navigateur. */
export async function disablePush(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await api.unsubscribePush(subscription.endpoint).catch(() => undefined);
  await subscription.unsubscribe();
}

async function subscribe(
  registration: ServiceWorkerRegistration,
  serverKey: Uint8Array<ArrayBuffer>,
): Promise<PushSubscription> {
  try {
    return await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: serverKey });
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
    if (error.name === 'NotAllowedError') throw new PushError('denied');
    // Chrome, Brave, Edge : « AbortError: Registration failed - push service error ».
    if (error.name === 'AbortError') throw new PushError('service');
    throw error;
  }
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function sameBytes(buffer: ArrayBuffer | null, bytes: Uint8Array): boolean {
  if (!buffer || buffer.byteLength !== bytes.length) return false;
  const view = new Uint8Array(buffer);
  return view.every((byte, i) => byte === bytes[i]);
}
