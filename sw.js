const CACHE = 'pin-synth-v144';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v144/app.mjs",
  "./v144/archive-client.mjs",
  "./v144/archive-worker.mjs",
  "./v144/archive-codec.mjs",
  "./v144/vendor/msgpackr.mjs",
  "./v144/config-v144.ini",
  "./v144/diagnostic-archive.mjs",
  "./v144/editing.css",
  "./v144/engine-v144.mjs",
  "./v144/envelope-graph.mjs",
  "./v144/envelope-profiles.mjs",
  "./v144/envelope-time.mjs",
  "./v144/frequency-envelope.mjs",
  "./v144/logo.svg",
  "./v144/library-data.mjs",
  "./v144/name-allocator.mjs",
  "./name-dictionaries/manifest.json",
  "./name-dictionaries/0.txt",
  "./name-dictionaries/WORDNET-LICENSE.txt",
  "./v144/plist.mjs",
  "./v144/projects.mjs",
  "./v144/model.mjs",
  "./v144/modulation-demos.mjs",
  "./v144/output-scope.mjs",
  "./v144/pin-scope.mjs",
  "./v144/scope-comparison.mjs",
  "./v144/scope-canvas.mjs",
  "./v144/vanilla-scope.mjs",
  "./v144/vendor/oscilloscope.mjs",
  "./v144/palettes.css",
  "./v144/popup-panel.mjs",
  "./v144/components.css",
  "./v144/screens.css",
  "./v144/sequence-performance.mjs",
  "./v144/storage.mjs",
  "./v144/style.css",
  "./v144/topology-v103.mjs",
  "./v144/transport.mjs",
  "./v144/ui-components.mjs",
  "./v144/update-checker.mjs"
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
