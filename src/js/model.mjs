import {APPLICATION_VERSION} from './version.mjs';
import {limitFrequencyEnvelope,frequencyEnvelopeLimits} from './frequency-envelope.mjs';
import { readPerformanceData } from './sequence-performance.mjs';
import { snapSpinner } from './ui-components.mjs';
import { createTopology, patchTopology } from './topology-v103.mjs';
import { clampEnvelopeTimes } from './envelope-time.mjs';
/** Pure synth data and configuration. No DOM, browser storage or audio context. */
/** @typedef {{min:number,max:number,default:number,step:number}} RangeConfig */
/** @typedef {'amp'|'freq'|'master'} EnvelopeKind */
/** @typedef {{delay:number,attack:number,level:number,startLevel:number,endLevel:number,sustain:number,release:number|null,enabled?:boolean}} Envelope */
/** @typedef {{source:number,row:number,gain:number,ampEnv?:Envelope}} Pin */
/** @typedef {{name:string,frequency:number[],pins:Pin[],envelopes?:{key:string,ampEnv:Envelope}[],sourceEnvs?:Envelope[],masterEnv?:Envelope,centerScalePercent?:number}} Patch */
/** @typedef {{pitch:number,patch:string,fixedPatch?:string,randomGroup?:string[],randomPitch?:boolean,volume?:number,softClip?:boolean}} SequenceStep */
/** @typedef {{tempo:number,masterPitch:number,mode:string,steps:SequenceStep[],currentPatch?:Patch,voiceDrafts?:Record<string,Patch>}} Sequence */
/** @typedef {{name:string,sequence:Sequence}} SavedSequence */

