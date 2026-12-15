/** Time-domain edge trigger and original grid renderer. */
import {scopePixelRatio} from './scope-canvas.mjs';
export {resizeScopeCanvas,scopePixelRatio} from './scope-canvas.mjs';
export function scopeWindow(samples,rate,milliseconds,edge='rising'){
 const reserve=edge==='free'?0:Math.min(Math.floor(samples.length/4),Math.max(1,Math.round(rate*.03)));
 const count=Math.max(2,Math.min(samples.length-reserve,Math.round(rate*milliseconds/1000)));
 const latest=samples.length-count,first=Math.max(1,latest-Math.max(count,Math.round(rate*.03)));
 const fallback={from:latest,count,triggered:false,method:'unlocked'};
 if(edge==='free')return {...fallback,triggered:true,method:'free'};
 // A current flat window is valid data, including nonzero DC. Never use
 // an earlier edge to display old audio in place of it.
 let varying=false;
 for(let i=latest+1;i<samples.length;i++)if(samples[i]!==samples[latest]){varying=true;break;}
 if(!varying)return {...fallback,method:'flat'};
 const sign=edge==='falling'?-1:1;
 let lo=Infinity,hi=-Infinity,best=-1,strongest=0;
 for(let i=latest;i>=first;i--){
  const a=samples[i-1],b=samples[i];
  if(!Number.isFinite(a)||!Number.isFinite(b))continue;
  lo=Math.min(lo,a,b);hi=Math.max(hi,a,b);
  const slope=sign*(b-a);
  if(slope>strongest){strongest=slope;best=i;}
 }
 if(best<0)return fallback;
 const level=lo+(hi-lo)/2,band=(hi-lo)*.35;
 // Qualify the midpoint crossing by a large excursion in both directions
 // (Schmitt-style arming and confirmation). Reject small harmonic lobes;
 // no zero-crossing requirement, no waveform reconstruction.
 let armed=false,pending=-1,qualified=-1,crossing=-1;
 for(let i=first;i<samples.length;i++){
  const a=sign*(samples[i-1]-level),b=sign*(samples[i]-level);
  if(a<=-band)armed=true;
  if(i<=latest&&a<=0&&b>0){crossing=i;pending=armed?i:-1;}
  if(b<=0)pending=-1;
  if(pending>=0&&b>=band){qualified=pending;pending=-1;armed=false;}
  if(i>=latest&&pending<0)break;
 }
 const i=qualified>=0?qualified:crossing;
 if(i<0)return {from:best,count,triggered:true,method:'slope'};
 // Estimate only the crossing's time between two measured samples. Keep
 // both original endpoints and one sample past the right boundary; the
 // renderer clips the line at the canvas edges, never synthesizes samples.
 const fraction=(level-samples[i-1])/(samples[i]-samples[i-1]);
 return {from:i-1,count:count+1,span:count-1,offset:Math.max(0,Math.min(1,fraction)),triggered:true,method:qualified>=0?'qualified':'midpoint',level};
}
export function lowestScopeFrequency(frequencies){
 let lowest=Infinity;
 for(const hz of frequencies)if(Number.isFinite(hz)&&hz!==0)lowest=Math.min(lowest,Math.abs(hz));
 return lowest;
}
export function autoScopeMilliseconds(frequencies,rate=48000,cycles=7){
 const lowest=lowestScopeFrequency(frequencies);
 // Requested cycles, backed by the analyser's actual finite time history.
 const maxMs=Math.min(500,(32768-Math.min(8192,Math.round(rate*.03)))/rate*1000);
 return Math.min(maxMs,Math.max(.2,Number.isFinite(lowest)?1000*cycles/lowest:5));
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
 g.fillStyle='#101719';g.fillRect(0,0,w,h);g.strokeStyle='#7c9290';g.globalAlpha=.24;g.lineWidth=scale;g.lineCap='round';
 g.beginPath();for(let i=0;i<=8;i++){const x=scale/2+i*(w-scale)/8;g.moveTo(x,0);g.lineTo(x,h);}
 for(let i=0;i<=4;i++){const y=scale/2+i*(h-scale)/4;g.moveTo(0,y);g.lineTo(w,y);}g.stroke();g.globalAlpha=1;
}
/** Render only actual samples, with no more vertices than horizontal pixels.
 * Auto range is computed independently on the complete sample window. */
