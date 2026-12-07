const CACHE = 'pin-synth-v120';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v120/app.mjs",
  "./v120/config-v120.ini",
  "./v120/diagnostic-archive.mjs",
  "./v120/editing.css",
  "./v120/engine-v120.mjs",
  "./v120/envelope-graph.mjs",
  "./v120/envelope-profiles.mjs",
  "./v120/envelope-time.mjs",
  "./v120/library-data.mjs",
  "./v120/listbox.mjs",
  "./v120/model.mjs",
  "./v120/modulation-demos.mjs",
  "./v120/output-scope.mjs",
  "./v120/palettes.css",
  "./v120/popup-panel.mjs",
  "./v120/screens.css",
  "./v120/sequence-performance.mjs",
  "./v120/storage.mjs",
  "./v120/style.css",
  "./v120/topology-v103.mjs",
  "./v120/transport.mjs",
  "./v120/ui-components.mjs"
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
