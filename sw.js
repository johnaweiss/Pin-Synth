const CACHE = 'pin-synth-v148';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v148/app.mjs",
  "./v148/archive-client.mjs",
  "./v148/archive-worker.mjs",
  "./v148/archive-codec.mjs",
  "./v148/vendor/msgpackr.mjs",
  "./v148/config-v148.ini",
  "./v148/diagnostic-archive.mjs",
  "./v148/editing.css",
  "./v148/engine-v148.mjs",
  "./v148/envelope-graph.mjs",
  "./v148/envelope-profiles.mjs",
  "./v148/envelope-time.mjs",
  "./v148/frequency-envelope.mjs",
  "./v148/logo.svg",
  "./v148/library-data.mjs",
  "./v148/name-allocator.mjs",
  "./name-dictionaries/manifest.json",
  "./name-dictionaries/0.txt",
  "./name-dictionaries/WORDNET-LICENSE.txt",
  "./v148/plist.mjs",
  "./v148/projects.mjs",
  "./v148/model.mjs",
  "./v148/modulation-demos.mjs",
  "./v148/output-scope.mjs",
  "./v148/pin-scope.mjs",
  "./v148/scope-comparison.mjs",
  "./v148/scope-canvas.mjs",
  "./v148/vanilla-scope.mjs",
  "./v148/vendor/oscilloscope.mjs",
  "./v148/palettes.css",
  "./v148/popup-panel.mjs",
  "./v148/components.css",
  "./v148/screens.css",
  "./v148/sequence-performance.mjs",
  "./v148/storage.mjs",
  "./v148/style.css",
  "./v148/topology-v103.mjs",
  "./v148/transport.mjs",
  "./v148/ui-components.mjs",
  "./v148/update-checker.mjs"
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
