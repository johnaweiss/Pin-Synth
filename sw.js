const CACHE = 'pin-synth-v132';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v132/app.mjs",
  "./v132/config-v132.ini",
  "./v132/diagnostic-archive.mjs",
  "./v132/editing.css",
  "./v132/engine-v132.mjs",
  "./v132/envelope-graph.mjs",
  "./v132/envelope-profiles.mjs",
  "./v132/envelope-time.mjs",
  "./v132/frequency-envelope.mjs",
  "./v132/logo.svg",
  "./v132/library-data.mjs",
  "./v132/listbox.mjs",
  "./v132/model.mjs",
  "./v132/modulation-demos.mjs",
  "./v132/output-scope.mjs",
  "./v132/scope-comparison.mjs",
  "./v132/vendor/oscilloscope.mjs",
  "./v132/palettes.css",
  "./v132/popup-panel.mjs",
  "./v132/components.css",
  "./v132/screens.css",
  "./v132/sequence-performance.mjs",
  "./v132/storage.mjs",
  "./v132/style.css",
  "./v132/topology-v103.mjs",
  "./v132/transport.mjs",
  "./v132/ui-components.mjs"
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
