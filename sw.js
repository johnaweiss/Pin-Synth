const CACHE = 'pin-synth-v154';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v154/app.mjs",
  "./v154/archive-client.mjs",
  "./v154/archive-worker.mjs",
  "./v154/archive-codec.mjs",
  "./v154/vendor/msgpackr.mjs",
  "./v154/config-v154.ini",
  "./v154/diagnostic-archive.mjs",
  "./v154/editing.css",
  "./v154/engine-v154.mjs",
  "./v154/version.mjs",
  "./v154/envelope-graph.mjs",
  "./v154/envelope-profiles.mjs",
  "./v154/envelope-time.mjs",
  "./v154/frequency-envelope.mjs",
  "./v154/logo.svg",
  "./v154/library-data.mjs",
  "./v154/name-allocator.mjs",
  "./name-dictionaries/manifest.json",
  "./name-dictionaries/0.txt",
  "./name-dictionaries/WORDNET-LICENSE.txt",
  "./v154/plist.mjs",
  "./v154/projects.mjs",
  "./v154/model.mjs",
  "./v154/modulation-demos.mjs",
  "./v154/output-scope.mjs",
  "./v154/pin-scope.mjs",
  "./v154/scope-comparison.mjs",
  "./v154/scope-canvas.mjs",
  "./v154/vanilla-scope.mjs",
  "./v154/vendor/oscilloscope.mjs",
  "./v154/palettes.css",
  "./v154/popup-panel.mjs",
  "./v154/components.css",
  "./v154/screens.css",
  "./v154/sequence-performance.mjs",
  "./v154/storage.mjs",
  "./v154/style.css",
  "./v154/topology-v103.mjs",
  "./v154/transport.mjs",
  "./v154/ui-components.mjs",
  "./v154/update-checker.mjs"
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
