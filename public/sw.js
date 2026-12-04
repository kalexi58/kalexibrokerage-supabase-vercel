// Kalexi's staff workspace must always be loaded from the live server.
// Do not intercept navigations or replace a failed request with a cached
// offline page: that can hide a reachable sign-in page behind a false
// "no internet" message on installed iOS PWAs.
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
    ]),
  );
});

// Intentionally no fetch handler. The browser handles every request directly.
