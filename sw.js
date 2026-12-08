const CACHE = 'pin-synth-v139';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./pwa.js",
  "./v139/app.mjs",
  "./v139/config-v139.ini",
  "./v139/diagnostic-archive.mjs",
  "./v139/editing.css",
  "./v139/engine-v139.mjs",
  "./v139/envelope-graph.mjs",
  "./v139/envelope-profiles.mjs",
  "./v139/envelope-time.mjs",
  "./v139/frequency-envelope.mjs",
  "./v139/logo.svg",
  "./v139/library-data.mjs",
  "./v139/plist.mjs",
  "./v139/projects.mjs",
  "./v139/model.mjs",
  "./v139/modulation-demos.mjs",
  "./v139/output-scope.mjs",
  "./v139/pin-scope.mjs",
  "./v139/scope-comparison.mjs",
  "./v139/vendor/oscilloscope.mjs",
  "./v139/palettes.css",
  "./v139/popup-panel.mjs",
  "./v139/components.css",
  "./v139/screens.css",
  "./v139/sequence-performance.mjs",
  "./v139/storage.mjs",
  "./v139/style.css",
  "./v139/topology-v103.mjs",
  "./v139/transport.mjs",
  "./v139/ui-components.mjs",
  "./v139/update-checker.mjs"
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
