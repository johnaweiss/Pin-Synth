const CACHE = 'pin-synth-v125';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v125/app.mjs",
  "./v125/config-v125.ini",
  "./v125/diagnostic-archive.mjs",
  "./v125/editing.css",
  "./v125/engine-v125.mjs",
  "./v125/envelope-graph.mjs",
  "./v125/envelope-profiles.mjs",
  "./v125/envelope-time.mjs",
  "./v125/library-data.mjs",
  "./v125/listbox.mjs",
  "./v125/model.mjs",
  "./v125/modulation-demos.mjs",
  "./v125/output-scope.mjs",
  "./v125/scope-comparison.mjs",
  "./v125/vendor/oscilloscope.mjs",
  "./v125/palettes.css",
  "./v125/popup-panel.mjs",
  "./v125/components.css",
  "./v125/screens.css",
  "./v125/sequence-performance.mjs",
  "./v125/storage.mjs",
  "./v125/style.css",
  "./v125/topology-v103.mjs",
  "./v125/transport.mjs",
  "./v125/ui-components.mjs"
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
