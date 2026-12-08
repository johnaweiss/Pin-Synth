const CACHE = 'pin-synth-v153';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v153/app.mjs",
  "./v153/archive-client.mjs",
  "./v153/archive-worker.mjs",
  "./v153/archive-codec.mjs",
  "./v153/vendor/msgpackr.mjs",
  "./v153/config-v153.ini",
  "./v153/diagnostic-archive.mjs",
  "./v153/editing.css",
  "./v153/engine-v153.mjs",
  "./v153/version.mjs",
  "./v153/envelope-graph.mjs",
  "./v153/envelope-profiles.mjs",
  "./v153/envelope-time.mjs",
  "./v153/frequency-envelope.mjs",
  "./v153/logo.svg",
  "./v153/library-data.mjs",
  "./v153/name-allocator.mjs",
  "./name-dictionaries/manifest.json",
  "./name-dictionaries/0.txt",
  "./name-dictionaries/WORDNET-LICENSE.txt",
  "./v153/plist.mjs",
  "./v153/projects.mjs",
  "./v153/model.mjs",
  "./v153/modulation-demos.mjs",
  "./v153/output-scope.mjs",
  "./v153/pin-scope.mjs",
  "./v153/scope-comparison.mjs",
  "./v153/scope-canvas.mjs",
  "./v153/vanilla-scope.mjs",
  "./v153/vendor/oscilloscope.mjs",
  "./v153/palettes.css",
  "./v153/popup-panel.mjs",
  "./v153/components.css",
  "./v153/screens.css",
  "./v153/sequence-performance.mjs",
  "./v153/storage.mjs",
  "./v153/style.css",
  "./v153/topology-v103.mjs",
  "./v153/transport.mjs",
  "./v153/ui-components.mjs",
  "./v153/update-checker.mjs"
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
