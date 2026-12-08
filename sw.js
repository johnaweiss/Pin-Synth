const CACHE = 'pin-synth-v140';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v140/app.mjs",
  "./v140/config-v140.ini",
  "./v140/diagnostic-archive.mjs",
  "./v140/editing.css",
  "./v140/engine-v140.mjs",
  "./v140/envelope-graph.mjs",
  "./v140/envelope-profiles.mjs",
  "./v140/envelope-time.mjs",
  "./v140/frequency-envelope.mjs",
  "./v140/logo.svg",
  "./v140/library-data.mjs",
  "./v140/name-allocator.mjs",
  "./name-dictionaries/manifest.json",
  "./name-dictionaries/0.txt",
  "./name-dictionaries/WORDNET-LICENSE.txt",
  "./v140/plist.mjs",
  "./v140/projects.mjs",
  "./v140/model.mjs",
  "./v140/modulation-demos.mjs",
  "./v140/output-scope.mjs",
  "./v140/pin-scope.mjs",
  "./v140/scope-comparison.mjs",
  "./v140/vendor/oscilloscope.mjs",
  "./v140/palettes.css",
  "./v140/popup-panel.mjs",
  "./v140/components.css",
  "./v140/screens.css",
  "./v140/sequence-performance.mjs",
  "./v140/storage.mjs",
  "./v140/style.css",
  "./v140/topology-v103.mjs",
  "./v140/transport.mjs",
  "./v140/ui-components.mjs",
  "./v140/update-checker.mjs"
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
