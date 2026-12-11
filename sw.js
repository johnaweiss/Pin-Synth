const CACHE = 'pin-synth-v156';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./name-dictionaries/manifest.json",
  "./name-dictionaries/0.txt",
  "./name-dictionaries/WORDNET-LICENSE.txt",
  "./src/config.ini",
  "./src/images/icon-192.png",
  "./src/images/icon-512.png",
  "./src/images/logo.svg",
  "./src/css/style.css",
  "./src/css/palettes.css",
  "./src/css/editing.css",
  "./src/css/screens.css",
  "./src/css/components.css",
  "./src/js/app.mjs",
  "./src/js/archive-client.mjs",
  "./src/js/archive-codec.mjs",
  "./src/js/archive-worker.mjs",
  "./src/js/diagnostic-archive.mjs",
  "./src/js/engine.mjs",
  "./src/js/envelope-graph.mjs",
  "./src/js/envelope-profiles.mjs",
  "./src/js/envelope-time.mjs",
  "./src/js/frequency-envelope.mjs",
  "./src/js/library-data.mjs",
  "./src/js/model.mjs",
  "./src/js/modulation-demos.mjs",
  "./src/js/name-allocator.mjs",
  "./src/js/output-scope.mjs",
  "./src/js/pin-scope.mjs",
  "./src/js/plist.mjs",
  "./src/js/popup-panel.mjs",
  "./src/js/projects.mjs",
  "./src/js/pwa.js",
  "./src/js/scope-canvas.mjs",
  "./src/js/scope-comparison.mjs",
  "./src/js/sequence-performance.mjs",
  "./src/js/storage.mjs",
  "./src/js/topology-v103.mjs",
  "./src/js/transport.mjs",
  "./src/js/ui-components.mjs",
  "./src/js/update-checker.mjs",
  "./src/js/vanilla-scope.mjs",
  "./src/js/version.mjs",
  "./src/js/vendor/msgpackr.mjs",
  "./src/js/vendor/oscilloscope.mjs"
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
