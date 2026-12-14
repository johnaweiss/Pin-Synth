// Exercise the version handshake of the current, versioned AudioWorklet and app.
// The worklet runs its real render loop with a mock device clock and message port.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const {version}=JSON.parse(read('../version.json')),dir='../src/js/';
const {APPLICATION_VERSION,parseIni}=await import(dir+'model.mjs');
const {createTopology,topologyStamp}=await import(dir+'topology-v103.mjs');
const html=read('../index.html'),sw=read('../sw.js'),app=read(dir+'app.mjs'),startup=read(dir+'pwa-startup.mjs');
assert.equal(APPLICATION_VERSION,version);
assert.ok(html.includes('data-version="'+version+'"')&&html.includes('src="src/js/pwa-startup.mjs"')&&startup.includes("import('./app.mjs')"),'HTML must load current app through the PWA startup check');
assert.ok(sw.includes('pin-synth-v'+version)&&sw.includes('./src/js/engine.mjs'),'service worker must cache current engine');
assert.ok(sw.includes('./src/js/engine-outputs.mjs'),'service worker must cache the shared engine output definitions');
assert.ok(app.includes("'./engine.mjs'")&&app.includes('ready.engineRevision!==APPLICATION_VERSION'),'app checks the current worklet handshake');

globalThis.sampleRate=48000;globalThis.currentFrame=0;
const processors={};
globalThis.AudioWorkletProcessor=class{constructor(){this.messages=[];this.port={postMessage:m=>this.messages.push(m),onmessage:null};}};
globalThis.registerProcessor=(name,cls)=>processors[name]=cls;
await import(dir+'engine.mjs');
const cfg=parseIni(read('../src/config.ini')),t=createTopology(2,0);
const hold={delay:0,attack:0,sustain:0,startLevel:1,level:1,release:null,endLevel:1,enabled:false};
const pins=[{source:0,row:t.output,gain:1,pan:0,ampEnv:hold}];
const patch={name:'Startup probe',topology:topologyStamp(t),frequency:[250,250],pins,sourceEnvs:[hold,hold],masterEnv:hold,centerScalePercent:100};
const Engine=processors['patch-matrix'];
const engine=new Engine({processorOptions:{oversampling:1,topology:patch.topology,frequencies:patch.frequency,pins,volume:.5,wet:0,decay:1,reverbUnlocked:false,masterEnv:hold,sourceEnvs:patch.sourceEnvs,modulation:cfg.modulation}});
const send=data=>engine.port.onmessage({data});
let frames=0;
function render(count){let energy=0;for(let i=0;i<count;i++){
 globalThis.currentFrame=frames;const pair=()=>[new Float32Array(128),new Float32Array(128)];const speakers=pair(),scope=pair();
 engine.process([], [speakers,scope]);frames+=128;
 for(const c of speakers)for(const v of c)energy+=v*v;
}return energy;}
send({type:'prepare-start'});
assert.equal(render(282),0,'speaker must be silent during prepare-start');
const ready=engine.messages.filter(m=>m.type==='startup-ready');
assert.equal(ready.length,1,'exactly one real startup acknowledgement');
assert.equal(ready[0].engineRevision,APPLICATION_VERSION,'worklet startup version must equal app version');
assert.ok(ready[0].stableFrames>=48000*.75);
send({type:'matrix-start',patch,id:1,stepVolume:1,stepSoftClip:true});
assert.ok(render(200)>0,'patch must produce audible PCM after successful handshake');
const signals=engine.messages.filter(m=>m.type==='matrix-signal');
assert.ok(signals.length>0&&signals.every(m=>m.engineRevision===APPLICATION_VERSION),'worklet signal telemetry must report current app version');
console.log('PASS v'+version+' startup handshake, silent preparation, audible patch PCM and current engine telemetry');
