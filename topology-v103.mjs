/** Versioned instrument description. Numeric pin coordinates are wire-format
 * indices; stable IDs keep them portable between instrument sizes. */
export function createTopology(audioCount=2,lfoCount=2){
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
export const topology=createTopology();
export const legacyTopology=topology.audioCount===2&&topology.lfoCount===2?topology:createTopology(2,2);
const topologies=new Map([['2:2',legacyTopology],[topology.audioCount+':'+topology.lfoCount,topology]]);
export function allowedConnection(source,row,audioCount=2,lfoCount=2){
 const key=audioCount+':'+lfoCount;
 let t=topologies.get(key);if(!t){t=createTopology(audioCount,lfoCount);topologies.set(key,t)}
 return t.allowed(source,row);
}
export function topologyStamp(t=topology){return {version:t.version,audioCount:t.audioCount,lfoCount:t.lfoCount}}
export function patchTopology(p){
 const t=p?.topology;
 if(!t)return legacyTopology;
 if(t.version!==1||!Number.isInteger(t.audioCount)||!Number.isInteger(t.lfoCount))throw Error('Unknown instrument topology');
 const key=t.audioCount+':'+t.lfoCount;let cached=topologies.get(key);if(!cached){cached=createTopology(t.audioCount,t.lfoCount);topologies.set(key,cached)}return cached;
}
/** Remap legacy or versioned coordinate data by stable port/source IDs.
 * Missing instruments use caller-provided defaults; no invalid route is revived. */
export function remapPatch(p,target=topology,defaultFrequency=(_n)=>0,defaultSourceEnv=(_n)=>undefined,mapping=null){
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
export function instrumentRemovalMap(from,index){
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
