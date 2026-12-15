import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseIni} from '../src/js/model.mjs';
import {createTopology,topologyStamp} from '../src/js/topology-v103.mjs';
import {effectiveAudioCenter} from '../src/js/frequency-envelope.mjs';
const cfg=parseIni(readFileSync(new URL('../src/config.ini',import.meta.url),'utf8'));
globalThis.sampleRate=48000;globalThis.currentFrame=0;
let Engine;
globalThis.AudioWorkletProcessor=class{constructor(){this.port={postMessage(){},onmessage:null};}};
globalThis.registerProcessor=(name,cl)=>{if(name==='patch-matrix')Engine=cl;};
await import('../src/js/engine.mjs');
const t=createTopology(2,2),hold=(v=1)=>({delay:0,attack:0,sustain:0,startLevel:v,level:v,release:null,endLevel:v,enabled:true});
const pins=[{source:0,row:t.output,gain:1,pan:-1,ampEnv:hold()},{source:4,row:t.output,gain:1,pan:1,ampEnv:hold()}];
const patch={_id:'center-limit',name:'Center limit',centerScalePercent:3,topology:topologyStamp(t),frequency:[250,250,.5,1.5],pins,sourceEnvs:t.oscillators.map(()=>hold()),masterEnv:hold(),volume:.25,wet:0,decay:1.2};
assert.equal(effectiveAudioCenter(250,.03),20);assert.equal(effectiveAudioCenter(250,.03,4),30);assert.equal(effectiveAudioCenter(250,1,.03),20);assert.equal(effectiveAudioCenter(250,1),250);
function make(factor,changes={}){
 const p={...patch,...changes};globalThis.currentFrame=0;
 const e=new Engine({processorOptions:{...p,frequencies:p.frequency,oversampling:factor,centerScale:.03,modulation:cfg.modulation}});
 const send=data=>e.port.onmessage({data});send({type:'source',on:true,id:1});let frame=0;
 const tick=(blocks,each)=>{for(let i=0;i<blocks;i++){globalThis.currentFrame=frame;frame+=128;const pair=()=>[new Float32Array(128),new Float32Array(128)];e.process([], [pair(),pair()]);each?.(e.step.map(v=>v*e.dspRate));}};
 return {e,send,tick,p};
}
const near=(a,b)=>Math.abs(a-b)<1e-7;
for(const factor of [1,2,4,8]){
 const {e,send,tick,p}=make(factor);tick(80);let rate=e.step.map(v=>v*e.dspRate);
 assert.ok(near(rate[0],20)&&near(rate[1],20)&&near(rate[2],.5)&&near(rate[3],1.5));
 send({type:'sequence-config',tempo:3,masterPitch:-24,mode:'forward',playMode:'loop',pitchMin:-96,pitchMax:96,pitchStep:1,steps:[{patch:'saved:'+p._id,pitch:-12}],patches:[p]});
 send({type:'sequence-start',id:17,startIndex:0});tick(80);rate=e.step.map(v=>v*e.dspRate);
 assert.ok(near(rate[0],20)&&near(rate[1],20)&&near(rate[2],.5)&&near(rate[3],1.5));
 const env=make(factor,{sourceEnvs:[hold(.25),hold(),hold(),hold()]});env.tick(80);assert.ok(near(env.e.step[0]*env.e.dspRate,5));
 const fm=make(factor,{pins:[...pins,{source:t.oscillators[2].sourceOffset,row:2,gain:.5,ampEnv:hold()}]});let lo=Infinity,hi=0;fm.tick(1000,rate=>{lo=Math.min(lo,rate[0]);hi=Math.max(hi,rate[0]);});assert.ok(lo<10.1&&hi>29.9);
 const feedback=make(factor,{pins:[...pins,{source:2,row:2,gain:.5,ampEnv:hold()}]});let fmin=Infinity;feedback.tick(400,rate=>{fmin=Math.min(fmin,rate[0]);});assert.ok(fmin<20);
 console.log('PASS',factor+'x','center offset and sequence pitch floor 20 Hz, envelope yields 5 Hz, FM ranges',lo.toFixed(3),hi.toFixed(3),'self-FM below floor',fmin.toFixed(3),'LFOs unchanged');
}
