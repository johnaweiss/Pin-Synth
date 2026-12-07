const CACHE = 'pin-synth-v122';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v122/app.mjs",
  "./v122/config-v122.ini",
  "./v122/diagnostic-archive.mjs",
  "./v122/editing.css",
  "./v122/engine-v122.mjs",
  "./v122/envelope-graph.mjs",
  "./v122/envelope-profiles.mjs",
  "./v122/envelope-time.mjs",
  "./v122/library-data.mjs",
  "./v122/listbox.mjs",
  "./v122/model.mjs",
  "./v122/modulation-demos.mjs",
  "./v122/output-scope.mjs",
  "./v122/scope-comparison.mjs",
  "./v122/vendor/oscilloscope.mjs",
  "./v122/palettes.css",
  "./v122/popup-panel.mjs",
  "./v122/components.css",
  "./v122/screens.css",
  "./v122/sequence-performance.mjs",
  "./v122/storage.mjs",
  "./v122/style.css",
  "./v122/topology-v103.mjs",
  "./v122/transport.mjs",
  "./v122/ui-components.mjs"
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
