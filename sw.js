const CACHE = 'pin-synth-v124';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v124/app.mjs",
  "./v124/config-v124.ini",
  "./v124/diagnostic-archive.mjs",
  "./v124/editing.css",
  "./v124/engine-v124.mjs",
  "./v124/envelope-graph.mjs",
  "./v124/envelope-profiles.mjs",
  "./v124/envelope-time.mjs",
  "./v124/library-data.mjs",
  "./v124/listbox.mjs",
  "./v124/model.mjs",
  "./v124/modulation-demos.mjs",
  "./v124/output-scope.mjs",
  "./v124/scope-comparison.mjs",
  "./v124/vendor/oscilloscope.mjs",
  "./v124/palettes.css",
  "./v124/popup-panel.mjs",
  "./v124/components.css",
  "./v124/screens.css",
  "./v124/sequence-performance.mjs",
  "./v124/storage.mjs",
  "./v124/style.css",
  "./v124/topology-v103.mjs",
  "./v124/transport.mjs",
  "./v124/ui-components.mjs"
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
