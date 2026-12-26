// Opens Today from a saved copy. The page then fetches new data by itself
// (src/lib/use-today.ts) and asks for a new copy to be saved.
// Answers given offline wait in localStorage (src/lib/grade-outbox.ts).
const PAGES = "pages-v2";
const STATIC = "static-v1";
const TODAY = "/today";
// Present from handing out the saved copy until its code runs. Still there on
// the next open means that copy is broken: use the network instead.
const OPENING = "/__opening";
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

function filesIn(html) {
  return [...new Set(html.match(/\/_next\/static\/[^"'\\\s<>)]+/g) ?? [])];
}

async function dropOldFiles(cache) {
  const keys = await cache.keys();
  if (keys.length <= MAX_STATIC) return;
  const saved = await (await caches.open(PAGES)).match(TODAY);
  const needed = new Set(saved ? filesIn(await saved.text()) : []);
  const old = keys.filter((key) => {
    const { pathname, search } = new URL(key.url);
    return pathname !== OFFLINE && !needed.has(pathname + search);
  });
  await Promise.all(
    old.slice(0, keys.length - MAX_STATIC).map((key) => cache.delete(key)),
  );
}

async function fromStatic(request) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
    await dropOldFiles(cache);
  }
  return response;
}

// Goes up when saved pages are deleted, so a save that was already running
// can't put one back after sign-out.
let forgotten = 0;

function forgetPages() {
  forgotten += 1;
  return caches.delete(PAGES);
}

async function saveToday() {
  const before = forgotten;
  const response = await fetch(TODAY, {
    cache: "no-store",
    headers: { accept: "text/html" },
  });
  if (new URL(response.url).pathname === "/login") return forgetPages();
  if (!response.ok || response.redirected) return;
  const html = await response.text();
  // Only a page that arrived whole and shows the cards, not an error.
  if (!html.trimEnd().endsWith("</html>") || !html.includes("data-today-ready")) return;
  // Only if everything it needs to run is on the phone too.
  const files = await Promise.all(filesIn(html).map(fromStatic));
  if (files.some((file) => !file.ok)) return;
  if (forgotten !== before) return;
  const pages = await caches.open(PAGES);
  await pages.put(
    TODAY,
    new Response(
      html.replace("<head>", "<head><script>window.__savedToday=true</script>"),
      { headers: { "content-type": "text/html; charset=utf-8" } },
    ),
  );
}

async function openPage(event, url) {
  const isToday = url.pathname === TODAY && url.search === "";
  const pages = await caches.open(PAGES);
  const saved = isToday ? await pages.match(TODAY) : undefined;
  if (saved && !(await pages.match(OPENING))) {
    await pages.put(OPENING, new Response(""));
    return saved;
  }

  const network = fetch(event.request).then((response) => {
    const landed = new URL(response.url || url.href).pathname;
    // Signed out: don't leave personal study data on the phone.
    if (landed === "/login" || url.pathname === "/login") event.waitUntil(forgetPages());
    return response;
  });
  try {
    if (!saved) return await network;
    const slow = new Promise((resolve) => setTimeout(resolve, SLOW_MS, saved));
    return await Promise.race([network, slow]);
  } catch {
    return saved ?? (await caches.match(OFFLINE)) ?? Response.error();
  }
}

self.addEventListener("message", (event) => {
  if (event.data === "save-today") event.waitUntil(saveToday().catch(() => undefined));
  if (event.data === "forget-pages") event.waitUntil(forgetPages());
});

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
