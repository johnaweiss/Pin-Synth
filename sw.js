const CACHE = 'pin-synth-v119';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v119/app.mjs",
  "./v119/config-v119.ini",
  "./v119/diagnostic-archive.mjs",
  "./v119/editing.css",
  "./v119/engine-v119.mjs",
  "./v119/envelope-graph.mjs",
  "./v119/envelope-time.mjs",
  "./v119/library-data.mjs",
  "./v119/listbox.mjs",
  "./v119/model.mjs",
  "./v119/modulation-demos.mjs",
  "./v119/output-scope.mjs",
  "./v119/palettes.css",
  "./v119/popup-panel.mjs",
  "./v119/screens.css",
  "./v119/sequence-performance.mjs",
  "./v119/storage.mjs",
  "./v119/style.css",
  "./v119/topology-v103.mjs",
  "./v119/transport.mjs",
  "./v119/ui-components.mjs"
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
