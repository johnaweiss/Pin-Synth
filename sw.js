const CACHE = 'pin-synth-v149';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v149/app.mjs",
  "./v149/archive-client.mjs",
  "./v149/archive-worker.mjs",
  "./v149/archive-codec.mjs",
  "./v149/vendor/msgpackr.mjs",
  "./v149/config-v149.ini",
  "./v149/diagnostic-archive.mjs",
  "./v149/editing.css",
  "./v149/engine-v149.mjs",
  "./v149/envelope-graph.mjs",
  "./v149/envelope-profiles.mjs",
  "./v149/envelope-time.mjs",
  "./v149/frequency-envelope.mjs",
  "./v149/logo.svg",
  "./v149/library-data.mjs",
  "./v149/name-allocator.mjs",
  "./name-dictionaries/manifest.json",
  "./name-dictionaries/0.txt",
  "./name-dictionaries/WORDNET-LICENSE.txt",
  "./v149/plist.mjs",
  "./v149/projects.mjs",
  "./v149/model.mjs",
  "./v149/modulation-demos.mjs",
  "./v149/output-scope.mjs",
  "./v149/pin-scope.mjs",
  "./v149/scope-comparison.mjs",
  "./v149/scope-canvas.mjs",
  "./v149/vanilla-scope.mjs",
  "./v149/vendor/oscilloscope.mjs",
  "./v149/palettes.css",
  "./v149/popup-panel.mjs",
  "./v149/components.css",
  "./v149/screens.css",
  "./v149/sequence-performance.mjs",
  "./v149/storage.mjs",
  "./v149/style.css",
  "./v149/topology-v103.mjs",
  "./v149/transport.mjs",
  "./v149/ui-components.mjs",
  "./v149/update-checker.mjs"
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
