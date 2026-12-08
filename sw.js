const CACHE = 'pin-synth-v152';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v152/app.mjs",
  "./v152/archive-client.mjs",
  "./v152/archive-worker.mjs",
  "./v152/archive-codec.mjs",
  "./v152/vendor/msgpackr.mjs",
  "./v152/config-v152.ini",
  "./v152/diagnostic-archive.mjs",
  "./v152/editing.css",
  "./v152/engine-v152.mjs",
  "./v152/version.mjs",
  "./v152/envelope-graph.mjs",
  "./v152/envelope-profiles.mjs",
  "./v152/envelope-time.mjs",
  "./v152/frequency-envelope.mjs",
  "./v152/logo.svg",
  "./v152/library-data.mjs",
  "./v152/name-allocator.mjs",
  "./name-dictionaries/manifest.json",
  "./name-dictionaries/0.txt",
  "./name-dictionaries/WORDNET-LICENSE.txt",
  "./v152/plist.mjs",
  "./v152/projects.mjs",
  "./v152/model.mjs",
  "./v152/modulation-demos.mjs",
  "./v152/output-scope.mjs",
  "./v152/pin-scope.mjs",
  "./v152/scope-comparison.mjs",
  "./v152/scope-canvas.mjs",
  "./v152/vanilla-scope.mjs",
  "./v152/vendor/oscilloscope.mjs",
  "./v152/palettes.css",
  "./v152/popup-panel.mjs",
  "./v152/components.css",
  "./v152/screens.css",
  "./v152/sequence-performance.mjs",
  "./v152/storage.mjs",
  "./v152/style.css",
  "./v152/topology-v103.mjs",
  "./v152/transport.mjs",
  "./v152/ui-components.mjs",
  "./v152/update-checker.mjs"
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
