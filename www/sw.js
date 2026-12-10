// Offline cache for the app shell and data. Bump VERSION when you change any file.
const VERSION = 'zone-finder-v15';
const FILES = [
  './', 'index.html', 'resources.html', 'styles.css', 'app.js', 'manifest.webmanifest',
  'vendor/proj4.js',
  'data/zones.json', 'data/geoid18.json', 'data/geoid2022.json', 'data/spcs2022.json', 'data/txdot-saf.json', 'data/state-ldp.json', 'data/mn-county.json', 'data/oh-occs.json',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
  'fonts/barlow-latin-400-normal.woff2', 'fonts/barlow-latin-500-normal.woff2', 'fonts/barlow-latin-600-normal.woff2',
  'fonts/barlow-condensed-latin-500-normal.woff2', 'fonts/barlow-condensed-latin-600-normal.woff2', 'fonts/barlow-condensed-latin-700-normal.woff2'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return; // geocoder, suggestion and NGS requests go straight to the network
  const shell = e.request.mode === 'navigate' || /\.(html|js|css|webmanifest)$/.test(url.pathname) || url.pathname.endsWith('/');
  if (shell) {
    // app code: network first so updates show up right away, cache when offline
    e.respondWith(fetch(e.request).then(r => {
      const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true })));
  } else {
    // data, fonts, icons: cache first
    e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)));
  }
});
