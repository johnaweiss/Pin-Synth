const CACHE = 'pin-synth-v129';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v129/app.mjs",
  "./v129/config-v129.ini",
  "./v129/diagnostic-archive.mjs",
  "./v129/editing.css",
  "./v129/engine-v129.mjs",
  "./v129/envelope-graph.mjs",
  "./v129/envelope-profiles.mjs",
  "./v129/envelope-time.mjs",
  "./v129/frequency-envelope.mjs",
  "./v129/logo.svg",
  "./v129/library-data.mjs",
  "./v129/listbox.mjs",
  "./v129/model.mjs",
  "./v129/modulation-demos.mjs",
  "./v129/output-scope.mjs",
  "./v129/scope-comparison.mjs",
  "./v129/vendor/oscilloscope.mjs",
  "./v129/palettes.css",
  "./v129/popup-panel.mjs",
  "./v129/components.css",
  "./v129/screens.css",
  "./v129/sequence-performance.mjs",
  "./v129/storage.mjs",
  "./v129/style.css",
  "./v129/topology-v103.mjs",
  "./v129/transport.mjs",
  "./v129/ui-components.mjs"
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
