/** Time-domain edge trigger and original grid/peak renderer. */
import {scopePixelRatio} from './scope-canvas.mjs';
export {resizeScopeCanvas,scopePixelRatio} from './scope-canvas.mjs';
export function scopeWindow(samples,rate,milliseconds,edge='rising'){
 const reserve=edge==='free'?0:Math.min(Math.floor(samples.length/4),Math.max(1,Math.round(rate*.03)));
 const count=Math.max(2,Math.min(samples.length-reserve,Math.round(rate*milliseconds/1000)));
 const latest=samples.length-count,first=Math.max(1,latest-Math.max(count,Math.round(rate*.03)));
 if(edge==='free')return {from:latest,count,triggered:true};
 // Find a real directional transition in the eligible part of the history.
 // Prefer the adaptive mid-level for repeatable phase on periodic signals,
 // but accept the strongest actual directional slope if no crossing exists.
 // DC offset is irrelevant; flat signals have no trigger.
 const falling=edge==='falling';
 let lo=Infinity,hi=-Infinity,best=-1,strongest=0;
 for(let i=latest;i>=first;i--){
  const a=samples[i-1],b=samples[i];
  if(!Number.isFinite(a)||!Number.isFinite(b))continue;
  if(a<lo)lo=a;if(b<lo)lo=b;if(a>hi)hi=a;if(b>hi)hi=b;
  const slope=falling?a-b:b-a;
  if(slope>strongest){strongest=slope;best=i;}
 }
 if(best<0)return {from:latest,count,triggered:false};
 const level=lo+(hi-lo)/2;
 for(let i=latest;i>=first;i--){
  if(falling?samples[i-1]>=level&&samples[i]<level:samples[i-1]<=level&&samples[i]>level)return {from:i,count,triggered:true};
 }
 return {from:best,count,triggered:true};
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
 if(independent||edge==='free')return buffers.map(b=>scopeWindow(b,rate,ms,edge));
 const w=scopeWindow(buffers[triggerChannel]??buffers[0],rate,ms,edge);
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
function drawDenseScopeTrace(g,samples,from,count,range,x0,y0,w,h){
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
/** Current scope drawing path. Canvas clips the
 * unbounded trace at the viewport; never flatten out-of-range samples. */
function drawScopeTrace(g,samples,from,count,range,x0=0,y0=0,w=g.canvas.width,h=g.canvas.height){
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

// Current Pin Synth: owns observation, Float32 history, adaptive trigger,
// packed hold window, range and peak-preserving rendering.
export class CurrentScope {
 constructor(audio,source,output){
  this.audio=audio;this.source=source;this.output=output;this.buffers=[];this.heldBuffers=[];this.heldWindows=[];this.analysers=[];
  this.splitter=audio.createChannelSplitter(2);
  try{source.connect(this.splitter,output);for(let c=0;c<2;c++){const a=audio.createAnalyser();this.splitter.connect(a,c);this.analysers.push(a);}}
  catch(error){this.dispose();throw error;}
 }
 clearHold(){this.heldWindows=[];this.heldBuffers=[];}
 resize(ms){
  const rate=this.audio.sampleRate,count=Math.max(2,Math.ceil(rate*ms/1000));
  const size=Math.min(32768,2**Math.ceil(Math.log2(Math.max(512,count+Math.max(count,Math.ceil(rate*.03))))));
  if(this.analysers[0].fftSize===size&&this.buffers.length)return;
  for(const analyser of this.analysers)analyser.fftSize=size;
  this.buffers=this.analysers.map(()=>new Float32Array(size));this.clearHold();
 }
 clear(g){drawOriginalGrid(g);}
 drawTrace(g,samples,window,range){drawOriginalTrace(g,samples,window,range);}
 render(g,{ms,edge,independent,triggerChannel,range,colors}){
  this.resize(ms);
  const rate=this.audio.sampleRate;
  for(let c=0;c<2;c++)this.analysers[c].getFloatTimeDomainData(this.buffers[c]);
  const windows=scopeWindows(this.buffers,rate,ms,edge,independent,triggerChannel),fresh=windows.map(w=>w.triggered);
  let display=this.buffers;
  if(edge==='free'){if(this.heldBuffers.length)this.clearHold();}
  else{
   display=this.heldBuffers;const shared=windows[0]===windows[1]?{...windows[0],from:0}:null;
   for(let c=0;c<2;c++){
    const w=windows[c],previous=this.heldWindows[c];
    if(w.triggered||!previous?.triggered||previous.count!==w.count){
     if(display[c]?.length!==w.count)display[c]=new Float32Array(w.count);
     display[c].set(this.buffers[c].subarray(w.from,w.from+w.count));this.heldWindows[c]=shared??{...w,from:0};
    }
    windows[c]=this.heldWindows[c];
   }
  }
  const ranges=display.map((b,c)=>scopeAmplitudeRange(b,windows[c],range));
  this.clear(g);
  for(let c=0;c<2;c++){g.strokeStyle=colors[c];this.drawTrace(g,display[c],windows[c],ranges[c]);}
  return {windows,fresh,ranges,fftSize:this.analysers[0].fftSize,trace:windows[0].count>g.canvas.width*2?'Peak samples':'All samples'};
 }
 dispose(){
  try{this.source.disconnect(this.splitter,this.output);}catch{}
  try{this.splitter.disconnect();}catch{}
  this.analysers=[];this.buffers=[];this.clearHold();this.splitter=null;
 }
}
