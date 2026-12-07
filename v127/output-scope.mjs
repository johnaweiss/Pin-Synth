/** Time-domain edge trigger and original grid/peak renderer. */
export function scopeWindow(samples,rate,milliseconds,origin=0,edge='rising'){
 const reserve=edge==='free'?0:Math.min(Math.floor(samples.length/4),Math.max(1,Math.round(rate*.03)));
 const count=Math.max(2,Math.min(samples.length-reserve,Math.round(rate*milliseconds/1000)));
 const latest=samples.length-count,first=Math.max(1,latest-Math.max(count,Math.round(rate*.03)));
 let from=latest,triggered=edge==='free';
 if(edge!=='free')for(let i=latest;i>=first;i--){
  if(edge==='falling'?samples[i-1]>=origin&&samples[i]<origin:samples[i-1]<=origin&&samples[i]>origin){from=i;triggered=true;break;}
 }
 return {from,count,triggered};
}
export function lowestScopeFrequency(frequencies){
 let lowest=Infinity;
 for(const hz of frequencies)if(Number.isFinite(hz)&&hz!==0)lowest=Math.min(lowest,Math.abs(hz));
 return lowest;
}
export function autoScopeMilliseconds(frequencies,rate=48000){
 const lowest=lowestScopeFrequency(frequencies);
 // Seven cycles, backed by the analyser's actual finite time history.
 const maxMs=Math.min(500,(32768-Math.min(8192,Math.round(rate*.03)))/rate*1000);
 return Math.min(maxMs,Math.max(.2,Number.isFinite(lowest)?7000/lowest:5));
}
export function scopeWindows(buffers,rate,ms,edge,independent,triggerChannel){
 if(independent||edge==='free')return buffers.map(b=>scopeWindow(b,rate,ms,0,edge));
 const w=scopeWindow(buffers[triggerChannel]??buffers[0],rate,ms,0,edge);
 return buffers.map(()=>w);
}
export function scopeAmplitudeRange(data,{from,count},setting='auto'){
 if(setting!=='auto')return Math.max(.001,Number(setting)||1);
 let peak=0;
 for(let i=from;i<from+count;i++)peak=Math.max(peak,Math.abs(data[i]));
 // The graph stays centered on true zero; don't hide DC by subtracting
 // the mean. Fit the actual peak, with only the canvas's pixel padding.
 return peak>1e-12?peak:1;
}
export function drawOriginalGrid(g){
 const {width:w,height:h}=g.canvas;
 g.fillStyle='#101719';g.fillRect(0,0,w,h);g.strokeStyle='#7c9290';g.globalAlpha=.24;g.lineWidth=1;
 g.beginPath();for(let i=0;i<=8;i++){const x=.5+i*(w-1)/8;g.moveTo(x,0);g.lineTo(x,h);}
 for(let i=0;i<=4;i++){const y=.5+i*(h-1)/4;g.moveTo(0,y);g.lineTo(w,y);}g.stroke();g.globalAlpha=1;
}
export function drawOriginalTrace(g,samples,{from,count},range){
 const {width:w,height:h}=g.canvas;
 g.lineWidth=1.5;g.beginPath();
 const y=v=>h/2-Math.max(-1,Math.min(1,v/range))*(h/2-2);
 if(count<=w*2){
  for(let i=0;i<count;i++){const x=i*(w-1)/(count-1),sy=y(samples[from+i]);if(i)g.lineTo(x,sy);else g.moveTo(x,sy);}
 }else{
  for(let x=0;x<w;x++){
   let lo=Infinity,hi=-Infinity;const start=from+Math.floor(x*count/w),end=from+Math.floor((x+1)*count/w);
   for(let i=start;i<end;i++){const v=samples[i];lo=Math.min(lo,v);hi=Math.max(hi,v);}
   // Join adjacent columns so shallow or constant traces don't become
   // zero-length, invisible vertical segments. Preserve both extrema.
   const first=y(samples[start]),last=y(samples[end-1]);
   if(x)g.lineTo(x,first);else g.moveTo(x,first);
   if(samples[start]<samples[end-1]){g.lineTo(x,y(lo));g.lineTo(x,y(hi));}
   else{g.lineTo(x,y(hi));g.lineTo(x,y(lo));}
   g.lineTo(x,last);
  }
 }
 g.stroke();
}
