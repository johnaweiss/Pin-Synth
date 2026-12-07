// @ts-ignore Browser version query imports the same typed module.
import { readPerformanceData } from './sequence-performance.mjs?v=109';
import { createTopology, patchTopology } from './topology-v103.mjs';
// @ts-ignore Browser version query imports the same typed module.
import { limitEnvelopeDuration } from './envelope-time.mjs?v=117';
import { migrateEnvelopeTemplate } from './envelope-shape.mjs';
/** Pure synth data and configuration. No DOM, browser storage or audio context. */
/** @typedef {{min:number,max:number,default:number,step:number}} RangeConfig */
/** @typedef {'amp'|'freq'|'master'} EnvelopeKind */
/** @typedef {{delay?:number,attack:number,level:number,startLevel?:number,endLevel?:number,release:number|null,negative?:boolean,enabled?:boolean}} Envelope */
/** @typedef {{source:number,row:number,gain:number,ampEnv?:Envelope}} Pin */
/** @typedef {{name:string,frequency:number[],pins:Pin[],envelopes?:{key:string,ampEnv:Envelope}[],sourceEnvs?:Envelope[],masterEnv?:Envelope,volume:number,wet:number,decay:number}} Patch */
/** @typedef {{pitch:number,patch:string,fixedPatch?:string,randomGroup?:string[],randomPitch?:boolean,volume?:number,softClip?:boolean}} SequenceStep */
/** @typedef {{tempo:number,masterPitch:number,mode:string,locked?:boolean,steps:SequenceStep[],currentPatch?:Patch,voiceDrafts?:Record<string,Patch>}} Sequence */
/** @typedef {{name:string,sequence:Sequence}} SavedSequence */