export const topology=createTopology();
export const sources=topology.sources;
export const dests=topology.ports.map(p=>p.name);
export const wavePaths={Sine:'M1 8 C4 -1 8 -1 12 8 S20 17 23 8',Triangle:'M1 8 L6 1 L17 15 L23 8',Square:'M1 15 V1 H12 V15 H23 V1'};
export const pinKey=(source,row)=>source+':'+row;
export const allowedPin=(source,row)=>topology.allowed(source,row);
export const frequencyKeys=topology.oscillators.map(o=>o.id);
export const names=topology.oscillators.map(o=>o.name);
/** Mutable editor topology; DSP topology descriptors stay immutable. */
export function configureModelTopology(audioCount,lfoCount,config){
 const next=createTopology(audioCount,lfoCount);
 sources.splice(0,sources.length,...next.sources);
 dests.splice(0,dests.length,...next.ports.map(p=>p.name));
 frequencyKeys.splice(0,frequencyKeys.length,...next.oscillators.map(o=>o.id));
 names.splice(0,names.length,...next.oscillators.map(o=>o.name));
 Object.assign(topology,next,{sources});
 for(const o of next.oscillators)config[o.id]??={...config[o.audio?'osc1':'lfo1']};
}
export const envelopeKinds=['amp','freq'];
export const allEnvelopeKinds=[...envelopeKinds,'master'];
export const envelopeFields=['delay','attack','sustain','release','startLevel','level','endLevel'];
export const envelopeLevelFields=['startLevel','level','endLevel'];
export const clone=x=>structuredClone(x);
export const specialStep=p=>p==='mute'||p==='open';
// Current can't be assigned to a step: only saved patches, Random, Mute, Open or no patch.
export const patchAssignment=p=>typeof p==='string'&&(p==='random'||p==='none'||specialStep(p)||p.startsWith('saved:'));
export const seqModes=['forward','random-order','random-pitch'];
/** @param {string} text */
export function parseIni(text){
 /** @type {Record<string,any>} */
 const result={};let section;
 for(const raw of text.split(/\r?\n/)){
  const line=raw.split(';')[0].trim();if(!line)continue;
  if(line.startsWith('[')&&line.endsWith(']')){section=line.slice(1,-1);result[section]={};continue;}
  const [key,value]=line.split('=').map(x=>x.trim());
  if(!section||!key||!value||!Number.isFinite(Number(value)))throw Error('Invalid configuration: '+line);
  result[section][key]=Number(value);
 }
 for(const o of topology.oscillators)result[o.id]??=result[o.audio?'osc1':'lfo1'];
 for(const key of ['centerFrequencyScale',...frequencyKeys,...allEnvelopeKinds.flatMap(k=>[k+'StartLevel',k+'EndLevel',k+'Sustain']),'pinVolume','pinPan','freqEnvelopeOctave','freqEnvelopeScale','outputVolume','scopeBlackDuration','scopeTraceBrightness','reverbMix','reverbTail','envelopeTime','ampDelay','ampAttack','ampLevel','ampRelease','freqDelay','freqAttack','freqLevel','freqRelease','masterDelay','masterAttack','masterLevel','masterRelease','sequenceTempo','sequencePitch','sequenceMasterPitch','sequenceStepVolume','duplicateCount','defaultOscillators','defaultLfos']){
  const c=result[key];
  if(!c||!['min','max','default','step'].every(x=>Number.isFinite(c[x]))||c.min>c.default||c.default>c.max||c.step<=0)throw Error('Invalid slider: '+key);
 }
 if(!['min','max','default','step'].every(k=>Number.isInteger(result.sequenceTempo[k])))throw Error('Tempo configuration must use whole BPM');
 if(result.centerFrequencyScale.min<=0)throw Error('Center scale must be positive');
 if(![1,2,4,8].includes(result.dsp?.oversampling))throw Error('Invalid DSP oversampling setting');
 for(const key of ['frequencyDepth','pwmDepth','pwmMinDuty','pwmSquareSlewSeconds','amplitudeDepth','syncThreshold'])if(!Number.isFinite(result.modulation?.[key]))throw Error('Missing modulation setting: '+key);
 if(result.modulation.pwmDepth<0||result.modulation.pwmMinDuty<0||result.modulation.pwmMinDuty>=.5||result.modulation.pwmSquareSlewSeconds<0)throw Error('Invalid PWM setting');
 const r=result.random,total=sources.reduce((n,_,s)=>n+(sources[s].syncOnly?0:dests.filter((_,r)=>allowedPin(s,r)).length),0);
 const q=result.sequencer;
 if(!q||!Number.isInteger(q.steps)||q.steps<1||q.steps>32||result.sequenceTempo.min<=0)throw Error('Invalid sequencer configuration');
 if(!r||!Number.isInteger(r.minPins)||!Number.isInteger(r.maxPins)||r.minPins<2||r.maxPins>total||r.minPins>r.maxPins)throw Error('Invalid random patch size');
 if(![0,1].includes(r.audioFrequencyLog))throw Error('Invalid audio frequency distribution');
 for(const key of ['envelopeExtremeChance'])if(!Number.isFinite(r[key])||r[key]<0||r[key]>1)throw Error('Invalid random envelope setting: '+key);
 return result;
}
/** @param {any} e @returns {e is Envelope} */
export function validEnvelope(e){
 return !!e&&Number.isFinite(e.delay)&&Number.isFinite(e.attack)&&Number.isFinite(e.sustain)&&Number.isFinite(e.level)&&(e.release===null||Number.isFinite(e.release))&&Number.isFinite(e.startLevel)&&Number.isFinite(e.endLevel);
}
// The aggregate slider specifies the strongest modulation pin's gain.
// Keep one common multiplier, including zero-valued routes. When the
// entire bank is muted, retain normalized ratios in route metadata so
// raising the slider again (including after recall) restores the balance.
export function scaleModulationRoutes(routes,output,target){
 const mods=routes.filter(r=>r.row!==output);
 if(!mods.length)return routes;
 target=Math.max(0,Math.min(1,target));
 const peak=Math.max(...mods.map(r=>r.gain));
 const remembered=peak===0&&mods.some(r=>Number.isFinite(r.modulationRatio));
 const reference=r=>peak>0?r.gain:remembered?(r.modulationRatio??0):1;
 const maximum=Math.max(...mods.map(reference));
 return routes.map(route=>{
  if(route.row===output)return route;
  const {modulationRatio,...r}=route,ratio=maximum>0?reference(route)/maximum:0;
  return {...r,gain:ratio*target,...(target===0?{modulationRatio:ratio}:{})};
 });
}
/** @param {number} v @param {RangeConfig} c */
/** Draw distinct routes within the pin budget. An audio oscillator
 * has OUT exactly when it receives at least one input. Choose active
 * recipients, give each one input/output pair, then draw spare routes.
 * No manual or recalled patch is constrained. */
