/*
 * Service worker. Its only jobs are to keep the PUBLIC help page and the static shell
 * available offline. It never stores private routes, API responses, transcripts or tokens.
 */
const VERSION = "hfy-v2";
const PUBLIC_PAGES = ["/help", "/offline"];
const NEVER = [/^\/api\//, /^\/chat/, /^\/talk/, /^\/memory/, /^\/contacts/, /^\/settings/, /^\/admin/, /^\/donate/, /^\/exit/, /^\/transparency/];

async function precache() {
  const cache = await caches.open(VERSION);
  for (const url of PUBLIC_PAGES) {
    try {
      const res = await fetch(url, { credentials: "same-origin" });
      if (!res.ok) continue;
      await cache.put(url, res.clone());
      const html = await res.text();
      const assets = [...new Set(html.match(/\/_next\/static\/[^"'\\\s)]+\.(?:css|js)/g) || [])];
      await Promise.all(assets.map((a) => cache.add(a).catch(() => undefined)));
    } catch (_) {
      /* offline during install: retried on next activation */
    }
  }
  await cache.add("/brand/icon.svg").catch(() => undefined);
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.headers.has("x-session-credential")) return;
  const isPrivate = NEVER.some((re) => re.test(url.pathname));
  // Private routes are never read from or written to the cache. A failed private NAVIGATION
  // falls back to the cached offline page, which only links to help.
  if (isPrivate && req.mode !== "navigate") return;

  if (!isPrivate && (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/brand/"))) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) caches.open(VERSION).then((c) => c.put(req, res.clone()));
            return res.clone();
          }),
      ),
    );
    return;
  }

  if (req.mode === "navigate") {
    const isPublic = !isPrivate && PUBLIC_PAGES.includes(url.pathname);
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (isPublic && res.ok && !url.search) caches.open(VERSION).then((c) => c.put(url.pathname, res.clone()));
          return res.clone();
        })
        .catch(async () => {
          const cache = await caches.open(VERSION);
          return (isPublic && (await cache.match(url.pathname))) || (await cache.match("/offline")) || (await cache.match("/help")) || Response.error();
        }),
    );
  }
});
