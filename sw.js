const CACHE = 'pin-synth-v146';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v146/app.mjs",
  "./v146/archive-client.mjs",
  "./v146/archive-worker.mjs",
  "./v146/archive-codec.mjs",
  "./v146/vendor/msgpackr.mjs",
  "./v146/config-v146.ini",
  "./v146/diagnostic-archive.mjs",
  "./v146/editing.css",
  "./v146/engine-v146.mjs",
  "./v146/envelope-graph.mjs",
  "./v146/envelope-profiles.mjs",
  "./v146/envelope-time.mjs",
  "./v146/frequency-envelope.mjs",
  "./v146/logo.svg",
  "./v146/library-data.mjs",
  "./v146/name-allocator.mjs",
  "./name-dictionaries/manifest.json",
  "./name-dictionaries/0.txt",
  "./name-dictionaries/WORDNET-LICENSE.txt",
  "./v146/plist.mjs",
  "./v146/projects.mjs",
  "./v146/model.mjs",
  "./v146/modulation-demos.mjs",
  "./v146/output-scope.mjs",
  "./v146/pin-scope.mjs",
  "./v146/scope-comparison.mjs",
  "./v146/scope-canvas.mjs",
  "./v146/vanilla-scope.mjs",
  "./v146/vendor/oscilloscope.mjs",
  "./v146/palettes.css",
  "./v146/popup-panel.mjs",
  "./v146/components.css",
  "./v146/screens.css",
  "./v146/sequence-performance.mjs",
  "./v146/storage.mjs",
  "./v146/style.css",
  "./v146/topology-v103.mjs",
  "./v146/transport.mjs",
  "./v146/ui-components.mjs",
  "./v146/update-checker.mjs"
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
