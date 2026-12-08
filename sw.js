const CACHE = 'pin-synth-v147';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v147/app.mjs",
  "./v147/archive-client.mjs",
  "./v147/archive-worker.mjs",
  "./v147/archive-codec.mjs",
  "./v147/vendor/msgpackr.mjs",
  "./v147/config-v147.ini",
  "./v147/diagnostic-archive.mjs",
  "./v147/editing.css",
  "./v147/engine-v147.mjs",
  "./v147/envelope-graph.mjs",
  "./v147/envelope-profiles.mjs",
  "./v147/envelope-time.mjs",
  "./v147/frequency-envelope.mjs",
  "./v147/logo.svg",
  "./v147/library-data.mjs",
  "./v147/name-allocator.mjs",
  "./name-dictionaries/manifest.json",
  "./name-dictionaries/0.txt",
  "./name-dictionaries/WORDNET-LICENSE.txt",
  "./v147/plist.mjs",
  "./v147/projects.mjs",
  "./v147/model.mjs",
  "./v147/modulation-demos.mjs",
  "./v147/output-scope.mjs",
  "./v147/pin-scope.mjs",
  "./v147/scope-comparison.mjs",
  "./v147/scope-canvas.mjs",
  "./v147/vanilla-scope.mjs",
  "./v147/vendor/oscilloscope.mjs",
  "./v147/palettes.css",
  "./v147/popup-panel.mjs",
  "./v147/components.css",
  "./v147/screens.css",
  "./v147/sequence-performance.mjs",
  "./v147/storage.mjs",
  "./v147/style.css",
  "./v147/topology-v103.mjs",
  "./v147/transport.mjs",
  "./v147/ui-components.mjs",
  "./v147/update-checker.mjs"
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
