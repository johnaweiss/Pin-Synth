const __synth_module_diagnostic_state=(()=>{
// Cloneable, identity-preserving DSP state checkpoints. The graph contains
// the actual JS-number state plus typed delay/filter buffers. No derived
// waveform or state reconstruction occurs during recording.
const skipRoot=new Set(['port','topology','envelopeCache','sentNotePatches','feedbackTrace','messages','message']);
function captureDSPState(engine){
 const seen=new Map(),nodes=[],zeroBuffers=new Set();
 // Reverb.clear() guarantees that inactive tanks contain only zeros.
 // Avoid repeatedly cloning ~60 KB of silent delay lines on the audio thread.
 for(const bus of engine.buses??[])if(!bus.reverb.active)
  for(const line of [...bus.reverb.combs,...bus.reverb.allpasses])zeroBuffers.add(line.buffer);
 const ref=value=>{
  if(typeof value==='function')return {fn:value===Math.random?'Math.random':value.name||'function'};
  if(value===null||typeof value!=='object')return value;
  if(seen.has(value))return {ref:seen.get(value)};
  const id=nodes.length;seen.set(value,id);nodes.push(null);
  let item;
  if(zeroBuffers.has(value))item={kind:'zero-typed',name:value.constructor.name,length:value.length};
  else if(ArrayBuffer.isView(value))item={kind:'typed',name:value.constructor.name,data:value};
  else if(value instanceof Map)item={kind:'map',entries:[...value].map(([k,v])=>[ref(k),ref(v)])};
  else if(value instanceof Set)item={kind:'set',values:[...value].map(ref)};
  else if(value instanceof WeakMap||value instanceof WeakSet)item={kind:'cache'};
  else if(Array.isArray(value))item={kind:'array',length:value.length,entries:Object.entries(value).map(([k,v])=>[k,ref(v)])};
  else item={kind:'object',name:value.constructor?.name??'Object',entries:Object.entries(value).map(([k,v])=>[k,ref(v)])};
  nodes[id]=item;return {ref:id};
 };
 const fields=Object.entries(engine).filter(([key])=>!skipRoot.has(key)&&!key.startsWith('diagnostic')).map(([key,value])=>[key,ref(value)]);
 return {format:'dsp-state-graph-1',fields,nodes};
}
// Offline replay helper. Prototype mapping is supplied from the exact
// archived engine revision. Reconnect aliases rather than creating
// independent copies of the same route or buffer.
function restoreDSPState(engine,state,prototypes={}){
 const objects=state.nodes.map(n=>{
  switch(n.kind){
   case 'typed':return n.data.slice();
   case 'zero-typed':return new Float32Array(n.length);
   case 'array':return new Array(n.length);
   case 'map':return new Map();
   case 'set':return new Set();
   case 'cache':return {};
   default:return Object.create(prototypes[n.name]??Object.prototype);
  }
 });
 const resolve=v=>v&&typeof v==='object'&&'ref'in v?objects[v.ref]:v&&typeof v==='object'&&'fn'in v?Math.random:v;
 for(let i=0;i<objects.length;i++){
  const n=state.nodes[i],o=objects[i];
  if(n.kind==='map')for(const [k,v]of n.entries)o.set(resolve(k),resolve(v));
  else if(n.kind==='set')for(const v of n.values)o.add(resolve(v));
  else if(n.kind==='array'||n.kind==='object')for(const [k,v]of n.entries)o[k]=resolve(v);
 }
 for(const [k,v]of state.fields)engine[k]=resolve(v);
 return engine;
}

return { captureDSPState,restoreDSPState };
})();
const __synth_module_diagnostic_stream=(()=>{
// Real-time capture: one bounded typed-array chunk at a time. Never encode,
// compress, allocate per sample, or perform file I/O on the audio thread.
class DiagnosticStream {
 constructor(port,name,rate,channels,precision=32,chunkFrames=null){
  this.port=port;this.name=name;this.rate=rate;this.channels=channels;
  this.precision=precision;this.ArrayType=precision===64?Float64Array:Float32Array;
  this.width=channels.length;this.length=(chunkFrames??Math.max(128,Math.round(rate*.125)))*this.width;
  this.data=new this.ArrayType(this.length);this.used=0;this.frame=0;this.total=0;
  port.postMessage({type:'diagnostic-stream',stream:name,rate,channels,precision});
 }
 begin(frame){
  if(this.used&&frame!==this.frame+this.used/this.width)this.flush();
  if(!this.used)this.frame=frame;
 }
 commit(used){this.used=used;if(used===this.length)this.flush();}
 flush(){
  if(!this.used)return;
  const frames=this.used/this.width,data=this.data.subarray(0,this.used);
  this.port.postMessage({type:'diagnostic-chunk',stream:this.name,startFrame:this.frame,frames,data},[data.buffer]);
  this.frame+=frames;this.total+=frames;this.data=new this.ArrayType(this.length);this.used=0;
 }
}

return { DiagnosticStream };
})();
const __synth_module_reverb=(()=>{
/**
 * Reusable mono Schroeder reverb extracted from Dual Oscillator.
 * AudioWorklet or plain JS: new Reverb(decaySeconds, sampleRateHz).
 * Set decay via setDecay(seconds), process one sample per call.
 * Wet/dry: dry + (reverb.process(dry) - dry) * wetMix.
 * Stop upstream of reverb; pass zero samples to preserve the tail.
 * Clear via clear() only after the tail has decayed or at explicit reset.
 * Defaults: 25% wet mix, 1.2 s decay; supported decay 0.05–10 s.
 */
// Four parallel feedback combs and two serial all-pass diffusers.
class Reverb {
 constructor(decay=1.2, rate=globalThis.sampleRate ?? 48000){
  this.sampleRate=rate;
  const delay=ms=>({buffer:new Float32Array(Math.max(1,Math.round(this.sampleRate*ms/1000))),i:0});
  this.combs=[30,37,41,44].map(delay);
  // Decay changes from a patch edit must not abruptly multiply a live
  // tail. Transition coefficients without clearing the delay history.
  this.slewLength=Math.max(2,Math.round(rate*.003));this.slewRemaining=0;
  this.setDecay(decay);
  this.allpasses=[1.7,5].map(delay);
  this.active=false;
 }
 setDecay(decay){
  if(this.decay===decay)return;
  this.decay=decay;
  for(const line of this.combs){
   const target=10**(-3*line.buffer.length/(this.sampleRate*decay));
   if(line.g===undefined){line.g=target;line.scale=(1-target)*.25;}
   else this.slewRemaining=this.slewLength;
   line.startG=line.g;line.targetG=target;
  }
 }
 process(x){
  this.active=true;
  let y=0,w=-1;
  if(this.slewRemaining>0){
   const t=(this.slewLength-this.slewRemaining)/(this.slewLength-1);
   w=t*t*(3-2*t);this.slewRemaining--;
  }
  for(const line of this.combs){
   if(w>=0){line.g=line.startG+(line.targetG-line.startG)*w;line.scale=(1-line.g)*.25;}
   const old=line.buffer[line.i];
   line.buffer[line.i]=x+line.g*old;
   if(++line.i===line.buffer.length)line.i=0;
   y+=old*line.scale;
  }
  for(const line of this.allpasses){
   const old=line.buffer[line.i],out=old-.7*y;
   line.buffer[line.i]=y+.7*out;
   if(++line.i===line.buffer.length)line.i=0;
   y=out;
  }
  return y;
 }
 clear(){
  if(!this.active)return;
  for(const line of this.combs)line.buffer.fill(0);
  for(const line of this.allpasses)line.buffer.fill(0);
  this.active=false;
 }
}

return { Reverb };
})();
const __synth_module_transport=(()=>{
// Pure transport math, shared verbatim by audio rendering and visual playback.
// A segment starts on an exact (rounded) context sample, never a wall timer.
// Its fractional sample period is retained so tempo cannot accumulate drift.
function frameAtBeat(segment,beat){
 return Math.round(segment.firstFrame+(beat-segment.firstBeat)*segment.period);
}
function beatHash(seed,beat){
 // Counter-based seed: both sides can reconstruct a shuffled round directly.
 let x=(seed+Math.imul((beat|0)+1,0x9e3779b9))|0;
 x=Math.imul(x^(x>>>16),0x21f0aaad);
 x=Math.imul(x^(x>>>15),0x735a2d97);
 return (x^(x>>>15))>>>0;
}
// One independently shuffled permutation per round. Cache only the most
// recent round for a transport segment; a skipped display frame can resolve
// any beat without consuming randomness or advancing an independent clock.
const orderCache=new WeakMap();
function stepAtBeat(segment,beat){
 if(segment.mode!=='random-order'){
  const ordinal=(segment.firstIndex+beat-segment.firstBeat)%segment.length;
  return segment.indices?segment.indices[ordinal]:ordinal;
 }
 const length=segment.length,offset=beat-(segment.randomOrderStartBeat??0);
 const round=Math.floor(offset/length),index=offset-round*length;
 let entry=orderCache.get(segment);
 if(!entry||entry.round!==round){
  const items=entry?.items??Array.from({length},(_,i)=>i);
  for(let i=0;i<length;i++)items[i]=i;
  let state=beatHash(segment.seed,round);
  for(let i=length-1;i>0;i--){
   state=beatHash(state,i);
   // Rejection sampling avoids modulo bias for non-power-of-two lengths.
   const limit=Math.floor(0x100000000/(i+1))*(i+1);
   while(state>=limit)state=beatHash(state,i);
   const j=state%(i+1),value=items[i];items[i]=items[j];items[j]=value;
  }
  // An explicit seek begins a fresh shuffled round at the selected
  // step. The other steps still occur exactly once in that round.
  if(round===0&&Number.isInteger(segment.randomOrderFirstIndex)&&segment.randomOrderFirstIndex>=0&&segment.randomOrderFirstIndex<length){
   const at=items.indexOf(segment.randomOrderFirstIndex);
   [items[0],items[at]]=[items[at],items[0]];
  }
  entry={round,items};orderCache.set(segment,entry);
 }
 const ordinal=entry.items[index];
 return segment.indices?segment.indices[ordinal]:ordinal;
}
function positionAtFrame(segments,frame){
 let j=segments.length-1;
 while(j>=0&&frame<frameAtBeat(segments[j],segments[j].firstBeat))j--;
 if(j<0)return null;
 const segment=segments[j];
 let beat=segment.firstBeat+Math.max(0,Math.floor((frame-segment.firstFrame+.5)/segment.period));
 // Rounded boundaries are identical to those used by the worklet.
 while(frameAtBeat(segment,beat+1)<=frame)beat++;
 while(beat>segment.firstBeat&&frameAtBeat(segment,beat)>frame)beat--;
 // A slower tempo can move the next beat later; the old segment must
 // stop extrapolating at that beat even before the new anchor is reached.
 if(j+1<segments.length)beat=Math.min(beat,segments[j+1].firstBeat-1);
 return {beat,index:stepAtBeat(segment,beat),frame:frameAtBeat(segment,beat)};
}
function insertSegment(segments,segment){
 while(segments.length&&segments.at(-1).firstBeat>=segment.firstBeat)segments.pop();
 segments.push(segment);
}


// Resolve the identity of the actual audio event at the output frame.
// Do NOT derive a step from modulo arithmetic or the editable arrangement.
function renderedNoteAtFrame(notes,frame){
 let latest=null;
 for(const note of notes.values())if(Number.isFinite(note.contextFrame)&&note.contextFrame<=frame&&(!latest||note.contextFrame>latest.contextFrame||(note.contextFrame===latest.contextFrame&&note.beat>latest.beat)))latest=note;
 return latest;
}


// AudioContext.currentTime is the absolute render position expressed in
// seconds, in the same sample clock used by AudioWorklet.currentFrame.
// No hardware-output estimate or wall-clock time gets into this function.
function renderFrameAt(currentTime,sampleRate){
 return Math.max(0,Math.floor(currentTime*sampleRate+1e-6));
}

// The device timestamp counts output callbacks; Chromium can render extra
// quanta during FIFO recovery. Their difference is not a reliable latency
// measurement (Web Audio specification). Use the device timestamp only
// while it agrees with independently measured playback delay.
function outputFrameAt({renderTime,deviceTime,baseLatency=0,outputLatency=0,playbackLatency,sampleRate,previousFrame=-1,processingDelayFrames=0}){
 const hardware=Math.max(0,baseLatency)+Math.max(0,outputLatency);
 const measured=Number.isFinite(playbackLatency)&&playbackLatency>0;
 const latency=measured?playbackLatency:hardware;
 // Compare independent measurements with allowance for a render callback
 // and output-latency quantization. No accumulated correction or step offset.
 const tolerance=Math.max(0.032,baseLatency*2,256/sampleRate);
 const delta=renderTime-deviceTime;
 const trusted=Number.isFinite(deviceTime)&&deviceTime>=0&&delta>=-tolerance&&Math.abs(delta-latency)<=tolerance;
 const time=Math.max(0,Math.min(renderTime,trusted?deviceTime:renderTime-latency));
 const rawFrame=Math.max(0,renderFrameAt(time,sampleRate)-processingDelayFrames);
 // Playout is irreversible. Switching between latency estimates can
 // briefly point into the past; hold the last delivered frame until the
 // audio estimate catches up. No independent counter, tempo or offset.
 const frame=Math.max(rawFrame,previousFrame);
 return {frame,rawFrame,held:frame>rawFrame,time,latency,kind:trusted?'device':measured?'playback-stats':'pipeline',deviceTrusted:trusted};
}

return { frameAtBeat,stepAtBeat,positionAtFrame,insertSegment,renderedNoteAtFrame,renderFrameAt,outputFrameAt };
})();
const __synth_module_random=(()=>{
// Balanced random draws: sample without replacement, then reshuffle.
// A single in-place swap per draw keeps the worklet's cost constant.
class ShuffleBag {
 constructor(random=Math.random){
  this.random=random;this.items=[];this.members=new Set();this.remaining=0;
 }
 setOptions(options){
  const members=new Set(options);
  if(members.size===this.members.size&&[...members].every(x=>this.members.has(x)))return;
  if(this.remaining){
   // A live library edit must not revive already-played patches. Drop
   // deleted options and put newly added options into the unfinished round.
   const pending=this.items.slice(0,this.remaining).filter(x=>members.has(x));
   for(const x of members)if(!this.members.has(x))pending.push(x);
   const done=this.items.slice(this.remaining).filter(x=>members.has(x));
   this.items=[...pending,...done];this.remaining=pending.length;
  }else this.items=[...members];
  this.members=members;
 }
 reset(){this.remaining=0;}
 next(){
  if(!this.items.length)return undefined;
  if(!this.remaining)this.remaining=this.items.length;
  // Lazy Fisher–Yates: the next draw is uniform among remaining items.
  // Rounds are independent, so even a two-option pool can change order.
  const i=Math.floor(this.random()*this.remaining),value=this.items[i],end=--this.remaining;
  this.items[i]=this.items[end];this.items[end]=value;
  return value;
 }
}

return { ShuffleBag };
})();
const __synth_module_topology_v103=(()=>{
/** Versioned instrument description. Numeric pin coordinates are wire-format
 * indices; stable IDs keep them portable between instrument sizes. */
function createTopology(audioCount=2,lfoCount=2){
 if(!Number.isInteger(audioCount)||audioCount<1||audioCount>10||!Number.isInteger(lfoCount)||lfoCount<0||lfoCount>10)throw Error('Unsupported instrument size');
 const oscillators=[],sources=[],ports=[];
 const waves=['Sine','Triangle','Square'],types=['PWM','amplitude','frequency','sync'],labels=['PWM','Amp','Freq','Sync'];
 for(let i=0;i<audioCount+lfoCount;i++){
  const audio=i<audioCount,n=audio?i+1:i-audioCount+1,id=(audio?'osc':'lfo')+n,name=(audio?'OSC ':'LFO ')+n;
  const osc={id,name,audio,index:i,sourceOffset:sources.length,squareSourceOffset:-1,inputOffset:audio?ports.length:-1,bus:audio?i%2:-1};
  oscillators.push(osc);
  for(const wave of audio?waves:['Triangle'])sources.push({id:id+':'+wave.toLowerCase(),name,wave,osc:i,audio,syncOnly:false});
  if(audio)for(let j=0;j<types.length;j++)ports.push({id:id+':'+types[j].toLowerCase(),name:name+' '+types[j],label:labels[j],type:types[j],osc:i});
 }
 // Append, rather than interleave, square LFO trigger outputs. Every
 // existing v1 numeric source coordinate remains identical.
 for(const osc of oscillators)if(!osc.audio){
  osc.squareSourceOffset=sources.length;
  sources.push({id:osc.id+':square',name:osc.name,wave:'Square',osc:osc.index,audio:false,syncOnly:true});
 }
 const output=ports.length;ports.push({id:'out',name:'Output mix',label:'OUT',type:'out',osc:-1});
 const allowed=(s,r)=>Number.isInteger(s)&&Number.isInteger(r)&&s>=0&&s<sources.length&&r>=0&&r<ports.length&&(ports[r].type==='sync'?sources[s].wave==='Square':ports[r].type==='out'?sources[s].audio:!sources[s].syncOnly);
 return {version:1,audioCount,lfoCount,oscillators,sources,ports,output,allowed};
}
const topology=createTopology();
const legacyTopology=topology.audioCount===2&&topology.lfoCount===2?topology:createTopology(2,2);
const topologies=new Map([['2:2',legacyTopology],[topology.audioCount+':'+topology.lfoCount,topology]]);
function allowedConnection(source,row,audioCount=2,lfoCount=2){
 const key=audioCount+':'+lfoCount;
 let t=topologies.get(key);if(!t){t=createTopology(audioCount,lfoCount);topologies.set(key,t)}
 return t.allowed(source,row);
}
function topologyStamp(t=topology){return {version:t.version,audioCount:t.audioCount,lfoCount:t.lfoCount}}
function patchTopology(p){
 const t=p?.topology;
 if(!t)return legacyTopology;
 if(t.version!==1||!Number.isInteger(t.audioCount)||!Number.isInteger(t.lfoCount))throw Error('Unknown instrument topology');
 const key=t.audioCount+':'+t.lfoCount;let cached=topologies.get(key);if(!cached){cached=createTopology(t.audioCount,t.lfoCount);topologies.set(key,cached)}return cached;
}
/** Remap legacy or versioned coordinate data by stable port/source IDs.
 * Missing instruments use caller-provided defaults; no invalid route is revived. */
function remapPatch(p,target=topology,defaultFrequency=(_n)=>0,defaultSourceEnv=(_n)=>undefined,mapping=null){
 const old=patchTopology(p);
 if(old.audioCount===target.audioCount&&old.lfoCount===target.lfoCount)return p;
 const sourceMap=mapping?.sources??old.sources.map(x=>target.sources.findIndex(y=>y.id===x.id)),portMap=mapping?.ports??old.ports.map(x=>target.ports.findIndex(y=>y.id===x.id));
 const oscMap=target.oscillators.map((x,i)=>mapping?mapping.oscillators.indexOf(i):old.oscillators.findIndex(y=>y.id===x.id));
 const pins=p.pins.flatMap(q=>{const source=sourceMap[q.source],row=portMap[q.row];return target.allowed(source,row)?[{...q,source,row}]:[]});
 const envelopes=(Array.isArray(p.envelopes)?p.envelopes:[]).flatMap(e=>{if(typeof e?.key!=='string')return [];const [s,r]=e.key.split(':').map(Number),source=sourceMap[s],row=portMap[r];return target.allowed(source,row)?[{...e,key:source+':'+row}]:[]});
 return {...p,topology:topologyStamp(target),pins,envelopes,frequency:oscMap.map((i,n)=>i<0?defaultFrequency(n):p.frequency[i]),...(Array.isArray(p.sourceEnvs)?{sourceEnvs:oscMap.map((i,n)=>i<0?defaultSourceEnv(n):p.sourceEnvs[i])}:{})};
}

/** Explicit map for deleting any oscillator, not just the last. Surviving
 * instruments keep their data and receive consecutive display numbers. */
function instrumentRemovalMap(from,index){
 const removed=from.oscillators[index];
 if(!removed||removed.audio&&from.audioCount===1)return null;
 const to=createTopology(from.audioCount-Number(removed.audio),from.lfoCount-Number(!removed.audio));
 const oscillators=from.oscillators.map((o,i)=>i===index?-1:i>index?i-1:i);
 const sources=from.sources.map(s=>{
  const n=oscillators[s.osc];return n<0?-1:to.sources.findIndex(q=>q.osc===n&&q.wave===s.wave);
 });
 const ports=from.ports.map((p,i)=>{
  if(p.type==='out')return to.output;
  const n=oscillators[p.osc];return n<0?-1:to.oscillators[n].inputOffset+i-from.oscillators[p.osc].inputOffset;
 });
 return {to,oscillators,sources,ports};
}

return { createTopology,topology,legacyTopology,allowedConnection,topologyStamp,patchTopology,remapPatch,instrumentRemovalMap };
})();
const __synth_module_waveforms=(()=>{
/** Audio-rate pulse-width/waveshape primitives. Phase is in cycles [0,1). */
const TAU=2*Math.PI;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const wrap=v=>v-Math.floor(v);
const triangle=p=>p<.25?4*p:p<.75?2-4*p:4*p-4;
function pulseDuty(signal,depth=.5,min=0){
 const duty=.5+signal*depth;
 // Gain smoothing may converge within machine precision of full scale.
 // Treat that numerical residue as the exact physical endpoint.
 if(min===0){if(duty<=1e-9)return 0;if(duty>=1-1e-9)return 1;}
 return clamp(duty,min,1-min);
}
/** Stretch each half-wave independently so the positive/negative durations
 * are duty and 1-duty of the period. At 50% this is the original phase. */
function widthPhase(p,duty){
 return duty<=0?.5+.5*p:duty>=1?.5*p:duty===.5?p:p<duty?.5*p/duty:.5+.5*(p-duty)/(1-duty);
}
function blep(t,d){
 if(d>0&&t<d){t/=d;return 2*t-t*t-1}
 if(d>0&&t>1-d){t=(t-1)/d;return t*t+2*t+1}
 return 0;
}
/** Band-limit the pulse's rising and falling edges with PolyBLEP. */
function pulseWave(p,step,duty=.5,dutyDelta=0){
 // Exact coincident edges cancel, including the anti-aliasing corrections.
 // The constant square at either endpoint contains no carrier frequency.
 if(duty<=0)return -1;
 if(duty>=1)return 1;
 // The falling edge may move in either direction independently of phase.
 // Anti-alias its relative speed rather than assuming a stationary duty.
 const edgeStep=Math.min(.499,Math.abs(step-dutyDelta));
 return clamp((p<duty?1:-1)+blep(p,step)-blep(wrap(duty===.5?p+.5:p-duty),edgeStep),-1,1);
}
/** Compute the three shared audio outputs; no per-sample allocation. */
function renderWaveforms(out,offset,p,step,duty,gain,dutyDelta=0){
 const shaped=widthPhase(p,duty);
 out[offset]=gain*Math.sin(TAU*shaped);
 out[offset+1]=gain*triangle(shaped);
 out[offset+2]=gain*pulseWave(p,step,duty,dutyDelta);
}

return { wrap,triangle,pulseDuty,widthPhase,pulseWave,renderWaveforms };
})();
const __synth_module_feedback=(()=>{
// Instantaneous triangle/square PWM feedback, in carrier-phase coordinates.
// Each half has its own duty equation. For positive feedback the half can be
// multivalued; follow the current polarity until its stable branch ends.
// Neither the band-limited square nor a delayed copy drives its own comparator.
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const EPS=1e-10;
const dutyClamp=(x,lo,hi)=>lo===0&&x<=1e-12?0:hi===1&&x>=1-1e-12?1:clamp(x,lo,hi);
function valid(q,d,c,t,lo,hi){
 if(d<lo-EPS||d>hi+EPS||q>d+EPS)return false;
 const x=d===0?0:clamp(q/d,0,1),v=2*Math.min(x,1-x);
 return Math.abs(d-clamp(c+t*v,lo,hi))<EPS;
}
// In the positive half q=x*d and d=clamp(c+2*t*min(x,1-x)).
// Both unclipped pieces are quadratic in d. The larger feasible root
// follows the increasing phase branch, up to a real fold or comparator edge.
function halfDuty(q,c,t,lo,hi){
 if(q<0||q>hi+EPS)return NaN;
 if(t===0){const d=dutyClamp(c,lo,hi);return q<=d+EPS?d:NaN;}
 if(valid(q,hi,c,t,lo,hi))return hi;
 let best=valid(q,lo,c,t,lo,hi)?lo:NaN;
 const r1=(c+Math.sqrt(c*c+8*t*q))*.5;
 if(r1>=2*q-EPS&&valid(q,r1,c,t,lo,hi))best=r1;
 const b=c+2*t,disc=b*b-8*t*q;
 if(disc>=-EPS){
  const r2=(b+Math.sqrt(Math.max(0,disc)))*.5;
  if(r2<=2*q+EPS&&valid(q,r2,c,t,lo,hi)&&(!Number.isFinite(best)||r2>best))best=r2;
 }
 return Number.isFinite(best)?dutyClamp(best,lo,hi):NaN;
}
function feedbackDuty(phase,base,triangleGain,squareGain,positive,minDuty){
 const hi=1-minDuty;
 if(positive)return halfDuty(phase,base+squareGain,triangleGain,minDuty,hi);
 const d=halfDuty(1-phase,1-base+squareGain,triangleGain,minDuty,hi);
 return 1-d;
}
// The positive half ends at max(x*d(x)) for x in [0,1]. Check the
// quadratic vertex, clipping breakpoints, and the half's endpoints.
function at(x,c,t,lo,hi){return x*clamp(c+2*t*Math.min(x,1-x),lo,hi);}
function feedbackEdge(base,triangleGain,squareGain,minDuty){
 const c=base+squareGain,t=triangleGain,hi=1-minDuty;
 if(t===0)return dutyClamp(c,minDuty,hi);
 let edge=Math.max(at(.5,c,t,minDuty,hi),at(1,c,t,minDuty,hi));
 edge=Math.max(edge,at(clamp((c+2*t)/(4*t),.5,1),c,t,minDuty,hi));
 edge=Math.max(edge,at(clamp((c+2*t-hi)/(2*t),.5,1),c,t,minDuty,hi));
 edge=Math.max(edge,at(clamp((c+2*t-minDuty)/(2*t),.5,1),c,t,minDuty,hi));
 return dutyClamp(edge,minDuty,hi);
}

// Integrate a waveform over one piece of the implicit phase map.
// P(u)=u*d(u), d(u)=c+m*u on this piece. P' is linear and
// P*P' is cubic. Their moments give both integral w dt and integral t*w dt.
// A centered expansion avoids subtracting nearly equal antiderivatives.
const PI=Math.PI,PI2=PI*PI;
function piece(r,u0,u1,c,m,ascending){
 if(!(u1>u0))return;
 const h=(u1-u0)/2,x=(u0+u1)/2,h2=h*h,h3=h*h2,h5=h3*h2;
 const pc=x*(c+m*x),pd=c+2*m*x,k0=pc*pd,k1=2*pc*m+pd*pd,k2=3*pd*m,k3=2*m*m;
 if(r.mask&1){
  const sh=Math.sin(PI*h),ch=Math.cos(PI*h),sx=Math.sin(PI*x),cx=Math.cos(PI*x);
  const j0=2*sh/PI;
  let j1,j2,j3;
  if(h<.05){
   const z=PI2*h2;
   j1=2*PI*h3*(1/3-z/30+z*z/840-z*z*z/45360);
   j2=2*h3*(1/3-z/10+z*z/168-z*z*z/6480);
   j3=2*PI*h5*(1/5-z/42+z*z/1080-z*z*z/55440);
  }else{
   j1=2*(sh/PI2-h*ch/PI);
   j2=2*(h2*sh/PI+2*h*ch/PI2-2*sh/(PI2*PI));
   j3=2*(-h3*ch/PI+3*h2*sh/PI2+6*h*ch/(PI2*PI)-6*sh/(PI2*PI2));
  }
  const w0=sx*j0,w1=cx*j1,w2=sx*j2,w3=cx*j3;
  r.partS+=pd*w0+2*m*w1;r.partSM+=k0*w0+k1*w1+k2*w2+k3*w3;
 }
 if(r.mask&2){
  const value=ascending?2*x:2*(1-x),slope=ascending?2:-2;
  const w0=2*h*value,w1=2*h3*slope/3,w2=2*h3*value/3,w3=2*h5*slope/5;
  r.partT+=pd*w0+2*m*w1;r.partTM+=k0*w0+k1*w1+k2*w2+k3*w3;
 }
}
function clippedPiece(r,u0,u1,c,m,lo,hi,ascending){
 if(!(u1>u0))return;
 if(m===0){piece(r,u0,u1,clamp(c,lo,hi),0,ascending);return;}
 const a=clamp((lo-c)/m,u0,u1),b=clamp((hi-c)/m,u0,u1);
 const left=Math.min(a,b),right=Math.max(a,b);
 piece(r,u0,left,m>0?lo:hi,0,ascending);
 piece(r,left,right,c,m,ascending);
 piece(r,right,u1,m>0?hi:lo,0,ascending);
}
function halfMoments(r,q0,q1,c,t,min){
 const hi=1-min;
 const d0=halfDuty(q0,c,t,min,hi),d1=halfDuty(q1,c,t,min,hi);
 if(!Number.isFinite(d0)||!Number.isFinite(d1))return false;
 const u0=d0===0?0:clamp(q0/d0,0,1),u1=d1===0?0:clamp(q1/d1,0,1);
 if(u1<u0-EPS)return false;
 r.partS=r.partSM=r.partT=r.partTM=0;
 clippedPiece(r,u0,Math.min(.5,u1),c,2*t,min,hi,true);
 clippedPiece(r,Math.max(.5,u0),u1,c+2*t,-2*t,min,hi,false);
 return true;
}
// Add the exact waveform moments over a constant-rate event segment. For
// negative polarity q=1-phase, so the same primitive is traversed backwards.
// Very short intervals use their limiting midpoint value, avoiding ill-
// conditioned division by the square of a near-zero frequency.
function segment(r,p0,p1,positive,rate,start,duration,count=1,period=0){
 if(!r.mask||duration<=0||count<=0)return;
 const min=r.min,sign=positive?1:-1,c=positive?r.base+r.sq:1-r.base+r.sq;
 const q0=positive?p0:1-p1,q1=positive?p1:1-p0;
 const avgShift=start+period*(count-1)*.5;
 let sa=0,sm=0,ta=0,tm=0;
 if(rate>1e-5&&q1-q0>1e-7&&halfMoments(r,q0,q1,c,r.tri,min)){
  const inv=1/rate,qstart=positive?q0:q1;
  sa=sign*r.partS*inv;ta=sign*r.partT*inv;
  sm=(r.partSM-qstart*r.partS)*inv*inv;
  tm=(r.partTM-qstart*r.partT)*inv*inv;
 }else{
  const q=(q0+q1)/2,d=halfDuty(q,c,r.tri,min,1-min);
  const width=Number.isFinite(d)?d:Math.max(q,min),u=width===0?0:clamp(q/width,0,1);
  if(r.mask&1){sa=sign*Math.sin(PI*u)*duration;sm=sa*duration*.5;}
  if(r.mask&2){ta=sign*2*Math.min(u,1-u)*duration;tm=ta*duration*.5;}
 }
 // Negative traversal reverses both the sign and q derivative; the local
 // moment formula above has the correct sign for either direction.
 r.sineArea+=count*sa;r.sineMoment+=count*(avgShift*sa+sm);
 r.triArea+=count*ta;r.triMoment+=count*(avgShift*ta+tm);
}
// Event-driven exact phase integration and analytic waveform reconstruction.
// At every crossing, integrate the ideal oscillator's elapsed-time moments,
// not its sampled feedback output. The first moments form a compact
// triangular (two-sided PolyBLEP) reconstruction at the source sample.
// Comparator polarity, control coefficients and phase never see this
// finite-bandwidth representation.
function integrateFeedback(result,phase,positive,edge,highRate,lowRate,mask=0,base=.5,tri=0,sq=0,min=.01){
 let p=phase,remaining=1,highTime=0,highMoment=0,advance=0;
 result.mask=mask;result.base=base;result.tri=tri;result.sq=sq;result.min=min;
 result.sineArea=result.sineMoment=result.triArea=result.triMoment=0;
 if(edge>=1)positive=true;
 else if(positive&&p>=edge)positive=false;
 // At most two partial cycles around one whole-cycle skip.
 for(let event=0;remaining>1e-14&&event<6;event++){
  if(p===0&&(positive||edge===0)&&(edge===0||highRate>0)&&(edge===1||lowRate>0)){
   const highDuration=edge===0?0:edge/highRate,lowDuration=edge===1?0:(1-edge)/lowRate,cycle=highDuration+lowDuration;
   const whole=Math.floor(remaining/cycle);
   if(whole>0){
    const start=1-remaining;
    highMoment+=whole*highDuration*(start+highDuration*.5+cycle*(whole-1)*.5);
    highTime+=whole*highDuration;
    segment(result,0,edge,true,highRate,start,highDuration,whole,cycle);
    segment(result,edge,1,false,lowRate,start+highDuration,lowDuration,whole,cycle);
    remaining-=whole*cycle;advance+=whole;
   }
  }
  const rate=positive?highRate:lowRate,start=1-remaining;
  if(rate<=0){
   if(positive){highTime+=remaining;highMoment+=remaining*(start+remaining*.5);}
   segment(result,p,p,positive,0,start,remaining);remaining=0;break;
  }
  const target=positive?edge:1;
  const elapsed=Math.max(0,(target-p)/rate),dt=Math.min(elapsed,remaining);
  const end=elapsed>remaining?p+rate*remaining:target;
  if(positive){highTime+=dt;highMoment+=dt*(start+dt*.5);}
  segment(result,p,end,positive,rate,start,dt);
  advance+=Math.max(0,end-p);
  remaining-=dt;
  if(elapsed>dt){p=end;break;}
  if(positive&&edge<1){p=edge;positive=false;}else{p=0;positive=edge>0;}
 }
 result.phase=p;result.positive=positive;result.advance=advance;
 result.square=clamp(2*highTime-1,-1,1);
 result.squareLeading=clamp(2*(highTime-highMoment)-.5,-.5,.5);
 result.squareTrailing=clamp(2*highMoment-.5,-.5,.5);
 result.sineLeading=clamp(result.sineArea-result.sineMoment,-.5,.5);
 result.sineTrailing=clamp(result.sineMoment,-.5,.5);
 result.triLeading=clamp(result.triArea-result.triMoment,-.5,.5);
 result.triTrailing=clamp(result.triMoment,-.5,.5);
}

return { feedbackDuty,feedbackEdge,integrateFeedback };
})();
const __synth_module_envelope_shape=(()=>{
/** Canonical three-level envelope. The old polarity is read only at the
 * compatibility boundary; it is never emitted in a current envelope. */
function envelopeShape(raw){
 const {negative,...e}=raw;
 if(Number.isFinite(e.startLevel)&&Number.isFinite(e.endLevel))return e;
 const level=Number.isFinite(e.level)?e.level:1;
 return {...e,startLevel:negative?level:0,level:negative?0:level,endLevel:negative?level:0};
}
/** Translate legacy exact polarity random templates to matching targets.
 * Unspecified/random polarity becomes independent endpoint randomization. */
/** @param {Record<string,any>} [raw] */
function migrateEnvelopeTemplate(raw={}){
 const {negative,...fields}=raw;
 if(!negative)return fields;
 if(negative.percent===100){
  const level=fields.level??{value:1,percent:0},zero={value:0,percent:100};
  return negative.value?{...fields,startLevel:{...level},level:zero,endLevel:{...level}}:{...fields,startLevel:zero,endLevel:{...zero}};
 }
 return fields;
}

return { envelopeShape,migrateEnvelopeTemplate };
})();
const __synth_module_envelope_time=(()=>{
/** One budget for delay + attack + finite release. Hold remains infinite. */
const MAX_ENVELOPE_SECONDS=20;
/** @param {any} env @param {number} [max] @param {string[]|null} [changed] */
function limitEnvelopeDuration(env,max=MAX_ENVELOPE_SECONDS,changed=null){
 const e={...env,sustain:env.sustain===null?null:Math.max(0,Number.isFinite(env.sustain)?env.sustain:0)};const keys=['delay','attack',...(e.sustain===null?[]:['sustain']),...(e.release===null?[]:['release'])];
 for(const key of keys)e[key]=Math.max(0,Number.isFinite(e[key])?e[key]:0);
 const total=keys.reduce((s,k)=>s+e[k],0);
 if(total<=max+1e-9)return e;
 let adjustable=changed?keys.filter(k=>changed.includes(k)):keys;
 let fixed=keys.filter(k=>!adjustable.includes(k)).reduce((s,k)=>s+e[k],0);
 if(fixed>max||!adjustable.length){adjustable=keys;fixed=0;}
 const budget=Math.max(0,max-fixed),sum=adjustable.reduce((s,k)=>s+e[k],0);
 for(const key of adjustable)e[key]=sum>0?Math.floor(e[key]*budget/sum*100+1e-8)/100:0;
 return e;
}

return { MAX_ENVELOPE_SECONDS,limitEnvelopeDuration };
})();
const __synth_module_decimator=(()=>{
/** Independent stereo dry/wet downsampling; one FIR per signal. The
 * Blackman-windowed low-pass is evaluated only once per device frame.
 * 48 device sample taps span, cutoff .44 of the device sample rate.
 * Nothing is filtered until all audio-rate modulation/mixing is complete. */
class Decimator {
 constructor(factor){
  this.factor=factor;this.half=24*factor;this.size=2*this.half+1;this.delayFrames=24;
  this.coefficients=new Float64Array(this.half+1);
  const f=.44/factor;let sum=0;
  for(let k=0;k<=this.half;k++){
   const w=.42+.5*Math.cos(Math.PI*k/this.half)+.08*Math.cos(2*Math.PI*k/this.half);
   const h=k===0?2*f:Math.sin(2*Math.PI*f*k)/(Math.PI*k)*w;
   this.coefficients[k]=h;sum+=(k===0?1:2)*h;
  }
  for(let k=0;k<=this.half;k++)this.coefficients[k]/=sum;
  // Mirrored ring removes modulo from the hot convolution loop.
  this.data=Array.from({length:4},()=>new Float64Array(2*this.size));this.pos=0;this.output=new Float64Array(4);
  this.leftDistinct=0;this.rightDistinct=0;this.leftActive=0;this.rightActive=0;
 }
 push(leftDry,leftWet,rightDry,rightWet){
  const p=this.pos,s=this.size,d=this.data;
  // A channel whose entire FIR history is zero needs neither ring
  // writes nor convolution. The countdown retains every nonzero tail.
  if(leftDry!==0||leftWet!==0)this.leftActive=s;
  if(this.leftActive){d[0][p]=d[0][p+s]=leftDry;d[1][p]=d[1][p+s]=leftWet;if(leftDry===0&&leftWet===0)this.leftActive--;}
  if(rightDry!==0||rightWet!==0)this.rightActive=s;
  if(this.rightActive){d[2][p]=d[2][p+s]=rightDry;d[3][p]=d[3][p+s]=rightWet;if(rightDry===0&&rightWet===0)this.rightActive--;}
  // In locked mode dry and wet send are precisely identical. Track the
  // last unequal pair across the *entire* FIR history, including unlock
  // transitions, so skipping a duplicate convolution is sample-exact.
  this.leftDistinct=leftDry!==leftWet?s:Math.max(0,this.leftDistinct-1);
  this.rightDistinct=rightDry!==rightWet?s:Math.max(0,this.rightDistinct-1);
  this.pos=p+1===s?0:p+1;
 }
 read(){
  const middle=this.pos+this.half,cs=this.coefficients,d=this.data,o=this.output,half=this.half;
  for(let ch=0;ch<4;ch++){
   if((ch<2?this.leftActive:this.rightActive)===0){o[ch]=0;continue;}
   if((ch===1&&this.leftDistinct===0)||(ch===3&&this.rightDistinct===0)){o[ch]=o[ch-1];continue;}
   const a=d[ch];let v=a[middle]*cs[0];
   for(let i=1;i<=half;i++)v+=cs[i]*(a[middle-i]+a[middle+i]);
   o[ch]=v;
  }
  return o;
 }
}

return { Decimator };
})();
const { captureDSPState }=__synth_module_diagnostic_state;
const { DiagnosticStream }=__synth_module_diagnostic_stream;
const { Reverb }=__synth_module_reverb;
const { frameAtBeat, stepAtBeat, positionAtFrame }=__synth_module_transport;
const { ShuffleBag }=__synth_module_random;
const { topology, createTopology }=__synth_module_topology_v103;
const { wrap, triangle, pulseDuty, renderWaveforms }=__synth_module_waveforms;
const { feedbackDuty, feedbackEdge, integrateFeedback }=__synth_module_feedback;
const { envelopeShape }=__synth_module_envelope_shape;
const { limitEnvelopeDuration }=__synth_module_envelope_time;
const { Decimator }=__synth_module_decimator;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
// Unity gain keeps the existing signal path. A boosted step uses a
// cheap C1-continuous quadratic knee: linear to .75, saturated at 1.25.
function softClip(v){
 const a=Math.abs(v);if(a<=.75)return v;
 if(a>=1.25)return v<0?-1:1;
 const t=a-.75,y=.75+t-t*t;return v<0?-y:y;
}
// Release null is an infinite hold at the attack endpoint. Attack is always finite.
const defaultEnvelope={attack:0,startLevel:0,level:1,release:null,endLevel:0};
const DECLICK_SECONDS=.003;
const CONTROL_FIELDS=['pwmInput','amplitudeInput','frequencyInput','syncInput','amplitudeFactor','phaseBefore','phaseAfter','phaseAdvance','duty','baseRate','highRate','lowRate','trianglePWMFeedback','squarePWMFeedback','squareFMFeedback','bandwidth','comparatorPositive','hardSync','previousAdvance','previousDuty','previousPositive','previousReconstructionValid','previousTrailingSine','previousTrailingTriangle','previousTrailingSquare','feedbackWaveMask'];
// Mute is a gate on the actual source, not a discontinuity correction.
// Use 5 ms of the real outgoing waveform to reach silence at the beat.
const MUTE_FADE_SECONDS=.005;
// A bounded offset correction preserves a continuously running waveform
// instead of ducking it for the whole transition. The sign chooses the
// available headroom, so even a full-scale jump cannot clip a new note.
function correction(previous,next){
 const delta=previous-next;
 return delta===0?0:delta/Math.max(1e-12,1-Math.sign(delta)*next);
}
function correctSample(next,c,w){
 return next+(c>=0?1-next:1+next)*c*w;
}
function envelopeSpec(raw=defaultEnvelope,amplitude=false,rate=sampleRate){
 const shape=envelopeShape(raw),maxLevel=amplitude?1:Number.MAX_VALUE;
 const e=limitEnvelopeDuration({delay:Math.max(0,shape.delay??0),attack:Math.max(0,shape.attack),startLevel:clamp(shape.startLevel,0,maxLevel),level:clamp(shape.level,0,maxLevel),endLevel:clamp(shape.endLevel,0,maxLevel),sustain:shape.sustain===null?null:Math.max(0,shape.sustain??0),release:shape.release,enabled:shape.enabled!==false});
 const a=Math.round(e.attack*rate),d=Math.round(e.delay*rate),s=e.sustain===null?Infinity:Math.round(e.sustain*rate);
 let r=e.release===null?Infinity:Math.round(Math.max(0,e.release)*rate);
 // A nominally instant amplitude release after a finite attack would
 // create a discontinuity *inside* a note. Use a tiny physical slew.
 // Zero attack + zero release still has its original constant value.
 if(amplitude&&(a>0||s>0)&&r<Math.round(rate*DECLICK_SECONDS))r=Math.round(rate*DECLICK_SECONDS);
 // Normal, unmodified routes use their original oscillator waveform exactly.
 const unity=!e.enabled||e.startLevel===1&&e.level===1&&(r===Infinity||e.endLevel===1)||d===0&&a===0&&s===0&&(r===Infinity&&e.level===1||r===0&&e.endLevel===1);
 return {...e,a,r,d,s,log:!amplitude,ls:Math.log(Math.max(1/4096,e.startLevel)),lm:Math.log(Math.max(1/4096,e.level)),le:Math.log(Math.max(1/4096,e.endLevel)),unity};
}
function equalEnvelope(a,b){return a&&a.delay===b.delay&&a.attack===b.attack&&a.sustain===b.sustain&&a.release===b.release&&a.startLevel===b.startLevel&&a.level===b.level&&a.endLevel===b.endLevel&&a.enabled===b.enabled}
function envelopeInterpolate(e,a,b,t,la,lb){
 if(t<=0||a===b)return a;if(t>=1)return b;
 return e.log?Math.exp(la+(lb-la)*t):a+(b-a)*t;
}
function envelopeValue(e,age,releaseAge=-1){
 if(e.unity)return 1;
 if(e.s===Infinity&&releaseAge>=0&&e.r!==Infinity){
  if(e.r===0||releaseAge>=e.r)return e.endLevel;
  const start=envelopeValue(e,Math.max(0,age-releaseAge));
  return envelopeInterpolate(e,start,e.endLevel,releaseAge/e.r,e.log?Math.log(Math.max(1/4096,start)):0,e.le);
 }
 if(age<e.d)return e.startLevel;
 age-=e.d;
 if(age<e.a)return envelopeInterpolate(e,e.startLevel,e.level,age/e.a,e.ls,e.lm);
 age-=e.a;
 if(age<e.s||e.r===Infinity)return e.level;
 age-=e.s;
 if(e.r===0||age>=e.r)return e.endLevel;
 return envelopeInterpolate(e,e.level,e.endLevel,age/e.r,e.lm,e.le);
}
// A parameter change acts on the live control, never on a held PCM
// sample. Rebase a short smoothstep at the last rendered value, so even
// a stream of drag events cannot inject a series of offset pulses.
const control=()=>({value:0,from:0,left:0,valid:false});
function arm(c,n){if(c.valid){c.from=c.value;c.left=n;}}
function resetControl(c){c.valid=false;c.left=0;}
function slew(c,target,n){
 if(!c.valid){c.valid=true;c.left=0;}
 if(c.left>0){const t=(n-c.left)/(n-1);target=c.from+(target-c.from)*t*t*(3-2*t);c.left--;}
 c.value=target;return target;
}
class PatchEngine extends AudioWorkletProcessor {
 constructor({processorOptions: config}){
  super();
  this.config=config;this.topology=config.topology?createTopology(config.topology.audioCount,config.topology.lfoCount??0):topology;
  const t=this.topology;
  this.factor=[1,2,4,8].includes(config.oversampling)?config.oversampling:1;
  this.dspRate=sampleRate*this.factor;this.decimator=this.factor>1?new Decimator(this.factor):null;
  this.dspSmooth=1-Math.exp(-1/(this.dspRate*.005));
  this.phase=new Float64Array(t.oscillators.length);this.wave=new Float64Array(t.sources.length);
  this.pwmLow=new Float64Array(t.audioCount);this.pwmHigh=new Float64Array(t.audioCount);this.pwmLow.fill(1);
  this.pwmDuty=new Float64Array(t.audioCount).fill(.5);
  this.feedbackFlags=new Uint8Array(t.audioCount);this.feedbackPositive=new Uint8Array(t.audioCount).fill(1);
  this.feedbackTrace=null;this.feedbackTerms=new Float64Array(2);this.feedbackWaveMask=new Uint8Array(t.audioCount);this.feedbackTrailing=new Float64Array(t.audioCount*3);this.feedbackReconstructionValid=new Uint8Array(t.audioCount);this.feedbackResult={phase:0,positive:true,advance:0,square:1};
  this.syncWrapMask=0;this.nextSyncWrapMask=0;this.hardSyncEvent=false;
  this.lastSync=new Float64Array(t.audioCount);this.step=new Float64Array(t.audioCount);this.syncCounts=new Uint32Array(t.audioCount);this.rateLimited=new Uint8Array(t.audioCount);
  this.pwmDepth=config.modulation.pwmDepth??config.modulation.phaseDepth??.5;this.pwmMinDuty=config.modulation.pwmMinDuty??0;this.pwmSquareSlew=1/(this.dspRate*(config.modulation.pwmSquareSlewSeconds??.0005));this.frequency=new Float64Array(config.frequencies);
  this.frequencyTarget=new Float64Array(config.frequencies);
  // A global performance multiplier, independent of patch storage and note transpose.
  this.centerScale=this.centerScaleTarget=Number.isFinite(config.centerScale)&&config.centerScale>0?config.centerScale:1;
  this.routes=t.ports.map(()=>[]);this.outgoing=t.oscillators.map(()=>[]);this.order=t.oscillators.filter(o=>o.audio).map(o=>o.index);this.running=false;this.stopReleaseAge=-1;this.stopReleaseFrames=0;this.level=0;this.meterFrames=0;
  // Allocate only live (or fading) routes. Sparse arrays give constant-time
  // access by wire coordinate, without a full Cartesian object pool.
  this.routePool=t.ports.map(()=>[]);this.dependencies=new Uint16Array(t.audioCount);this.previousRoutes=[];
  this.envelopeCache={amp:new WeakMap(),freq:new WeakMap()};
  // The OUT column has one independent bus per audible oscillator.
  // Reverb feedback, transition history and metering must never cross buses.
  this.buses=Array.from({length:2},()=>({routes:[],reverb:new Reverb(config.decay,sampleRate),reverbFrames:0,lastDry:0,lastWetInput:0,lastWetReturn:0,lastWetRaw:0,mixSum:0,rawMixSum:0,internalDry:0,internalWet:0,lastUngatedDry:0,lastUngatedWet:0,declickDry:0,declickWet:0,meterLow:Infinity,meterHigh:-Infinity}));
  this.muteFadeLength=Math.max(2,Math.round(sampleRate*MUTE_FADE_SECONDS));
  this.muteGateFrames=this.muteFadeLength;
  this.declickRemaining=0;this.declickLength=Math.max(2,Math.round(sampleRate*DECLICK_SECONDS));this.declickPending=false;
  this.wet=this.wetTarget=this.wetRampTarget=config.wet;this.wetRampStart=config.wet;this.wetRampRemaining=0;
  this.volume=this.volumeTarget=config.volume;this.stepVolume=this.stepVolumeTarget=1;this.stepSoftClip=true;
  this.reverbUnlocked=!!config.reverbUnlocked;this.reverbIndependence=Number(this.reverbUnlocked);
  // Global listening preferences are deliberately not part of a patch.
  this.amplitudeEnvelopesEnabled=config.amplitudeEnvelopesEnabled!==false;
  this.frequencyEnvelopesEnabled=config.frequencyEnvelopesEnabled!==false;
  this.masterEnv=envelopeSpec({...config.masterEnv??defaultEnvelope,delay:0},true,this.dspRate);this.masterAge=0;
  this.sourceEnvs=t.oscillators.map((_,i)=>envelopeSpec(config.sourceEnvs?.[i],false,this.dspRate));this.sourceAges=new Float64Array(t.oscillators.length);
  this.masterControl=control();this.sourceControls=t.oscillators.map(control);this.envelopeSlew=Math.max(2,Math.round(this.dspRate*.005));
  this.decay=config.decay;
  this.tailProgress=0;this.tailSeconds=0;this.tailEnded=true;this.sourceId=0;
  this.smooth=1-Math.exp(-1/(sampleRate*.005));
  this.sequence=null;this.sequenceByName=new Map();this.randomPatches=new ShuffleBag();this.groupBags=new Map();this.stepGroupBags=[];this.sequencePreviewVoice=undefined;this.sequencePaneAudition=null;this.sequenceLoop=null;this.pausedVoiceState=null;this.randomPitches=new ShuffleBag();this.randomOrderStartBeat=0;this.randomOrderFirstIndex=null;this.sequenceSeekIndex=null;this.sequenceSeekToken=null;
  this.sequenceEnvelopeEdits={amp:new Map(),freq:new Map()};this.sequenceVoiceEnvelopeEdits=new Map();
  this.sequenceFrequencyEdits=new Map();this.sequencePatchEdits=new Map();this.sentNotePatches=new WeakSet();this.sequenceVoice=null;this.sequenceCurrentPatch=null;this.sequenceSoundingIndex=-1;
  this.sequenceMuted=false;this.sequenceHeldPatch=null;this.sequenceRunning=false;this.sequencePaused=false;this.sequenceResumePending=false;this.pauseRemaining=0;this.sequenceId=0;this.sequenceIndex=-1;this.sequenceRatio=1;this.sequenceNotePitch=0;this.sequenceRandomOffset=0;
  this.renderGaps=0;this.renderGapFrames=0;this.renderedFrames=0;this.nextBeatFrame=0;this.nextBeatSample=0;this.beatNumber=0;this.sequencePeriod=0;this.transportDirty=false;this.transportSegment=null;this.lastContextEnd=null;this.sequenceStartPending=false;
  // Boolean true is the legacy full capture mode; light records only
  // command/gap/checkpoint events plus the independent destination probe.
  this.diagnosticEnabled=config.diagnosticCapture===true||config.diagnosticCapture==='heavy'||config.diagnosticCapture==='light';
  const diagnosticHeavy=config.diagnosticCapture===true||config.diagnosticCapture==='heavy';
  this.diagnosticContinuous=config.diagnosticCapture===true;
  this.diagnosticNextWindow=sampleRate/8;this.diagnosticTapsActive=false;
  const internalChunk=this.diagnosticContinuous?null:32*this.factor, busChunk=this.diagnosticContinuous?null:32;
  this.diagnosticInternal=diagnosticHeavy?new DiagnosticStream(this.port,'internal',this.dspRate,[...t.sources.map(x=>x.id),'mixer.dry.L','mixer.dry.R','mixer.wet-source.L','mixer.wet-source.R','mixer.sum.L','mixer.sum.R','mixer.unenveloped-sum.L','mixer.unenveloped-sum.R','master.envelope','source.fade','master.volume','step.volume','reverb.independence','step.softClip'],64,internalChunk):null;
  this.diagnosticBuses=diagnosticHeavy?new DiagnosticStream(this.port,'buses',sampleRate,['decimated.dry.L','decimated.dry.R','decimated.wet-source.L','decimated.wet-source.R','gated.dry.L','gated.dry.R','reverb.send.L','reverb.send.R','reverb.return.L','reverb.return.R','synth.out.L','synth.out.R','reverb.raw-return.L','reverb.raw-return.R','wet.mix','mute.gate','transition.weight','source.running','reverb.active.L','reverb.active.R'],64,busChunk):null;
  this.diagnosticControls=diagnosticHeavy?new DiagnosticStream(this.port,'controls',this.dspRate,t.oscillators.filter(o=>o.audio).flatMap(o=>CONTROL_FIELDS.map(f=>o.id+'.'+f)),64,internalChunk):null;
  this.diagnosticValues=this.diagnosticControls?new Float64Array(t.audioCount*CONTROL_FIELDS.length):null;
  this.diagnosticActive=false;this.diagnosticRoutes=[];this.diagnosticRouteRecorder=null;this.diagnosticRouteEpoch=0;this.diagnosticRouteSchema='';this.diagnosticNextCheckpoint=0;this.diagnosticCheckpointPending=true;this.diagnosticTiming=[];
  this.startupReadyFrames=0;this.startupReadyPending=false;
  this.port.onmessage=({data:m})=>{
   if(this.diagnosticEnabled){
    const frame=typeof currentFrame==='number'?currentFrame:this.renderedFrames;
    this.port.postMessage({type:'diagnostic-command',command:m.type,diagnosticId:m.diagnosticId??null,id:m.id??null,frame});
    if(['matrix-start','source','sequence-start','sequence-stop','apply-preset','wet','diagnostic-flush'].includes(m.type))this.diagnosticCheckpointPending=true;
   }
   switch(m.type){
    case 'prepare-start':
     // Establish a continuous device-clock run before the first audible note.
     this.startupReadyPending=true;this.startupReadyFrames=0;break;
    case 'diagnostic-flush':
     this.diagnosticInternal?.flush();this.diagnosticBuses?.flush();this.diagnosticControls?.flush();this.diagnosticRouteRecorder?.flush();
     this.flushDiagnosticTiming();
     if(this.diagnosticEnabled)this.port.postMessage({type:'diagnostic-flushed',flushId:m.flushId??null,frame:typeof currentFrame==='number'?currentFrame:this.renderedFrames,renderedFrames:this.renderedFrames});
     break;
    case 'feedback-trace-start':this.startFeedbackTrace();break;
    case 'feedback-trace-stop':this.finishFeedbackTrace();break;
    case 'source':
     this.setSource(m.on,m.id);
     if(!m.on)this.port.postMessage({type:'source-stopped',releaseSeconds:Math.max(0,this.stopReleaseFrames-Math.max(0,this.stopReleaseAge))/this.dspRate,id:m.id,frame:this.renderedFrames,wet:this.wet,wetTarget:this.wetTarget,reverbActive:this.buses.some(b=>b.reverb.active),reverbFrames:this.buses.reduce((sum,b)=>sum+b.reverbFrames,0)});
     break;
    case 'matrix-start':
     // A standalone audition is one atomic transition: never inherit a
     // paused source, Mute gate, sequencer transpose or stale note routing.
     this.stopSequence();
     this.applyPreset(m.patch);
     this.stepVolume=this.stepVolumeTarget=Number.isFinite(m.stepVolume)?clamp(m.stepVolume,0,2):1;this.stepSoftClip=m.stepSoftClip!==false;
     this.setSource(true,m.id);
     break;
    case 'step-preview-clip':
     if(!this.sequenceRunning||this.sequencePaused){const enabled=m.enabled!==false;if(this.stepSoftClip!==enabled)this.declickPending=true;this.stepSoftClip=enabled;}
     break;
    case 'step-preview-volume':
     if((!this.sequenceRunning||this.sequencePaused)&&Number.isFinite(m.value))this.stepVolumeTarget=clamp(m.value,0,2);
     break;
    case 'frequency': this.frequencyTarget[m.index]=m.value;break;
    case 'center-scale': if(Number.isFinite(m.value)&&m.value>0)this.centerScaleTarget=m.value;break;
    case 'sequence-frequency-edit':this.editSequenceFrequency(m);break;
    case 'sequence-voice-patch':this.editSequenceVoicePatch(m);break;
    case 'sequence-step-patch':{
     if(!this.sequenceRunning||m.id!==this.sequenceId||!this.sequence.steps[m.index]||!m.patch)break;
     const step=this.sequence.steps[m.index];step.drafts={...step.drafts,[m.voice??'current']:m.patch};
     if(this.sequenceSoundingIndex===m.index&&this.sequenceVoice===m.voice&&!this.sequenceMuted)this.refreshSoundingStep(!!m.retrigger);
     break;
    }
    case 'sequence-refresh-step':if(this.sequenceRunning&&m.id===this.sequenceId)this.refreshSoundingStep(false);break;
    case 'sequence-library-edit':
     if(this.sequenceRunning&&m.id===this.sequenceId){
      this.replaceSequenceLibrary(m.patches);
      this.sequencePatchEdits.clear();this.sequenceFrequencyEdits.clear();this.clearSequenceEnvelopeEdits();
      this.sequenceCurrentPatch=m.currentPatch;
      this.refreshSoundingStep(false);
     }
     break;
    case 'sequence-set-current-patch':
     if(this.sequenceRunning){
      this.sequenceCurrentPatch=m.patch;this.sequenceFrequencyEdits.delete(null);
      if(this.sequenceVoice===null&&!this.sequenceMuted){
       this.applyPreset(m.patch,null);this.sequenceHeldPatch=m.patch;this.postFrequencyState();
      }
     }
     break;
    case 'reverb-unlock':this.reverbUnlocked=!!m.value;break;
    case 'wet':this.wetTarget=m.value;if(!this.reverbUnlocked)this.updateCurrentPatch({wet:m.value});break;
    case 'volume':this.volumeTarget=m.value;if(!this.reverbUnlocked)this.updateCurrentPatch({volume:m.value});break;
    case 'decay':this.decay=m.value;this.setReverbDecay(m.value);if(!this.reverbUnlocked)this.updateCurrentPatch({decay:m.value});break;
    case 'patch': {
     const frequencies=Array.isArray(m.frequency)&&m.frequency.length===this.frequency.length&&m.frequency.every(Number.isFinite)?m.frequency:null;
     if(frequencies)this.frequencyTarget.set(frequencies);
     this.setPatch(m.pins,m.retrigger,m.masterEnv,m.sourceEnvs);
     this.updateCurrentPatch({pins:m.pins,...(frequencies?{frequency:frequencies}:{}),...(m.masterEnv?{masterEnv:m.masterEnv}:{}),...(m.sourceEnvs?{sourceEnvs:m.sourceEnvs}:{})});
     break;
    }
    case 'apply-preset':
     this.applyPreset(m.patch);
     if(this.sequenceRunning)this.postFrequencyState();
     break;
    case 'envelope-enable':{
     const field=m.kind==='amp'?'amplitudeEnvelopesEnabled':m.kind==='freq'?'frequencyEnvelopesEnabled':null;
     if(field&&typeof m.enabled==='boolean'&&this[field]!==m.enabled){
      this[field]=m.enabled;
      if(m.kind==='freq')for(const c of this.sourceControls)arm(c,this.envelopeSlew);
      else{arm(this.masterControl,this.envelopeSlew);for(const row of this.routes)for(const p of row)arm(p.ampControl,this.envelopeSlew);}
     }
     break;
    }
    case 'trigger-envelopes':this.retriggerAll();break;
    case 'sequence-envelope-edit':this.editSequenceEnvelope(m.kind,m.edits,m.voice);break;
    case 'sequence-envelope-clear':this.clearSequenceEnvelopeEdits();break;
    case 'sequence-config':
     if(Array.isArray(m.patches))this.replaceSequenceLibrary(m.patches);
     this.setSequence(m);break;
    case 'sequence-arrangement':
     // Arrangement data cannot enter the transport scheduler.
     if(Array.isArray(m.patches))this.replaceSequenceLibrary(m.patches);
     if(this.sequence){const changed=m.assignmentRevision===undefined||m.assignmentRevision!==this.sequence.assignmentRevision;this.sequence.steps=m.steps;this.sequence.assignmentRevision=m.assignmentRevision;if(changed)this.prepareRandomGroups();}
     // A named save invalidates only this voice's older runtime overrides,
     // in the same message as its updated step snapshots and library.
     if(typeof m.updatedVoice==='string'){
      this.sequencePatchEdits.delete(m.updatedVoice);this.sequenceFrequencyEdits.delete(m.updatedVoice);this.sequenceVoiceEnvelopeEdits.delete(m.updatedVoice);
      if(m.currentPatch){this.sequenceCurrentPatch=m.currentPatch;this.sequenceFrequencyEdits.delete(null);this.sequenceVoiceEnvelopeEdits.delete(null);}
     }
     break;
    case 'sequence-master-pitch':
     if(this.sequence){this.sequence.masterPitch=m.value;if(this.sequenceRunning)this.updateSequenceRatio();}
     break;
    case 'sequence-patches':
     this.replaceSequenceLibrary(m.patches);break;
    case 'sequence-start':
     if(this.sequence?.steps.length){if(!this.running||this.stopReleaseAge>=0)this.setSource(true,m.sourceId??this.sourceId);else if(m.sourceId!==undefined)this.sourceId=m.sourceId;this.clearSequenceEnvelopeEdits();this.sequenceFrequencyEdits.clear();this.sequencePatchEdits.clear();this.sentNotePatches=new WeakSet();this.sequenceVoice=null;this.sequenceCurrentPatch=m.currentPatch;this.sequenceMuted=true;if(this.level===0)this.muteGateFrames=0;this.sequenceHeldPatch=null;this.sequenceRunning=true;this.sequencePaused=false;this.sequenceResumePending=false;this.oncePlanDirty=true;this.onceEndBeat=null;this.sequenceId=m.id;this.transportDirty=true;this.transportSegment=null;this.transportSeed=(Math.random()*0x100000000)>>>0;this.randomOrderStartBeat=0;this.randomOrderFirstIndex=null;this.sequenceSeekToken=null;this.sequenceSeekIndex=Number.isInteger(m.startIndex)&&m.startIndex>=0&&m.startIndex<this.sequence.steps.length&&(!this.sequenceLoop||this.sequenceLoop.includes(m.startIndex))?m.startIndex:null;this.sequencePreviewVoice=undefined;this.sequencePaneAudition=null;this.pausedVoiceState=null;this.stepVolume=this.stepVolumeTarget=1;this.stepSoftClip=true;this.randomPatches.reset();for(const bag of this.groupBags.values())bag.reset();this.randomPitches.reset();this.sequenceIndex=-1;this.sequenceStartPending=true;this.beatNumber=0;this.sequenceRatio=1;this.sequenceNotePitch=0;this.sequenceRandomOffset=0;}break;
    case 'sequence-seek':
     this.seekSequence(m);break;
    case 'sequence-pane-audition':
     if(this.sequenceRunning&&m.id===this.sequenceId){
      const patch=this.sequencePatchFor(m.voice)??m.patch;
      const indices=(Array.isArray(m.indices)?m.indices:[m.index]).filter(i=>Number.isInteger(i)&&this.sequence.steps[i]?.patch==='random');
      this.sequencePaneAudition=indices.length&&patch?{index:m.index,indices,voice:m.voice,patch}:null;
     }
     break;
    case 'sequence-loop':
     if(this.sequenceRunning&&m.id===this.sequenceId)this.setSequenceLoop(m.indices);
     break;
    case 'sequence-paused-audition':
     if(this.sequenceRunning&&this.sequencePaused&&m.id===this.sequenceId)this.auditionPausedStep(m);
     break;
    case 'sequence-pause':
     if(this.sequenceRunning&&!this.sequencePaused&&m.id===this.sequenceId){
      this.pauseRemaining=this.sequenceStartPending?0:this.sequenceResumePending?this.pauseRemaining:Math.max(0,this.nextBeatFrame-(this.lastContextEnd??this.renderedFrames));
      this.sequencePaused=true;this.sequenceStartPending=false;this.sequenceResumePending=false;this.running=false;
      // Fade only the source; the reverb tank keeps processing throughout pause.
      this.tailEnded=true;
      this.port.postMessage({type:'sequence-paused',id:this.sequenceId,beat:this.beatNumber,index:this.sequenceIndex,remainingFrames:this.pauseRemaining});
     }
     break;
    case 'sequence-resume':
     if(this.sequenceRunning&&this.sequencePaused&&m.id===this.sequenceId){
      this.restorePausedVoice();
      this.sequencePaused=false;this.sequenceResumePending=true;this.running=true;this.declickPending=true;
     }
     break;
    case 'sequence-stop':this.stopSequence();break;
   }
  };
  this.setPatch(config.pins);
 }
 // Trace only when explicitly requested. One fixed ring, no allocations in
 // the per-sample path, no per-click postMessage, no changes to the oscillator.
 startFeedbackTrace(){
  const width=23,capacity=8192;
  this.feedbackTrace={width,capacity,data:new Float64Array(width*capacity),count:0,previous:new Float64Array(this.topology.audioCount*6),valid:new Uint8Array(this.topology.audioCount),startFrame:this.renderedFrames,seen:0};
 }
 finishFeedbackTrace(){
  const t=this.feedbackTrace;if(!t)return;this.feedbackTrace=null;
  const count=Math.min(t.count,t.capacity),rows=[];
  for(let i=t.count-count;i<t.count;i++)rows.push(Array.from(t.data.subarray((i%t.capacity)*t.width,(i%t.capacity+1)*t.width)));
  this.port.postMessage({type:'feedback-trace',dspRate:this.dspRate,deviceRate:sampleRate,startFrame:t.startFrame,endFrame:this.renderedFrames,seen:t.seen,totalEvents:t.count,events:rows,fields:['internalEnvelopeSample','oscillator','flags','phaseBefore','phaseAfter','polarityBefore','polarityAfter','duty','edge','amplitude','pwmInput','triangleFeedback','squareFeedback','fmInput','squareFeedbackFM','highHz','lowHz','rawLowHz','previousSquare','square','previousAmplitude','previousLowHz','bandwidth'],flagLegend:{1:'large source step (>0.75)',2:'zero-frequency transition',4:'comparator switch with stalled half',8:'large amplitude step (>0.25)',16:'bandwidth change'}});
 }
 logFeedbackEvent(n,phase,positive,edge,duty,a,pwm,tri,sq,fm,squareFM,rate,base,high,low,result,square,bandwidth){
  const t=this.feedbackTrace;if(!t)return;const k=n*6,p=t.previous;
  const prior=t.valid[n]!==0,previousSquare=p[k],previousAmplitude=p[k+1],previousLow=p[k+2],previousBandwidth=p[k+4],previousHigh=p[k+5];
  let flags=0;
  if(prior){
   if(Math.abs(square-previousSquare)>.75)flags|=1;
   if((low===0)!==(previousLow===0)||(high===0)!==(previousHigh===0))flags|=2;
   if((positive!==result.positive||p[k+3]!==Number(positive))&&(low===0||high===0))flags|=4;
   if(Math.abs(a-previousAmplitude)>.25)flags|=8;
   if(Math.abs(bandwidth-previousBandwidth)>.1)flags|=16;
  }
  p[k]=square;p[k+1]=a;p[k+2]=low;p[k+3]=Number(result.positive);p[k+4]=bandwidth;p[k+5]=high;t.valid[n]=1;t.seen++;
  if(!flags)return;
  const i=(t.count++%t.capacity)*t.width,d=t.data;
  d[i]=this.sourceAges[n];d[i+1]=n+1;d[i+2]=flags;d[i+3]=phase;d[i+4]=result.phase;d[i+5]=Number(positive);d[i+6]=Number(result.positive);d[i+7]=duty;d[i+8]=edge;d[i+9]=a;d[i+10]=pwm;d[i+11]=tri;d[i+12]=sq;d[i+13]=fm;d[i+14]=squareFM;d[i+15]=high*this.dspRate;d[i+16]=low*this.dspRate;d[i+17]=rate*(base-squareFM)*this.dspRate;d[i+18]=previousSquare;d[i+19]=square;d[i+20]=previousAmplitude;d[i+21]=previousLow*this.dspRate;d[i+22]=bandwidth;
 }
 setSource(on,id){
  if(!on&&this.feedbackTrace)this.finishFeedbackTrace();
  if(on){this.stopReleaseAge=-1;this.stopReleaseFrames=0;this.running=true;}
   else if(this.stopReleaseAge<0){const active=this.running&&!this.sequenceMuted&&!this.sequencePaused,ratio=this.sequenceRatio,stepVolume=this.stepVolumeTarget,softClip=this.stepSoftClip;let frames=0;const consider=e=>{if(e?.enabled&&e.s===Infinity&&Number.isFinite(e.r))frames=Math.max(frames,e.r);};if(active){if(this.amplitudeEnvelopesEnabled){consider(this.masterEnv);for(const row of this.routes)for(const p of row)if(p.connected)consider(p.ampEnv);}if(this.frequencyEnvelopesEnabled)for(const e of this.sourceEnvs)consider(e);}this.stopSequence();this.stopReleaseFrames=frames;this.stopReleaseAge=0;this.running=frames>0;this.sequenceRatio=ratio;this.stepVolumeTarget=stepVolume;this.stepSoftClip=softClip;}
   this.sourceId=id;this.tailEnded=false;this.tailProgress=0;this.tailSeconds=0;
  this.resetMeter();
  if(on){
   this.renderGaps=0;this.renderGapFrames=0;
   this.masterAge=0;this.sourceAges.fill(0);this.armEnvelopeControls(this.level===0);
   if(this.level===0){this.muteGateFrames=this.muteFadeLength;this.phase.fill(0);this.wave.fill(0);this.lastSync.fill(0);this.syncWrapMask=this.nextSyncWrapMask=0;this.step.fill(0);this.pwmDuty.fill(.5);this.feedbackPositive.fill(1);this.feedbackTrailing.fill(0);this.feedbackReconstructionValid.fill(0);}
   for(const row of this.routes)for(const p of row)if(p.connected)this.trigger(p,this.level===0);
  }
 }
 resetMeter(){
  this.meterFrames=0;this.syncCounts.fill(0);this.pwmLow.fill(1);this.pwmHigh.fill(0);
  for(const bus of this.buses){bus.meterLow=Infinity;bus.meterHigh=-Infinity;}
 }
 setReverbDecay(value){for(const bus of this.buses)bus.reverb.setDecay(value);}
 armEnvelopeControls(reset=false){
  const set=c=>reset?resetControl(c):arm(c,this.envelopeSlew);
  set(this.masterControl);for(const c of this.sourceControls)set(c);
 }
 trigger(p,reset=false){p.ampAge=0;if(reset){p.signal=0;p.pwmSlew1=p.pwmSlew2=0;resetControl(p.ampControl);}else arm(p.ampControl,this.envelopeSlew);}
 clearSequenceEnvelopeEdits(){for(const map of Object.values(this.sequenceEnvelopeEdits))map.clear();this.sequenceVoiceEnvelopeEdits.clear();}
 sequenceEnvelope(kind,key,base){
  const fields=this.sequenceRunning?this.sequenceEnvelopeEdits[kind].get(key):null;
  const local=this.sequenceRunning?this.sequenceVoiceEnvelopeEdits.get(this.sequenceVoice)?.[kind].get(key):null;
  if(fields||local)return envelopeSpec({...base,...fields,...local},kind==='amp',this.dspRate);
  if(!base)return envelopeSpec(undefined,kind==='amp',this.dspRate);
  const cache=this.envelopeCache[kind];
  let compiled=cache.get(base);
  if(!compiled){compiled=envelopeSpec(base,kind==='amp',this.dspRate);cache.set(base,compiled);}
  return compiled;
 }
 editSequenceEnvelope(kind,edits,voice){
  if(!this.sequenceRunning)return;
  let map=this.sequenceEnvelopeEdits[kind];
  if(voice!==undefined){
   if(!this.sequenceVoiceEnvelopeEdits.has(voice))this.sequenceVoiceEnvelopeEdits.set(voice,{amp:new Map(),freq:new Map()});
   map=this.sequenceVoiceEnvelopeEdits.get(voice)[kind];
  }
  for(const {key,field,value} of edits){
   map.set(key,{...map.get(key),[field]:value});
   if(voice===undefined)for(const byVoice of this.sequenceVoiceEnvelopeEdits.values()){
    const fields=byVoice[kind].get(key);if(fields)delete fields[field];
   }
  }
  if(voice!==undefined&&voice!==this.sequenceVoice)return;
  // Change only the edited field(s) on the live patch. The envelope ages
  // are intentionally untouched; the next beat retriggers normally.
  if(kind==='freq'){
   for(let i=0;i<this.sourceEnvs.length;i++)if(map.has(i)){const e=this.sequenceEnvelope(kind,i,this.sourceEnvs[i]);if(!equalEnvelope(e,this.sourceEnvs[i])){arm(this.sourceControls[i],this.envelopeSlew);this.sourceEnvs[i]=e;}}
  }else{
   if(map.has('master')){const e=this.amplitudeSpec('master',this.masterEnv);if(!equalEnvelope(e,this.masterEnv)){arm(this.masterControl,this.envelopeSlew);this.masterEnv=e;}}
   for(let row=0;row<this.routes.length;row++)for(const p of this.routes[row]){
    const key=p.source+':'+row;
    if(p.connected&&map.has(key)){const e=this.amplitudeSpec(key,p.ampEnv,row);if(!equalEnvelope(e,p.ampEnv)){arm(p.ampControl,this.envelopeSlew);p.ampEnv=e;}}
   }
  }
 }
 amplitudeSpec(key,base,row=-1){
  const e=this.sequenceEnvelope('amp',key,base);
  return (key==='master'||row===this.topology.output)&&e.d!==0?envelopeSpec({...e,delay:0},true,this.dspRate):e;
 }
 setPatch(pins,retrigger=false,masterEnv,sourceEnvs,boundary=false){
  if(boundary)this.declickPending=true;
  if(masterEnv){
   const e=this.amplitudeSpec('master',masterEnv);
   if(!equalEnvelope(this.masterEnv,e)){arm(this.masterControl,this.envelopeSlew);this.masterEnv=e;}
  }
  if(Array.isArray(sourceEnvs)){
   for(let i=0;i<this.sourceEnvs.length;i++){
    const e=this.sequenceEnvelope('freq',i,sourceEnvs[i]);
    if(!equalEnvelope(this.sourceEnvs[i],e)){arm(this.sourceControls[i],this.envelopeSlew);this.sourceEnvs[i]=e;}
   }
  }
  if(retrigger){this.masterAge=0;this.sourceAges.fill(0);this.armEnvelopeControls(boundary);}else if(boundary)this.armEnvelopeControls(true);
  let routesDirty=boundary;
  if(boundary){
   // A sequenced note is a new patch, not a crossfade of two modulation
   // matrices. Never allow a disconnected wire to modulate the next note.
   this.previousRoutes.length=0;
   for(let row=0;row<this.routes.length;row++){for(const p of this.routes[row]){p.connected=false;this.previousRoutes.push(p);}this.routes[row].length=0;}
   this.lastSync.fill(0);this.syncWrapMask=this.nextSyncWrapMask=0;
  }else for(const row of this.routes)for(const p of row){p.wasConnected=p.connected;p.oldTarget=p.target;p.connected=false;p.target=0;}
  for(const {row,source,gain,ampEnv,pan} of pins){
   if(!this.topology.allowed(source,row))continue;
   const p=this.routePool[row][source]??=( {row,source,gain:0,target:0,connected:false,wasConnected:false,signal:0,pwmSlew1:0,pwmSlew2:0,ampAge:0,ampEnv:null,ampControl:control()} ),list=this.routes[row];
   if(!list.includes(p)){
    p.gain=0;p.target=0;p.connected=false;p.wasConnected=false;p.signal=0;p.ampAge=0;
    list.push(p);routesDirty=true;
   }
   const a=this.amplitudeSpec(source+':'+row,ampEnv,row);
   if(!equalEnvelope(p.ampEnv,a)){arm(p.ampControl,this.envelopeSlew);p.ampEnv=a;}
   if(retrigger||!p.wasConnected)this.trigger(p,boundary||!p.wasConnected);
   if(!p.wasConnected||p.oldTarget!==gain)routesDirty=true;
   p.connected=true;p.target=gain;if(boundary)p.gain=gain;
    if(row===this.topology.output){const value=clamp(Number.isFinite(pan)?pan:(this.topology.sources[source].osc%2?1:-1),-1,1);p.leftTarget=Math.sqrt((1-value)/2);p.rightTarget=Math.sqrt((1+value)/2);if(boundary||p.left===undefined){p.left=p.leftTarget;p.right=p.rightTarget;}}
  }
  if(boundary){for(const p of this.previousRoutes)if(!p.connected)delete this.routePool[p.row][p.source];this.previousRoutes.length=0;}
  if(!routesDirty)for(const row of this.routes)for(const p of row)if(p.connected!==p.wasConnected){routesDirty=true;break;}
  if(routesDirty)this.updateRoutes();
 }
 // Audio-rate clock: all note changes and envelope retriggers share the same
 // sample boundary, without dependence on browser timers.
 replaceSequenceLibrary(patches){
  this.sequenceByName=new Map(patches.map(p=>['saved:'+p.name,p]));
  // Preserve the unused names on ordinary patch edits and reordering.
  // The latest snapshot for the chosen name is looked up at the beat.
  this.randomPatches.setOptions(this.sequenceByName.keys());
  this.prepareRandomGroups();
 }
 prepareRandomGroups(){
  // Precompile bags only when arrangement/library changes, never at note
  // time. Identical pools share one balanced shuffle; empty uses full bag.
  const old=this.groupBags,next=new Map();
  this.stepGroupBags=(this.sequence?.steps??[]).map(step=>{
   if(step.patch!=='random'||!Array.isArray(step.randomGroup)||!step.randomGroup.length)return null;
   const members=[...new Set(step.randomGroup.filter(k=>this.sequenceByName.has(k)))].sort();
   if(!members.length)return null;
   const key=JSON.stringify(members);
   let bag=next.get(key);
   if(!bag){bag=old.get(key)??new ShuffleBag();bag.setOptions(members);next.set(key,bag);}
   return bag;
  });
  this.groupBags=next;
 }
 seekSequence({id,index,preview,token,previewVoice}){
  if(!this.sequenceRunning||id!==this.sequenceId||!Number.isInteger(index)||index<0||index>=this.sequence.steps.length||this.sequenceLoop&&!this.sequenceLoop.includes(index))return;
  if(this.sequencePaused)this.restorePausedVoice();
  this.oncePlanDirty=true;this.sequenceSeekIndex=index;this.sequenceSeekToken=Number.isInteger(token)?token:null;
  this.sequencePreviewVoice=preview&&this.sequencePatchFor(previewVoice)?previewVoice:undefined;
  this.transportDirty=true;
  // An intentional jump changes the step identity, NOT the scheduled
  // sample deadline. A paused seek starts the requested step on Resume.
  if(this.sequencePaused||this.sequenceResumePending){
   this.pauseRemaining=0;
   if(this.sequencePaused&&preview){
    const step=this.sequence.steps[index],voice=this.sequencePreviewVoice!==undefined?this.sequencePreviewVoice:step.patch==='current'?null:step.patch;
    const patch=this.sequencePatchFor(voice);
    if(step.patch!=='open'&&step.patch!=='mute'&&patch){
     this.sequenceMuted=false;this.sequenceNotePitch=0;this.sequenceRandomOffset=0;this.sequenceRatio=1;
     this.stepVolume=this.stepVolumeTarget=Number.isFinite(step.volume)?clamp(step.volume,0,2):1;this.stepSoftClip=step.softClip!==false;
     this.sequenceHeldPatch=patch;this.applyPreset(patch,voice);
     this.setSource(true,this.sourceId);this.tailEnded=true;
    }
   }else if(this.sequencePaused&&this.running){this.running=false;this.tailEnded=true;}
   // Audition while paused is separate from the next scheduled random draw.
   if(this.sequencePaused)this.sequencePreviewVoice=undefined;
  }
 }
 auditionPausedStep({index,voice,patch}){
  const step=this.sequence.steps[index],candidate=patch??this.stepPatchFor(index,voice);
  if(!step||!candidate||step.patch==='mute'||step.patch==='open')return;
  if(!this.pausedVoiceState)this.pausedVoiceState={
   voice:this.sequenceVoice,patch:this.sequenceHeldPatch,muted:this.sequenceMuted,soundingIndex:this.sequenceSoundingIndex,
   notePitch:this.sequenceNotePitch,randomOffset:this.sequenceRandomOffset,ratio:this.sequenceRatio,
   stepVolume:this.stepVolumeTarget,stepSoftClip:this.stepSoftClip,masterAge:this.masterAge,sourceAges:[...this.sourceAges],phase:[...this.phase],
   syncWrapMask:this.syncWrapMask,nextSyncWrapMask:this.nextSyncWrapMask,wave:[...this.wave],lastSync:[...this.lastSync],oscStep:[...this.step],pwmDuty:[...this.pwmDuty],feedbackPositive:[...this.feedbackPositive],feedbackTrailing:[...this.feedbackTrailing],feedbackReconstructionValid:[...this.feedbackReconstructionValid],muteGateFrames:this.muteGateFrames,
   ages:this.routes.map(row=>row.filter(p=>p.connected).map(p=>[p.source,p.ampAge,p.pwmSlew1,p.pwmSlew2]))
  };
  this.sequenceMuted=false;this.sequenceNotePitch=0;this.sequenceRandomOffset=0;this.sequenceRatio=1;
  this.stepVolume=this.stepVolumeTarget=Number.isFinite(step.volume)?clamp(step.volume,0,2):1;this.stepSoftClip=step.softClip!==false;
  this.sequenceSoundingIndex=index;this.sequenceHeldPatch=candidate;this.applyPreset(candidate,voice);this.setSource(true,this.sourceId);this.tailEnded=true;
 }
 restorePausedVoice(){
  const state=this.pausedVoiceState;if(!state)return;
  this.pausedVoiceState=null;this.sequenceSoundingIndex=state.soundingIndex;this.sequenceVoice=state.voice;this.sequenceHeldPatch=state.patch;this.sequenceMuted=state.muted;
  this.sequenceNotePitch=state.notePitch;this.sequenceRandomOffset=state.randomOffset;this.sequenceRatio=state.ratio;if(this.sequenceIndex>=0)this.updateSequenceRatio();
  this.stepVolume=this.stepVolumeTarget=state.stepVolume;this.stepSoftClip=state.stepSoftClip!==false;
  if(state.patch){const patch=this.stepPatchFor(this.sequenceSoundingIndex,state.voice)??state.patch;this.sequenceHeldPatch=patch;this.applyPreset(patch,state.voice,true);}
  this.masterAge=state.masterAge;this.sourceAges.set(state.sourceAges);this.phase.set(state.phase);this.wave.set(state.wave);
  this.syncWrapMask=state.syncWrapMask;this.nextSyncWrapMask=state.nextSyncWrapMask;this.lastSync.set(state.lastSync);this.step.set(state.oscStep);this.pwmDuty.set(state.pwmDuty);this.feedbackPositive.set(state.feedbackPositive);this.feedbackTrailing.set(state.feedbackTrailing);this.feedbackReconstructionValid.set(state.feedbackReconstructionValid);this.muteGateFrames=state.muteGateFrames;
  state.ages.forEach((row,r)=>{for(const [source,age,slew1,slew2] of row){const route=this.routePool[r][source];if(route?.connected){route.ampAge=age;route.pwmSlew1=slew1;route.pwmSlew2=slew2;}}});
 }
 setSequenceLoop(indices){
  const count=this.sequence?.steps.length??0;
  let next=Array.isArray(indices)?[...new Set(indices.filter(i=>Number.isInteger(i)&&i>=0&&i<count))].sort((a,b)=>a-b):null;
  if(!next?.length||next.length===count)next=null;
  const old=this.sequenceLoop;
  if(old===next||old&&next&&old.length===next.length&&old.every((i,j)=>i===next[j]))return;
  this.sequenceLoop=next;this.oncePlanDirty=true;
  if(this.sequenceSeekIndex!==null&&next&&!next.includes(this.sequenceSeekIndex)){this.sequenceSeekIndex=null;this.sequenceSeekToken=null;this.sequencePreviewVoice=undefined;}
  if(this.sequenceRunning){
   this.transportDirty=true;
   if(this.sequence.mode==='random-order'){
    this.randomOrderStartBeat=this.beatNumber;this.randomOrderFirstIndex=null;
    this.transportSeed=(Math.random()*0x100000000)>>>0;
   }
  }
 }
 setSequence(m){
  const oldPeriod=this.sequencePeriod,oldSequence=this.sequence;
  const period=sampleRate*60/m.tempo;
  if(this.sequenceSeekIndex!==null){
   const target=Array.isArray(m.indexMap)?m.indexMap[this.sequenceSeekIndex]:this.sequenceSeekIndex;
   this.sequenceSeekIndex=Number.isInteger(target)&&target>=0&&target<m.steps.length?target:null;
  }
  if(this.sequenceRunning&&!this.sequenceStartPending&&oldSequence?.steps.length&&m.steps.length&&Array.isArray(m.indexMap)&&m.indexMap.length===oldSequence.steps.length){
   // Remap the cursor, not the sample deadline. Continue at the first
   // surviving step after the old sounding step; this also handles undo.
   const oldLength=oldSequence.steps.length;
   this.sequenceSoundingIndex=m.indexMap[this.sequenceSoundingIndex]??-1;
   const next=(this.sequenceIndex+1)%oldLength;
   for(let j=0;j<oldLength;j++){
    const mapped=m.indexMap[(next+j)%oldLength];
    if(Number.isInteger(mapped)&&mapped>=0&&mapped<m.steps.length){this.sequenceIndex=mapped-1;break;}
   }
   this.transportDirty=true;
  }
  if(!oldSequence||oldSequence.pitchMin!==m.pitchMin||oldSequence.pitchMax!==m.pitchMax||oldSequence.pitchStep!==m.pitchStep){
   const ticks=Math.floor((m.pitchMax-m.pitchMin)/m.pitchStep+1e-9);
   this.randomPitches.setOptions(Number.isFinite(ticks)&&ticks>=0?Array.from({length:ticks+1},(_,i)=>m.pitchMin+i*m.pitchStep):[]);
  }
  if(m.mode==='random-order'&&(oldSequence?.mode!==m.mode||oldSequence?.steps.length!==m.steps.length)){
   this.randomOrderStartBeat=this.sequenceRunning?this.beatNumber:0;this.randomOrderFirstIndex=null;
  }
  if(m.mode==='random-pitch'&&oldSequence?.mode!==m.mode)this.randomPitches.reset();
  const playMode=m.playMode==='once'?'once':'loop';
  if(oldSequence?.playMode!==playMode||oldSequence?.mode!==m.mode||oldSequence?.steps.length!==m.steps.length||Array.isArray(m.indexMap)){this.oncePlanDirty=true;this.transportDirty=true;}
  this.sequence={assignmentRevision:m.assignmentRevision??0,tempo:m.tempo,masterPitch:m.masterPitch??0,mode:m.mode,playMode,steps:m.steps,pitchMin:m.pitchMin,pitchMax:m.pitchMax,pitchStep:m.pitchStep};
  this.prepareRandomGroups();this.setSequenceLoop(m.loopIndices);
  // Change phase only for a REAL tempo change. All other edits leave the
  // absolute sample deadline untouched, including rapid slider edits.
  if(this.sequenceRunning&&!this.sequenceStartPending&&oldPeriod>0&&period!==oldPeriod){
   if(this.sequencePaused||this.sequenceResumePending)this.pauseRemaining*=period/oldPeriod;
   else{
    const now=this.lastContextEnd??this.renderedFrames;
    this.nextBeatFrame=now+Math.max(0,this.nextBeatFrame-now)*period/oldPeriod;
    this.nextBeatSample=Math.round(this.nextBeatFrame);
   }
  }
  if(this.sequenceRunning&&(oldPeriod!==period||oldSequence?.mode!==m.mode||oldSequence?.steps.length!==m.steps.length))this.transportDirty=true;
  this.sequencePeriod=period;
  // The current event owns its pitch and patch until the next sample
  // deadline. An edit of any step is only read when that step fires.
  // Master transposition is deliberately live, independent of note pitch.
  if(this.sequenceRunning&&this.sequenceIndex>=0)this.updateSequenceRatio();
 }
 stopSequence(){this.onceEndBeat=null;this.oncePlanDirty=true;this.sequencePreviewVoice=undefined;this.sequencePaneAudition=null;this.pausedVoiceState=null;this.stepVolumeTarget=1;this.stepSoftClip=true;this.sequenceSeekIndex=null;this.sequenceSeekToken=null;this.randomOrderFirstIndex=null;this.sequencePaused=false;this.sequenceResumePending=false;this.sequenceStartPending=false;this.transportDirty=false;this.transportSegment=null;this.sequenceMuted=false;this.sequenceHeldPatch=null;this.sequenceRunning=false;this.clearSequenceEnvelopeEdits();this.sequenceFrequencyEdits.clear();this.sequencePatchEdits.clear();this.sentNotePatches=new WeakSet();this.sequenceVoice=null;this.sequenceCurrentPatch=null;this.sequenceSoundingIndex=-1;this.sequenceRatio=1;this.sequenceNotePitch=0;this.sequenceRandomOffset=0;this.sequenceIndex=-1;this.nextBeatFrame=this.nextBeatSample=0;}
 updateSequenceRatio(){this.sequenceRatio=2**((this.sequenceNotePitch+this.sequence.masterPitch)/12);}
 retriggerAll(){
  this.armEnvelopeControls();
  this.sourceAges.fill(0);this.masterAge=0;
  for(const row of this.routes)for(const p of row)if(p.connected)this.trigger(p);
 }
 // Frequency edits belong to the sounding voice, not a note number.
 // The worklet knows the actual current voice even if the UI is one beat behind.
 sequencePatchFor(voice){
  return voice===null?this.sequenceCurrentPatch:this.sequencePatchEdits.get(voice)??this.sequenceByName.get(voice);
 }
 stepPatchFor(index,voice){return this.sequence?.steps[index]?.drafts?.[voice??'current']??this.sequencePatchFor(voice);}
 refreshSoundingStep(retrigger){
  if(this.sequenceMuted)return;
  const patch=this.stepPatchFor(this.sequenceSoundingIndex,this.sequenceVoice);if(!patch)return;
  this.sequenceHeldPatch=patch;this.frequencyTarget.set(patch.frequency);
  this.setPatch(patch.pins,retrigger,patch.masterEnv,patch.sourceEnvs);
  if(!this.reverbUnlocked){
   this.volumeTarget=patch.volume;this.wetTarget=patch.wet;
   if(this.decay!==patch.decay){this.decay=patch.decay;this.setReverbDecay(patch.decay);}
  }
 }
 editSequenceFrequency({id,index,value,voice}){
  if(!this.sequenceRunning||id!==this.sequenceId||!Number.isInteger(index)||index<0||index>=this.frequency.length||!Number.isFinite(value))return;
  const target=voice===undefined?this.sequenceVoice:voice;
  const patch=this.sequencePatchFor(target);if(!patch)return;
  const edits=this.sequenceFrequencyEdits.get(target)??new Map();
  edits.set(index,value);this.sequenceFrequencyEdits.set(target,edits);
  if(target===this.sequenceVoice){this.frequencyTarget[index]=value;this.postFrequencyState();}
  else{
   const frequency=[...patch.frequency];for(const [i,v] of edits)frequency[i]=v;
   this.postFrequencyState(target,frequency);
  }
 }
 postFrequencyState(voice=this.sequenceVoice,frequency=Array.from(this.frequencyTarget)){
  this.port.postMessage({type:'sequence-frequency-state',id:this.sequenceId,assignmentRevision:this.sequence.assignmentRevision,voice,frequency});
 }
 editSequenceVoicePatch({id,voice,patch,retrigger}){
  if(!this.sequenceRunning||id!==this.sequenceId||!this.sequencePatchFor(voice)||!patch)return;
  if(voice===null)this.sequenceCurrentPatch=patch;else this.sequencePatchEdits.set(voice,patch);
  if(voice===this.sequenceVoice&&!this.sequenceMuted){
   this.sequenceHeldPatch=patch;
   this.frequencyTarget.set(patch.frequency);
   const edits=this.sequenceFrequencyEdits.get(voice);if(edits)for(const [index,value] of edits)this.frequencyTarget[index]=value;
   // Edits to the selected voice, not whichever note happens to be next.
   this.setPatch(patch.pins,!!retrigger,patch.masterEnv,patch.sourceEnvs);
   if(!this.reverbUnlocked){
    this.volumeTarget=patch.volume;this.wetTarget=patch.wet;
    if(this.decay!==patch.decay){this.decay=patch.decay;this.setReverbDecay(patch.decay);}
   }
  }
 }
 updateCurrentPatch(fields){
  if(this.sequenceRunning&&this.sequenceVoice===null&&this.sequenceCurrentPatch)
   this.sequenceCurrentPatch={...this.sequenceCurrentPatch,...fields,sequenceSnapshotId:undefined};
 }
 applyPreset(selected,voice=undefined,boundary=false){
  this.frequencyTarget.set(selected.frequency);
  if(this.sequenceRunning){
   const key='saved:'+selected.name;
   this.sequenceVoice=voice===undefined?(this.sequenceByName.has(key)?key:null):voice;
   const edits=this.sequenceFrequencyEdits.get(this.sequenceVoice);
   if(edits)for(const [index,value] of edits)this.frequencyTarget[index]=value;
  }
  if(!this.reverbUnlocked){
   this.volumeTarget=selected.volume;
   this.wetTarget=selected.wet;
   if(this.decay!==selected.decay){this.decay=selected.decay;this.setReverbDecay(selected.decay);}
  }
  if(boundary){
   // Pitch and gain belong to the new patch from its first sample. Preserve
   // free-running oscillator phase and the reverb's natural tail.
   this.frequency.set(this.frequencyTarget);
   this.volume=this.volumeTarget;
   // The wet mix is a continuous parameter, not a note gate. A change
   // must never abruptly multiply an already sounding reverb tail.
  }
  this.setPatch(selected.pins,true,selected.masterEnv,selected.sourceEnvs,boundary);
 }
 playStepPatch(requested,index=this.sequenceIndex,previewVoice=undefined){
  const step=this.sequence.steps[index],solo=requested==='random'&&step?.playMode==='solo'&&step.fixedPatch;
  if(solo){
   const voice=solo==='current'?null:solo,selected=this.stepPatchFor(index,voice);
   if(selected){this.applyPreset(selected,voice,true);return selected;}
  }
  const audition=this.sequencePaneAudition;
  const override=requested==='random'&&audition?.indices.includes(index)?this.sequencePatchFor(audition.voice)??audition.patch:null;
  if(override){this.applyPreset(override,audition.voice,true);return override;}
  // No group draw during a preview; otherwise choose the next member.
  const chosen=requested==='random'?(previewVoice!==undefined?previewVoice:(this.stepGroupBags[index]??this.randomPatches).next()):requested==='current'?null:requested;
  const selected=this.stepPatchFor(index,chosen);
  if(selected){this.applyPreset(selected,chosen,true);return selected;}
  if(this.sequenceCurrentPatch){this.applyPreset(this.sequenceCurrentPatch,null,true);return this.sequenceCurrentPatch;}
  this.retriggerAll();return null;
 }
 postSequenceNote(requested,patch,contextFrame,frame,seekToken){
  // Send each immutable patch snapshot only once. Later beats carry just
  // the playhead, voice, tuning and timing, not an entire matrix/envelopes.
  let snapshot=null;
  if(patch&&!patch.sequenceSnapshotId&&!this.sentNotePatches.has(patch)){this.sentNotePatches.add(patch);snapshot=patch;}
  this.port.postMessage({type:'sequence-note',id:this.sequenceId,assignmentRevision:this.sequence.assignmentRevision,seekToken,index:this.sequenceIndex,pitch:this.sequenceNotePitch,randomOffset:this.sequenceRandomOffset,requested,audition:requested==='random'&&this.sequencePaneAudition?.indices.includes(this.sequenceIndex),muted:this.sequenceMuted,voice:this.sequenceVoice,frequency:Array.from(this.frequencyTarget),patch:snapshot,patchId:patch?.sequenceSnapshotId,frame,contextFrame,expectedFrame:frameAtBeat(this.transportSegment,this.beatNumber),clockErrorFrames:contextFrame-frameAtBeat(this.transportSegment,this.beatNumber),nextContextFrame:this.nextBeatSample,contextTime:contextFrame/sampleRate,masterPitch:this.sequence.masterPitch,beat:this.beatNumber++});
 }
 publishTransport(){
  const seq=this.sequence,indices=this.sequenceLoop,seek=this.sequenceSeekIndex;
  const length=indices?.length??seq.steps.length;
  const seekOrdinal=seek===null?null:indices?indices.indexOf(seek):seek;
  // The cursor inside a loop is an ordinal, while all published note IDs
  // remain original step indices. Changing rows cannot change the clock.
  let firstIndex;
  if(seekOrdinal!==null&&seekOrdinal>=0)firstIndex=seekOrdinal;
  else if(indices){
   const next=indices.findIndex(i=>i>this.sequenceIndex);
   firstIndex=next<0?0:next;
  }else firstIndex=(this.sequenceIndex+1)%length;
  if(seekOrdinal!==null&&seekOrdinal>=0&&seq.mode==='random-order'){
   this.randomOrderStartBeat=this.beatNumber;this.randomOrderFirstIndex=seekOrdinal;
   this.transportSeed=(Math.random()*0x100000000)>>>0;
  }
  // In Once mode, the active (possibly row-restricted) order has a
  // finite end on the exact next beat after its final step. Preserve the
  // same deadline across ordinary tempo edits and pause/resume.
  if(seq.playMode!=='once')this.onceEndBeat=null;
  else if(this.oncePlanDirty||this.onceEndBeat==null){
   let remaining;
   if(seq.mode==='random-order'){
    const offset=(this.beatNumber-this.randomOrderStartBeat)%length;
    remaining=offset===0&&this.beatNumber>this.randomOrderStartBeat&&seekOrdinal===null?0:length-offset;
   }else remaining=firstIndex===0&&this.sequenceIndex>=0&&seekOrdinal===null?0:length-firstIndex;
   this.onceEndBeat=this.beatNumber+remaining;
  }
  this.oncePlanDirty=false;
  const segment={firstBeat:this.beatNumber,firstFrame:this.nextBeatFrame,period:this.sequencePeriod,
   firstIndex,length,indices,mode:seq.mode,seed:this.transportSeed,randomOrderStartBeat:this.randomOrderStartBeat,randomOrderFirstIndex:this.randomOrderFirstIndex};
  this.transportSegment=segment;this.transportDirty=false;
  // This describes all future beat positions until the tempo/order changes.
  // No patch edits, DSP computations or note messages can shift it.
  this.port.postMessage({type:'sequence-transport',id:this.sequenceId,segment});
 }
 sequenceTick(contextFrame,frame){
  // After a device/render discontinuity, resume at the current clock beat;
  // never rebase the schedule or emit a burst of past notes.
  const due=contextFrame>=frameAtBeat(this.transportSegment,this.beatNumber+1)?positionAtFrame([this.transportSegment],contextFrame):null;
  if(due&&due.beat>this.beatNumber){
   this.port.postMessage({type:'sequence-skipped',id:this.sequenceId,firstMissedBeat:this.beatNumber,resumedBeat:due.beat,contextFrame});
   this.beatNumber=due.beat;
  }
  if(this.onceEndBeat!=null&&this.beatNumber>=this.onceEndBeat){
   const id=this.sequenceId,beat=this.onceEndBeat,expectedFrame=frameAtBeat(this.transportSegment,beat);
   this.setSource(false,this.sourceId);
   this.port.postMessage({type:'sequence-complete',id,beat,contextFrame,expectedFrame});
   return;
  }
  const seq=this.sequence;
  const seekToken=this.sequenceSeekIndex!==null?this.sequenceSeekToken:null;
  const requestedIndex=this.sequenceSeekIndex,previewVoice=this.sequencePreviewVoice;
  this.sequenceIndex=stepAtBeat(this.transportSegment,this.beatNumber);this.sequenceSeekIndex=null;this.sequenceSeekToken=null;this.sequencePreviewVoice=undefined;
  const step=seq.steps[this.sequenceIndex];
  if(step.patch==='mute'||step.playMode==='mute'){
   this.sequenceMuted=true;
   // The gate below does the fade. Do not synthesize a held-sample/DC
   // transient or insert it into the reverb at a Mute boundary.
  }else if(step.patch!=='open'){
   const emergingFromSilence=this.sequenceMuted&&this.muteGateFrames===0;
   this.sequenceMuted=false;this.sequenceRandomOffset=0;
   if(seq.mode==='random-pitch'||step.randomPitch){
    this.sequenceRandomOffset=this.randomPitches.next()??0;
   }
   this.sequenceNotePitch=step.pitch+this.sequenceRandomOffset;this.updateSequenceRatio();
   this.stepVolume=this.stepVolumeTarget=Number.isFinite(step.volume)?clamp(step.volume,0,2):1;this.stepSoftClip=step.softClip!==false;
   this.sequenceSoundingIndex=this.sequenceIndex;this.sequenceHeldPatch=this.playStepPatch(step.patch,this.sequenceIndex,this.sequenceIndex===requestedIndex?previewVoice:undefined);
   // The real waveform fades in from a zero gate; an offset based on
   // the muted/previous sample would add an unnecessary pop.
   this.declickPending=!emergingFromSilence;
   if(emergingFromSilence)this.declickRemaining=0;
  }
  // Open carries the previous voice, pitch and envelope age, including silence.
  // Absolute sample deadlines remain independent of note mode.
  const nextBeat=this.beatNumber+1,segment=this.transportSegment;
  this.nextBeatFrame=segment.firstFrame+(nextBeat-segment.firstBeat)*segment.period;
  this.nextBeatSample=frameAtBeat(segment,nextBeat);
  this.postSequenceNote(step.playMode==='mute'?'mute':step.patch,this.sequenceMuted?null:this.sequenceHeldPatch,contextFrame,frame,seekToken);
 }
 updateRoutes(){
  for(const list of this.outgoing)list.length=0;
  const t=this.topology,sourceOsc=s=>t.sources[s].osc;
  this.feedbackFlags.fill(0);this.feedbackWaveMask.fill(0);
  for(const row of this.routes)for(const p of row){
   const src=t.sources[p.source],dst=t.ports[p.row];
   p.feedbackControl=src.osc===dst.osc&&src.audio&&((dst.type==='PWM'&&(src.wave==='Triangle'||src.wave==='Square'))||(dst.type==='frequency'&&src.wave==='Square'));
   if(p.feedbackControl)this.feedbackFlags[src.osc]=1;
   else if(src.audio)this.feedbackWaveMask[src.osc]|=src.wave==='Sine'?1:src.wave==='Triangle'?2:4;
   this.outgoing[src.osc].push(p);
  }
  for(const bus of this.buses)bus.routes.length=0;
  for(const p of this.routes[t.output])for(const bus of this.buses)bus.routes.push(p);
  // Render the acyclic dependency graph in causal order. In a feedback
  // cycle choose a deterministic break, using the previous sample there.
  // At most ten oscillators: bit masks avoid a graph allocation per beat.
  let remaining=(1<<t.audioCount)-1;this.dependencies.fill(0);
  for(let row=0;row<t.output;row++)for(const p of this.routes[row]){
   if(p.target<=0&&p.gain<=1e-6)continue;
   const src=sourceOsc(p.source),dst=t.ports[row].osc;
   if(src!==dst&&t.oscillators[src].audio)this.dependencies[dst]|=1<<src;
  }
  this.order.length=0;
  while(remaining){
   let next=-1,first=-1;
   for(let i=0;i<t.audioCount;i++)if(remaining&(1<<i)){
    if(first<0)first=i;
    if(!(this.dependencies[i]&remaining)){next=i;break;}
   }
   if(next<0)next=first;
   this.order.push(next);remaining&=~(1<<next);
  }
  if(this.diagnosticInternal)this.refreshDiagnosticRoutes();
 }
 refreshDiagnosticRoutes(){
  const t=this.topology,rows=this.routes.flat(),channels=rows.map(p=>t.sources[p.source].id+' -> '+t.ports[p.row].id+(p.feedbackControl?' [implicit coefficient]':' [weighted signal]'));
  const schema=channels.join('|');this.diagnosticRoutes=rows;
  if(schema===this.diagnosticRouteSchema)return;
  this.diagnosticRouteRecorder?.flush();this.diagnosticRouteSchema=schema;
  this.diagnosticRouteRecorder=channels.length?new DiagnosticStream(this.port,'routes-'+(++this.diagnosticRouteEpoch),this.dspRate,channels,64,this.diagnosticContinuous?null:32*this.factor):null;
 }
 // A square control is an edge, not a smooth control voltage. A pair of
 // cheap RC-like stages soften its abrupt width jumps. Their time constant
 // is at most 0.5 ms by default and at most 1/16 of the *modulator* period, never the
 // carrier period. Thus fast square PWM remains audio-rate; sine and
 // triangle controls are not filtered. No sample-and-hold or allocations.
 pwmSum(row){
  let v=0;const routes=this.routes[row];
  for(let i=0;i<routes.length;i++){const p=routes[i];
   p.gain+=(p.target-p.gain)*this.dspSmooth;
   const source=this.topology.sources[p.source];
   let signal=p.signal;
   if(source.wave==='Square'){
    const alpha=Math.min(1,Math.max(this.pwmSquareSlew,16*this.step[source.osc]));
    p.pwmSlew1+=(signal-p.pwmSlew1)*alpha;
    p.pwmSlew2+=(p.pwmSlew1-p.pwmSlew2)*alpha;
    signal=p.pwmSlew2;
   }
   const contribution=p.gain*signal;v+=contribution;if(this.diagnosticTapsActive)p.diagnosticValue=contribution;
  }
  return v;
 }
 sum(row){
  let v=0;const routes=this.routes[row];
  for(let i=0;i<routes.length;i++){const p=routes[i];
   p.gain+=(p.target-p.gain)*this.dspSmooth;
   const contribution=p.gain*p.signal;v+=contribution;if(this.diagnosticTapsActive)p.diagnosticValue=contribution;
  }
  return v;
 }
 // Hard sync is a cycle event, not a crossing of the band-limited square.
 // Every enabled leader contributes independently; all destinations see the
 // same set of natural wraps at the next internal sample boundary.
 syncInput(row){
  let v=0,event=false;const routes=this.routes[row],threshold=this.config.modulation.syncThreshold;
  for(let i=0;i<routes.length;i++){const p=routes[i];
   p.gain+=(p.target-p.gain)*this.dspSmooth;
   const contribution=p.gain*p.signal;v+=contribution;if(this.diagnosticTapsActive)p.diagnosticValue=contribution;
   if((this.syncWrapMask&(1<<this.topology.sources[p.source].osc))&&p.gain*p.ampControl.value>=threshold)event=true;
  }
  this.hardSyncEvent=event;return v;
 }
 // Render every waveform just once per oscillator. Its routes share that
 // signal and differ only in their gain and amplitude envelope.
 renderOutgoing(n){
  const routes=this.outgoing[n],running=this.running;
  for(let i=0;i<routes.length;i++){const p=routes[i];
   p.signal=this.wave[p.source]*(p.feedbackControl?p.ampControl.value:slew(p.ampControl,this.amplitudeEnvelopesEnabled?envelopeValue(p.ampEnv,p.ampAge,this.stopReleaseAge):1,this.envelopeSlew));
   if(running)p.ampAge++;
  }
 }
 sourceScale(n){return this.frequencyEnvelopesEnabled?envelopeValue(this.sourceEnvs[n],this.sourceAges[n],this.stopReleaseAge):1}
 renderSourceScale(n){return slew(this.sourceControls[n],this.sourceScale(n),this.envelopeSlew)*(n<this.topology.audioCount?this.centerScale:1);}
 // Split instantaneous self-feedback coefficients from incoming sources.
 // Only the comparator's own triangle/square PWM and square FM routes use
 // this path. All other routing/envelopes/reverb retain their prior behavior.
 feedbackSum(row,pwm){
  let base=0,tri=0,square=0;
  for(const p of this.routes[row]){
   p.gain+=(p.target-p.gain)*this.dspSmooth;
   const src=this.topology.sources[p.source];
   if(p.feedbackControl){
    const g=p.gain*slew(p.ampControl,this.amplitudeEnvelopesEnabled?envelopeValue(p.ampEnv,p.ampAge,this.stopReleaseAge):1,this.envelopeSlew);
    if(this.diagnosticTapsActive)p.diagnosticValue=g;
    if(src.wave==='Triangle')tri+=g;else square+=g;
    continue;
   }
   let signal=p.signal;
   if(pwm&&src.wave==='Square'){
    const alpha=Math.min(1,Math.max(this.pwmSquareSlew,16*this.step[src.osc]));
    p.pwmSlew1+=(signal-p.pwmSlew1)*alpha;p.pwmSlew2+=(p.pwmSlew1-p.pwmSlew2)*alpha;signal=p.pwmSlew2;
   }
   const contribution=p.gain*signal;base+=contribution;if(this.diagnosticTapsActive)p.diagnosticValue=contribution;
  }
  this.feedbackTerms[0]=tri;this.feedbackTerms[1]=square;
  return base;
 }
 // These are the actual values consumed by the oscillator, sampled at
 // its render instant, not reconstructed from the subsequent output.
 recordControls(n,pwm,amp,fm,sync,a,phase,rate,high,low,tri,sq,squareFM,bandwidth,hardSync){
  const v=this.diagnosticValues;let i=n*CONTROL_FIELDS.length;
  v[i++]=pwm;v[i++]=amp;v[i++]=fm;v[i++]=sync;v[i++]=a;v[i++]=phase;v[i++]=this.phase[n];v[i++]=this.step[n];v[i++]=this.pwmDuty[n];v[i++]=rate;v[i++]=high;v[i++]=low;v[i++]=tri;v[i++]=sq;v[i++]=squareFM;v[i++]=bandwidth;v[i++]=this.feedbackPositive[n];v[i++]=Number(hardSync);
 }
 feedbackOscillator(n){
  const {inputOffset:row,sourceOffset:offset}=this.topology.oscillators[n],cfg=this.config.modulation;
  const amp=this.sum(row+1),a=clamp(1+amp*cfg.amplitudeDepth,0,1+cfg.amplitudeDepth);
  const pwm=this.feedbackSum(row,true),tri=this.feedbackTerms[0]*a*this.pwmDepth,sq=this.feedbackTerms[1]*a*this.pwmDepth;
  const center=.5+pwm*this.pwmDepth;
  const fm=this.feedbackSum(row+2,false),squareFM=this.feedbackTerms[1]*a*cfg.frequencyDepth;
  const sync=this.syncInput(row+3);
  const hardSync=this.hardSyncEvent;
  if(hardSync){this.phase[n]=0;this.feedbackPositive[n]=1;if(!this.sequenceRunning)this.syncCounts[n]++;}
  this.lastSync[n]=sync;
  const phase=this.phase[n],min=this.pwmMinDuty;
  const rate=this.frequency[n]*this.renderSourceScale(n)*this.sequenceRatio/this.dspRate;
  const base=1+fm*cfg.frequencyDepth;
  // A zero pin/envelope must sound exactly like the original path.
  if(tri===0&&sq===0&&squareFM===0){
   const duty=pulseDuty(pwm,this.pwmDepth,min),step=Math.max(0,rate*base),bandwidth=clamp((.5-step)/.05,0,1);
   this.rateLimited[n]=Number(step>.45);
   renderWaveforms(this.wave,offset,phase,Math.min(this.step[n],.499),duty,a*bandwidth,duty-this.pwmDuty[n]);
   // Zero instantaneous amplitude also zeros the implicit feedback coefficients.
   // The ordinary renderer's current half contributes nothing, but a valid
   // preceding half still contributes to this two-sided reconstruction.
   // Consume it exactly once; keep zero history valid for the next sample.
   const prior=this.feedbackReconstructionValid[n];
   if(a===0&&prior){
    for(let k=0;k<3;k++)if(prior&(1<<k)){this.wave[offset+k]=this.feedbackTrailing[offset+k];this.feedbackTrailing[offset+k]=0;}
   }else this.feedbackReconstructionValid[n]=0;
   this.pwmDuty[n]=duty;this.renderOutgoing(n);this.step[n]=step;if(phase+step>=1)this.nextSyncWrapMask|=1<<n;this.phase[n]=wrap(phase+step);this.feedbackPositive[n]=Number(this.phase[n]<duty);
   if(this.diagnosticTapsActive)this.recordControls(n,pwm,amp,fm,sync,a,phase,rate,step,step,tri,sq,squareFM,bandwidth,hardSync);
   return;
  }
  const edge=feedbackEdge(center,tri,sq,min);
  let positive=edge>=1||(edge>0&&(phase===0||!!this.feedbackPositive[n]));
  let duty=feedbackDuty(phase,center,tri,sq,positive,min);
  if(!Number.isFinite(duty)){positive=!positive;duty=feedbackDuty(phase,center,tri,sq,positive,min);}
  // The two branches overlap under positive feedback. Roundoff at a fold
  // can put a sample exactly at an edge, where either zero crossing agrees.
  if(!Number.isFinite(duty)){duty=clamp(phase,min,1-min);positive=phase<edge;}
  this.pwmDuty[n]=duty;
  const high=Math.max(0,rate*(base+squareFM)),low=Math.max(0,rate*(base-squareFM));
  const result=this.feedbackResult;
  const mask=this.feedbackWaveMask[n]&3;
  integrateFeedback(result,phase,positive,edge,high,low,mask,center,tri,sq,min);
  const instant=positive?high:low,bandwidth=clamp((.5-instant)/.05,0,1);
  this.rateLimited[n]=Number(instant>.45);
  const gain=a*bandwidth,history=this.feedbackTrailing,prior=this.feedbackReconstructionValid[n];
  // Center the reconstruction on the exact sample time. Both adjacent
  // half moments come from analytically integrated source trajectories.
  // No modulation depth, curve, output gain or comparator state is altered.
  const oldS=prior&1?history[offset]:this.wave[offset]*.5;
  const oldT=prior&2?history[offset+1]:this.wave[offset+1]*.5;
  const oldQ=prior&4?history[offset+2]:this.wave[offset+2]*.5;
  renderWaveforms(this.wave,offset,phase,0,duty,gain);
  if(mask&1){this.wave[offset]=oldS+gain*result.sineLeading;history[offset]=gain*result.sineTrailing;}
  if(mask&2){this.wave[offset+1]=oldT+gain*result.triLeading;history[offset+1]=gain*result.triTrailing;}
  this.wave[offset+2]=oldQ+gain*result.squareLeading;history[offset+2]=gain*result.squareTrailing;
  this.feedbackReconstructionValid[n]=mask|4;
  if(this.feedbackTrace)this.logFeedbackEvent(n,phase,positive,edge,duty,a,pwm,tri,sq,fm,squareFM,rate,base,high,low,result,this.wave[offset+2],bandwidth);
  this.renderOutgoing(n);
  this.step[n]=result.advance;if(phase+result.advance>=1)this.nextSyncWrapMask|=1<<n;this.phase[n]=result.phase;this.feedbackPositive[n]=Number(result.positive);
  if(this.diagnosticTapsActive)this.recordControls(n,pwm,amp,fm,sync,a,phase,rate,high,low,tri,sq,squareFM,bandwidth,hardSync);
 }
 oscillator(n){
  if(this.diagnosticTapsActive){
   const v=this.diagnosticValues,offset=this.topology.oscillators[n].sourceOffset;let i=n*CONTROL_FIELDS.length+18;
   v[i++]=this.step[n];v[i++]=this.pwmDuty[n];v[i++]=this.feedbackPositive[n];v[i++]=this.feedbackReconstructionValid[n];v[i++]=this.feedbackTrailing[offset];v[i++]=this.feedbackTrailing[offset+1];v[i++]=this.feedbackTrailing[offset+2];v[i++]=this.feedbackWaveMask[n];
  }
  if(this.feedbackFlags[n]){this.feedbackOscillator(n);return;}
  const {inputOffset:row,sourceOffset:offset}=this.topology.oscillators[n];
  const pwm=this.pwmSum(row),amp=this.sum(row+1),fm=this.sum(row+2),sync=this.syncInput(row+3);
  const cfg=this.config.modulation;
  const hardSync=this.hardSyncEvent;
  if(hardSync){this.phase[n]=0;if(!this.sequenceRunning)this.syncCounts[n]++;}
  this.lastSync[n]=sync;
  // Continuous analog-style duty control: compare the carrier ramp with
  // the moving threshold, even if the modulator outruns the carrier.
  // Use relative edge velocity for the square's falling-edge BLEP.
  const previousDuty=this.pwmDuty[n],duty=pulseDuty(pwm,this.pwmDepth,this.pwmMinDuty);
  this.pwmDuty[n]=duty;
  const basePhase=this.phase[n],a=clamp(1+amp*cfg.amplitudeDepth,0,1+cfg.amplitudeDepth);
  const scale=this.renderSourceScale(n),f=Math.max(0,this.frequency[n]*(1+fm*cfg.frequencyDepth)*scale*this.sequenceRatio),step=f/this.dspRate;
  // Advance the true phase, never pile different requested frequencies at
  // one ceiling. A finite internal clock cannot represent a carrier above
  // its own Nyquist; smoothly attenuate only at that internal boundary.
  const bandwidth=clamp((.5-step)/.05,0,1);
  this.rateLimited[n]=Number(step>.45);
  renderWaveforms(this.wave,offset,basePhase,Math.min(this.step[n],.499),duty,a*bandwidth,duty-previousDuty);
  this.renderOutgoing(n);
  this.step[n]=step;if(basePhase+step>=1)this.nextSyncWrapMask|=1<<n;this.phase[n]=wrap(basePhase+step);this.feedbackPositive[n]=Number(this.phase[n]<duty);this.feedbackReconstructionValid[n]=0;
  if(this.diagnosticTapsActive)this.recordControls(n,pwm,amp,fm,sync,a,basePhase,this.frequency[n]*scale*this.sequenceRatio/this.dspRate,step,step,0,0,0,bandwidth,hardSync);
 }
 // Both channels are rendered at the same sample deadline. All common
 // controls are computed once, but every signal/history remains local.
 mixBus(bus,masterGain,reverbIndependent,channel){
  let dry=0,wetInput=0;
  if(this.level===0||!bus.routes.length){bus.internalDry=bus.internalWet=bus.mixSum=bus.rawMixSum=0;return;}
  {
   let mix=0,raw=0;
   const routes=bus.routes;
   for(let i=0;i<routes.length;i++){const p=routes[i];
    if(channel===0){p.gain+=(p.target-p.gain)*this.dspSmooth;p.left+=(p.leftTarget-p.left)*this.dspSmooth;p.right+=(p.rightTarget-p.right)*this.dspSmooth;}
    const weight=channel===0?p.left:p.right,gain=p.gain*weight;
    const contribution=gain*p.signal;mix+=contribution;if(this.diagnosticTapsActive&&channel===0)p.diagnosticValue=p.gain*p.signal;
    if(reverbIndependent)raw+=gain*this.wave[p.source];
   }
   if(this.diagnosticTapsActive){bus.mixSum=mix;bus.rawMixSum=reverbIndependent?raw:NaN;}
   dry=Math.tanh(mix)*this.level*masterGain;
   wetInput=reverbIndependent?dry+(Math.tanh(raw)*this.level-dry)*this.reverbIndependence:dry;
  }
  const gain=this.volume*this.stepVolume;
  dry*=gain;wetInput*=gain;
  if(this.stepSoftClip&&this.stepVolume>1){const amount=Math.min(1,(this.stepVolume-1)*4);dry+=(softClip(dry)-dry)*amount;wetInput+=(softClip(wetInput)-wetInput)*amount;}
  bus.internalDry=dry;bus.internalWet=wetInput;
 }
 outputBus(bus,dry,wetInput,transitionStart,transitionWeight,gate){
  if(transitionStart){
   bus.declickDry=correction(bus.lastUngatedDry,dry);
   bus.declickWet=correction(bus.lastUngatedWet,wetInput);
  }
  if(transitionWeight===1){dry=bus.lastUngatedDry;wetInput=bus.lastUngatedWet;}
  else if(transitionWeight>0){
   dry=correctSample(dry,bus.declickDry,transitionWeight);
   wetInput=correctSample(wetInput,bus.declickWet,transitionWeight);
  }
  bus.lastUngatedDry=dry;bus.lastUngatedWet=wetInput;
  if(gate===0)dry=wetInput=0;else if(gate!==1){dry*=gate;wetInput*=gate;}
  // Zero wet on the standalone matrix is a real dry bypass, not
  // multiplication by zero (which would still admit NaN or stale returns).
  // Preserve intentional natural tails across sequencer patch boundaries.
  const dryBypass=!this.sequenceRunning&&this.wetTarget===0;
  if(dryBypass&&this.wet===0){
   if(bus.reverb.active)bus.reverb.clear();
   bus.lastDry=dry;bus.lastWetInput=0;bus.lastWetReturn=0;bus.lastWetRaw=0;
   return clamp(dry,-1,1);
  }
  // Wet weighting happens on the SEND, not the RETURN. The source,
  // pause gate and wet slider can change without multiplying an existing
  // tail by zero. Constant wet settings are the same linear mix as before.
  wetInput*=this.wet;
  bus.lastDry=dry;bus.lastWetInput=wetInput;
  let wetSample=0;
  if(wetInput!==0||bus.reverb.active){bus.reverbFrames++;wetSample=bus.reverb.process(wetInput);}
  bus.lastWetRaw=wetSample;
  // An explicit matrix wet-to-zero edit fades the return along with
  // the send, then clears the tanks only after the ramp reaches zero.
  if(dryBypass&&this.wetRampStart>0)wetSample*=clamp(this.wet/this.wetRampStart,0,1);
  bus.lastWetReturn=wetSample;
  return clamp(dry*(1-this.wet)+wetSample,-1,1);
 }
 nextStepIsMute(){
  if(!this.sequenceRunning||this.sequencePaused||this.transportSegment===null)return false;
  if(this.onceEndBeat!=null&&this.beatNumber>=this.onceEndBeat)return true;
  const step=this.sequence.steps[stepAtBeat(this.transportSegment,this.beatNumber)];return step?.patch==='mute'||step?.playMode==='mute';
 }
 process(_,outputs){
  const [out,right]=outputs[0];
  if(!out)return true;
  let hadSource=false;
  const blockStart=this.renderedFrames;
  const contextStart=typeof currentFrame==='number'?currentFrame:blockStart;
  // Heavy distributes the same native sample budget across four smaller
  // windows per half second, reducing peak work in a single render quantum.
  // Every other frame remains recoverable by replay against observed PCM.
  const checkpointDue=this.diagnosticCheckpointPending||contextStart>=this.diagnosticNextCheckpoint;
  const captureWindow=!!this.diagnosticInternal&&(this.diagnosticContinuous||(!checkpointDue&&contextStart>=this.diagnosticNextWindow));
  const captureFrames=captureWindow?(this.diagnosticContinuous?out.length:Math.min(32,out.length)):0;
  this.diagnosticTapsActive=captureWindow;
  if(captureWindow&&!this.diagnosticContinuous){
   this.diagnosticNextWindow=contextStart+Math.round(sampleRate/8);
   this.port.postMessage({type:'diagnostic-tap-window',startFrame:contextStart,frames:captureFrames,internalFactor:this.factor});
  }
  const ci=captureWindow?this.diagnosticInternal:null,cb=captureWindow?this.diagnosticBuses:null,cc=captureWindow?this.diagnosticControls:null;
  const timingStart=ci&&typeof performance!=='undefined'&&typeof performance.now==='function'?performance.now():null;
  if(this.diagnosticEnabled&&this.lastContextEnd!==null&&contextStart!==this.lastContextEnd)this.port.postMessage({type:'diagnostic-render-gap',expectedFrame:this.lastContextEnd,actualFrame:contextStart,running:this.running});
  if(this.diagnosticEnabled){
   if(checkpointDue){
    // Snapshot BEFORE processing this block, after all queued commands.
    // postMessage makes its own structured clone including exact buffers.
    try{this.port.postMessage({type:'diagnostic-checkpoint',frame:contextStart,renderedFrames:this.renderedFrames,state:captureDSPState(this)});}
    catch(e){this.port.postMessage({type:'diagnostic-checkpoint-error',frame:contextStart,message:String(e)});}
    this.diagnosticNextCheckpoint=contextStart+sampleRate;this.diagnosticCheckpointPending=false;
   }
   ci?.begin(contextStart*this.factor);cb?.begin(contextStart);
  }
  if(this.lastContextEnd!==null&&contextStart!==this.lastContextEnd){
   const gapFrames=contextStart-this.lastContextEnd;
   if(this.sequenceRunning)this.port.postMessage({type:'render-gap',id:this.sequenceId,expectedFrame:this.lastContextEnd,actualFrame:contextStart,gapFrames,beat:this.beatNumber});
   else if(this.running&&gapFrames>0){this.renderGaps++;this.renderGapFrames+=gapFrames;}
  }
  if(this.sequenceRunning&&!this.sequencePaused&&this.sequenceStartPending){
   this.nextBeatFrame=this.nextBeatSample=contextStart;this.sequenceStartPending=false;
  }
  if(this.sequenceRunning&&!this.sequencePaused&&this.sequenceResumePending){
   this.nextBeatFrame=contextStart+(this.sequenceSeekIndex!==null?0:this.pauseRemaining);
   this.nextBeatSample=Math.round(this.nextBeatFrame);
   this.sequenceResumePending=false;this.transportDirty=true;
  }
  if(this.sequenceRunning&&!this.sequencePaused&&this.transportDirty)this.publishTransport();
  // Read the next assignment from the existing sample clock only. Never
  // schedule notes early. Recompute at each render block so a live edit,
  // tempo change, or deterministic random order can change the fade target.
  let upcomingMute=this.nextStepIsMute();
  for(let i=0;i<out.length;i++){
   if(i===captureFrames)this.diagnosticTapsActive=false;
   const frame=contextStart+i;
   if(this.running&&this.sequenceRunning&&!this.sequencePaused&&frame>=this.nextBeatSample){
    this.sequenceTick(frame,blockStart+i);
    upcomingMute=this.nextStepIsMute();
   }
   this.level=clamp(this.level+(this.running?1:-1)/(sampleRate*.005),0,1);
   if(this.wetRampTarget!==this.wetTarget){
    this.wetRampStart=this.wet;this.wetRampTarget=this.wetTarget;this.wetRampRemaining=this.declickLength;
   }
   if(this.wetRampRemaining>0){
    const t=(this.declickLength-this.wetRampRemaining)/(this.declickLength-1),w=t*t*(3-2*t);
    this.wet=this.wetRampStart+(this.wetRampTarget-this.wetRampStart)*w;
    this.wetRampRemaining--;
   }
   if(this.volume!==this.volumeTarget)this.volume+=(this.volumeTarget-this.volume)*this.smooth;
   if(this.stepVolume!==this.stepVolumeTarget)this.stepVolume+=(this.stepVolumeTarget-this.stepVolume)*this.smooth;
   const independenceTarget=Number(this.reverbUnlocked);if(this.reverbIndependence!==independenceTarget)this.reverbIndependence+=(independenceTarget-this.reverbIndependence)*this.smooth;
   const independent=this.reverbIndependence>1e-5;
   // All routing, feedback, sync and envelope evaluation use the internal
   // clock. The transport, final gate and reverb remain device-clocked.
   for(let sub=0;sub<this.factor;sub++){
    let masterGain=0;
    if(this.level>0){
     hadSource=true;this.syncWrapMask=this.nextSyncWrapMask;this.nextSyncWrapMask=0;
     if(this.centerScale!==this.centerScaleTarget){this.centerScale+=(this.centerScaleTarget-this.centerScale)*this.dspSmooth;if(Math.abs(this.centerScaleTarget-this.centerScale)<1e-10)this.centerScale=this.centerScaleTarget;}
     for(let n=0;n<this.frequency.length;n++)if(this.frequency[n]!==this.frequencyTarget[n])this.frequency[n]+=(this.frequencyTarget[n]-this.frequency[n])*this.dspSmooth;
     for(let n=this.topology.audioCount;n<this.frequency.length;n++){
      const p=this.phase[n],step=Math.max(0,this.frequency[n]*this.renderSourceScale(n)/this.dspRate);
      const lfo=this.topology.oscillators[n];
      this.wave[lfo.sourceOffset]=triangle(p);
      this.wave[lfo.squareSourceOffset]=p<.5?1:-1;
      this.renderOutgoing(n);if(p+step>=1)this.nextSyncWrapMask|=1<<n;this.phase[n]=wrap(p+step);
     }
     const order=this.order;for(let n=0;n<order.length;n++)this.oscillator(order[n]);
     masterGain=slew(this.masterControl,this.amplitudeEnvelopesEnabled?envelopeValue(this.masterEnv,this.masterAge,this.stopReleaseAge):1,this.envelopeSlew);
     if(this.running){this.masterAge++;for(let n=0;n<this.frequency.length;n++)this.sourceAges[n]++;if(this.stopReleaseAge>=0&&++this.stopReleaseAge>=this.stopReleaseFrames)this.running=false;}
    }
    const l=this.buses[0],r=this.buses[1];
    this.mixBus(l,masterGain,independent,0);this.mixBus(r,masterGain,independent,1);
    if(ci&&i<captureFrames){
     const data=ci.data;let p=ci.used;
     for(let k=0;k<this.wave.length;k++)data[p++]=this.level>0?this.wave[k]:NaN;
     data[p++]=l.internalDry;data[p++]=r.internalDry;data[p++]=l.internalWet;data[p++]=r.internalWet;
     data[p++]=l.mixSum;data[p++]=r.mixSum;data[p++]=l.rawMixSum;data[p++]=r.rawMixSum;data[p++]=masterGain;data[p++]=this.level;data[p++]=this.volume;data[p++]=this.stepVolume;data[p++]=this.reverbIndependence;data[p++]=Number(this.stepSoftClip);ci.commit(p);
     const internalFrame=frame*this.factor+sub,active=this.level>0,rr=this.diagnosticRouteRecorder;
     if(active!==this.diagnosticActive){
      this.diagnosticActive=active;
      this.port.postMessage({type:'diagnostic-oscillator-state',active,internalFrame,sampleRate:this.dspRate});
      if(!active){cc.flush();rr?.flush();}
     }
     // Once oscillators stop there are no new control values. Do not fill
     // the ring with millions of repeated NaNs and lose the fault evidence.
     if(active){
      cc.begin(internalFrame);const controls=cc.data,q=cc.used;
      controls.set(this.diagnosticValues,q);cc.commit(q+this.diagnosticValues.length);
      if(rr){rr.begin(internalFrame);let k=rr.used;const a=rr.data,rows=this.diagnosticRoutes;for(let j=0;j<rows.length;j++)a[k++]=rows[j].diagnosticValue??NaN;rr.commit(k);}
     }
    }
    if(this.decimator)this.decimator.push(l.internalDry,l.internalWet,r.internalDry,r.internalWet);
   }
   // Independent de-click histories share a single transition time.
   const transitionStart=this.declickPending;
   if(transitionStart){this.declickRemaining=this.declickLength;this.declickPending=false;}
   let weight=0;
   if(this.declickRemaining>0){
    const t=(this.declickLength-this.declickRemaining)/(this.declickLength-1);
    weight=1-t*t*(3-2*t);this.declickRemaining--;
   }
   // Pre-fade the actual outgoing signals before a known Mute. The gate
   // is upstream of both independent reverb tanks. Open holds the voice.
   const fadingToMute=(this.sequenceRunning&&this.sequenceMuted)||(upcomingMute&&this.nextBeatSample-frame<=this.muteFadeLength);
   if(fadingToMute&&this.muteGateFrames>0)this.muteGateFrames--;
   let gate=1;
   if(this.muteGateFrames<this.muteFadeLength){
    const t=this.muteGateFrames/this.muteFadeLength;gate=t*t*(3-2*t);
   }
   if(!fadingToMute&&this.running&&this.muteGateFrames<this.muteFadeLength)this.muteGateFrames++;
   const filtered=this.decimator?.read(),left=this.buses[0],rightBus=this.buses[1];
   out[i]=this.outputBus(left,filtered?filtered[0]:left.internalDry,filtered?filtered[1]:left.internalWet,transitionStart,weight,gate);
   const r=this.outputBus(rightBus,filtered?filtered[2]:rightBus.internalDry,filtered?filtered[3]:rightBus.internalWet,transitionStart,weight,gate);
   if(right)right[i]=r;
   if(cb&&i<captureFrames){
    const data=cb.data;let p=cb.used;
    data[p++]=filtered?filtered[0]:left.internalDry;data[p++]=filtered?filtered[2]:rightBus.internalDry;
    data[p++]=filtered?filtered[1]:left.internalWet;data[p++]=filtered?filtered[3]:rightBus.internalWet;
    data[p++]=left.lastDry;data[p++]=rightBus.lastDry;data[p++]=left.lastWetInput;data[p++]=rightBus.lastWetInput;
    data[p++]=left.lastWetReturn;data[p++]=rightBus.lastWetReturn;data[p++]=out[i];data[p++]=right?right[i]:r;data[p++]=left.lastWetRaw;data[p++]=rightBus.lastWetRaw;data[p++]=this.wet;data[p++]=gate;data[p++]=weight;data[p++]=Number(this.running);data[p++]=Number(left.reverb.active);data[p++]=Number(rightBus.reverb.active);cb.commit(p);
   }

  }
  // Matrix-only output verification. No telemetry, analysis or extra
  // processing on the sequencer's sample-clock path.
  if(this.running&&!this.sequenceRunning){
   for(let n=0;n<2;n++){
    const channel=outputs[0][n],bus=this.buses[n];
    if(!channel)continue;
    for(const sample of channel){if(sample<bus.meterLow)bus.meterLow=sample;if(sample>bus.meterHigh)bus.meterHigh=sample;}
   }
   // Inspect the most recently applied pulse width once per block; no extra
   // per-sample math and no meter work while the sequencer is running.
   for(let n=0;n<this.topology.audioCount;n++){
    const row=this.routes[this.topology.oscillators[n].inputOffset];
    if(!row.some(p=>p.connected&&p.target>0))continue;
    const duty=this.pwmDuty[n];
    this.pwmLow[n]=Math.min(this.pwmLow[n],duty);this.pwmHigh[n]=Math.max(this.pwmHigh[n],duty);
   }
   this.meterFrames+=out.length;
   if(this.meterFrames>=sampleRate/2){
    const channels=this.buses.map(bus=>Number.isFinite(bus.meterLow)?{peak:Math.max(Math.abs(bus.meterLow),Math.abs(bus.meterHigh)),span:bus.meterHigh-bus.meterLow}:{peak:0,span:0});
    const pwm=[];for(let n=0;n<this.topology.audioCount;n++)if(this.pwmLow[n]<=this.pwmHigh[n])pwm.push({osc:n,low:this.pwmLow[n],high:this.pwmHigh[n]});
    const renderFrequency=Array.from(this.step,v=>v*this.dspRate),limited=Array.from(this.rateLimited).flatMap((v,i)=>v?[i]:[]);
    const sync=[];for(let n=0;n<this.topology.audioCount;n++)if(this.routes[this.topology.oscillators[n].inputOffset+3].some(p=>p.connected&&p.target>0))sync.push({osc:n,hz:this.syncCounts[n]*sampleRate/this.meterFrames});
    const outputEnvelopes=this.routes[this.topology.output].filter(p=>p.connected).map(p=>({key:p.source+':'+p.row,value:p.ampControl.value}));
    this.port.postMessage({type:'matrix-signal',id:this.sourceId,engineRevision:117,wet:this.wet,wetTarget:this.wetTarget,reverbActive:this.buses.some(b=>b.reverb.active),reverbFrames:this.buses.reduce((sum,b)=>sum+b.reverbFrames,0),renderGaps:this.renderGaps,renderGapFrames:this.renderGapFrames,dspRate:this.dspRate,channels,pwm,sync,masterEnvelope:this.masterControl.value,outputEnvelopes,frequency:Array.from(this.frequencyTarget),renderFrequency,limited,peak:Math.max(...channels.map(c=>c.peak)),span:Math.max(...channels.map(c=>c.span)),frame:contextStart+out.length});
    this.resetMeter();
   }
  }
  if(this.startupReadyPending){
   if(this.lastContextEnd!==null&&contextStart!==this.lastContextEnd)this.startupReadyFrames=0;
   this.startupReadyFrames+=out.length;
   if(this.startupReadyFrames>=sampleRate*.75){
    this.startupReadyPending=false;
    this.port.postMessage({type:'startup-ready',engineRevision:117,frame:contextStart+out.length,stableFrames:this.startupReadyFrames});
   }
  }
  this.lastContextEnd=contextStart+out.length;
  this.renderedFrames+=out.length;
  let removed=false;
  for(let r=0;r<this.routes.length;r++){const row=this.routes[r];for(let i=row.length-1;i>=0;i--)if(!row[i].connected&&Math.abs(row[i].gain)<1e-6){delete this.routePool[r][row[i].source];row.splice(i,1);removed=true;}}
  if(removed)this.updateRoutes();
  if(!this.running&&!this.sequencePaused&&!hadSource&&!this.tailEnded){
   const seconds=out.length/sampleRate;
   this.tailSeconds+=seconds;this.tailProgress+=seconds/this.decay;
   if(!this.buses.some(bus=>bus.reverb.active)||(this.tailProgress>=1.5&&this.tailSeconds>=.15)){
    for(const bus of this.buses)bus.reverb.clear();this.tailEnded=true;this.diagnosticInternal?.flush();this.diagnosticBuses?.flush();this.diagnosticControls?.flush();this.diagnosticRouteRecorder?.flush();this.port.postMessage({type:'tailEnded',id:this.sourceId,frame:this.renderedFrames,wet:this.wet,reverbFrames:this.buses.reduce((sum,b)=>sum+b.reverbFrames,0)});
   }
  }
  if(ci){
   if(!this.diagnosticContinuous){ci.flush();cb.flush();cc.flush();this.diagnosticRouteRecorder?.flush();}
   this.diagnosticTiming.push([contextStart,captureFrames,timingStart===null?null:performance.now()-timingStart,Number(this.running)]);
   if(this.diagnosticTiming.length>=64)this.flushDiagnosticTiming();
  }
  return true;
 }
 flushDiagnosticTiming(){
  if(!this.diagnosticTiming?.length)return;
  this.port.postMessage({type:'diagnostic-render-timing',fields:['contextFrame','capturedFrames','renderMilliseconds','sourceRunning'],rows:this.diagnosticTiming});this.diagnosticTiming=[];
 }
}
// Independent final-output recorder. Removing the synth connection does
// not remove this node from the destination. Continue capturing explicit
// zero-input frames for a full second after the disconnect request.
class OutputProbe extends AudioWorkletProcessor {
 constructor(){
  super();this.stream=new DiagnosticStream(this.port,'output',sampleRate,['destination.L','destination.R']);
  this.frame=0;this.postRemaining=null;this.postStart=null;this.finished=false;
  this.port.onmessage=({data:m})=>{if(m.type==='diagnostic-postroll'&&this.postRemaining===null){this.postRemaining=Math.max(1,Math.round(sampleRate*(m.seconds??1)));}};
 }
 process(inputs,outputs){
  const output=outputs[0],input=inputs[0]??[],left=output?.[0],right=output?.[1];if(!left)return true;
  const start=typeof currentFrame==='number'?currentFrame:this.frame,s=this.stream;
  if(this.frame&&start!==this.frame)this.port.postMessage({type:'diagnostic-probe-gap',expectedFrame:this.frame,actualFrame:start});
  if(!this.finished)s.begin(start);
  if(this.postRemaining!==null&&this.postStart===null){this.postStart=start;this.port.postMessage({type:'diagnostic-postroll-start',frame:start});}
  if(input[0])left.set(input[0]);else left.fill(0);
  if(right){if(input[1])right.set(input[1]);else right.fill(0);}
  if(!this.finished){
   for(let i=0;i<left.length;){
    const count=Math.min(left.length-i,(s.length-s.used)/2);
    const data=s.data;let p=s.used;
    for(let j=0;j<count;j++){data[p++]=left[i+j];data[p++]=right?right[i+j]:0;}
    i+=count;s.commit(p);
   }
  }
  this.frame=start+left.length;
  if(this.postRemaining!==null&&this.postRemaining>0){
   this.postRemaining-=left.length;
   if(this.postRemaining<=0){s.flush();this.finished=true;this.port.postMessage({type:'diagnostic-postroll-done',startFrame:this.postStart,endFrame:this.frame});}
  }
  return true;
 }
}
registerProcessor('patch-output-probe',OutputProbe);
registerProcessor('patch-matrix',PatchEngine);
