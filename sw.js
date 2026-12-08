const CACHE = 'pin-synth-v142';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v142/app.mjs",
  "./v142/archive-client.mjs",
  "./v142/archive-worker.mjs",
  "./v142/archive-codec.mjs",
  "./v142/vendor/msgpackr.mjs",
  "./v142/config-v142.ini",
  "./v142/diagnostic-archive.mjs",
  "./v142/editing.css",
  "./v142/engine-v142.mjs",
  "./v142/envelope-graph.mjs",
  "./v142/envelope-profiles.mjs",
  "./v142/envelope-time.mjs",
  "./v142/frequency-envelope.mjs",
  "./v142/logo.svg",
  "./v142/library-data.mjs",
  "./v142/name-allocator.mjs",
  "./name-dictionaries/manifest.json",
  "./name-dictionaries/0.txt",
  "./name-dictionaries/WORDNET-LICENSE.txt",
  "./v142/plist.mjs",
  "./v142/projects.mjs",
  "./v142/model.mjs",
  "./v142/modulation-demos.mjs",
  "./v142/output-scope.mjs",
  "./v142/pin-scope.mjs",
  "./v142/scope-comparison.mjs",
  "./v142/vendor/oscilloscope.mjs",
  "./v142/palettes.css",
  "./v142/popup-panel.mjs",
  "./v142/components.css",
  "./v142/screens.css",
  "./v142/sequence-performance.mjs",
  "./v142/storage.mjs",
  "./v142/style.css",
  "./v142/topology-v103.mjs",
  "./v142/transport.mjs",
  "./v142/ui-components.mjs",
  "./v142/update-checker.mjs"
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
