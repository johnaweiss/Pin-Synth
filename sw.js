const CACHE = 'pin-synth-v121';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v121/app.mjs",
  "./v121/config-v121.ini",
  "./v121/diagnostic-archive.mjs",
  "./v121/editing.css",
  "./v121/engine-v121.mjs",
  "./v121/envelope-graph.mjs",
  "./v121/envelope-profiles.mjs",
  "./v121/envelope-time.mjs",
  "./v121/library-data.mjs",
  "./v121/listbox.mjs",
  "./v121/model.mjs",
  "./v121/modulation-demos.mjs",
  "./v121/output-scope.mjs",
  "./v121/scope-comparison.mjs",
  "./v121/vendor/oscilloscope.mjs",
  "./v121/palettes.css",
  "./v121/popup-panel.mjs",
  "./v121/components.css",
  "./v121/screens.css",
  "./v121/sequence-performance.mjs",
  "./v121/storage.mjs",
  "./v121/style.css",
  "./v121/topology-v103.mjs",
  "./v121/transport.mjs",
  "./v121/ui-components.mjs"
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