export function randomPatchKeys(t,count,rng=Math.random){
 const groups=t.oscillators.filter(o=>o.audio).map(o=>({inputs:[],outputs:[]}));
 for(let source=0;source<t.sources.length;source++)for(let row=0;row<t.ports.length;row++){
  if(t.sources[source].syncOnly||!t.allowed(source,row))continue;
  const out=row===t.output,group=groups[out?t.sources[source].osc:t.ports[row].osc];
  (out?group.outputs:group.inputs).push(pinKey(source,row));
 }
 // Each oscillator has the same number of legal inputs and three outputs.
 const capacity=groups[0].inputs.length+groups[0].outputs.length;
 const budget=Math.max(2,Math.min(capacity*groups.length,count));
 const minRecipients=Math.ceil(budget/capacity),maxRecipients=Math.min(groups.length,Math.floor(budget/2));
 const recipientCount=minRecipients+Math.floor(rng()*(maxRecipients-minRecipients+1));
 const result=[],pool=[];
 const take=items=>items.splice(Math.floor(rng()*items.length),1)[0];
 for(let i=0;i<recipientCount;i++){
  const group=take(groups);
  result.push(take(group.outputs),take(group.inputs));
  pool.push(...group.inputs,...group.outputs);
 }
 while(result.length<budget)result.push(take(pool));
 const used=new Set();
 for(const key of result){const [source,row]=key.split(':').map(Number),src=t.sources[source],dst=t.ports[row];if(src.audio)used.add(src.osc);if(dst.osc>=0)used.add(dst.osc);}
 const order=[...used].sort((a,b)=>a-b),remap=new Map(order.map((n,i)=>[n,i]));
 return result.map(key=>{const [source,row]=key.split(':').map(Number),src=t.sources[source],dst=t.ports[row];return pinKey(src.audio?t.oscillators[remap.get(src.osc)].sourceOffset+(source-t.oscillators[src.osc].sourceOffset):source,dst.osc>=0?t.oscillators[remap.get(dst.osc)].inputOffset+(row-t.oscillators[dst.osc].inputOffset):row);});
}
// Pan is generated independently for each output route; no selected/global
// editor setting or existing pin memory enters random generation.
export function randomPatchRoutes(t,count,config,rng=Math.random){
 return randomPatchKeys(t,count,rng).map(key=>({key,gain:randomTick(config.pinVolume,true,rng),...(Number(key.split(':')[1])===t.output?{pan:randomTick(config.pinPan,false,rng)}:{})}));
}
/** @param {RangeConfig} c @param {boolean} nonzero */
export function randomTick(c,nonzero=false,rng=Math.random){
 const hi=Math.floor((c.max-c.min)/c.step+1e-9);
 const lo=nonzero&&c.min===0&&hi>0?1:0;
 return Number((c.min+(lo+Math.floor(rng()*(hi-lo+1)))*c.step).toPrecision(12));
}
/** @param {any} p @returns {p is Patch} */
export function validPreset(p){
 let t;try{t=patchTopology(p)}catch{return false}
 return p&&typeof p.name==='string'&&p.name.length>0&&p.name.length<=80&&
  Array.isArray(p.sourceEnvs)&&p.sourceEnvs.length===t.oscillators.length&&p.sourceEnvs.every(validEnvelope)&&validEnvelope(p.masterEnv)&&Array.isArray(p.frequency)&&p.frequency.length===t.oscillators.length&&p.frequency.every(Number.isFinite)&&
  Array.isArray(p.pins)&&p.pins.every(q=>q&&Number.isInteger(q.source)&&q.source>=0&&q.source<t.sources.length&&Number.isInteger(q.row)&&q.row>=0&&q.row<t.ports.length&&Number.isFinite(q.gain)&&validEnvelope(q.ampEnv))&&
  (p.envelopes===undefined||Array.isArray(p.envelopes)&&p.envelopes.every(e=>e&&typeof e.key==='string'&&validEnvelope(e.ampEnv)))&&
  (p.centerScalePercent===undefined||Number.isFinite(p.centerScalePercent)&&p.centerScalePercent>0);
}
export const exchangeFormat='patch-matrix-synth';
export {APPLICATION_VERSION};
export function exportHeader(kind,scope='all'){return {format:exchangeFormat,version:1,applicationVersion:APPLICATION_VERSION,kind,scope};}
/** @param {any} item @returns {item is SavedSequence} */
export function validSequenceItem(item){
 const a=item?.sequence,p=readPerformanceData(a);
 return typeof item?.name==='string'&&item.name.length>0&&item.name.length<=80&&a&&Number.isFinite(p.tempo)&&
  Number.isFinite(p.masterPitch)&&Array.isArray(a.steps)&&a.steps.length<=100000&&a.steps.every(step=>step&&Number.isFinite(step.pitch)&&typeof step.patch==='string'&&(!step.randomGroup||Array.isArray(step.randomGroup)&&step.randomGroup.every(v=>typeof v==='string'))&&(!step.drafts||typeof step.drafts==='object'&&Object.values(step.drafts).every(validPreset)))&&
  (!a.currentPatch||validPreset(a.currentPatch))&&(!a.voiceDrafts||typeof a.voiceDrafts==='object'&&Object.values(a.voiceDrafts).every(validPreset));
}
export function decodeBundle(data,kind){
 if(!data||data.format!==exchangeFormat||data.version!==1||!Number.isInteger(data.applicationVersion)||data.kind!==kind||
  !['all','current'].includes(data.scope)||!Array.isArray(data.patches)||!data.patches.every(validPreset)||
  new Set(data.patches.map(p=>p.name)).size!==data.patches.length)throw Error('Not a supported '+kind+' export.');
 if(kind==='sequences'&&(!Array.isArray(data.sequences)||!data.sequences.every(validSequenceItem)||new Set(data.sequences.map(x=>x.name)).size!==data.sequences.length))throw Error('Invalid sequence data.');
 if(data.scope==='current'&&(kind==='patches'?data.patches.length:data.sequences.length)!==1)throw Error('A current export must contain one item.');
 return data;
}
/** @param {number} v @param {RangeConfig} c */
export function configuredValue(v,c){return snapSpinner(v,c.min,c.max,c.step);}

