// Offline comparison of the supplied patch. No output high-pass or DC removal.
import {readFileSync} from 'node:fs';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
import {parseIni} from '../v147/model.mjs';import {limitFrequencyEnvelope,frequencyEnvelopeLimits} from '../v147/frequency-envelope.mjs';
const cfg=parseIni(readFileSync(new URL('../v147/config-v147.ini',import.meta.url),'utf8'));
const raw=JSON.parse(readFileSync(process.argv[2],'utf8')).patches[0];const p={...raw,sourceEnvs:raw.sourceEnvs.map(e=>limitFrequencyEnvelope(e,frequencyEnvelopeLimits(cfg)))};
globalThis.sampleRate=48000;globalThis.currentFrame=0;let E;globalThis.AudioWorkletProcessor=class{constructor(){this.port={postMessage(){},onmessage:null};}};globalThis.registerProcessor=(name,C)=>{if(name==='patch-matrix')E=C;};
for(const version of [146,147]){await import(pathToFileURL(resolve('v'+version,'engine-v'+version+'.mjs')));for(const factor of [1,4]){
 const e=new E({processorOptions:{...p,frequencies:p.frequency,oversampling:factor,modulation:cfg.modulation,wet:0}});e.port.onmessage({data:{type:'source',on:true,id:1}});
 const l=new Float32Array(128),r=new Float32Array(128);let zero=0,nonzeroAtZero=0,min=Infinity,max=-Infinity,sum=0,sq=0;const seconds=[];
 for(let b=0;b<42*375;b++){globalThis.currentFrame=b*128;e.process([],[[l,r]]);if(e.step[0]===0){zero++;if(e.wave.slice(0,3).some(v=>v!==0))nonzeroAtZero++;}for(const x of l){sum+=x;sq+=x*x;min=Math.min(min,x);max=Math.max(max,x);}if((b+1)%375===0){seconds.push({second:(b+1)/375-1,mean:sum/48000,rms:Math.sqrt(sq/48000),min,max,stalledBlocks:zero,nonzeroAtZero});zero=nonzeroAtZero=sum=sq=0;min=Infinity;max=-Infinity;}}
 const selected=seconds[18],stalled=seconds.reduce((n,s)=>n+s.stalledBlocks,0),nonzero=seconds.reduce((n,s)=>n+s.nonzeroAtZero,0);console.log(JSON.stringify({version,factor,second18:selected,stalled,nonzeroAtZero:nonzero,meanAfter39:seconds.slice(39).map(s=>s.mean)}));
}}
