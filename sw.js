const CACHE = 'pin-synth-v155';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v155/app.mjs",
  "./v155/archive-client.mjs",
  "./v155/archive-worker.mjs",
  "./v155/archive-codec.mjs",
  "./v155/vendor/msgpackr.mjs",
  "./v155/config-v155.ini",
  "./v155/diagnostic-archive.mjs",
  "./v155/editing.css",
  "./v155/engine-v155.mjs",
  "./v155/version.mjs",
  "./v155/envelope-graph.mjs",
  "./v155/envelope-profiles.mjs",
  "./v155/envelope-time.mjs",
  "./v155/frequency-envelope.mjs",
  "./v155/logo.svg",
  "./v155/library-data.mjs",
  "./v155/name-allocator.mjs",
  "./name-dictionaries/manifest.json",
  "./name-dictionaries/0.txt",
  "./name-dictionaries/WORDNET-LICENSE.txt",
  "./v155/plist.mjs",
  "./v155/projects.mjs",
  "./v155/model.mjs",
  "./v155/modulation-demos.mjs",
  "./v155/output-scope.mjs",
  "./v155/pin-scope.mjs",
  "./v155/scope-comparison.mjs",
  "./v155/scope-canvas.mjs",
  "./v155/vanilla-scope.mjs",
  "./v155/vendor/oscilloscope.mjs",
  "./v155/palettes.css",
  "./v155/popup-panel.mjs",
  "./v155/components.css",
  "./v155/screens.css",
  "./v155/sequence-performance.mjs",
  "./v155/storage.mjs",
  "./v155/style.css",
  "./v155/topology-v103.mjs",
  "./v155/transport.mjs",
  "./v155/ui-components.mjs",
  "./v155/update-checker.mjs"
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
