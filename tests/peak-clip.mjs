// Exercise the actual mixer, rendered device frames and pre-effects scope.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createTopology,topologyStamp} from '../v149/topology-v103.mjs';
import {parseIni} from '../v149/model.mjs';
const cfg=parseIni(readFileSync(new URL('../v149/config-v149.ini',import.meta.url),'utf8'));
globalThis.sampleRate=48000;globalThis.currentFrame=0;
const processors={};
globalThis.AudioWorkletProcessor=class{constructor(){this.port={postMessage(){},onmessage:null};}};
globalThis.registerProcessor=(name,cls)=>processors[name]=cls;
await import('../v149/engine-v149.mjs');
const Engine=processors['patch-matrix'],t=createTopology(2,0);
const hold=()=>({delay:0,attack:0,sustain:0,startLevel:1,level:1,release:null,endLevel:1,enabled:true});
const pins=[{source:0,pan:-1},{source:4,pan:1}].map(p=>({...p,row:t.output,gain:1,ampEnv:hold()}));
function engine({factor=1,volume=1,wet=0,masterEnv=hold(),routes=pins}={}){
 globalThis.currentFrame=0;
 const e=new Engine({processorOptions:{oversampling:factor,topology:topologyStamp(t),frequencies:[250,250],volume,wet,decay:1.2,reverbUnlocked:false,pins:routes,masterEnv,sourceEnvs:[hold(),hold()],modulation:cfg.modulation}});
 e.port.onmessage({data:{type:'source',on:true,id:1}});return e;
}
const expected=v=>Math.abs(v)<=.99?v:Math.abs(v)>=1.01?Math.sign(v):v-Math.sign(v)*25*(Math.abs(v)-.99)**2;
const pair=()=>[new Float32Array(128),new Float32Array(128)];
let checks=0;
function check(ok,name){assert.ok(ok,name);checks++;console.log('PASS',name);}
{
 const e=engine(),bus=e.buses[0],p=e.routes[t.output][0];
 e.level=1;p.gain=p.target=1;p.left=p.leftTarget=1;
 // Probe the exact internal mixer with real route data.
 let prior=-Infinity,monotone=true,identity=true,symmetric=true,maxError=0;
 for(let i=-20000;i<=20000;i++){
  const value=i/10000;
  p.signal=value;e.mixBus(bus,1,false,0);
  const out=bus.internalDry;
  monotone&&=out>=prior-1e-14&&Math.abs(out)<=1;prior=out;
  if(Math.abs(value)<=.99)identity&&=Object.is(value,out)||value===out;
  maxError=Math.max(maxError,Math.abs(out-expected(value)));
  p.signal=-value;e.mixBus(bus,1,false,0);symmetric&&=out===-bus.internalDry;
 }
 check(identity,'mixer passes every sampled value through ±0.99 unchanged');
 check(monotone&&symmetric&&maxError<1e-13,'symmetric monotone bounded knee, exact quadratic curve');
 const output=value=>{p.signal=value;e.mixBus(bus,1,false,0);return bus.internalDry;};
 const h=1e-6;
 check(Math.abs((output(.99+h)-output(.99))/h-1)<.0001&&Math.abs((output(1.01)-output(1.01-h))/h)<.0001,'continuous slope at both knee boundaries');
 check(Math.abs(output(1)-.9975)<1e-14,'unit input reaches 99.75% FS');
 e.volume=.25;p.signal=2;e.mixBus(bus,1,false,0);
 check(bus.internalDry===.5,'overloaded sum attenuated by master volume is not clipped');
 e.volume=1;e.mixBus(bus,.25,false,0);
 check(bus.internalDry===.5,'overloaded sum attenuated by master envelope is not clipped');
 e.reverbIndependence=1;e.wave[p.source]=2;e.volume=.25;e.mixBus(bus,.25,true,0);
 check(bus.internalDry===.125&&bus.internalWet===.5,'independent reverb send is linear below the knee');
 e.volume=1;e.stepVolume=2;e.stepSoftClip=true;p.signal=.4;e.mixBus(bus,1,false,0);
 check(bus.internalDry===.8,'boosted step passes sub-knee samples unchanged');
 p.signal=.503;e.mixBus(bus,1,false,0);check(Math.abs(bus.internalDry-expected(1.006))<1e-14,'boosted step soft clip applies only to peak');
 e.stepSoftClip=false;e.mixBus(bus,1,false,0);check(bus.internalDry===1.006,'boosted step clip OFF bypasses soft knee');
 check(e.outputBus(bus,5,5,false,0,1)===1&&bus.lastDry===1,'device safety clamp bounds overloaded clip-OFF frames and dry scope');
 check(e.outputBus(bus,-5,-5,true,1,1)===1&&e.outputBus(bus,-5,-5,false,.5,1)===0&&e.outputBus(bus,-5,-5,false,0,1)===-1,'transition correction remains bounded for opposite over-range inputs');
}
for(const factor of [1,2,4,8]){
 const full=engine({factor}),half=engine({factor,volume:.5}),over=engine({factor,routes:[...pins,{...pins[0],source:3}]});
 const peak=[0,0];let match=true,exactQuiet=true,finite=true,overPeak=0,overExact=true,reference=0;
 for(let i=0;i<750;i++){
  globalThis.currentFrame=i*128;
  const a=pair(),b=pair(),c=pair(),d=pair(),f=pair(),g=pair();
  full.process([], [a,b]);half.process([], [c,d]);over.process([], [f,g]);
  if(i<500)continue;
  for(let n=0;n<128;n++)for(let k=0;k<2;k++){
   const x=b[k][n],y=d[k][n];peak[k]=Math.max(peak[k],Math.abs(x));
   match&&=a[k][n]===x;finite&&=Number.isFinite(x)&&Math.abs(x)<=1&&Math.abs(g[k][n])<=1&&f[k][n]===g[k][n];
   // Filtered waveforms can differ at sub-knee device samples when the
   // internal samples that contribute to them included a clipped peak.
   if(factor===1){exactQuiet&&=Math.abs(x-expected(y*2))<1e-7;if(k===0)overExact&&=Math.abs(g[k][n]-expected(y*4))<2e-7;}
   if(k===0)overPeak=Math.max(overPeak,Math.abs(g[k][n]));
  }
 }
 check(match&&finite&&overPeak>.999, factor+'x dry scope equals actual dry speaker PCM; all over-range frames bounded');
 check(peak.every(p=>p>.98&&p<=1),factor+'x full-gain stereo tone peaks '+peak.map(p=>p.toFixed(7)).join(' / '));
 if(factor===1)check(exactQuiet&&overExact,'1x complete stereo waveforms and overloaded sum match the mathematical peak-only curve');
}
console.log(checks+' peak-clip checks passed');
