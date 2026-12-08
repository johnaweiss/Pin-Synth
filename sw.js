const CACHE = 'pin-synth-v133';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v133/app.mjs",
  "./v133/config-v133.ini",
  "./v133/diagnostic-archive.mjs",
  "./v133/editing.css",
  "./v133/engine-v133.mjs",
  "./v133/envelope-graph.mjs",
  "./v133/envelope-profiles.mjs",
  "./v133/envelope-time.mjs",
  "./v133/frequency-envelope.mjs",
  "./v133/logo.svg",
  "./v133/library-data.mjs",
  "./v133/listbox.mjs",
  "./v133/model.mjs",
  "./v133/modulation-demos.mjs",
  "./v133/output-scope.mjs",
  "./v133/scope-comparison.mjs",
  "./v133/vendor/oscilloscope.mjs",
  "./v133/palettes.css",
  "./v133/popup-panel.mjs",
  "./v133/components.css",
  "./v133/screens.css",
  "./v133/sequence-performance.mjs",
  "./v133/storage.mjs",
  "./v133/style.css",
  "./v133/topology-v103.mjs",
  "./v133/transport.mjs",
  "./v133/ui-components.mjs"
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
