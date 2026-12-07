const CACHE = 'pin-synth-v117-pages-1';
const ASSETS = [
  "./",
  "./app.mjs",
  "./config-v117.ini",
  "./diagnostic-archive.mjs",
  "./editing.css",
  "./engine-v117.mjs",
  "./envelope-graph.mjs",
  "./envelope-shape.mjs",
  "./envelope-time.mjs",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-192.svg",
  "./icon-512.svg",
  "./index.html",
  "./library-data.mjs",
  "./listbox.mjs",
  "./manifest.webmanifest",
  "./model.mjs",
  "./modulation-demos.mjs",
  "./output-scope.mjs",
  "./palettes.css",
  "./popup-panel.mjs",
  "./pwa.js",
  "./screens.css",
  "./sequence-performance.mjs",
  "./storage.mjs",
  "./style.css",
  "./topology-v103.mjs",
  "./transport.mjs",
  "./ui-components.mjs"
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
