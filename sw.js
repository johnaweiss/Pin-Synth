const CACHE = 'pin-synth-v143';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v143/app.mjs",
  "./v143/archive-client.mjs",
  "./v143/archive-worker.mjs",
  "./v143/archive-codec.mjs",
  "./v143/vendor/msgpackr.mjs",
  "./v143/config-v143.ini",
  "./v143/diagnostic-archive.mjs",
  "./v143/editing.css",
  "./v143/engine-v143.mjs",
  "./v143/envelope-graph.mjs",
  "./v143/envelope-profiles.mjs",
  "./v143/envelope-time.mjs",
  "./v143/frequency-envelope.mjs",
  "./v143/logo.svg",
  "./v143/library-data.mjs",
  "./v143/name-allocator.mjs",
  "./name-dictionaries/manifest.json",
  "./name-dictionaries/0.txt",
  "./name-dictionaries/WORDNET-LICENSE.txt",
  "./v143/plist.mjs",
  "./v143/projects.mjs",
  "./v143/model.mjs",
  "./v143/modulation-demos.mjs",
  "./v143/output-scope.mjs",
  "./v143/pin-scope.mjs",
  "./v143/scope-comparison.mjs",
  "./v143/vendor/oscilloscope.mjs",
  "./v143/palettes.css",
  "./v143/popup-panel.mjs",
  "./v143/components.css",
  "./v143/screens.css",
  "./v143/sequence-performance.mjs",
  "./v143/storage.mjs",
  "./v143/style.css",
  "./v143/topology-v103.mjs",
  "./v143/transport.mjs",
  "./v143/ui-components.mjs",
  "./v143/update-checker.mjs"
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
