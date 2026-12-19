self.addEventListener('push', (event) => {
  const { body, id } = event.data.json();
  event.waitUntil(
    self.registration.showNotification('Letech Mission', {
      body,
      tag: id,
      icon: '/mission-192.png',
    }),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      const existing = windows.find((w) =>
        ['/mission', '/my-tasks'].includes(new URL(w.url).pathname),
      );
      if (existing) return existing.focus();
      return self.clients.openWindow('/my-tasks');
    })(),
  );
});
