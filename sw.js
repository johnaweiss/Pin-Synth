const CACHE = 'pin-synth-v141';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v141/app.mjs",
  "./v141/archive-client.mjs",
  "./v141/archive-worker.mjs",
  "./v141/archive-codec.mjs",
  "./v141/vendor/msgpackr.mjs",
  "./v141/config-v141.ini",
  "./v141/diagnostic-archive.mjs",
  "./v141/editing.css",
  "./v141/engine-v141.mjs",
  "./v141/envelope-graph.mjs",
  "./v141/envelope-profiles.mjs",
  "./v141/envelope-time.mjs",
  "./v141/frequency-envelope.mjs",
  "./v141/logo.svg",
  "./v141/library-data.mjs",
  "./v141/name-allocator.mjs",
  "./name-dictionaries/manifest.json",
  "./name-dictionaries/0.txt",
  "./name-dictionaries/WORDNET-LICENSE.txt",
  "./v141/plist.mjs",
  "./v141/projects.mjs",
  "./v141/model.mjs",
  "./v141/modulation-demos.mjs",
  "./v141/output-scope.mjs",
  "./v141/pin-scope.mjs",
  "./v141/scope-comparison.mjs",
  "./v141/vendor/oscilloscope.mjs",
  "./v141/palettes.css",
  "./v141/popup-panel.mjs",
  "./v141/components.css",
  "./v141/screens.css",
  "./v141/sequence-performance.mjs",
  "./v141/storage.mjs",
  "./v141/style.css",
  "./v141/topology-v103.mjs",
  "./v141/transport.mjs",
  "./v141/ui-components.mjs",
  "./v141/update-checker.mjs"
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
