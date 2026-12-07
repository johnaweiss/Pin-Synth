// Read the current format, v104 performance settings, and older flat files.
// Only sequence performance controls survive migration; patch and listening
// preferences must never be restored by sequence import, recall or undo.
export function readPerformanceData(a){
 const legacy=a?.performance??{},current=a?.performanceData??{};
 const out={playMode:'loop'};
 for(const k of ['tempo','masterPitch','mode','playMode','reverbUnlocked','wet','decay']){
  const v=current[k]??legacy[k]??a?.[k];
  if(k==='playMode'?v==='loop'||v==='once':k==='mode'?typeof v==='string':k==='reverbUnlocked'?typeof v==='boolean':Number.isFinite(v))out[k]=v;
 }
 return out;
}
export function encodeSequenceRecord(a){
 const result={performanceData:readPerformanceData(a),steps:a.steps};
 // These are patch definitions, not global playback preferences.
 if(a.voiceDrafts!==undefined)result.voiceDrafts=a.voiceDrafts;
 if(a.currentPatch!==undefined)result.currentPatch=a.currentPatch;
 return result;
}
