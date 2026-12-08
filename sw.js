const CACHE = 'pin-synth-v145';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v145/app.mjs",
  "./v145/archive-client.mjs",
  "./v145/archive-worker.mjs",
  "./v145/archive-codec.mjs",
  "./v145/vendor/msgpackr.mjs",
  "./v145/config-v145.ini",
  "./v145/diagnostic-archive.mjs",
  "./v145/editing.css",
  "./v145/engine-v145.mjs",
  "./v145/envelope-graph.mjs",
  "./v145/envelope-profiles.mjs",
  "./v145/envelope-time.mjs",
  "./v145/frequency-envelope.mjs",
  "./v145/logo.svg",
  "./v145/library-data.mjs",
  "./v145/name-allocator.mjs",
  "./name-dictionaries/manifest.json",
  "./name-dictionaries/0.txt",
  "./name-dictionaries/WORDNET-LICENSE.txt",
  "./v145/plist.mjs",
  "./v145/projects.mjs",
  "./v145/model.mjs",
  "./v145/modulation-demos.mjs",
  "./v145/output-scope.mjs",
  "./v145/pin-scope.mjs",
  "./v145/scope-comparison.mjs",
  "./v145/scope-canvas.mjs",
  "./v145/vanilla-scope.mjs",
  "./v145/vendor/oscilloscope.mjs",
  "./v145/palettes.css",
  "./v145/popup-panel.mjs",
  "./v145/components.css",
  "./v145/screens.css",
  "./v145/sequence-performance.mjs",
  "./v145/storage.mjs",
  "./v145/style.css",
  "./v145/topology-v103.mjs",
  "./v145/transport.mjs",
  "./v145/ui-components.mjs",
  "./v145/update-checker.mjs"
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
 }else if(url.pathname===new URL("./manifest.webmanifest",base).pathname||url.pathname===new URL("./name-dictionaries/manifest.json",base).pathname){
 event.respondWith(fetch(request,{cache:"no-cache"}).then(async response=>{if(response.ok){const cache=await caches.open(CACHE);await cache.put(url.href,response.clone());return response;}return (await (await caches.open(CACHE)).match(url.href,{ignoreSearch:true}))??response;}).catch(async()=> (await caches.open(CACHE)).match(url.href,{ignoreSearch:true})));
 }else if(paths.has(url.pathname)){
 event.respondWith(caches.open(CACHE).then(cache=>cache.match(url.href,{ignoreSearch:true})).then(response=>response||fetch(request)));
 }
});
