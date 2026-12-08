const CACHE = 'pin-synth-v138';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v138/app.mjs",
  "./v138/config-v138.ini",
  "./v138/diagnostic-archive.mjs",
  "./v138/editing.css",
  "./v138/engine-v138.mjs",
  "./v138/envelope-graph.mjs",
  "./v138/envelope-profiles.mjs",
  "./v138/envelope-time.mjs",
  "./v138/frequency-envelope.mjs",
  "./v138/logo.svg",
  "./v138/library-data.mjs",
  "./v138/plist.mjs",
  "./v138/projects.mjs",
  "./v138/model.mjs",
  "./v138/modulation-demos.mjs",
  "./v138/output-scope.mjs",
  "./v138/pin-scope.mjs",
  "./v138/scope-comparison.mjs",
  "./v138/vendor/oscilloscope.mjs",
  "./v138/palettes.css",
  "./v138/popup-panel.mjs",
  "./v138/components.css",
  "./v138/screens.css",
  "./v138/sequence-performance.mjs",
  "./v138/storage.mjs",
  "./v138/style.css",
  "./v138/topology-v103.mjs",
  "./v138/transport.mjs",
  "./v138/ui-components.mjs",
  "./v138/update-checker.mjs"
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
