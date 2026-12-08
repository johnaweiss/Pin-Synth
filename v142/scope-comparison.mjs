import { scopeWindows, scopeAmplitudeRange, autoScopeMilliseconds, lowestScopeFrequency, drawOriginalGrid, drawOriginalTrace, drawDenseScopeTrace } from './output-scope.mjs';
import Oscilloscope from './vendor/oscilloscope.mjs';

export const scopeModes=Object.freeze(['original','vanilla','library']);
export const scopeColors=['#36e88b','#76a8ff'];
// Retain the supplied single Canvas path; normalized Float32 avoids byte quantization.
export function drawVanillaScope(ctx,data,from=0,count=data.length,range=1){
 const {width,height}=ctx.canvas;
 if(count>width*2){drawDenseScopeTrace(ctx,data,from,count,range,0,0,width,height);return;}
 ctx.beginPath();const sliceWidth=(width-1)/Math.max(1,count-1);
 let x=0;
 for(let i=0;i<count;i++){
  const y=height/2-data[from+i]*(height/2-2)/range;
  if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);x+=sliceWidth;
 }
 ctx.stroke();
}
export class ScopeComparison{
 constructor({modeSelect,canvas,freeze,windowSelect,rangeSelect,edgeSelect,independent,rangeLabel,status,onAutoActive=()=>{}}){
  Object.assign(this,{modeSelect,canvas,freeze,windowSelect,rangeSelect,edgeSelect,independent,rangeLabel,status,onAutoActive});
  this.mode=modeSelect.value||'original';this.audio=null;this.source=null;this.visible=false;this.frozen=false;this.autoActive=false;
  this.splitter=null;this.analysers=[];this.libraries=[];this.buffers=[];this.heldBuffers=[];this.heldWindows=[];this.frame=null;this.last=-Infinity;this.frequencies=[];this.triggerChannel=0;this.resetFrameMeter();
  this.g=canvas.getContext('2d',{alpha:false});
  modeSelect.addEventListener('change',()=>this.select(modeSelect.value));
  freeze.addEventListener('click',()=>{this.frozen=!this.frozen;freeze.setAttribute('aria-pressed',String(this.frozen));freeze.textContent=this.frozen?'Frozen':'Freeze';if(!this.frozen){this.last=-Infinity;this.resetFrameMeter();this.resizeBuffers();}this.sync();});
  edgeSelect.addEventListener('change',()=>{this.heldWindows=[];this.sync();});
  independent.addEventListener('change',()=>{this.heldWindows=[];this.sync();});
  windowSelect.addEventListener('change',()=>{this.heldWindows=[];if(!this.frozen)this.resizeBuffers();this.sync();});
  document.addEventListener('visibilitychange',()=>this.sync());
  this.observer=new IntersectionObserver(([entry])=>{this.visible=entry.isIntersecting;this.sync();},{threshold:.02});
  this.observer.observe(canvas);
  this.resizeObserver=new ResizeObserver(()=>{if(!this.frozen&&this.visible&&!document.hidden){this.resize();if(!this.splitter)this.clear();}});
  this.resizeObserver.observe(canvas);
  this.clear();
 }
 resetFrameMeter(){this.fpsStart=null;this.fpsFrames=0;this.drawFps=null;}
 select(mode){if(!scopeModes.includes(mode)||mode===this.mode)return;this.detach();this.mode=mode;this.sync();}
 setGraph(audio,source){this.detach();this.audio=audio;this.source=source;this.frequencies=[];this.triggerChannel=0;this.sync();}
 setFrequencies(frequencies,triggerChannel=0){this.frequencies=frequencies;if(triggerChannel!==this.triggerChannel&&!this.independent.checked)this.heldWindows=[];this.triggerChannel=triggerChannel;if(!this.frozen)this.resizeBuffers();}
 windowMs(){return this.windowSelect.value==='auto'?autoScopeMilliseconds(this.frequencies,this.audio?.sampleRate):Number(this.windowSelect.value)||5;}
 resize(){
  const w=Math.max(1,Math.round(this.canvas.clientWidth)),h=Math.max(1,Math.round(this.canvas.clientHeight));
  if(w!==this.canvas.width)this.canvas.width=w;if(h!==this.canvas.height)this.canvas.height=h;
 }
 clear(){if(!this.visible||document.hidden)return;if(this.mode==='original')drawOriginalGrid(this.g);else{this.g.fillStyle='#000';this.g.fillRect(0,0,this.canvas.width,this.canvas.height);}}
 detach(){
  if(this.frame!==null)cancelAnimationFrame(this.frame);this.frame=null;this.resetFrameMeter();
  if(this.splitter){try{this.source.disconnect(this.splitter);}catch{}try{this.splitter.disconnect();}catch{}}
  for(const library of this.libraries)library.analyser.disconnect();
  this.splitter=null;this.analysers=[];this.libraries=[];this.buffers=[];this.heldBuffers=[];this.heldWindows=[];
  if(this.autoActive){this.autoActive=false;this.onAutoActive(false);}
 }
 resizeBuffers(){
  if(!this.splitter)return;
  const rate=this.audio.sampleRate,count=Math.max(2,Math.ceil(rate*this.windowMs()/1000));
  const size=Math.min(32768,2**Math.ceil(Math.log2(Math.max(512,count+Math.max(count,Math.ceil(rate*.03))))));
  if(this.analysers[0]?.fftSize===size&&this.buffers.length)return;
  for(const analyser of this.analysers)analyser.fftSize=size;
  this.buffers=this.analysers.map(()=>new Float32Array(size));
  this.heldBuffers=this.buffers.map(b=>new b.constructor(b.length));this.heldWindows=[];
  for(let c=0;c<this.libraries.length;c++){const l=this.libraries[c];l.analyser.fftSize=size;l.timeDomain=this.buffers[c];}
 }
 sync(){
  if(!this.visible||document.hidden||!this.audio||!this.source){
   this.detach();if(!this.frozen&&this.visible&&!document.hidden&&!this.audio){this.resize();this.clear();}
   this.status.textContent=this.frozen?'Frozen':this.audio?'Out of view':'Stopped';return;
  }
  if(this.frozen){if(this.frame!==null)cancelAnimationFrame(this.frame);this.frame=null;if(this.autoActive){this.autoActive=false;this.onAutoActive(false);}this.status.textContent='Frozen';return;}
  try{
   if(!this.splitter){
    this.resize();this.splitter=this.audio.createChannelSplitter(2);this.source.connect(this.splitter);
    for(let c=0;c<2;c++){
     const a=this.audio.createAnalyser();this.splitter.connect(a,c);this.analysers.push(a);
     // Mathiasvr retains its drawing loop, with a float buffer in comparison mode.
     if(this.mode==='library'){const l=new Oscilloscope(a);this.libraries.push(l);}
    }
    this.resizeBuffers();this.last=-Infinity;
   }
   const auto=this.windowSelect.value==='auto'||(!this.independent.checked&&this.edgeSelect.value!=='free');if(auto!==this.autoActive){this.autoActive=auto;this.onAutoActive(auto);}
   if(this.frame===null)this.frame=requestAnimationFrame(t=>this.tick(t));
  }catch(err){this.detach();this.status.textContent='Scope unavailable: '+err.message;}
 }
 tick(time){
  this.frame=null;if(!this.splitter||this.frozen||!this.visible||document.hidden)return;
  // Original is limited to 25fps; native alternatives use the display cadence.
  if(this.mode!=='original'||time-this.last>=40){
   this.last=time;this.resize();
   const rate=this.audio.sampleRate,ms=this.windowMs();
   for(let c=0;c<2;c++){
    const a=this.analysers[c],b=this.buffers[c];
    if(this.mode==='library')this.libraries[c].read();
    else a.getFloatTimeDomainData(b);
   }
   const edge=this.edgeSelect.value,independent=this.independent.checked,windows=scopeWindows(this.buffers,rate,ms,edge,independent,this.triggerChannel),fresh=windows.map(w=>w.triggered);
   // On an edge miss, keep the last locked trace instead of silently free-running.
   const display=edge==='free'?this.buffers:this.heldBuffers;
   if(edge!=='free')for(let c=0;c<2;c++){
    if(windows[c].triggered||!this.heldWindows[c]?.triggered||this.heldWindows[c].count!==windows[c].count){this.heldBuffers[c].set(this.buffers[c]);this.heldWindows[c]=windows[c];}
    else windows[c]=this.heldWindows[c];
   }
   const ranges=display.map((b,c)=>scopeAmplitudeRange(b,windows[c],this.rangeSelect.value));
   this.clear();
   for(let c=0;c<2;c++){
    this.g.strokeStyle=scopeColors[c];this.g.lineWidth=this.mode==='library'?2:1.5;
    const w=windows[c],range=ranges[c];
    if(this.mode==='original')drawOriginalTrace(this.g,display[c],w,range);
    else if(this.mode==='vanilla')drawVanillaScope(this.g,display[c],w.from,w.count,range);
    else {const library=this.libraries[c];library.timeDomain=display[c];library.drawWindow(this.g,0,0,this.canvas.width,this.canvas.height,w.from,w.count,range);library.timeDomain=this.buffers[c];}
   }
   const duration=windows[0].count/rate,lowest=lowestScopeFrequency(this.frequencies);
   const format=v=>Number(v.toPrecision(3));
   const label='L ±'+format(ranges[0])+' · R ±'+format(ranges[1])+' · '+format(duration*1000)+' ms'+(this.windowSelect.value==='auto'&&Number.isFinite(lowest)?' · '+format(duration*lowest)+' cycles':'');
   if(this.rangeLabel.textContent!==label)this.rangeLabel.textContent=label;
   if(this.fpsStart===null)this.fpsStart=time;
   else{this.fpsFrames++;if(time-this.fpsStart>=1000){this.drawFps=Math.round(1000*this.fpsFrames/(time-this.fpsStart));this.fpsFrames=0;this.fpsStart=time;}}
   const status=(this.drawFps===null?'':this.drawFps+' draw fps · ')+rate/1000+' kHz · '+this.analysers[0].fftSize+' samples'+(edge==='free'?' · Free run':(independent?'':' · Shared '+(this.triggerChannel?'R':'L'))+windows.map((w,c)=>' · '+(c?'R':'L')+' '+(fresh[c]?'locked':w.triggered?'held':'waiting')).join(''));
   if(this.status.textContent!==status)this.status.textContent=status;
  }
  if(this.splitter)this.frame=requestAnimationFrame(t=>this.tick(t));
 }
}
