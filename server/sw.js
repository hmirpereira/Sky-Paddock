// Service worker: keeps the site's own pictures and fonts on the device, served from there without asking the site again
// (GitHub Pages only lets the browser keep them 10 minutes). One cache per version, so a publish renews them all.
/* eslint-disable no-restricted-globals */
const CACHE = `sky-paddock-${new URL(self.location.href).searchParams.get('v')}`;
const KEPT = /\.(png|gif|jpe?g|svg|webp|ico|woff2?|ttf)$/i;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => event.waitUntil((async () => {
	const names = await caches.keys();
	await Promise.all(names.filter((name) => name.startsWith('sky-paddock-') && name !== CACHE).map((name) => caches.delete(name)));
	await self.clients.claim();
})()));

self.addEventListener('fetch', (event) => {
	const { request } = event;
	const url = new URL(request.url);
	if (request.method !== 'GET' || url.origin !== self.location.origin || !KEPT.test(url.pathname)) return;
	event.respondWith((async () => {
		const cache = await caches.open(CACHE);
		const kept = await cache.match(request);
		if (kept) return kept;
		// ask the site, not the browser's 10-minute copy, which may be from the version before
		const response = await fetch(request, { cache: 'no-cache' });
		if (response.status === 200) event.waitUntil(cache.put(request, response.clone()).catch(() => { }));
		return response;
	})());
});
