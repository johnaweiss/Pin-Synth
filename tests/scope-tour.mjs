// Correct and replay the actual archived tour; no app persistence changes.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {decodeArchive,encodeArchive} from '../v149/archive-codec.mjs';
import {decodeProjects,projectExport} from '../v149/projects.mjs';
import {parseIni} from '../v149/model.mjs';
import {scopeWindow} from '../v149/output-scope.mjs';
import {vanillaWindow} from '../v149/vanilla-scope.mjs';
import {mathiasWindow} from '../v149/vendor/oscilloscope.mjs';
const [input,output]=process.argv.slice(2);
if(!input||!output)throw Error('Pass source scope-tour archive and corrected output filename');
const [project]=decodeProjects(decodeArchive(readFileSync(input)));
project.name='Scope tests v149';
function remapPins(p,sources){
 p.pins=p.pins.map((pin,i)=>({...pin,source:sources[i]}));
 p.envelopes=p.pins.map(pin=>({key:pin.source+':'+pin.row,ampEnv:pin.ampEnv})).sort((a,b)=>a.key.localeCompare(b.key));
}
// All reference waveforms share one oscillator. At step 15 the same-phase
// sine and triangle sum to >1 even when oscillator phases carry across notes.
for(const i of [0,16])remapPins(project.patches[i],[0,1]);
remapPins(project.patches[14],[0,1,3]);
const reference=project.patches[0];
project.sequences[0].sequence.currentPatch=structuredClone(reference);
if(project.workspace){project.workspace.state.current=structuredClone(reference);project.workspace.sequence.currentPatch=structuredClone(reference);}
const archive=encodeArchive(projectExport([project]));assert.deepEqual(decodeProjects(decodeArchive(archive))[0],project);writeFileSync(output,archive);
const cfg=parseIni(readFileSync(new URL('../v149/config-v149.ini',import.meta.url),'utf8'));
globalThis.sampleRate=48000;globalThis.currentFrame=0;let Engine;
globalThis.AudioWorkletProcessor=class{constructor(){this.port={postMessage(){},onmessage:null};}};
globalThis.registerProcessor=(n,C)=>{if(n==='patch-matrix')Engine=C;};await import('../v149/engine-v149.mjs');
const pair=()=>[new Float32Array(128),new Float32Array(128)];
const seq=project.sequences[0].sequence;
function engine(p,oversampling=1){const e=new Engine({processorOptions:{...p,frequencies:p.frequency,centerScale:p.centerScalePercent/100,oversampling,volume:1,wet:0,decay:1.2,reverbUnlocked:false,modulation:cfg.modulation}});e.port.onmessage({data:{type:'source',on:true,id:1}});return e;}
const finders=[scopeWindow,vanillaWindow,mathiasWindow];
function checkLock(d,hz,ms,fft,label){
 // Actual worklet samples, with many shifted real history boundaries.
 for(const find of finders){
  const phases=[];let qualified=0;
  for(let k=0;k<2000;k+=13){const w=find(d.subarray(k,k+fft),48000,ms,'rising');assert.ok(w.triggered);qualified+=w.method==='qualified';phases.push(((k+w.from+(w.offset??0))*hz/48000%1+1)%1);}
  // Circular distance avoids a discontinuity when the phase wraps at 1.
  const origin=phases[0],deviation=Math.max(...phases.map(x=>Math.abs(((x-origin+1.5)%1)-.5)*360));
  console.log(label,find.name,'max phase deviation',deviation.toFixed(2),'deg',qualified+'/'+phases.length,'qualified');
  assert.ok(deviation<(hz===7200?5:12),'phase jumps between inequivalent edges: '+label+' '+find.name);
 }
}
for(const tempo of [18,3]){
 globalThis.currentFrame=0;const e=engine(reference),send=data=>e.port.onmessage({data});
 let index=-1,age=0,complete=false;const peaks=project.patches.slice(0,17).map(()=>[0,0]),means=peaks.map(()=>[0,0]),counts=peaks.map(()=>0),saved=[[],[]],clipCounts=[0,0],stalls=[0,0];
 e.port.postMessage=m=>{if(m.type==='sequence-note'){index=m.index;age=0;}if(m.type==='sequence-complete')complete=true;};
 send({type:'sequence-config',tempo,masterPitch:0,mode:'forward',playMode:'once',pitchMin:-96,pitchMax:96,pitchStep:1,steps:seq.steps,patches:project.patches});
 send({type:'sequence-start',id:5,currentPatch:seq.currentPatch,startIndex:0});
 const out=pair(),tap=pair();
 for(let i=0;!complete&&i<Math.ceil(17*60/tempo*375)+200;i++){
  globalThis.currentFrame=i*128;e.process([], [out,tap]);age++;if(index<0||age<=150||complete)continue;
  if((index===12||index===13)&&e.step[0]===0){stalls[index-12]++;assert.ok(e.wave.slice(0,3).every(v=>v===0));}
  for(let c=0;c<2;c++)for(const v of tap[c]){assert.ok(Number.isFinite(v)&&Math.abs(v)<=1);peaks[index][c]=Math.max(peaks[index][c],Math.abs(v));means[index][c]+=v;if(index===14&&Math.abs(v)>=.999)clipCounts[c]++;}
  counts[index]+=128;
  if(index===5&&saved[0].length<8192)saved[0].push(...tap[1]);
  if(index===9&&saved[1].length<8192)saved[1].push(...tap[0]);
 }
 assert.ok(complete);assert.deepEqual(peaks[6],[Math.fround(.6),0]);assert.deepEqual(peaks[7],[0,0]);assert.equal(peaks[14][0],1);assert.ok(clipCounts[0]>0&&clipCounts[1]===0);assert.ok(Math.abs(peaks[14][1]-.7)<1e-5);assert.ok(stalls.every(n=>n>0));
 console.log(tempo+' BPM sequence: step 7 '+peaks[6]+' step 8 '+peaks[7]+' step 15 '+peaks[14]+' clipped samples '+clipCounts+' step 14 L mean '+means[13][0]/counts[13]);
 checkLock(Float32Array.from(saved[0]),7200,7000/3100,2048,tempo+' BPM step 6R');
 checkLock(Float32Array.from(saved[1]),1137,28,4096,tempo+' BPM step 10L');
}
console.log('Scope tour validated, '+archive.length+' bytes');
