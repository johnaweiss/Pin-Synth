export function readPerformanceData(a){
 const current=a?.performanceData??{};
 const out={playMode:'loop'};
 for(const k of ['tempo','masterPitch','mode','playMode']){
  const v=current[k];
  if(k==='playMode'?v==='loop'||v==='once':k==='mode'?typeof v==='string':Number.isFinite(v))out[k]=v;
 }
 return out;
}
export function encodeSequenceRecord(a){
 return {performanceData:readPerformanceData(a),steps:a.steps.map(({drafts,draftId,...step})=>step)};
}
