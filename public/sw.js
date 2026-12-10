// SetStack service worker: makes the app open and run with no network.
//
// - App pages: network first, falling back to the cached copy.
// - /_next/static/*: cache first (file names are content hashes).
// - /api/*: never cached here; the app keeps its own offline store and outbox.
// On install it fetches every app page and caches the scripts they load, so
// a fresh install works offline without visiting each page first.

const CACHE = "setstack-v1";
const PAGES = ["/", "/workout", "/workout/summary", "/plan", "/progress", "/me", "/exercise", "/sign-in"];
const ASSET = /\/_next\/static\/[^"'\s)\\]+/g;

async function warm() {
  const cache = await caches.open(CACHE);
  const assets = new Set();
  await Promise.all(
    PAGES.map(async (page) => {
      try {
        const res = await fetch(page, { credentials: "same-origin", cache: "no-store" });
        if (!res.ok || res.redirected) return;
        await cache.put(page, res.clone());
        const html = await res.text();
        for (const m of html.match(ASSET) ?? []) assets.add(m);
      } catch {
        // Offline during install: pages get cached as they're visited.
      }
    }),
  );
  await Promise.all(
    [...assets].map(async (url) => {
      if (await cache.match(url)) return;
      try {
        const res = await fetch(url);
        if (res.ok) await cache.put(url, res);
      } catch {}
    }),
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(warm().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "warm") event.waitUntil(warm());
});

function timeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms));
}

async function page(request) {
  const cache = await caches.open(CACHE);
  const url = new URL(request.url);
  const key = url.pathname;
  try {
    const res = await Promise.race([fetch(request), timeout(4000)]);
    if (res.ok && !res.redirected && res.type === "basic") cache.put(key, res.clone());
    return res;
  } catch {
    return (await cache.match(key)) ?? (await cache.match("/")) ?? Response.error();
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  const fresh = fetch(request)
    .then((res) => {
      if (res.ok) cache.put(request, res.clone());
      return res;
    })
    .catch(() => hit ?? Response.error());
  return hit ?? fresh;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request));
    return;
  }
  // Client-side navigations fetch React Server Component payloads. Offline,
  // let them fail: Next.js then does a full page load, which is served below.
  if (request.headers.get("RSC") || url.searchParams.has("_rsc")) return;

  if (request.mode === "navigate") {
    event.respondWith(page(request));
    return;
  }
  if (/\.(png|svg|webmanifest|ico|woff2?)$/.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(request));
  }
});
