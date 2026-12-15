import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseIni} from '../src/js/model.mjs';
import {createTopology,topologyStamp} from '../src/js/topology-v103.mjs';
const cfg=parseIni(readFileSync(new URL('../src/config.ini',import.meta.url),'utf8'));
globalThis.sampleRate=48000;globalThis.currentFrame=0;
let Engine;globalThis.AudioWorkletProcessor=class{constructor(){this.port={postMessage(){},onmessage:null};}};
globalThis.registerProcessor=(name,cl)=>{if(name==='patch-matrix')Engine=cl;};await import('../src/js/engine.mjs');
const t=createTopology(2,1),hold=(v=1,enabled=true)=>({delay:0,attack:0,sustain:0,startLevel:v,level:v,release:null,endLevel:v,enabled});
const route=(source,row,gain=1)=>({source,row,gain,pan:0,ampEnv:hold()});
const p={name:'Test',topology:topologyStamp(t),frequency:[250,250,.5],centerScalePercent:100,pins:[route(0,t.output),route(1,t.output),route(2,t.output),route(0,6),route(6,5),route(7,7)],sourceEnvs:[hold(0),hold(),hold(0)],masterEnv:hold(),volume:.7,wet:0,decay:1};
function make(factor,changes={}){const patch={...p,...changes},e=new Engine({processorOptions:{...patch,frequencies:patch.frequency,oversampling:factor,modulation:cfg.modulation}});let frame=0;const send=data=>e.port.onmessage({data});send({type:'source',on:true,id:1});const tick=(blocks,cb)=>{for(let i=0;i<blocks;i++){globalThis.currentFrame=frame;frame+=128;const pair=()=>[new Float32Array(128),new Float32Array(128)];const out=pair();e.process([], [out,pair()]);cb?.(out);}};return {e,tick,send};}
for(const factor of [1,2,4,8]){
 const x=make(factor);x.e.phase[0]=.37;x.e.phase[2]=.73;const phase=x.e.phase[0];let seen=0;x.tick(400,channels=>{seen++;assert.equal(x.e.step[0],0);assert.equal(x.e.phase[0],phase);assert.ok(x.e.wave.slice(0,3).every(v=>v===0));assert.equal(x.e.wave[6],0);assert.equal(x.e.wave[7],0);assert.ok([...x.e.outgoing[0],...x.e.outgoing[2]].every(q=>q.signal===0));if(seen>20)assert.ok(channels.every(ch=>ch.every(v=>v===0)));});
 const restart={...p,sourceEnvs:[hold(1),hold(),hold(.2)]};x.send({type:'apply-preset',patch:restart});x.tick(80);assert.ok(x.e.step[0]>0&&x.e.phase[0]!==phase&&x.e.step[2]>0);assert.ok(x.e.wave.slice(0,3).some(v=>v!==0));
 const self=make(factor,{pins:[route(2,t.output),route(2,2)],sourceEnvs:[hold(),hold(),hold()]});self.e.applyPreset({...p,pins:[route(2,t.output),route(2,2)],sourceEnvs:[hold(),hold(),hold()]},undefined,true);self.e.phase[0]=.75;self.e.feedbackPositive[0]=0;let stalled=0;self.tick(120,()=>{if(self.e.step[0]===0){stalled++;assert.ok(self.e.wave.slice(0,3).every(v=>v===0));assert.ok(self.e.outgoing[0].every(q=>q.signal===0));}});assert.ok(stalled>0);
 const fm=make(factor,{pins:[route(1,t.output),route(6,2),route(3,2)],sourceEnvs:[hold(),hold(),hold()]});let zero=0;fm.tick(1000,()=>{if(fm.e.step[0]===0){zero++;assert.ok(fm.e.wave.slice(0,3).every(v=>v===0));}}); // Exact zero through an envelope is independently tested above; triangle FM plus a second modulator reaches the exact zero clamp.
 assert.ok(zero>0);
 const low=make(factor,{sourceEnvs:[hold(.0004),hold(),hold(.2)]});low.tick(80);assert.ok(low.e.step[0]>0&&low.e.step[0]*low.e.dspRate<1&&low.e.wave.slice(0,3).some(v=>v!==0));
 const levels=make(factor,{pins:[route(0,t.output)],sourceEnvs:[hold(),hold(),hold()]});const a={...p,centerScalePercent:40,volume:.1,wet:.9,decay:8},b={...a,centerScalePercent:80,volume:1,wet:.8,decay:9};levels.send({type:'volume',value:.32});levels.send({type:'wet',value:.12});levels.send({type:'decay',value:2.5});levels.send({type:'apply-preset',patch:a});levels.tick(100);assert.equal(levels.e.centerScaleTarget,.4);assert.equal(levels.e.volumeTarget,.32);assert.equal(levels.e.wetTarget,.12);assert.equal(levels.e.decay,2.5);
 levels.send({type:'sequence-config',tempo:120,masterPitch:0,mode:'forward',playMode:'loop',pitchMin:-96,pitchMax:96,pitchStep:1,steps:[{patch:'saved:first',pitch:0},{patch:'saved:second',pitch:0}],patches:[{...a,_id:'first',name:'First'},{...b,_id:'second',name:'Second'}]});levels.send({type:'sequence-start',id:4,startIndex:0});levels.tick(250);assert.equal(levels.e.centerScaleTarget,.8);assert.equal(levels.e.volumeTarget,.32);assert.equal(levels.e.wetTarget,.12);assert.equal(levels.e.decay,2.5);
 console.log('PASS',factor+'x','zero raw oscillator and LFO outputs, all outgoing routes, restart, feedback stall, nonzero sub-Hz, patch/sequence center and independent project/user output');
}
