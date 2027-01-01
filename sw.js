/* Squared keeps its own files for offline use. Photos are never stored: they stay in the page until it is closed. */
'use strict';
const revision = 'squared-13';
const scope = self.registration.scope;
const prefix = 'unfunded-squared:' + new URL(scope).pathname + ':';
const cacheName = prefix + revision;
const url = path => new URL(path, scope).href;
const launch = url('Squared.html');
const assets = new Set(['Squared.html', 'squared.css', 'squared.js', 'squared-app.js', 'squared-es.js', 'squared-help.js', 'manifest.webmanifest',
  'squared-logo.svg', 'squared-icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png',
  'example.jpg', 'example-small.jpg', 'example-squared.jpg'].map(url));
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => Promise.all(Array.from(assets, async href => {
    let answer = await fetch(new Request(href, { cache: 'reload' }));
    if (!answer.ok) throw new Error('missing: ' + href);
    // the site forwards the page to its address without .html, and a browser refuses to open a forwarded answer from here: keep a plain one
    if (answer.redirected) {
      const headers = new Headers(answer.headers);
      headers.delete('content-encoding');
      headers.delete('content-length');
      answer = new Response(await answer.blob(), { status: 200, headers });
    }
    await cache.put(href, answer);
  }))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(n => n.startsWith(prefix) && n !== cacheName).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const u = new URL(request.url); u.search = '';
  const href = u.href;
  if (href === url('Squared')) { event.respondWith(fetch(request).catch(() => caches.match(launch, { cacheName }))); return; }
  if (assets.has(href)) event.respondWith(fetch(request).catch(() => caches.match(href, { cacheName })));
});
