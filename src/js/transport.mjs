// Pure transport math, shared verbatim by audio rendering and visual playback.
// A segment starts on an exact (rounded) context sample, never a wall timer.
// Its fractional sample period is retained so tempo cannot accumulate drift.
export function frameAtBeat(segment,beat){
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
export function stepAtBeat(segment,beat){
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
export function positionAtFrame(segments,frame){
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
export function insertSegment(segments,segment){
 while(segments.length&&segments.at(-1).firstBeat>=segment.firstBeat)segments.pop();
 segments.push(segment);
}


// Resolve the identity of the actual audio event at the output frame.
// Do NOT derive a step from modulo arithmetic or the editable arrangement.
export function renderedNoteAtFrame(notes,frame){
 let latest=null;
 for(const note of notes.values())if(Number.isFinite(note.contextFrame)&&note.contextFrame<=frame&&(!latest||note.contextFrame>latest.contextFrame||(note.contextFrame===latest.contextFrame&&note.beat>latest.beat)))latest=note;
 return latest;
}


// AudioContext.currentTime is the absolute render position expressed in
// seconds, in the same sample clock used by AudioWorklet.currentFrame.
// No hardware-output estimate or wall-clock time gets into this function.
export function renderFrameAt(currentTime,sampleRate){
 return Math.max(0,Math.floor(currentTime*sampleRate+1e-6));
}

// The device timestamp counts output callbacks; Chromium can render extra
// quanta during FIFO recovery. Their difference is not a reliable latency
// measurement (Web Audio specification). Use the device timestamp only
// while it agrees with independently measured playback delay.
export function outputFrameAt({renderTime,deviceTime,baseLatency=0,outputLatency=0,playbackLatency,sampleRate,previousFrame=-1,processingDelayFrames=0}){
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

// Balanced random draws: sample without replacement, then reshuffle.
// A single in-place swap per draw keeps the worklet's cost constant.
export class ShuffleBag {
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