export const topology=createTopology();
export const sources=topology.sources;
export const dests=topology.ports.map(p=>p.name);
export const wavePaths={Sine:'M1 8 C4 -1 8 -1 12 8 S20 17 23 8',Triangle:'M1 8 L6 1 L17 15 L23 8',Square:'M1 15 V1 H12 V15 H23 V1'};
export const pinKey=(source,row)=>source+':'+row;
export const allowedPin=(source,row)=>topology.allowed(source,row);
export const frequencyKeys=topology.oscillators.map(o=>o.id);
export const names=topology.oscillators.map(o=>o.name);
/** Mutable editor topology; legacy and DSP topology descriptors stay immutable. */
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
export const clone=x=>JSON.parse(JSON.stringify(x));
export const specialStep=p=>p==='mute'||p==='open';
export const patchAssignment=p=>typeof p==='string'&&(p==='current'||p==='random'||specialStep(p)||p.startsWith('saved:'));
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
 // Old custom INI files use the same percent range for all three levels.
 for(const kind of allEnvelopeKinds)for(const suffix of ['StartLevel','EndLevel'])result[kind+suffix]??={...result[kind+'Level'],default:0};
 result.centerFrequencyScale??={default:100,min:1,max:200,step:1};
 for(const key of ['centerFrequencyScale',...frequencyKeys,...allEnvelopeKinds.flatMap(k=>[k+'StartLevel',k+'EndLevel',k+'Sustain']),'pinVolume','pinPan','freqEnvelopeOctave','freqEnvelopeScale','outputVolume','reverbMix','reverbTail','envelopeTime','ampDelay','ampAttack','ampLevel','ampRelease','freqDelay','freqAttack','freqLevel','freqRelease','masterDelay','masterAttack','masterLevel','masterRelease','sequenceTempo','sequencePitch','sequenceMasterPitch','sequenceStepVolume','duplicateCount']){
  const c=result[key];
  if(!c||!['min','max','default','step'].every(x=>Number.isFinite(c[x]))||c.min>c.default||c.default>c.max||c.step<=0)throw Error('Invalid slider: '+key);
 }
 if(result.centerFrequencyScale.min<=0)throw Error('Center scale must be positive');
 result.dsp??={oversampling:2};result.dsp.oversampling??=2;
 if(![1,2,4,8].includes(result.dsp.oversampling))throw Error('Invalid DSP oversampling setting');
 // Accept older custom config.ini files, but interpret the old phase depth
 // as a width-modulation depth under the new routing semantics.
 if(result.modulation){result.modulation.pwmDepth??=result.modulation.phaseDepth;result.modulation.pwmMinDuty??=0;result.modulation.pwmSquareSlewSeconds??=.0005;}
 for(const key of ['frequencyDepth','pwmDepth','pwmMinDuty','pwmSquareSlewSeconds','amplitudeDepth','syncThreshold'])if(!Number.isFinite(result.modulation?.[key]))throw Error('Missing modulation setting: '+key);
 if(result.modulation.pwmDepth<0||result.modulation.pwmMinDuty<0||result.modulation.pwmMinDuty>=.5||result.modulation.pwmSquareSlewSeconds<0)throw Error('Invalid PWM setting');
 const r=result.random,total=sources.reduce((n,_,s)=>n+(sources[s].syncOnly?0:dests.filter((_,r)=>allowedPin(s,r)).length),0);
 const q=result.sequencer;
 if(!q||!Number.isInteger(q.steps)||q.steps<1||q.steps>32||result.sequenceTempo.min<=0)throw Error('Invalid sequencer configuration');
 if(!r||!Number.isInteger(r.minPins)||!Number.isInteger(r.maxPins)||r.minPins<1||r.maxPins>total||r.minPins>r.maxPins)throw Error('Invalid random patch size');
 // Old one-pin configurations need a two-pin input/output pair.
 r.minPins=Math.max(2,r.minPins);r.maxPins=Math.max(2,r.maxPins);
 r.audioFrequencyLog??=1;
 if(![0,1].includes(r.audioFrequencyLog))throw Error('Invalid audio frequency distribution');
 for(const key of ['envelopeExtremeChance','envelopeEnabledChance'])if(!Number.isFinite(r[key])||r[key]<0||r[key]>1)throw Error('Invalid random envelope setting: '+key);
 return result;
}
/** @param {any} e @returns {e is Envelope} */
export function validEnvelope(e){
 return e&&(e.delay===undefined||Number.isFinite(e.delay))&&Number.isFinite(e.attack)&&(e.sustain===undefined||e.sustain===null||Number.isFinite(e.sustain))&&Number.isFinite(e.level)&&(e.release===null||Number.isFinite(e.release))&&(Number.isFinite(e.startLevel)&&Number.isFinite(e.endLevel)||typeof e.negative==='boolean');
}
/** @param {number} v @param {RangeConfig} c */
export function releaseTime(v,c){return Number(v)>=c.max-1e-9?null:v}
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
 return result;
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
  Array.isArray(p.frequency)&&p.frequency.length===t.oscillators.length&&p.frequency.every(Number.isFinite)&&
  Array.isArray(p.pins)&&p.pins.every(q=>q&&Number.isInteger(q.source)&&q.source>=0&&q.source<t.sources.length&&Number.isInteger(q.row)&&q.row>=0&&q.row<t.ports.length&&Number.isFinite(q.gain))&&
  [p.volume,p.wet,p.decay].every(Number.isFinite);
}
export const exchangeFormat='patch-matrix-synth';
/** @param {any} item @returns {item is SavedSequence} */
export function validSequenceItem(item){
 const a=item?.sequence,p=readPerformanceData(a);
 return typeof item?.name==='string'&&item.name.length>0&&item.name.length<=80&&a&&Number.isFinite(p.tempo)&&
  Number.isFinite(p.masterPitch)&&Array.isArray(a.steps)&&a.steps.length<=100000&&a.steps.every(step=>step&&Number.isFinite(step.pitch)&&typeof step.patch==='string'&&(!step.randomGroup||Array.isArray(step.randomGroup)&&step.randomGroup.every(v=>typeof v==='string')))&&
  (!a.currentPatch||validPreset(a.currentPatch))&&(!a.voiceDrafts||typeof a.voiceDrafts==='object'&&Object.values(a.voiceDrafts).every(validPreset));
}
export function decodeBundle(data,kind){
 // Earlier versions exported plain JSON arrays named patches.txt.
 if(kind==='patches'&&Array.isArray(data))data={format:exchangeFormat,version:1,kind:'patches',scope:data.length===1?'current':'all',patches:data};
 if(!data||data.format!==exchangeFormat||data.version!==1||data.kind!==kind||
  !['all','current'].includes(data.scope)||!Array.isArray(data.patches)||!data.patches.every(validPreset)||
  new Set(data.patches.map(p=>p.name)).size!==data.patches.length)throw Error('Not a supported '+kind+' export.');
 if(kind==='sequences'&&(!Array.isArray(data.sequences)||!data.sequences.every(validSequenceItem)||new Set(data.sequences.map(x=>x.name)).size!==data.sequences.length))throw Error('Invalid sequence data.');
 if(data.scope==='current'&&(kind==='patches'?data.patches.length:data.sequences.length)!==1)throw Error('A current export must contain one item.');
 return data;
}
export function sameExchangeItem(a,b){return JSON.stringify(a)===JSON.stringify(b);}
/** @param {string} name @param {{name:string}[]} items */
export function uniqueExchangeName(name,items){
 if(!items.some(x=>x.name===name))return name;
 for(let n=2;;n++){const suffix=' ('+n+')',candidate=name.slice(0,80-suffix.length)+suffix;if(!items.some(x=>x.name===candidate))return candidate;}
}
/** @param {number} v @param {RangeConfig} c */
export function configuredValue(v,c){
 const x=Math.max(c.min,Math.min(c.max,v));
 const tick=Math.min(Math.floor((c.max-c.min)/c.step+1e-9),Math.max(0,Math.round((x-c.min)/c.step)));
 return Number((c.min+tick*c.step).toPrecision(12));
}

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
  return field==='release'||field==='sustain'?releaseTime(v,c):v;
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
/** @param {Record<string,any>} config @param {EnvelopeKind} kind @param {()=>number} rng @param {Partial<Record<"delay"|"startLevel"|"attack"|"level"|"release"|"endLevel",DistributionField>> & {negative?:{value:boolean,percent:number}}} [template] */
export function generateEnvelope(config,kind,rng=Math.random,template={}){
 /** @type {any} */
 const result={};
 template=migrateEnvelopeTemplate(template);
 for(const field of envelopeFields){
  const c=config[kind+field[0].toUpperCase()+field.slice(1)];
  if(kind==='freq'&&envelopeLevelFields.includes(field)&&template[field]?.percent>0){
   const oct=config.freqEnvelopeOctave,rule=template[field],value=rule.value===0?oct.min:Math.log2(rule.value);
   const n=distributedEnvelopeField(oct,{...rule,value},field,config.random.envelopeExtremeChance,rng);
   result[field]=rule.value===0&&n===oct.min?0:2**n;
  }else result[field]=distributedEnvelopeField(c,template[field],field,config.random.envelopeExtremeChance,rng);
 }
 result.enabled=rng()<config.random.envelopeEnabledChance;
 if(kind==='master')result.delay=0;
 // Preserve exact template values when the other sampled times can fit.
 const flexible=['delay','attack','sustain','release'].filter(k=>template[k]?.percent!==100);
 return limitEnvelopeDuration(result,config.envelopeTime.max,flexible);
}

/** Direct output and master amplitude envelopes cannot have a start delay. */
export function outputDelayForbidden(key,t=topology){
 return key==='master'||typeof key==='string'&&Number(key.split(':')[1])===t.output;
}
export function zeroDelayPin(keys,rng=Math.random){
 return keys.length?keys[Math.floor(rng()*keys.length)]:null;
}
