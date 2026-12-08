const CACHE = 'pin-synth-v151';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v151/app.mjs",
  "./v151/archive-client.mjs",
  "./v151/archive-worker.mjs",
  "./v151/archive-codec.mjs",
  "./v151/vendor/msgpackr.mjs",
  "./v151/config-v151.ini",
  "./v151/diagnostic-archive.mjs",
  "./v151/editing.css",
  "./v151/engine-v151.mjs",
  "./v151/envelope-graph.mjs",
  "./v151/envelope-profiles.mjs",
  "./v151/envelope-time.mjs",
  "./v151/frequency-envelope.mjs",
  "./v151/logo.svg",
  "./v151/library-data.mjs",
  "./v151/name-allocator.mjs",
  "./name-dictionaries/manifest.json",
  "./name-dictionaries/0.txt",
  "./name-dictionaries/WORDNET-LICENSE.txt",
  "./v151/plist.mjs",
  "./v151/projects.mjs",
  "./v151/model.mjs",
  "./v151/modulation-demos.mjs",
  "./v151/output-scope.mjs",
  "./v151/pin-scope.mjs",
  "./v151/scope-comparison.mjs",
  "./v151/scope-canvas.mjs",
  "./v151/vanilla-scope.mjs",
  "./v151/vendor/oscilloscope.mjs",
  "./v151/palettes.css",
  "./v151/popup-panel.mjs",
  "./v151/components.css",
  "./v151/screens.css",
  "./v151/sequence-performance.mjs",
  "./v151/storage.mjs",
  "./v151/style.css",
  "./v151/topology-v103.mjs",
  "./v151/transport.mjs",
  "./v151/ui-components.mjs",
  "./v151/update-checker.mjs"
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
