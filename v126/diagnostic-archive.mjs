// All archival work occurs after the audio graph has disconnected.
// JSONL is plain text; base64 stores exact IEEE-754 Float32 or Float64 sample bytes.

const table=new Uint32Array(256);
for(let i=0;i<256;i++){let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;table[i]=c>>>0;}
function crcUpdate(c,bytes){for(let i=0;i<bytes.length;i++)c=table[(c^bytes[i])&255]^(c>>>8);return c;}
function base64(bytes){
 let s='';const n=0x6000; // divisible by three: no padding except at end
 for(let i=0;i<bytes.length;i+=n)s+=btoa(String.fromCharCode(...bytes.subarray(i,i+n)));
 return s;
}
const bytesOf=a=>new Uint8Array(a.buffer,a.byteOffset,a.byteLength);
function header(size){const bytes=new Uint8Array(size);return [bytes,new DataView(bytes.buffer)];}
function u16(d,i,v){d.setUint16(i,v,true);}
function u32(d,i,v){d.setUint32(i,v,true);}
// Standard PKZIP with CRC and local/central directory headers. Compression
// is optional: old browsers can still download a standards-compliant ZIP.
export async function diagnosticZip(files){
 const encoder=new TextEncoder(),parts=[],central=[];let offset=0,centralSize=0;
 for(const file of files){
  const name=encoder.encode(file.name);let crc=0xffffffff,rawSize=0,payload,method=0;
  const partsForFile=()=>typeof file.parts==='function'?file.parts():file.parts;
  function consume(part){const bytes=typeof part==='string'?encoder.encode(part):part;crc=crcUpdate(crc,bytes);rawSize+=bytes.length;return bytes;}
  // Stream plain text directly into the compressor. Avoid building a
  // second full uncompressed copy of a long recording in phone memory.
  if(typeof CompressionStream!=='undefined'&&typeof ReadableStream!=='undefined')try{
   const compressor=new CompressionStream('deflate-raw'),iter=partsForFile()[Symbol.iterator]();
   const source=new ReadableStream({pull(controller){const item=iter.next();if(item.done)controller.close();else controller.enqueue(consume(item.value));}});
   payload=await new Response(source.pipeThrough(compressor)).blob();method=8;
  }catch{crc=0xffffffff;rawSize=0;}
  if(!payload){const chunks=[];for(const part of partsForFile())chunks.push(consume(part));payload=new Blob(chunks);}
  crc=(crc^0xffffffff)>>>0;
  const [local,ld]=header(30);u32(ld,0,0x04034b50);u16(ld,4,20);u16(ld,6,0x800);u16(ld,8,method);u16(ld,12,0x0021);u32(ld,14,crc);u32(ld,18,payload.size);u32(ld,22,rawSize);u16(ld,26,name.length);
  const [entry,ed]=header(46);u32(ed,0,0x02014b50);u16(ed,4,20);u16(ed,6,20);u16(ed,8,0x800);u16(ed,10,method);u16(ed,14,0x0021);u32(ed,16,crc);u32(ed,20,payload.size);u32(ed,24,rawSize);u16(ed,28,name.length);u32(ed,42,offset);
  parts.push(local,name,payload);central.push(entry,name);offset+=local.length+name.length+payload.size;centralSize+=entry.length+name.length;
 }
 const [end,d]=header(22);u32(d,0,0x06054b50);u16(d,8,files.length);u16(d,10,files.length);u32(d,12,centralSize);u32(d,16,offset);
 return new Blob([...parts,...central,end],{type:'application/zip'});
}
const limits={internal:32*1024*1024,buses:32*1024*1024,controls:40*1024*1024,output:12*1024*1024};
const routeBudget=24*1024*1024;
export class DiagnosticSession {
 constructor(info){this.info=info;this.streams=new Map();this.events=[];this.eventBytes=0;this.routeBytes=0;this.checkpoints=[];this.checkpointBytes=0;this.evictedCheckpoints=0;this.droppedEvents=0;this.closed=false;this.stopSeconds=null;}
 markStop(seconds){if(Number.isFinite(seconds))this.stopSeconds=seconds;}
 event(data){
  if(this.closed)return;
  // Freeze objects now (patch edits may mutate them later). Keep local only.
  try{let line=JSON.stringify(data)+'\n';if(line.length>131072)line=JSON.stringify({type:data.type,atMs:data.atMs,detail:'event exceeds size limit'})+'\n';this.events.push(line);this.eventBytes+=line.length;while(this.events.length>8192||this.eventBytes>4*1024*1024){this.eventBytes-=this.events.shift().length;this.droppedEvents++;}}catch{}
 }
 receive(m){
  if(this.closed)return;
  if(m.type==='diagnostic-checkpoint'){
   // Bound the state history separately from PCM. The graph stores
   // shared references once, including complete FIR and reverb buffers.
   const size=m.state.nodes.reduce((sum,n)=>sum+(n.data?.byteLength??((n.entries?.length??n.values?.length??0)*64+64)),0);
   this.checkpoints.push({message:m,size});this.checkpointBytes+=size;
   while(this.checkpoints.length>1&&(this.checkpoints.length>64||this.checkpointBytes>12*1024*1024)){this.checkpointBytes-=this.checkpoints.shift().size;this.evictedCheckpoints++;}
   return;
  }
  if(m.type==='diagnostic-stream'){
   this.streams.set(m.stream,{rate:m.rate,channels:m.channels,precision:m.precision??32,chunks:[],bytes:0,evictedFrames:0});return;
  }
  if(m.type!=='diagnostic-chunk')return;
  const s=this.streams.get(m.stream);if(!s||!m.data||m.data.length!==m.frames*s.channels.length)return;
  const route=m.stream.startsWith('routes-');s.chunks.push(m);s.bytes+=m.data.byteLength;if(route)this.routeBytes+=m.data.byteLength;
  const evict=(stream,isRoute,index=0)=>{const [removed]=stream.chunks.splice(index,1);stream.bytes-=removed.data.byteLength;stream.evictedFrames+=removed.frames;if(isRoute)this.routeBytes-=removed.data.byteLength;};
  const budget=route?routeBudget:limits[m.stream]??limits.buses;
  // Keep evidence BEFORE Stop as well as immediately after it and near
  // the final disconnection, even when the user listens to a long tail.
  // Controls/routes are already suspended while the oscillator is inactive.
  if(this.stopSeconds!==null&&!route&&m.stream!=='controls'){
   const stop=this.stopSeconds*s.rate;
   while(s.chunks.length>1&&s.bytes>budget){
    let pre=0,post=0,firstPost=-1;
    for(let i=0;i<s.chunks.length;i++){const c=s.chunks[i];if(c.startFrame<stop)pre+=c.data.byteLength;else{post+=c.data.byteLength;if(firstPost<0)firstPost=i;}}
    if(pre>budget*.58||firstPost<0)evict(s,false,0);
    else if(firstPost>=0&&firstPost<s.chunks.length-1){
     // Keep the initial transition chunk; discard older tail chunks
     // after it, leaving the most recent tail and post-stop recording.
     const next=firstPost+1;
     if(next<s.chunks.length-1)evict(s,false,next);else evict(s,false,firstPost);
    }else evict(s,false,0);
   }
  }else while(s.chunks.length>1&&(s.bytes>budget||m.startFrame+m.frames-s.chunks[0].startFrame>s.rate*45))evict(s,route);
  // All changing route schemas share one total memory budget.
  if(route)while(this.routeBytes>routeBudget){const oldest=[...this.streams].filter(([k,v])=>k.startsWith('routes-')&&v.chunks.length).sort((a,b)=>a[1].chunks[0].startFrame-b[1].chunks[0].startFrame)[0];if(!oldest)break;evict(oldest[1],true);}
 }
 async archive(extra){
  this.closed=true;
  const streams={};
  const files=[{name:'events.jsonl',parts:this.events}];
  const checkpoints=this.checkpoints;
  if(checkpoints.length)files.push({name:'state-checkpoints.jsonl',parts:function*(){
   for(const c of checkpoints)yield JSON.stringify(c.message,(_key,value)=>{
    if(ArrayBuffer.isView(value))return {typedArray:value.constructor.name,base64:base64(bytesOf(value)),length:value.length};
    if(typeof value==='number'&&!Number.isFinite(value))return {specialNumber:String(value)};
    if(Object.is(value,-0))return {specialNumber:'-0'};
    if(value===undefined)return {undefinedValue:true};
    return value;
   })+'\n';
  }});
  for(const [name,s] of this.streams){
   const first=s.chunks[0],last=s.chunks.at(-1);
   streams[name]={sampleRate:s.rate,channels:s.channels,precision:s.precision,retainedFrames:s.chunks.reduce((a,b)=>a+b.frames,0),firstFrame:first?.startFrame??null,endFrame:last?last.startFrame+last.frames:null,evictedFrames:s.evictedFrames};
   function* lines(){
    yield JSON.stringify({format:'float'+s.precision+'-le-base64',sampleRate:s.rate,channels:s.channels,layout:'frame-interleaved',frameClock:'AudioContext time × sampleRate'})+'\n';
    for(const c of s.chunks)yield JSON.stringify({startFrame:c.startFrame,frames:c.frames,pcm:base64(bytesOf(c.data))})+'\n';
   }
   files.push({name:name+'.jsonl',parts:lines});
  }
  files.unshift({name:'manifest.json',parts:[JSON.stringify({...this.info,...extra,streams,stopRequestContextSeconds:this.stopSeconds,checkpointFrames:checkpoints.map(c=>c.message.frame),evictedCheckpoints:this.evictedCheckpoints,droppedEvents:this.droppedEvents},null,2)+'\n']},{name:'README.txt',parts:['Patch Matrix Synth digital diagnostic.\nLight mode records destination PCM, DSP state checkpoints, timestamped commands, render gaps and browser device-counter samples. Heavy mode additionally records short synchronized native oscillator/control/routing/bus windows (32 device frames every ~0.125 seconds (same average number of native frames as before)) and timing when available. Intentional gaps in these streams are marked as diagnostic-tap-window events. Full-resolution internal data between native windows can be reconstructed offline using checkpoints and acknowledged commands, and checked against independently observed output PCM. These reconstructed data are not direct measurements. A missing heavy-only stream in Light is intentional; internal signal values can be reconstructed offline using the recorded state and actual command-frame acknowledgements. Device underruns are cumulative browser counters sampled at intervals, not exact hardware sample positions. The startup-ready and audible-start-ready events distinguish the silent startup interval. Checkpoint zero-typed nodes describe known-zero Float32 reverb buffers by length, not omitted or uncertain data. The manifest and filename identify the initial patch, diagnostic detail and DSP multiplier; manifest stop/end identities and command/note events describe changes.\nEach JSONL audio file starts with a channel list, rate and encoding. Each subsequent line contains startFrame, frames, and base64-encoded little-endian IEEE Float32 or Float64 samples, interleaved by channel. Decode the bytes according to the format field and reshape (frames, channel count). All synth taps preserve native Float64 calculations; the actual Web Audio output is Float32. Frames are absolute AudioContext sample-clock positions; divide by each stream sampleRate for a shared time axis. Gaps in output are missing data, not inserted silence; gaps in sampled native streams are intentional outside marked windows. Internal samples use the internal DSP rate. Buses are measured at the device rate. Output is independently observed after the normally-unity native safety gain immediately upstream of the AudioContext destination; emergency gain ramps are recorded as safety-gain-ramp events. it is NOT a microphone or hardware/DAC recording. The final post-roll follows synth disconnection. stream evictedFrames records memory-limit truncation. Oscillator/control samples marked NaN while stopped mean oscillator computation was inactive, not generated audio. The un-enveloped mixer sum is NaN when that branch is unused. Controls are captured at the oscillator calculation instant; rate and phaseAdvance are cycles per internal sample; phase and duty are fractions of a cycle. The retained time range is bounded independently per stream; when full, pre-Stop and post-Stop windows are preserved separately. Gaps and evictedFrames are explicit. Each routes-N file captures the actual weighted signal entering a connected destination, after the pin envelope, gain and any PWM control slew. Implicit self-feedback pins instead capture their coefficient prior to the oscillator amplitude/depth factors. Route schema changes create new files. Controls and route streams stop recording while oscillator computation is inactive, marked by diagnostic-oscillator-state events; not a missing render gap. The synth can still execute while disconnected; compare time-stamped synth and downstream streams to distinguish this. State checkpoints are exact DSP state before the named device-frame render block, including oscillator histories, envelope states, route identities, FIR buffers and reverb delay lines. Typed arrays in checkpoints contain exact little-endian bytes; specialNumber preserves NaN, infinities and negative zero. Use the engine revision and timestamped commands to reconstruct samples from the preceding checkpoint. Stochastic sequence choices are captured in sequence-note events; hardware output is not observable by this web application.\n']});
  return diagnosticZip(files);
 }
}
