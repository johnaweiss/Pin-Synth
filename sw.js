const CACHE = 'pin-synth-v134';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v134/app.mjs",
  "./v134/config-v134.ini",
  "./v134/diagnostic-archive.mjs",
  "./v134/editing.css",
  "./v134/engine-v134.mjs",
  "./v134/envelope-graph.mjs",
  "./v134/envelope-profiles.mjs",
  "./v134/envelope-time.mjs",
  "./v134/frequency-envelope.mjs",
  "./v134/logo.svg",
  "./v134/library-data.mjs",
  "./v134/listbox.mjs",
  "./v134/model.mjs",
  "./v134/modulation-demos.mjs",
  "./v134/output-scope.mjs",
  "./v134/pin-scope.mjs",
  "./v134/scope-comparison.mjs",
  "./v134/vendor/oscilloscope.mjs",
  "./v134/palettes.css",
  "./v134/popup-panel.mjs",
  "./v134/components.css",
  "./v134/screens.css",
  "./v134/sequence-performance.mjs",
  "./v134/storage.mjs",
  "./v134/style.css",
  "./v134/topology-v103.mjs",
  "./v134/transport.mjs",
  "./v134/ui-components.mjs"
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
