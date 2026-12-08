const CACHE = 'pin-synth-v131';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v131/app.mjs",
  "./v131/config-v131.ini",
  "./v131/diagnostic-archive.mjs",
  "./v131/editing.css",
  "./v131/engine-v131.mjs",
  "./v131/envelope-graph.mjs",
  "./v131/envelope-profiles.mjs",
  "./v131/envelope-time.mjs",
  "./v131/frequency-envelope.mjs",
  "./v131/logo.svg",
  "./v131/library-data.mjs",
  "./v131/listbox.mjs",
  "./v131/model.mjs",
  "./v131/modulation-demos.mjs",
  "./v131/output-scope.mjs",
  "./v131/scope-comparison.mjs",
  "./v131/vendor/oscilloscope.mjs",
  "./v131/palettes.css",
  "./v131/popup-panel.mjs",
  "./v131/components.css",
  "./v131/screens.css",
  "./v131/sequence-performance.mjs",
  "./v131/storage.mjs",
  "./v131/style.css",
  "./v131/topology-v103.mjs",
  "./v131/transport.mjs",
  "./v131/ui-components.mjs"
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
