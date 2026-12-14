export function readPerformanceData(a){
 const current=a?.performanceData??{};
 const out={playMode:'loop'};
 for(const k of ['tempo','masterPitch','mode','playMode']){
  const v=current[k];
  if(k==='playMode'?v==='loop'||v==='once':k==='mode'?typeof v==='string':Number.isFinite(v))out[k]=v;
 }
 return out;
}
const stepFields=new Set(['pitch','patch','fixedPatch','randomGroup','randomPitch','playMode','resumePatch','volume']);
export function encodeSequenceRecord(a){
 const steps=a.steps.map(step=>{
  const record={};
  for(const key of Object.keys(step))if(stepFields.has(key))record[key]=step[key];
  return record;
 });
 return {performanceData:readPerformanceData(a),steps};
}
