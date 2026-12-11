import {factoryDemoProject} from '../src/js/projects.mjs';
const demo=factoryDemoProject(), base=demo.sequences[0].sequence;
const deep=structuredClone;
export function fixture(name, patchCount, sequenceCount, stepsPerSequence, undoCount) {
 const patches=Array.from({length:patchCount},(_,i)=>{
  const p=deep(demo.patches[i%demo.patches.length]);p.name='Patch '+i;
  p.frequency[0]+=i%90/10;
  p.envelopes=p.pins.map(q=>({key:q.source+':'+q.row,ampEnv:{...q.ampEnv}}));
  return p;
 });
 function arrangement(n) {
  const arr=deep(base);arr.steps=Array.from({length:stepsPerSequence},(_,i)=>{
   const patch=patches[(i+n)%patches.length],voice='saved:'+patch.name;
   return {patch:voice,pitch:i%24-12,...(i%11===0?{drafts:{[voice]:deep(patch)},volume:.75}:{}),...(i%7===0?{randomPitch:true}:{}),...(i%19===0?{randomGroup:[voice,'saved:'+patches[(i+n+1)%patches.length].name]}:{})};
  });arr.currentPatch=deep(patches[n%patches.length]);return arr;
 }
 const sequences=Array.from({length:sequenceCount},(_,i)=>({name:'Sequence '+i,createdAt:i,sequence:arrangement(i)}));
 const history=Array.from({length:undoCount},(_,i)=>({undoOrder:i*2+1,action:'Envelope edit',editor:deep(patches[i%patches.length]),memory:[],reverbUnlocked:false,globalFields:{},sequenceContext:false,workingPresetName:patches[i%patches.length].name,drafts:null,stepDrafts:null,working:null}));
 const sequenceHistory=Array.from({length:undoCount},(_,i)=>({undoOrder:i*2+2,stepEdit:{i:i%stepsPerSequence,field:'pitch',value:i%24-12}}));
 const workspace={state:{topology:patches[0].topology,current:deep(patches[0]),workingPresetName:patches[0].name,memory:[],randomTemplates:{amp:{all:{},pins:{}},freq:{all:{},pins:{}}},reverbUnlocked:false},sequence:arrangement(0),selectedSequence:'Sequence 0',history,sequenceHistory};
 return {name,createdAt:0,patches,sequences,workspace,unsupportedPatches:[],unsupportedSequences:[]};
}
