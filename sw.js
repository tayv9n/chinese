/* Keeps the whole app on the device. VERSION is stamped by tests/stamp.sh; a new one makes devices fetch the new files. */
const VERSION = "5b0bb31a59";
const SHELL = "msc-app-" + VERSION, AUDIO = "msc-audio-1"; // change AUDIO (here and in app.js) only when recordings change
const FILES = ["./", "index.html", "app.js", "srs.js", "github.js", "cards.json", "grammar.json", "manifest.webmanifest", "fonts/wenkai.woff2", "fonts/fig-latin.woff2", "fonts/fig-latin-ext.woff2", "icons/180.png", "icons/192.png", "icons/512.png"];
self.addEventListener("install", e => e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("msc-") && k !== SHELL && k !== AUDIO).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url); if (e.request.method !== "GET" || u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  if (u.pathname.includes("/audio/")) {
    e.respondWith(caches.open(AUDIO).then(async c => { const hit = await c.match(u.href); if (hit) return hit; const r = await fetch(e.request); if (r.status === 200) e.waitUntil(c.put(u.href, r.clone())); return r; })); return;
  }
  const key = e.request.mode === "navigate" ? new URL("./", self.registration.scope).href : u.href;
  e.respondWith(caches.open(SHELL).then(async c => (await c.match(key, { ignoreSearch: true })) || fetch(e.request)));
});
