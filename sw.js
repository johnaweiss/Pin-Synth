const CACHE = 'pin-synth-v150';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v150/app.mjs",
  "./v150/archive-client.mjs",
  "./v150/archive-worker.mjs",
  "./v150/archive-codec.mjs",
  "./v150/vendor/msgpackr.mjs",
  "./v150/config-v150.ini",
  "./v150/diagnostic-archive.mjs",
  "./v150/editing.css",
  "./v150/engine-v150.mjs",
  "./v150/envelope-graph.mjs",
  "./v150/envelope-profiles.mjs",
  "./v150/envelope-time.mjs",
  "./v150/frequency-envelope.mjs",
  "./v150/logo.svg",
  "./v150/library-data.mjs",
  "./v150/name-allocator.mjs",
  "./name-dictionaries/manifest.json",
  "./name-dictionaries/0.txt",
  "./name-dictionaries/WORDNET-LICENSE.txt",
  "./v150/plist.mjs",
  "./v150/projects.mjs",
  "./v150/model.mjs",
  "./v150/modulation-demos.mjs",
  "./v150/output-scope.mjs",
  "./v150/pin-scope.mjs",
  "./v150/scope-comparison.mjs",
  "./v150/scope-canvas.mjs",
  "./v150/vanilla-scope.mjs",
  "./v150/vendor/oscilloscope.mjs",
  "./v150/palettes.css",
  "./v150/popup-panel.mjs",
  "./v150/components.css",
  "./v150/screens.css",
  "./v150/sequence-performance.mjs",
  "./v150/storage.mjs",
  "./v150/style.css",
  "./v150/topology-v103.mjs",
  "./v150/transport.mjs",
  "./v150/ui-components.mjs",
  "./v150/update-checker.mjs"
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
