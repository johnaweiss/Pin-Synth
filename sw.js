const CACHE = 'pin-synth-v160';
const version = CACHE.slice('pin-synth-v'.length);
const compatibleStorageSince = 158;
const ASSETS = [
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
  "./src/js/engine-outputs.mjs",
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
  "./src/js/pwa-startup.mjs",
  "./src/js/pwa-update.mjs",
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
const index = new URL('./index.html',base);
const purgeRequired = new URL('./purge-required',base);
self.addEventListener('install', event => {
 event.waitUntil((async () => {
  // Automatic update checks use the active worker's URL. A different release
  // can install only after the page registers its new URL.
  if(new URL(self.location.href).searchParams.get('v')!==version)throw Error('Pin Synth update requires approval.');
  const cache=await caches.open(CACHE);
  await cache.addAll(ASSETS.map(p=>new Request(new URL(p,base),{cache:'reload'})));
  const html=await (await cache.match(index)).text();
  const editorVersion=await (await cache.match(new URL('./src/js/version.mjs',base))).text();
  if(!html.includes('data-version="'+version+'"')||!editorVersion.includes('APPLICATION_VERSION='+version+';'))throw Error('Pin Synth release files do not match.');
  const previous=self.registration.active;
  if(previous&&(Number(new URL(previous.scriptURL).searchParams.get('v'))<compatibleStorageSince||await caches.match(purgeRequired))){
   await cache.put(purgeRequired,new Response());
  }
 })());
});
self.addEventListener('message', event => {
 if(event.data?.type!=='activate-update'||!event.ports[0])return;
 event.waitUntil((async () => {
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  if(windows.some(client=>client.id!==event.source.id&&client.url.startsWith(base.href))){
   event.ports[0].postMessage({error:'Close the other Pin Synth windows and try again.'});
   return;
  }
  await self.skipWaiting();
  event.ports[0].postMessage({});
 })());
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
 if(request.mode==='navigate'&&(url.pathname===base.pathname||url.pathname===index.pathname)){
 event.respondWith(caches.open(CACHE).then(cache=>cache.match(index)).then(response=>response??Response.error()));
 }else if(url.pathname===new URL("./manifest.webmanifest",base).pathname||url.pathname===new URL("./name-dictionaries/manifest.json",base).pathname){
 event.respondWith(fetch(request,{cache:"no-cache"}).then(async response=>{if(response.ok){const cache=await caches.open(CACHE);await cache.put(url.href,response.clone());return response;}return (await (await caches.open(CACHE)).match(url.href,{ignoreSearch:true}))??response;}).catch(async()=> (await caches.open(CACHE)).match(url.href,{ignoreSearch:true})));
 }else if(paths.has(url.pathname)){
 event.respondWith(caches.open(CACHE).then(cache=>cache.match(url.href,{ignoreSearch:true})).then(response=>response??Response.error()));
 }
});
