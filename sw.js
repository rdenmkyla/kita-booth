/*
 * Service worker kita·booth:
 * - Shell aplikasi (HTML, CSS, JS, ikon, font) di-cache supaya bisa dibuka offline & cepat.
 * - Request ke Supabase / pihak lain TIDAK pernah di-cache (room online tetap butuh internet).
 * - Strategi: network-first buat halaman & skrip (biar update langsung kepakai), cache-first buat aset statis.
 */
const VERSION = 'kita-booth-v17';
const SHELL = [
  './',
  './index.html',
  './favicon.svg',
  './manifest.webmanifest',
  './css/style.css',
  './js/config.js',
  './js/util.js',
  './js/frames.js',
  './js/frame-store.js',
  './js/strip.js',
  './js/camera.js',
  './js/state.js',
  './js/room.js',
  './js/webrtc.js',
  './js/template-gallery.js',
  './js/ui.js',
  './js/transfer.js',
  './js/preview.js',
  './js/session.js',
  './js/main.js',
  './vendor/supabase.js',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) => cache.addAll(SHELL).catch(() => {})).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isSameOrigin(url) {
  try { return new URL(url, self.location.href).origin === self.location.origin; } catch (e) { return false; }
}

// network-first: selalu minta versi terbaru ke server (bypass HTTP cache browser),
// baru fallback ke cache kalau offline / jaringan gagal.
function freshFetch(req) {
  let p;
  try { p = fetch(new Request(req, { cache: 'no-store' })); } catch (e) { p = fetch(req); }
  return p.catch(() => fetch(req));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = req.url;
  // jangan pernah ganggu Supabase / request lintas-origin (kecuali Google Fonts yang aman di-cache)
  if (!isSameOrigin(url) && !/fonts\.(googleapis|gstatic)\.com/.test(url)) return;

  // navigasi halaman: network-first, fallback ke cache index.html saat offline
  if (req.mode === 'navigate') {
    event.respondWith(
      freshFetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put('./index.html', copy)).catch(() => {});
        }
        return res;
      }).catch(() => caches.match('./index.html').then((r) => r || caches.match('./')))
    );
    return;
  }

  // aset statis: network-first biar update cepat, fallback cache saat offline
  event.respondWith(
    freshFetch(req).then((res) => {
      if (res && (res.ok || res.type === 'opaque')) {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() => caches.match(req).then((r) => r || Response.error()))
  );
});
