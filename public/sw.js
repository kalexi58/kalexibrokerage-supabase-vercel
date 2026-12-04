// Kalexi is an online-first operations system. This worker exists only to
// retire older offline workers and caches that could show a false offline page.
self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("kalexi-offline-"))
            .map((key) => caches.delete(key)),
        ),
      ),
    ]).then(() => self.registration.unregister()),
  );
});

// Intentionally no fetch handler. The browser handles every request directly.
