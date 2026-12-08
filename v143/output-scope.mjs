/** Time-domain edge trigger and original grid/peak renderer. */
const pixelRatios=new WeakMap();
export function resizeScopeCanvas(canvas,ratio=globalThis.devicePixelRatio||1){
 const scale=Math.max(1,ratio),w=Math.max(1,Math.round(canvas.clientWidth*scale)),h=Math.max(1,Math.round(canvas.clientHeight*scale));
 if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
 if(pixelRatios.get(canvas)!==scale)pixelRatios.set(canvas,scale);
}
export function scopePixelRatio(g){return pixelRatios.get(g.canvas)??1;}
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
 const {width:w,height:h}=g.canvas,scale=scopePixelRatio(g);
 g.fillStyle='#101719';g.fillRect(0,0,w,h);g.strokeStyle='#7c9290';g.globalAlpha=.24;g.lineWidth=scale;
 g.beginPath();for(let i=0;i<=8;i++){const x=scale/2+i*(w-scale)/8;g.moveTo(x,0);g.lineTo(x,h);}
 for(let i=0;i<=4;i++){const y=scale/2+i*(h-scale)/4;g.moveTo(0,y);g.lineTo(w,y);}g.stroke();g.globalAlpha=1;
}
/** Dense views retain the actual first/last samples and in-order bucket
 * extrema. At most two vertices per horizontal pixel, plus endpoints.
 * No allocation or intermediate resampling buffer in the drawing loop. */
export function drawDenseScopeTrace(g,samples,from,count,range,x0,y0,w,h){
 const dx=(w-1)/(count-1),gain=(h/2-2*scopePixelRatio(g))/range,center=y0+h/2;
 const y=v=>center-v*gain;
 g.beginPath();g.moveTo(x0,y(samples[from]));
 for(let x=0;x<w;x++){
  const start=from+Math.floor(x*count/w),end=from+Math.floor((x+1)*count/w);
  let lo=samples[start],hi=lo,low=start,high=start;
  for(let i=start+1;i<end;i++){
   const v=samples[i];if(v<lo){lo=v;low=i;}if(v>hi){hi=v;high=i;}
  }
  if(low<=high){g.lineTo(x0+(low-from)*dx,y(lo));if(high!==low)g.lineTo(x0+(high-from)*dx,y(hi));}
  else{g.lineTo(x0+(high-from)*dx,y(hi));g.lineTo(x0+(low-from)*dx,y(lo));}
 }
 g.lineTo(x0+w-1,y(samples[from+count-1]));g.stroke();
}
/** One truthful Float32 drawing path for all scopes. Canvas clips the
 * unbounded trace at the viewport; never flatten out-of-range samples. */
export function drawScopeTrace(g,samples,from,count,range,x0=0,y0=0,w=g.canvas.width,h=g.canvas.height){
 // Round and bevel joins stay within half the stroke width, so the
 // two-CSS-pixel auto-range padding contains even sharp peaks. Dense
 // paths use antialiased bevel joins to avoid expensive round rasterization.
 g.lineCap='round';g.lineJoin=count>w*2?'bevel':'round';
 if(count>w*2){drawDenseScopeTrace(g,samples,from,count,range,x0,y0,w,h);return;}
 const dx=(w-1)/Math.max(1,count-1),gain=(h/2-2*scopePixelRatio(g))/range,center=y0+h/2;
 g.beginPath();
 for(let i=0;i<count;i++){
  const v=samples[from+i],y=center-v*gain,x=x0+i*dx;
  if(i)g.lineTo(x,y);else g.moveTo(x,y);
 }
 g.stroke();
}
export function drawOriginalTrace(g,samples,{from,count},range){
 g.lineWidth=1.5*scopePixelRatio(g);drawScopeTrace(g,samples,from,count,range,0,0,g.canvas.width,g.canvas.height);
}