/** Independent full-range draws: audio is uniform by octave, LFO by Hz.
 * This avoids concentrating most audible oscillators at ultrasonic centers. */
export function randomCenterFrequency(config,index,rng=Math.random){
 const c=config[frequencyKeys[index]];
 if(topology.oscillators[index].audio&&config.random?.audioFrequencyLog!==0&&c.min>0)
  return configuredValue(c.min*(c.max/c.min)**rng(),c);
 return randomTick(c,false,rng);
}
/** @typedef {{value:number|null,percent:number}} DistributionField */
/** @param {RangeConfig} c @param {DistributionField|undefined} rule @param {string} field @param {number} extreme @param {()=>number} rng */
export function distributedEnvelopeField(c,rule,field,extreme,rng=Math.random){
 const p=Math.max(0,Math.min(1,(rule?.percent??0)/100));
 const last=Math.floor((c.max-c.min)/c.step+1e-9);
 if(!p){
  const index=last<2||rng()<extreme?(rng()<.5?0:last):1+Math.floor(rng()*(last-1));
  const v=configuredValue(c.min+index*c.step,c);
  return field==='release'&&v===c.max&&rng()<.5?null:v;
 }
 const value=envelopeLevelFields.includes(field)?configuredValue(rule.value,c):rule.value;
 if(p===1||rng()<p)return value;
 // The exact-setting branch is separate. Draw from nonzero discrete distances;
 // increasing p raises the density near the target without rejection loops.
 const max=value!==null&&value>c.max?Math.max(c.max,value*2):c.max;
 const hi=Math.floor((max-c.min)/c.step+1e-9);
 const center=value===null?hi:Math.max(0,Math.min(hi,Math.round((value-c.min)/c.step)));
 const left=center,right=hi-center;
 if(!left&&!right)return value;
 const goLeft=!right||!!left&&rng()<.5;
 const distance=1+Math.min((goLeft?left:right)-1,Math.floor(Math.pow(rng(),1+4*p)*(goLeft?left:right)));
 return Number((c.min+(center+(goLeft?-distance:distance))*c.step).toPrecision(12));
}
/** @param {Record<string,any>} config @param {EnvelopeKind} kind @param {()=>number} rng @param {Partial<Record<"delay"|"startLevel"|"attack"|"level"|"release"|"endLevel"|"sustain",DistributionField>>} [template] */
export function generateEnvelope(config,kind,rng=Math.random,template={},enabled=true){
 /** @type {any} */
 const result={};
  for(const field of envelopeFields){
  const c=config[kind+field[0].toUpperCase()+field.slice(1)];
  if(kind==='freq'&&envelopeLevelFields.includes(field)&&template[field]?.percent>0){
   const oct=config.freqEnvelopeOctave,rule=template[field],value=rule.value===0?oct.min:Math.log2(rule.value);
   const n=distributedEnvelopeField(oct,{...rule,value},field,config.random.envelopeExtremeChance,rng);
   result[field]=rule.value===0&&n===oct.min?0:2**n;
  }else result[field]=distributedEnvelopeField(c,template[field],field,config.random.envelopeExtremeChance,rng);
 }
 result.enabled=enabled!==false;
 if(kind==='master')result.delay=0;
 return clampEnvelopeTimes(kind==='freq'?limitFrequencyEnvelope(result,frequencyEnvelopeLimits(config)):result,config.envelopeTime.max);
}

/** Direct output and master amplitude envelopes cannot have a start delay. */
export function outputDelayForbidden(key,t=topology){
 return key==='master'||typeof key==='string'&&Number(key.split(':')[1])===t.output;
}
export function zeroDelayPin(keys,rng=Math.random){
 return keys.length?keys[Math.floor(rng()*keys.length)]:null;
}
