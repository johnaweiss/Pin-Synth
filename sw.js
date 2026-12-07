const CACHE = 'pin-synth-v127';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v127/app.mjs",
  "./v127/config-v127.ini",
  "./v127/diagnostic-archive.mjs",
  "./v127/editing.css",
  "./v127/engine-v127.mjs",
  "./v127/envelope-graph.mjs",
  "./v127/envelope-profiles.mjs",
  "./v127/envelope-time.mjs",
  "./v127/frequency-envelope.mjs",
  "./v127/logo.svg",
  "./v127/library-data.mjs",
  "./v127/listbox.mjs",
  "./v127/model.mjs",
  "./v127/modulation-demos.mjs",
  "./v127/output-scope.mjs",
  "./v127/scope-comparison.mjs",
  "./v127/vendor/oscilloscope.mjs",
  "./v127/palettes.css",
  "./v127/popup-panel.mjs",
  "./v127/components.css",
  "./v127/screens.css",
  "./v127/sequence-performance.mjs",
  "./v127/storage.mjs",
  "./v127/style.css",
  "./v127/topology-v103.mjs",
  "./v127/transport.mjs",
  "./v127/ui-components.mjs"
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
