// The envelope's absolute range is independent of its maximum vertical span.
// Limit only the amount of change across its levels, preserving the peak on
// import and generation. An individual edited point stops at the limit
// rather than moving the other points. All frequencies stay logarithmic.
const fields=['startLevel','level','endLevel'];
export function limitFrequencyEnvelope(envelope,{min=-12,max=12,maxSpan=10}={},edited=null){
 const e={...envelope},values=fields.map(k=>Math.max(min,Math.min(max,Number.isFinite(e[k])&&e[k]>0?Math.log2(e[k]):min)));
 const index=edited?fields.indexOf(edited):-1;
 if(index>=0){
  const others=values.filter((_,i)=>i!==index);
  const lo=Math.max(min,Math.max(...others)-maxSpan),hi=Math.min(max,Math.min(...others)+maxSpan);
  if(lo<=hi){values[index]=Math.max(lo,Math.min(hi,values[index]));}
  else{const floor=Math.max(...values)-maxSpan;for(let i=0;i<values.length;i++)values[i]=Math.max(floor,values[i]);}
 }else{
  const floor=Math.max(...values)-maxSpan;
  for(let i=0;i<values.length;i++)values[i]=Math.max(floor,values[i]);
 }
 for(let i=0;i<fields.length;i++){const key=fields[i],old=e[key];e[key]=old>0&&Math.log2(old)===values[i]?old:2**values[i];}
 return e;
}
export function frequencyEnvelopeLimits(config){return {...config.freqEnvelopeOctave,maxSpan:config.freqEnvelopeScale.max};}

// Common center-frequency rule for the matrix readout and the audio engine.
// Envelope ratios and modulation are applied AFTER this limit. LFOs bypass it.
export const MIN_AUDIO_CENTER_HZ=20;
export function effectiveAudioCenter(base,globalScale=1,pitchRatio=1){return Math.max(MIN_AUDIO_CENTER_HZ,base*globalScale*pitchRatio);}
