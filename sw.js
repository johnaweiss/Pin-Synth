const CACHE = 'pin-synth-v137';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v137/app.mjs",
  "./v137/config-v137.ini",
  "./v137/diagnostic-archive.mjs",
  "./v137/editing.css",
  "./v137/engine-v137.mjs",
  "./v137/envelope-graph.mjs",
  "./v137/envelope-profiles.mjs",
  "./v137/envelope-time.mjs",
  "./v137/frequency-envelope.mjs",
  "./v137/logo.svg",
  "./v137/library-data.mjs",
  "./v137/plist.mjs",
  "./v137/projects.mjs",
  "./v137/model.mjs",
  "./v137/modulation-demos.mjs",
  "./v137/output-scope.mjs",
  "./v137/pin-scope.mjs",
  "./v137/scope-comparison.mjs",
  "./v137/vendor/oscilloscope.mjs",
  "./v137/palettes.css",
  "./v137/popup-panel.mjs",
  "./v137/components.css",
  "./v137/screens.css",
  "./v137/sequence-performance.mjs",
  "./v137/storage.mjs",
  "./v137/style.css",
  "./v137/topology-v103.mjs",
  "./v137/transport.mjs",
  "./v137/ui-components.mjs"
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
