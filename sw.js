const CACHE = 'pin-synth-v123';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v123/app.mjs",
  "./v123/config-v123.ini",
  "./v123/diagnostic-archive.mjs",
  "./v123/editing.css",
  "./v123/engine-v123.mjs",
  "./v123/envelope-graph.mjs",
  "./v123/envelope-profiles.mjs",
  "./v123/envelope-time.mjs",
  "./v123/library-data.mjs",
  "./v123/listbox.mjs",
  "./v123/model.mjs",
  "./v123/modulation-demos.mjs",
  "./v123/output-scope.mjs",
  "./v123/scope-comparison.mjs",
  "./v123/vendor/oscilloscope.mjs",
  "./v123/palettes.css",
  "./v123/popup-panel.mjs",
  "./v123/components.css",
  "./v123/screens.css",
  "./v123/sequence-performance.mjs",
  "./v123/storage.mjs",
  "./v123/style.css",
  "./v123/topology-v103.mjs",
  "./v123/transport.mjs",
  "./v123/ui-components.mjs"
];
const base = new URL(self.registration.scope);
const paths = new Set(ASSETS.map(p => new URL(p, base).pathname));
self.addEventListener('install', event => {
 event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS.map(p => new Request(new URL(p, base), {cache:'reload'})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
 event.waitUntil((async () => {
 for (const key of await caches.keys()) if (key.startsWith('pin-synth-') && key !== CACHE) await caches.delete(key);
 await self.clients.claim();
 })());
});
self.addEventListener('fetch', event => {
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==base.origin||!url.pathname.startsWith(base.pathname))return;
 if(request.mode==='navigate'&&(url.pathname===base.pathname||url.pathname===new URL('./index.html',base).pathname)){
 event.respondWith(fetch(request).catch(async()=> (await caches.open(CACHE)).match(new URL('./index.html',base))));
 }else if(url.pathname===new URL("./manifest.webmanifest",base).pathname){
 event.respondWith(fetch(request,{cache:"no-cache"}).catch(async()=> (await caches.open(CACHE)).match(url.href,{ignoreSearch:true})));
 }else if(paths.has(url.pathname)){
 event.respondWith(caches.open(CACHE).then(cache=>cache.match(url.href,{ignoreSearch:true})).then(response=>response||fetch(request)));
 }
});
