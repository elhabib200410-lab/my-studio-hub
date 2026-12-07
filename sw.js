const CACHE_NAME = 'msh-v1';
const ASSETS = [
  './',
  './index.html',
  './shared.css',
  './shared.js',
  './manifest.json',
  './icon.svg',
  './anki3d/index.html',
  './breathing/index.html',
  './caloriebank/index.html',
  './clinical/index.html',
  './daydial/index.html',
  './grip/index.html',
  './habitcity/index.html',
  './iqaat/index.html',
  './maqamat/index.html',
  './muscles/index.html',
  './redflags/index.html',
  './studytime/index.html',
  './studytime/app.js',
  './studytime/bg.js',
  './studytime/style.css',
  './tactics/index.html'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)));
});

self.addEventListener('fetch', (event) => {
  event.respondWith(
    caches.match(event.request).then((response) => response || fetch(event.request))
  );
});