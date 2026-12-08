const CACHE = 'pin-synth-v128';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v128/app.mjs",
  "./v128/config-v128.ini",
  "./v128/diagnostic-archive.mjs",
  "./v128/editing.css",
  "./v128/engine-v128.mjs",
  "./v128/envelope-graph.mjs",
  "./v128/envelope-profiles.mjs",
  "./v128/envelope-time.mjs",
  "./v128/frequency-envelope.mjs",
  "./v128/logo.svg",
  "./v128/library-data.mjs",
  "./v128/listbox.mjs",
  "./v128/model.mjs",
  "./v128/modulation-demos.mjs",
  "./v128/output-scope.mjs",
  "./v128/scope-comparison.mjs",
  "./v128/vendor/oscilloscope.mjs",
  "./v128/palettes.css",
  "./v128/popup-panel.mjs",
  "./v128/components.css",
  "./v128/screens.css",
  "./v128/sequence-performance.mjs",
  "./v128/storage.mjs",
  "./v128/style.css",
  "./v128/topology-v103.mjs",
  "./v128/transport.mjs",
  "./v128/ui-components.mjs"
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
