const CACHE = 'pin-synth-v130';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v130/app.mjs",
  "./v130/config-v130.ini",
  "./v130/diagnostic-archive.mjs",
  "./v130/editing.css",
  "./v130/engine-v130.mjs",
  "./v130/envelope-graph.mjs",
  "./v130/envelope-profiles.mjs",
  "./v130/envelope-time.mjs",
  "./v130/frequency-envelope.mjs",
  "./v130/logo.svg",
  "./v130/library-data.mjs",
  "./v130/listbox.mjs",
  "./v130/model.mjs",
  "./v130/modulation-demos.mjs",
  "./v130/output-scope.mjs",
  "./v130/scope-comparison.mjs",
  "./v130/vendor/oscilloscope.mjs",
  "./v130/palettes.css",
  "./v130/popup-panel.mjs",
  "./v130/components.css",
  "./v130/screens.css",
  "./v130/sequence-performance.mjs",
  "./v130/storage.mjs",
  "./v130/style.css",
  "./v130/topology-v103.mjs",
  "./v130/transport.mjs",
  "./v130/ui-components.mjs"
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
