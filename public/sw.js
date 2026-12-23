// Keeps the app itself available offline. Your data is never cached here:
// the last synced copy lives in localStorage (see src/client/useApp.ts).
const CACHE = "shell";

async function saveShell(response) {
  const cache = await caches.open(CACHE);
  const html = await response.clone().text();
  const files = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]);
  await cache.addAll(files);
  await cache.put("/", response);
}

self.addEventListener("install", (e) => {
  e.waitUntil(fetch("/").then(saveShell).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (e.request.mode === "navigate") {
    e.respondWith((async () => {
      try {
        const fresh = await fetch(e.request);
        if (!fresh.ok) throw new Error("server unavailable"); // Tailscale answers 502 when the app is stopped
        e.waitUntil(saveShell(fresh.clone()).catch(() => {}));
        return fresh;
      } catch {
        return (await caches.match("/")) ?? Response.error();
      }
    })());
    return;
  }
  e.respondWith((async () => {
    const saved = await caches.match(e.request);
    if (saved) return saved;
    const fresh = await fetch(e.request);
    if (fresh.ok && url.pathname.startsWith("/assets/")) {
      const copy = fresh.clone();
      e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)));
    }
    return fresh;
  })());
});
