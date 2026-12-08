const CACHE = 'pin-synth-v136';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v136/app.mjs",
  "./v136/config-v136.ini",
  "./v136/diagnostic-archive.mjs",
  "./v136/editing.css",
  "./v136/engine-v136.mjs",
  "./v136/envelope-graph.mjs",
  "./v136/envelope-profiles.mjs",
  "./v136/envelope-time.mjs",
  "./v136/frequency-envelope.mjs",
  "./v136/logo.svg",
  "./v136/library-data.mjs",
  "./v136/plist.mjs",
  "./v136/projects.mjs",
  "./v136/model.mjs",
  "./v136/modulation-demos.mjs",
  "./v136/output-scope.mjs",
  "./v136/pin-scope.mjs",
  "./v136/scope-comparison.mjs",
  "./v136/vendor/oscilloscope.mjs",
  "./v136/palettes.css",
  "./v136/popup-panel.mjs",
  "./v136/components.css",
  "./v136/screens.css",
  "./v136/sequence-performance.mjs",
  "./v136/storage.mjs",
  "./v136/style.css",
  "./v136/topology-v103.mjs",
  "./v136/transport.mjs",
  "./v136/ui-components.mjs"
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
 }else if(url.pathname===new URL("./manifest.webmanifest",base).pathname){
 event.respondWith(fetch(request,{cache:"no-cache"}).catch(async()=> (await caches.open(CACHE)).match(url.href,{ignoreSearch:true})));
 }else if(paths.has(url.pathname)){
 event.respondWith(caches.open(CACHE).then(cache=>cache.match(url.href,{ignoreSearch:true})).then(response=>response||fetch(request)));
 }
});
