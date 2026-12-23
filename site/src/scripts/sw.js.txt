// Service worker for browser notifications when the site is closed.
// A push message is JSON: { title, body, url, tag, icon }.
// This worker does not cache pages or files. It only shows notifications and
// opens the post when the user clicks one.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch (err) {
      data = { body: event.data.text() };
    }
  }
  const title = data.title || 'New post on a-amusement';
  const options = {
    body: data.body || 'Open the site to see the new post.',
    icon: data.icon || '/assets/img/logo.svg',
    badge: data.badge || '/assets/img/logo.svg',
    tag: data.tag || 'aa-post',
    data: { url: data.url || '/home' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/home';
  event.waitUntil(
    (async () => {
      const target = new URL(url, self.location.origin).href;
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin !== self.location.origin) continue;
        if ('focus' in client) {
          try {
            await client.focus();
          } catch (err) {
            // The window may be closed already.
          }
        }
        if ('navigate' in client && client.url !== target) {
          try {
            await client.navigate(target);
          } catch (err) {
            // Fall back to opening a new window.
          }
        }
        return;
      }
      return self.clients.openWindow(target);
    })()
  );
});
