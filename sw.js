const CACHE = 'pin-synth-v126';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v126/app.mjs",
  "./v126/config-v126.ini",
  "./v126/diagnostic-archive.mjs",
  "./v126/editing.css",
  "./v126/engine-v126.mjs",
  "./v126/envelope-graph.mjs",
  "./v126/envelope-profiles.mjs",
  "./v126/envelope-time.mjs",
  "./v126/frequency-envelope.mjs",
  "./v126/logo.svg",
  "./v126/library-data.mjs",
  "./v126/listbox.mjs",
  "./v126/model.mjs",
  "./v126/modulation-demos.mjs",
  "./v126/output-scope.mjs",
  "./v126/scope-comparison.mjs",
  "./v126/vendor/oscilloscope.mjs",
  "./v126/palettes.css",
  "./v126/popup-panel.mjs",
  "./v126/components.css",
  "./v126/screens.css",
  "./v126/sequence-performance.mjs",
  "./v126/storage.mjs",
  "./v126/style.css",
  "./v126/topology-v103.mjs",
  "./v126/transport.mjs",
  "./v126/ui-components.mjs"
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
