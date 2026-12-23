// Keeps the last Today page so a session can start without a connection.
// Answers given offline wait in localStorage (src/lib/grade-outbox.ts).
const PAGES = "pages-v1";
const STATIC = "static-v1";
const TODAY = "/today";
const OFFLINE = "/offline.html";
const MAX_STATIC = 200;
// On a weak signal, show the saved Today page rather than a blank screen.
const SLOW_MS = 5000;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC)
      .then((cache) => cache.add(OFFLINE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name !== PAGES && name !== STATIC)
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

async function fromStatic(request) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
    const keys = await cache.keys();
    const old = keys.filter((key) => !key.url.endsWith(OFFLINE));
    await Promise.all(
      old.slice(0, Math.max(0, old.length - MAX_STATIC)).map((key) => cache.delete(key)),
    );
  }
  return response;
}

async function openPage(event, url) {
  const isToday = url.pathname === TODAY && url.search === "";
  const pages = await caches.open(PAGES);
  const network = fetch(event.request).then((response) => {
    const landed = new URL(response.url || url.href).pathname;
    if (landed === "/login" || url.pathname === "/login") {
      // Signed out: don't leave personal study data on the phone.
      event.waitUntil(caches.delete(PAGES));
    } else if (isToday && response.ok && !response.redirected && response.type === "basic") {
      event.waitUntil(pages.put(TODAY, response.clone()));
    }
    return response;
  });
  // Keep the worker alive until a late answer has been stored.
  event.waitUntil(network.catch(() => undefined));

  const saved = isToday ? await pages.match(TODAY) : undefined;
  try {
    if (!saved) return await network;
    const slow = new Promise((resolve) => setTimeout(resolve, SLOW_MS, saved));
    return await Promise.race([network, slow]);
  } catch {
    return saved ?? (await caches.match(OFFLINE)) ?? Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(fromStatic(request));
  } else if (request.mode === "navigate") {
    event.respondWith(openPage(event, url));
  }
});
