// Работа без интернета: приложение лежит в кэше телефона. Данные — отдельно и зашифрованы.
const VERSION = "ost-v1.0.0";
const FILES = ["./", "./index.html", "./app.js", "./view.js", "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/maskable-512.png", "./icons/apple-180.png",
  "../fonts/manrope-cyrillic-400-normal.woff2", "../fonts/manrope-cyrillic-600-normal.woff2", "../fonts/manrope-cyrillic-700-normal.woff2", "../fonts/manrope-cyrillic-800-normal.woff2", "../fonts/manrope-latin-400-normal.woff2", "../fonts/manrope-latin-600-normal.woff2", "../fonts/manrope-latin-700-normal.woff2", "../fonts/manrope-latin-800-normal.woff2"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("ost-") && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(caches.open(VERSION).then((c) => c.match(e.request, { ignoreSearch: true })).then((hit) => hit || fetch(e.request)));
});
