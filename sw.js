const CACHE = 'pin-synth-v135';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v135/app.mjs",
  "./v135/config-v135.ini",
  "./v135/diagnostic-archive.mjs",
  "./v135/editing.css",
  "./v135/engine-v135.mjs",
  "./v135/envelope-graph.mjs",
  "./v135/envelope-profiles.mjs",
  "./v135/envelope-time.mjs",
  "./v135/frequency-envelope.mjs",
  "./v135/logo.svg",
  "./v135/library-data.mjs",
  "./v135/listbox.mjs",
  "./v135/model.mjs",
  "./v135/modulation-demos.mjs",
  "./v135/output-scope.mjs",
  "./v135/pin-scope.mjs",
  "./v135/scope-comparison.mjs",
  "./v135/vendor/oscilloscope.mjs",
  "./v135/palettes.css",
  "./v135/popup-panel.mjs",
  "./v135/components.css",
  "./v135/screens.css",
  "./v135/sequence-performance.mjs",
  "./v135/storage.mjs",
  "./v135/style.css",
  "./v135/topology-v103.mjs",
  "./v135/transport.mjs",
  "./v135/ui-components.mjs"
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
