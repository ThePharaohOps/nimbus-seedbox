/*
 * Service worker de Nimbus : affiche les notifications push et ouvre la page concernée au
 * clic. Aucun cache : l'interface est toujours chargée depuis le serveur.
 */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    /* message illisible : notification générique */
  }
  event.waitUntil(
    self.registration.showNotification(message.title || 'Nimbus', {
      body: message.body || '',
      tag: message.tag,
      icon: '/icon-192.png',
      badge: '/favicon-32.png',
      data: { url: message.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin);
  // Jamais d'ouverture hors du panneau.
  if (url.origin !== self.location.origin) return;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = windows.find((client) => new URL(client.url).origin === url.origin);
      if (!open) return self.clients.openWindow(url.href);
      await open.focus();
      return open.navigate(url.href).catch(() => undefined);
    })(),
  );
});