function drawScopeTrace(g,samples,from,count,range,x0=0,y0=0,w=g.canvas.width,h=g.canvas.height,offset=0,span=count-1){
 const dx=(w-1)/Math.max(1,span),gain=(h/2-Math.max(2*scopePixelRatio(g),g.lineWidth/2))/range,center=y0+h/2;
 const vertices=Math.min(count,Math.max(1,Math.floor(w)));
 g.lineCap='round';g.lineJoin=count>w?'bevel':'round';g.beginPath();
 for(let j=0;j<vertices;j++){
  const i=Math.round(j*(count-1)/Math.max(1,vertices-1));
  const x=x0+(i-offset)*dx,y=center-samples[from+i]*gain;
  if(j)g.lineTo(x,y);else g.moveTo(x,y);
 }
 g.stroke();
}
export function drawOriginalTrace(g,samples,{from,count,offset=0,span=count-1},range,lineWidthMultiplier=1){
 g.lineWidth=1.5*scopePixelRatio(g)*lineWidthMultiplier;drawScopeTrace(g,samples,from,count,range,0,0,g.canvas.width,g.canvas.height,offset,span);
}

// Current Pin Synth: owns observation, Float32 history, adaptive trigger,
// fresh sample window, range and sample-limited rendering.
export class CurrentScope {
 constructor(audio,source,output){
  this.audio=audio;this.source=source;this.output=output;this.buffers=[];this.analysers=[];
  this.splitter=audio.createChannelSplitter(2);
  try{source.connect(this.splitter,output);for(let c=0;c<2;c++){const a=audio.createAnalyser();this.splitter.connect(a,c);this.analysers.push(a);}}
  catch(error){this.dispose();throw error;}
 }
 resize(ms){
  const rate=this.audio.sampleRate,count=Math.max(2,Math.ceil(rate*ms/1000));
  const size=Math.min(32768,2**Math.ceil(Math.log2(Math.max(512,count+Math.max(count,Math.ceil(rate*.03))))));
  if(this.analysers[0].fftSize===size&&this.buffers.length)return;
  for(const analyser of this.analysers)analyser.fftSize=size;
  this.buffers=this.analysers.map(()=>new Float32Array(size));
 }
 clear(g){drawOriginalGrid(g);}
 drawTrace(g,samples,window,range,lineWidthMultiplier=1){drawOriginalTrace(g,samples,window,range,lineWidthMultiplier);}
 render(g,{ms,edge,independent,triggerChannel,range,colors,lineWidthMultiplier=1,captured=false}){
  this.resize(ms);
  const rate=this.audio.sampleRate;
  if(!captured)for(let c=0;c<2;c++)this.analysers[c].getFloatTimeDomainData(this.buffers[c]);
  const windows=scopeWindows(this.buffers,rate,ms,edge,independent,triggerChannel),fresh=windows.map(w=>w.triggered);
  const display=this.buffers,ranges=display.map((b,c)=>scopeAmplitudeRange(b,windows[c],range));
  this.clear(g);
  for(let c=0;c<2;c++){g.strokeStyle=colors[c];this.drawTrace(g,display[c],windows[c],ranges[c],lineWidthMultiplier);}
  return {windows,fresh,ranges,fftSize:this.analysers[0].fftSize,trace:windows[0].count>g.canvas.width?'Reduced samples':'All samples'};
 }
 dispose(){
  try{this.source.disconnect(this.splitter,this.output);}catch{}
  try{this.splitter.disconnect();}catch{}
  this.analysers=[];this.buffers=[];this.splitter=null;
 }
}
