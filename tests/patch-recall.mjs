import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseIni,configureModelTopology} from '../src/js/model.mjs';
import {createTopology,topologyStamp} from '../src/js/topology-v103.mjs';
const cfg=parseIni(readFileSync(new URL('../src/config.ini',import.meta.url),'utf8'));
const appURL=new URL('../src/js/app.mjs',import.meta.url);
const code=readFileSync(appURL,'utf8').replace(/from\s+(['"])(\.\/[^'"]+)\1/g,(_m,q,p)=>'from '+q+new URL(p,appURL).href+q).replace(/\bboot\(\);\s*$/, `
export function test(p,c,t){
 config=c;reverbUnlocked=false;seqRunning=false;seqSelected=-1;
 const saved=normalizeNative(p);
 presets=[saved];workingPresetName=saved.name;
 const fitted=normalizePreset(saved,t);
 const matches=v=>sameSavedSound(saved,savedPatchSignature(v),patchTopology(v));
 const changed=fn=>{const q=clone(fitted);fn(q);return !matches(q);};
 const recalled=matches(fitted),diagnostic=diagnosticPatchSnapshot(fitted).identity;
 const offset=changed(q=>q.centerScalePercent=25),pin=changed(q=>q.pins[0].gain=.5),pan=changed(q=>q.pins[0].pan=.5),freq=changed(q=>q.frequency[0]=500),env=changed(q=>q.pins[0].ampEnv.level=.5),master=changed(q=>q.masterEnv.level=.5);
 const extra=t.oscillators.length>p.frequency.length?changed(q=>q.frequency[t.oscillators.length-1]*=1.5):true;
 const remove=t.audioCount<p.topology.audioCount||t.lfoCount<p.topology.lfoCount;
 return {recalled,diagnostic,offset,pin,pan,freq,env,master,extra,remove};
}`);
const app=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const t=createTopology(2,0),hold=()=>({delay:0,attack:0,sustain:0,startLevel:1,level:1,release:null,endLevel:1,enabled:false});
const p={name:'Stereo test',topology:topologyStamp(t),frequency:[250,250],pins:[{source:0,row:t.output,gain:1,pan:-1,ampEnv:hold()},{source:4,row:t.output,gain:1,pan:1,ampEnv:hold()}],sourceEnvs:[hold(),hold()],masterEnv:hold(),volume:1,wet:0,decay:1.2};
let checks=0;
for(const [a,l] of [[2,0],[2,2],[3,2],[10,10],[1,0]]){
 configureModelTopology(a,l,cfg);
 const v=app.test(p,cfg,createTopology(a,l));
 assert.equal(v.recalled,!v.remove);
 assert.equal(v.diagnostic.modified,v.remove);
 assert.ok(v.offset&&v.pin&&v.pan&&v.freq&&v.env&&v.master&&v.extra);
 console.log('PASS',a+' audio / '+l+' LFO: unedited fitted recall is saved, real edits distinguished');checks+=8;
}
console.log(checks+' recall checks passed');
