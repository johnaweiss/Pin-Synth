// Console/harness only. Each mode owns its observation graph, waveform
// buffers, trigger detection, hold, amplitude range and drawing algorithm.
import {CurrentScope,autoScopeMilliseconds,lowestScopeFrequency,drawOriginalGrid} from './output-scope.mjs';
import {VanillaScope} from './vanilla-scope.mjs';
import {MathiasScope} from './vendor/oscilloscope.mjs';
import {resizeScopeCanvas} from './scope-canvas.mjs';
export {drawVanillaScope} from './vanilla-scope.mjs';
const implementations=Object.freeze({original:CurrentScope,vanilla:VanillaScope,library:MathiasScope});
export const scopeModes=Object.freeze(Object.keys(implementations));
export const scopeResolutions=Object.freeze({native:null,'320x150':Object.freeze([320,150]),'960x300':Object.freeze([960,300]),'1920x600':Object.freeze([1920,600])});
export const scopeRefreshRates=Object.freeze(Array.from({length:22},(_,i)=>i+3));
export const scopeColors=['#36e88b','#76a8ff'];
export class ScopeComparison{
 constructor({modeSelect,refreshSelect,resolutionSelect,canvas,freeze,windowSelect,rangeSelect,edgeSelect,independent,rangeLabel,status,onAutoActive=()=>{}}){
  Object.assign(this,{modeSelect,refreshSelect,resolutionSelect,canvas,freeze,windowSelect,rangeSelect,edgeSelect,independent,rangeLabel,status,onAutoActive});
  this.refreshRate=scopeRefreshRates.includes(Number(refreshSelect?.value))?Number(refreshSelect.value):20;
  this.resolution=Object.hasOwn(scopeResolutions,resolutionSelect?.value)?resolutionSelect.value:'native';
  this.mode=scopeModes.includes(modeSelect.value)?modeSelect.value:'original';this.audio=null;this.source=null;this.sourceOutput=0;
  this.visible=false;this.frozen=false;this.autoActive=false;this.implementation=null;this.frame=null;this.last=-Infinity;this.frequencies=[];this.triggerChannel=0;this.resetFrameMeter();
  this.g=canvas.getContext('2d',{alpha:false});
  modeSelect.addEventListener('change',()=>this.select(modeSelect.value));
  refreshSelect?.addEventListener('change',()=>{const fps=Number(refreshSelect.value);if(scopeRefreshRates.includes(fps)&&fps!==this.refreshRate){this.refreshRate=fps;this.resetFrameMeter();this.sync();}});
  resolutionSelect?.addEventListener('change',()=>{const resolution=resolutionSelect.value;if(Object.hasOwn(scopeResolutions,resolution)&&resolution!==this.resolution){this.resolution=resolution;this.resetFrameMeter();if(!this.frozen&&this.visible&&!document.hidden){this.resize();if(!this.implementation)this.clear();}this.sync();}});
  freeze.addEventListener('click',()=>{this.frozen=!this.frozen;freeze.setAttribute('aria-pressed',String(this.frozen));freeze.textContent=this.frozen?'Frozen':'Freeze';if(!this.frozen){this.last=-Infinity;this.resetFrameMeter();this.resizeBuffers();}this.sync();});
  edgeSelect.addEventListener('change',()=>{this.implementation?.clearHold();this.sync();});
  independent.addEventListener('change',()=>{this.implementation?.clearHold();this.sync();});
  windowSelect.addEventListener('change',()=>{this.implementation?.clearHold();if(!this.frozen)this.resizeBuffers();this.sync();});
  document.addEventListener('visibilitychange',()=>this.sync());
  this.observer=new IntersectionObserver(([entry])=>{this.visible=entry.isIntersecting;this.sync();},{threshold:.02});
  this.observer.observe(canvas);
  this.resizeObserver=new ResizeObserver(()=>{if(!this.frozen&&this.visible&&!document.hidden){this.resize();if(!this.implementation)this.clear();}});
  this.resizeObserver.observe(canvas);this.clear();
 }
 // Expose actual mode-owned data for diagnostics and tests, not extra copies.
 get splitter(){return this.implementation?.splitter??null;}
 get analysers(){return this.implementation?.analysers??[];}
 get libraries(){return this.implementation?.libraries??[];}
 get buffers(){return this.implementation?.buffers??[];}
 get heldBuffers(){return this.implementation?.heldBuffers??[];}
 get heldWindows(){return this.implementation?.heldWindows??[];}
 resetFrameMeter(){this.fpsStart=null;this.fpsFrames=0;this.drawFps=null;this.nextDraw=null;this.scheduledDraw=null;this.skippedDraws=0;this.lastResult=null;}
 select(mode){if(!scopeModes.includes(mode)||mode===this.mode)return;this.detach();this.mode=mode;this.last=-Infinity;this.sync();}
 setGraph(audio,source,sourceOutput=0){this.detach();this.audio=audio;this.source=source;this.sourceOutput=sourceOutput;this.frequencies=[];this.triggerChannel=0;this.sync();}
 setFrequencies(frequencies,triggerChannel=0){this.frequencies=frequencies;if(triggerChannel!==this.triggerChannel&&!this.independent.checked)this.implementation?.clearHold();this.triggerChannel=triggerChannel;if(!this.frozen)this.resizeBuffers();}
 windowMs(){return this.windowSelect.value==='auto'?autoScopeMilliseconds(this.frequencies,this.audio?.sampleRate):Number(this.windowSelect.value)||5;}
 resize(){resizeScopeCanvas(this.canvas,undefined,scopeResolutions[this.resolution]);}
 clear(){if(!this.visible||document.hidden)return;if(this.implementation)this.implementation.clear(this.g);else if(this.mode==='original')drawOriginalGrid(this.g);else{this.g.fillStyle='#000';this.g.fillRect(0,0,this.canvas.width,this.canvas.height);}}
 detach(){
  if(this.frame!==null)cancelAnimationFrame(this.frame);this.frame=null;this.resetFrameMeter();
  this.implementation?.dispose();this.implementation=null;
  if(this.autoActive){this.autoActive=false;this.onAutoActive(false);}
 }
 resizeBuffers(){this.implementation?.resize(this.windowMs());}
 sync(){
  if(!this.visible||document.hidden||!this.audio||!this.source){
   this.detach();
   if(!this.frozen){if(!this.visible||document.hidden){if(this.canvas.width!==1)this.canvas.width=1;if(this.canvas.height!==1)this.canvas.height=1;}else{this.resize();this.clear();}}
   this.status.textContent=this.frozen?'Frozen':this.audio?'Out of view':'Stopped';return;
  }
  if(this.frozen){if(this.frame!==null)cancelAnimationFrame(this.frame);this.frame=null;if(this.autoActive){this.autoActive=false;this.onAutoActive(false);}this.status.textContent='Frozen';return;}
  try{
   if(!this.implementation){this.resize();const Mode=implementations[this.mode];this.implementation=new Mode(this.audio,this.source,this.sourceOutput);this.resizeBuffers();this.last=-Infinity;}
   const auto=this.windowSelect.value==='auto'||(!this.independent.checked&&this.edgeSelect.value!=='free');if(auto!==this.autoActive){this.autoActive=auto;this.onAutoActive(auto);}
   if(this.frame===null)this.frame=requestAnimationFrame(t=>this.tick(t));
  }catch(err){this.detach();this.status.textContent='Scope unavailable: '+err.message;}
 }
 tick(time){
  this.frame=null;if(!this.implementation||this.frozen||!this.visible||document.hidden)return;
  // Standardized benchmark condition: same deadline policy for each mode.
  const interval=1000/this.refreshRate;if(this.nextDraw===null)this.nextDraw=time;
  if(time+.25>=this.nextDraw){
   const skipped=Math.max(0,Math.floor((time+.25-this.nextDraw)/interval));
   this.skippedDraws+=skipped;this.scheduledDraw=this.nextDraw+skipped*interval;this.nextDraw=this.scheduledDraw+interval;
   this.last=time;this.resize();
   const rate=this.audio.sampleRate,ms=this.windowMs(),edge=this.edgeSelect.value,independent=this.independent.checked;
   const result=this.lastResult=this.implementation.render(this.g,{ms,edge,independent,triggerChannel:this.triggerChannel,range:this.rangeSelect.value,colors:scopeColors});
   const {windows,fresh,ranges,fftSize,trace}=result;
   const duration=windows[0].count/rate,lowest=lowestScopeFrequency(this.frequencies),format=v=>Number(v.toPrecision(3));
   const label='L ±'+format(ranges[0])+' · R ±'+format(ranges[1])+' · '+format(duration*1000)+' ms'+(this.windowSelect.value==='auto'&&Number.isFinite(lowest)?' · '+format(duration*lowest)+' cycles':'');
   if(this.rangeLabel.textContent!==label)this.rangeLabel.textContent=label;
   if(this.fpsStart===null)this.fpsStart=time;
   else{this.fpsFrames++;if(time-this.fpsStart>=1000){this.drawFps=Math.round(1000*this.fpsFrames/(time-this.fpsStart));this.fpsFrames=0;this.fpsStart=time;}}
   const status=(this.drawFps===null?'':this.drawFps+' draw fps / '+this.refreshRate+' target · ')+this.canvas.width+'×'+this.canvas.height+' px · '+rate/1000+' kHz · '+fftSize+' samples · '+trace+(edge==='free'?' · Free run':(independent?'':' · Shared '+(this.triggerChannel?'R':'L'))+windows.map((w,c)=>' · '+(c?'R':'L')+' '+(fresh[c]?'locked':w.triggered?'held':'waiting')).join(''));
   if(this.status.textContent!==status)this.status.textContent=status;
  }
  if(this.implementation)this.frame=requestAnimationFrame(t=>this.tick(t));
 }
}
