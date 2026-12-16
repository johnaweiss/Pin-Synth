// Console/harness only. Each mode owns its observation graph, waveform
// buffers, trigger detection, amplitude range and drawing algorithm.
import {CurrentScope,autoScopeMilliseconds,lowestScopeFrequency,drawOriginalGrid} from './output-scope.mjs';
import {VanillaScope} from './vanilla-scope.mjs';
import {MathiasScope} from './vendor/oscilloscope.mjs';
import {resizeScopeCanvas,scopePixelRatio} from './scope-canvas.mjs';
// export {drawVanillaScope} from './vanilla-scope.mjs';
const implementations=Object.freeze({original:CurrentScope,vanilla:VanillaScope,library:MathiasScope});
export const scopeModes=Object.freeze(Object.keys(implementations));
export const scopeResolution=Object.freeze([960,300]);
export const scopeResolutions=Object.freeze({'960x300':scopeResolution,native:null});
const presentations=['direct','buffer','clear','opaque','black','overlay'];
export const scopeRefreshRates=Object.freeze([...Array.from({length:22},(_,i)=>i+3),25,30,36,40,48,50,60,72,90,100,120,144,165,180,240]);

const captureSize=32768,captureMask=captureSize-1;
class ScopeSamples {
 constructor(id){this.id=id;this.history=Array.from({length:5},()=>new Float32Array(captureSize));this.endFrame=null;this.count=0;this.side=[];}
 append({frame,count,clipped,samples}){
  if(frame!==this.endFrame)this.count=0;
  for(let i=0;i<count;i++){
   const slot=(frame+i)&captureMask;
   for(let c=0;c<5;c++)this.history[c][slot]=samples[5*i+c];
  }
  this.endFrame=frame+count;this.count=Math.min(captureSize,this.count+count);this.clipped=clipped;
 }
 read(output){
  const size=output[0].length;
  if(this.count<size)return null;
  if(this.side[0]?.length!==size)this.side=Array.from({length:3},()=>new Float32Array(size));
  const frame=this.endFrame-size,begin=frame&captureMask,first=Math.min(size,captureSize-begin);
  const tracks=[this.side[0],this.side[1],...output,this.side[2]];
  tracks.forEach((track,c)=>{track.set(this.history[c].subarray(begin,begin+first));track.set(this.history[c].subarray(0,size-first),first);});
  return {frame,tracks,clipped:this.clipped};
 }
}
export const scopeColors=['#36e88b','#76a8ff'];
// Change only stroke RGB. Below 100% dim toward black; above it lighten
// toward white while retaining a distinct tint for both stereo channels.
export function scopeTraceColors(value=100){
 const n=Math.max(0,Math.min(200,Number.isFinite(Number(value))?Number(value):100));
 if(n===100)return scopeColors;
 return scopeColors.map(color=>'#'+[1,3,5].map(i=>{
  const c=parseInt(color.slice(i,i+2),16);
  return Math.round(n<100?c*n/100:c+(255-c)*.65*(n-100)/100).toString(16).padStart(2,'0');
 }).join(''));
}
// One-shot animated DOM overlay, never a free-running periodic clock.
// It can be queued only at a spare callback and expires independently.
// At every actual waveform draw, partial black is explicitly cancelled.
export class ScopeBlackOverlay{
 constructor(element){this.element=element;this.animation=null;this.active=false;this.continuous=false;this.duration=0;}
 hide(){
  if(!this.active&&!this.animation)return;
  this.animation?.cancel();this.animation=null;this.active=false;this.continuous=false;this.duration=0;
  if(this.element){this.element.hidden=true;this.element.style.opacity='0';}
 }
 hold(){
  if(this.continuous)return true;
  this.hide();
  if(!this.element)return false;
  this.element.style.opacity='1';this.element.hidden=false;this.active=true;this.continuous=true;return true;
 }
 pulse(duration,epoch){
  if(this.active||!this.element||!(duration>0)||typeof this.element.animate!=='function')return false;
  try{
   this.element.style.opacity='0';this.element.hidden=false;
   this.animation=this.element.animate([
    {opacity:1,offset:0,easing:'steps(1,end)'},
    {opacity:0,offset:1}
   ],{duration,iterations:1,fill:'forwards'});
   this.animation.startTime=epoch;this.duration=duration;this.active=true;return true;
  }catch{
   this.animation?.cancel();this.animation=null;this.element.hidden=true;this.element.style.opacity='0';return false;
  }
 }
}
export class ScopeComparison{
 constructor({modeSelect,refreshSelect,resolutionSelect,presentationSelect,cyclesSelect,blackDuration,blackDurationValue,blackOverlay,brightness,brightnessValue,lineWidthSelect,canvas,freeze,copyWindow,windowSelect,rangeSelect,edgeSelect,independent,rangeLabel,status,diagnosticTiming,diagnosticChannels,playbackLabel,getPlaybackInfo,onClip=()=>{},onCopyError=()=>{},onAutoActive=()=>{},backingResolution=undefined}){
  Object.assign(this,{modeSelect,refreshSelect,resolutionSelect,presentationSelect,cyclesSelect,blackDuration,blackDurationValue,blackOverlay,brightness,brightnessValue,lineWidthSelect,canvas,freeze,copyWindow,windowSelect,rangeSelect,edgeSelect,independent,rangeLabel,status,diagnosticTiming,diagnosticChannels,playbackLabel,getPlaybackInfo,onClip,onCopyError,onAutoActive,backingResolution});
  this.resolution=Object.hasOwn(scopeResolutions,resolutionSelect?.value)?resolutionSelect.value:'960x300';
  this.refreshRate=scopeRefreshRates.includes(Number(refreshSelect?.value))?Number(refreshSelect.value):20;
  this.presentation=presentations.includes(presentationSelect?.value)?presentationSelect.value:'direct';this.backBuffer=null;this.backContext=null;
  this.blackVisible=false;this.blackStarted=null;this.lastRaf=null;this.displayInterval=null;this.overlay=new ScopeBlackOverlay(blackOverlay);
  this.mode=scopeModes.includes(modeSelect.value)?modeSelect.value:'original';this.audio=null;this.source=null;this.sourceOutput=0;
  this.visible=false;this.frozen=false;this.autoActive=false;this.implementation=null;this.frame=null;this.last=-Infinity;this.frequencies=[];this.triggerChannel=0;this.resetFrameMeter();
  this.captureSerial=0;
  this.g=canvas.getContext('2d',{alpha:false});
  modeSelect.addEventListener('change',()=>this.select(modeSelect.value));
  refreshSelect?.addEventListener('change',()=>{const fps=Number(refreshSelect.value);if(scopeRefreshRates.includes(fps)&&fps!==this.refreshRate){this.refreshRate=fps;this.resetFrameMeter();this.updateSettingsControls();this.sync();}});
  resolutionSelect?.addEventListener('change',()=>{
   const resolution=resolutionSelect.value;
   if(!Object.hasOwn(scopeResolutions,resolution)||resolution===this.resolution)return;
   this.resolution=resolution;this.releaseBackBuffer();
   // Retain a frozen image; live canvas resizes on the next waveform draw.
   if(!this.frozen&&this.visible&&!document.hidden&&!this.implementation){this.resize();this.clear();}
   this.sync();
  });
  presentationSelect?.addEventListener('change',()=>{if(presentations.includes(presentationSelect.value)){this.presentation=presentationSelect.value;this.releaseBackBuffer();this.resetFrameMeter();this.updateSettingsControls();this.sync();}});
  for(const event of ['input','change'])blackDuration?.addEventListener(event,()=>{
   if(!this.fullBlack())this.releaseBackBuffer();
   this.updateSettingsControls();
   if(!this.frozen&&this.implementation&&this.fullBlack()&&!this.blackVisible)this.paintBlack(performance.now());
   this.syncOverlay();this.sync();
  });
  this.updateTraceBrightness();
  for(const event of ['input','change'])brightness?.addEventListener(event,()=>{this.updateTraceBrightness();this.sync();});
  lineWidthSelect?.addEventListener('change',()=>this.sync());
  cyclesSelect?.addEventListener('change',()=>{if(!this.frozen)this.resizeBuffers();this.sync();});
  freeze.addEventListener('click',()=>{
   // Do not freeze an intervening black presentation instead of a trace.
   if(!this.frozen&&this.blackVisible&&!this.fullBlack()&&this.implementation){
    this.blackVisible=false;this.blackStarted=null;this.drawWaveform(performance.now(),false);
   }
   this.frozen=!this.frozen;freeze.setAttribute('aria-pressed',String(this.frozen));freeze.textContent=this.frozen?'Frozen':'Freeze';
   if(!this.frozen){this.clearCapture();this.last=-Infinity;this.resetFrameMeter();this.lastRaf=null;this.resizeBuffers();}
   this.sync();
   this.updateClipLight();
  });
  copyWindow?.addEventListener('click',async()=>{
   const trace=this.lastCapture;if(!trace)return;
   try{
    await navigator.clipboard.writeText(JSON.stringify(this.copyCapture(trace)));
    copyWindow.textContent='Copied';clearTimeout(this.copyTimer);
    this.copyTimer=setTimeout(()=>{copyWindow.textContent='Copy window';},1200);
   }catch(error){this.onCopyError('Could not copy the scope window. '+error.message);}
  });
  edgeSelect.addEventListener('change',()=>this.sync());
  independent.addEventListener('change',()=>this.sync());
  windowSelect.addEventListener('change',()=>{this.updateSettingsControls();if(!this.frozen)this.resizeBuffers();this.sync();});
  document.addEventListener('visibilitychange',()=>this.sync());
  this.observer=new IntersectionObserver(([entry])=>{this.visible=entry.isIntersecting;this.sync();},{threshold:.02});
  this.observer.observe(canvas);
  this.resizeObserver=new ResizeObserver(()=>{if(!this.frozen&&this.visible&&!document.hidden){this.resize();if(!this.implementation)this.clear();}});
  this.resizeObserver.observe(canvas);this.updateSettingsControls();this.clear();
 }
 // Expose actual mode-owned data for diagnostics and tests, not extra copies.
 get splitter(){return this.implementation?.splitter??null;}
 get analysers(){return this.implementation?.analysers??[];}
 get libraries(){return this.implementation?.libraries??[];}
 get buffers(){return this.implementation?.buffers??[];}
 resetFrameMeter(){this.fpsStart=null;this.fpsFrames=0;this.drawFps=null;this.nextDraw=null;this.scheduledDraw=null;this.skippedDraws=0;this.lastResult=null;this.lastBlackDuration=null;this.omittedBlackFrames=0;this.overlay?.hide();}
 select(mode){if(!scopeModes.includes(mode)||mode===this.mode)return;this.detach();this.mode=mode;this.last=-Infinity;this.sync();}
 setGraph(audio,source,sourceOutput=0,capture=false){this.detach();this.audio=audio;this.source=source;this.sourceOutput=sourceOutput;this.captureGraph=capture;this.frequencies=[];this.triggerChannel=0;this.sync();}
 setCapture(active){
  if(!this.captureGraph||!!this.capture===active)return;
  this.capture=active?new ScopeSamples(++this.captureSerial):null;
  this.source?.port.postMessage({type:'output-scope-capture',captureId:this.capture?.id??null});
 }
 acceptSamples(packet){if(this.capture&&this.capture.id===packet.captureId)this.capture.append(packet);}
 clearCapture(){this.lastCapture=null;if(this.copyWindow)this.copyWindow.disabled=true;this.updateClipLight();}
 clipLight(){return !this.blackVisible&&!this.overlay.active&&this.lastCapture?.clippedInWindow===true;}
 updateClipLight(){this.onClip(this.clipLight());}
 copyCapture({frame,tracks,clipped,playback,windows,ranges,fresh,rate,settings}){
  const channels=windows.map((window,c)=>({
   channel:c?'R':'L',range:ranges[c],triggered:fresh[c],triggerLevel:window.level,triggerOffsetSamples:window.offset??0,
   samples:Array.from({length:window.count},(_,i)=>{
    const index=window.from+i,outputFrame=frame+index,before=tracks[c][index];
    const position=Number.isFinite(playback.startedAt)?(outputFrame-playback.delayFrames)/rate-playback.startedAt:null;
    return [outputFrame,position>=0?position:null,before,tracks[c+2][index],Math.abs(before)>1,tracks[4][index]===1];
   })
  }));
  return {applicationVersion:playback.version,patch:playback.name,playbackClock:playback.clock,sampleRate:rate,clipLight:this.clipLight(),capturedBlockClipped:clipped,outputVolume:playback.volume,reverbWet:playback.wet,settings,
   columns:['outputFrame','playbackSeconds','preKnee','postKnee','clipped','softClipEnabled'],channels};
 }
 setFrequencies(frequencies,triggerChannel=0){this.frequencies=frequencies;this.triggerChannel=triggerChannel;if(!this.frozen)this.resizeBuffers();}
 cycles(){const n=Number(this.cyclesSelect?.value);return Number.isInteger(n)&&n>0?n:7;}
 windowMs(){return this.windowSelect.value==='auto'?autoScopeMilliseconds(this.frequencies,this.audio?.sampleRate,this.cycles()):Number(this.windowSelect.value)||5;}
 blackFraction(){return Math.min(1,Math.max(0,(Number(this.blackDuration?.value)||0)/100));}
 fullBlack(){return this.presentation==='black'&&this.blackFraction()===1;}
 blackMilliseconds(){return 1000/this.refreshRate*this.blackFraction();}
 updateTraceBrightness(){
  const value=Number(this.brightness?.value??100);
  this.traceColors=scopeTraceColors(value);
  if(this.brightnessValue)this.brightnessValue.textContent=value+'%';
  this.brightness?.setAttribute('aria-valuetext',value+'%');
 }
 updateSettingsControls(){
  const manual=this.windowSelect?.value!=='auto',notBlack=this.presentation!=='black'&&this.presentation!=='overlay';
  if(this.cyclesSelect&&this.cyclesSelect.disabled!==manual)this.cyclesSelect.disabled=manual;
  if(this.blackDuration&&this.blackDuration.disabled!==notBlack)this.blackDuration.disabled=notBlack;
  if(this.blackDurationValue){
   const full=this.fullBlack()||(this.presentation==='overlay'&&this.blackMilliseconds()>=1000/this.refreshRate);
   const value=this.blackMilliseconds().toFixed(3)+' ms'+(full?' · Full black':'');
   if(this.blackDurationValue.textContent!==value){this.blackDurationValue.textContent=value;this.blackDuration?.setAttribute('aria-valuetext',value);}
  }
 }
 syncOverlay(){
  if(this.presentation!=='overlay'||this.frozen||!this.visible||document.hidden||!this.implementation){
   if(this.overlay?.active){this.overlay.hide();this.updateClipLight();}
   return;
  }
  if(this.blackFraction()===1)this.overlay?.hold();
  else this.overlay?.hide();
  this.updateClipLight();
 }
 paintBlack(time){
  const g=this.g;
  g.setTransform(1,0,0,1,0,0);g.globalAlpha=1;g.globalCompositeOperation='source-over';
  g.fillStyle='#000';g.fillRect(0,0,this.canvas.width,this.canvas.height);
  this.blackVisible=true;this.blackStarted=time;
  this.updateClipLight();
 }
 resize(){resizeScopeCanvas(this.canvas,undefined,this.backingResolution!==undefined?this.backingResolution:scopeResolutions[this.resolution]);}
 clear(){if(!this.visible||document.hidden)return;if(this.fullBlack()){this.paintBlack(performance.now());return;}this.blackVisible=false;this.blackStarted=null;if(this.implementation)this.implementation.clear(this.g);else if(this.mode==='original')drawOriginalGrid(this.g);else{this.g.fillStyle='#000';this.g.fillRect(0,0,this.canvas.width,this.canvas.height);}}
 detach(){
  if(this.frame!==null)cancelAnimationFrame(this.frame);this.frame=null;this.resetFrameMeter();
  this.implementation?.dispose();this.implementation=null;this.releaseBackBuffer();this.lastRaf=null;this.displayInterval=null;
  this.setCapture(false);if(!this.frozen)this.clearCapture();
  if(this.autoActive){this.autoActive=false;this.onAutoActive(false);}
 }
 resizeBuffers(){this.implementation?.resize(this.windowMs());}
 sync(){
  if(!this.visible||document.hidden||!this.audio||!this.source){
   this.detach();
   if(!this.frozen){if(!this.visible||document.hidden){if(this.canvas.width!==1)this.canvas.width=1;if(this.canvas.height!==1)this.canvas.height=1;}else{this.resize();this.clear();}}
   this.status.textContent=this.frozen?'Frozen':'';if(!this.frozen){this.rangeLabel.textContent='';this.writeDiag('','');}return;
  }
  if(this.frozen){this.setCapture(false);this.overlay?.hide();if(this.frame!==null)cancelAnimationFrame(this.frame);this.frame=null;if(this.autoActive){this.autoActive=false;this.onAutoActive(false);}this.status.textContent='Frozen';return;}
  try{
   if(!this.implementation){this.resize();const Mode=implementations[this.mode];this.implementation=new Mode(this.audio,this.source,this.sourceOutput);this.resizeBuffers();this.last=-Infinity;}
   this.setCapture(true);
   const auto=this.windowSelect.value==='auto'||(!this.independent.checked&&this.edgeSelect.value!=='free');if(auto!==this.autoActive){this.autoActive=auto;this.onAutoActive(auto);}
   if(this.frame===null)this.frame=requestAnimationFrame(t=>this.tick(t));
  }catch(err){this.detach();this.status.textContent='Scope unavailable: '+err.message;}
 }
 releaseBackBuffer(){if(this.backBuffer){this.backBuffer.width=this.backBuffer.height=1;this.backBuffer=null;this.backContext=null;}}
 writeDiag(timing,channels){
  for(const [el,value] of [[this.diagnosticTiming,timing],[this.diagnosticChannels,channels]])if(el&&el.textContent!==value)el.textContent=value;
 }
 // Presentation only: no changes to sampling, trigger selection or trace
 // geometry. Every method uses the same requestAnimationFrame waveform deadlines.
 renderFrame(settings){
  const g=this.g,w=this.canvas.width,h=this.canvas.height,fullBlack=this.presentation==='black'&&this.fullBlack();
  if(this.presentation==='buffer'||fullBlack){
   if(!this.backBuffer){this.backBuffer=document.createElement('canvas');this.backContext=this.backBuffer.getContext('2d',{alpha:false});}
   resizeScopeCanvas(this.backBuffer,1,[w,h],scopePixelRatio(g));
   const result=this.implementation.render(this.backContext,settings);
   if(fullBlack){if(!this.blackVisible)this.paintBlack(performance.now());}
   else g.drawImage(this.backBuffer,0,0);return result;
  }
  if(this.presentation==='clear')g.clearRect(0,0,w,h);
  if(this.presentation==='opaque'){
   g.setTransform(1,0,0,1,0,0);g.globalAlpha=1;g.globalCompositeOperation='source-over';
   g.fillStyle='#000';g.fillRect(0,0,w,h);
  }
  return this.implementation.render(g,settings);
 }
 diagnostics(result,rate,drawMs,late){
  if(!this.diagnosticTiming&&!this.diagnosticChannels)return;
  const fmt=(v,n=3)=>Number(v.toPrecision(n)).toString();
  const details=result.windows.map((w,c)=>{
   const b=this.buffers[c],nominal=w.span===undefined?w.count:w.span+1;
   // Every sample in the drawn window and in the most recent native
   // window contributes to these measurements, including skipped points.
   let min=Infinity,max=-Infinity,sum=0,liveMin=Infinity,liveMax=-Infinity,liveSum=0;
   for(let i=w.from;i<w.from+w.count;i++){const v=b[i];min=Math.min(min,v);max=Math.max(max,v);sum+=v;}
   for(let i=b.length-nominal;i<b.length;i++){const v=b[i];liveMin=Math.min(liveMin,v);liveMax=Math.max(liveMax,v);liveSum+=v;}
   const lag=(b.length-w.from-w.count)/rate*1000;
   return (c?'R':'L')+' '+w.method+(w.offset!==undefined?' edge fraction '+fmt(w.offset)+' sample @ '+fmt(w.level):'')+
    ' · min/max '+fmt(min,4)+'/'+fmt(max,4)+' · mean '+fmt(sum/w.count,4)+
    ' · latest '+fmt(liveMin,4)+'/'+fmt(liveMax,4)+' μ '+fmt(liveSum/nominal,4)+
    ' · end lag '+fmt(lag)+' ms';
  });
  this.writeDiag('Scope diagnostic · draw '+drawMs.toFixed(2)+' ms · deadline late '+late.toFixed(1)+' ms · missed '+this.skippedDraws+' · context '+this.audio.currentTime?.toFixed(3)+' s' +(this.presentation==='black'?' · black '+(this.fullBlack()?'continuous':(this.lastBlackDuration===null?'—':fmt(this.lastBlackDuration)+' ms')+' · omitted '+this.omittedBlackFrames):this.presentation==='overlay'?' · overlay '+(this.blackFraction()===0?'off':this.blackFraction()===1?'continuous':'requested black '+fmt(this.blackMilliseconds())+' ms · last queued pulse '+(this.lastBlackDuration===null?'—':fmt(this.lastBlackDuration)+' ms')+' · omitted '+this.omittedBlackFrames)+' · callbacks '+(this.displayInterval?fmt(1000/this.displayInterval)+' Hz':'—'):'') ,details.join(' | '));
 }
 // The waveform deadline is identical for every method. Black presentations
 // can only use otherwise-idle rAF callbacks and cannot consume a due slot.
 tick(time){
  this.frame=null;if(!this.implementation||this.frozen||!this.visible||document.hidden)return;
  const interval=1000/this.refreshRate;
  if(this.lastRaf!==null){
   const dt=time-this.lastRaf;
   if(dt>0&&dt<=100)this.displayInterval=this.displayInterval===null?dt:Math.min(dt,this.displayInterval*.85+dt*.15);
  }
  this.lastRaf=time;
  if(this.nextDraw===null)this.nextDraw=time;
  if(time+.25>=this.nextDraw){
   const skipped=Math.max(0,Math.floor((time+.25-this.nextDraw)/interval));
   this.skippedDraws+=skipped;this.scheduledDraw=this.nextDraw+skipped*interval;this.nextDraw=this.scheduledDraw+interval;
   if(!this.fullBlack()){
    if(this.presentation==='black'&&this.lastResult){
     if(this.blackVisible)this.lastBlackDuration=Math.max(0,time-this.blackStarted);
     else{this.lastBlackDuration=0;if(this.blackFraction()>0)this.omittedBlackFrames++;}
    }
    this.blackVisible=false;this.blackStarted=null;
   }
   if(this.presentation==='overlay'){
    if(this.blackFraction()===1)this.overlay?.hold();
    else{
     if(this.lastResult&&this.blackFraction()>0){
      this.lastBlackDuration=this.overlay?.duration??0;
      if(!this.lastBlackDuration)this.omittedBlackFrames++;
     }
     this.overlay?.hide();
    }
   }
   this.drawWaveform(time);
  }else if(this.presentation==='black'&&this.blackFraction()>0&&!this.fullBlack()&&this.lastResult&&!this.blackVisible&&time+this.blackMilliseconds()+.25>=this.nextDraw){
   this.paintBlack(time);
  }else if(this.presentation==='overlay'&&this.blackFraction()>0&&this.blackFraction()<1&&this.lastResult&&!this.overlay?.active&&time+this.blackMilliseconds()+.25>=this.nextDraw){
   // Only use a genuinely spare callback. The pulse ends at the next
   // nominal deadline even if a later callback is stalled or dropped.
   if(this.overlay?.pulse(Math.max(0,this.nextDraw-time),time))this.updateClipLight();
  }
  if(this.implementation)this.frame=requestAnimationFrame(t=>this.tick(t));
 }
 drawWaveform(time,scheduled=true){
  this.last=time;this.resize();
  const rate=this.audio.sampleRate,ms=this.windowMs(),edge=this.edgeSelect.value,independent=this.independent.checked;
  let captured;
  if(this.capture){
   this.implementation.resize(ms);captured=this.capture.read(this.buffers);
   if(!captured)return;
  }
  const begin=performance.now(),result=this.lastResult=this.renderFrame({ms,edge,independent,triggerChannel:this.triggerChannel,range:this.rangeSelect.value,colors:this.traceColors??scopeColors,lineWidthMultiplier:Number(this.lineWidthSelect?.value)||1,captured:!!captured});
  const drawMs=performance.now()-begin,late=scheduled?Math.max(0,begin-this.scheduledDraw):0;
  const {windows,fresh,ranges,fftSize,trace}=result;
  const playback=this.getPlaybackInfo?.();
  if(captured&&playback){
   const clippedInWindow=windows.some(({from,count,offset=0,span=count-1},channel)=>{
    const before=captured.tracks[channel];
    // Fractional triggers retain an extra sample for interpolation.
    const first=from+Math.ceil(offset),last=from+Math.floor(offset+span);
    for(let i=first;i<=last;i++)if(Math.abs(before[i])>1)return true;
    return false;
   });
   this.lastCapture={...captured,clippedInWindow,playback,windows,ranges,fresh,rate,settings:{
    windowMs:ms,edge,independent,mode:this.mode,resolution:this.resolution,range:this.rangeSelect.value,
    frameMethod:this.presentation,refreshRate:this.refreshRate,canvasWidth:this.canvas.width,canvasHeight:this.canvas.height
   }};
   if(this.copyWindow)this.copyWindow.disabled=false;
   this.updateClipLight();
  }
  if(this.playbackLabel&&playback){
   let name=playback.name;
   if(name&&Number.isFinite(playback.startedAt)){
    const positions=windows.map((w,c)=>{
     const frame=captured?captured.frame+w.from+(w.offset??0):this.audio.currentTime*rate-this.buffers[c].length+w.from+(w.offset??0);
     const seconds=(frame-playback.delayFrames)/rate-playback.startedAt;
     return (c?'R ':'L ')+(seconds<0?'before start':seconds.toFixed(3)+' s');
    });
    name+=' · '+positions.join(' · ');
   }
   if(this.playbackLabel.textContent!==name)this.playbackLabel.textContent=name;
   this.playbackLabel.hidden=!name;
  }
  const duration=(windows[0].span===undefined?windows[0].count:windows[0].span+1)/rate,lowest=lowestScopeFrequency(this.frequencies),format=v=>Number(v.toPrecision(3));
  const label='L ±'+format(ranges[0])+' · R ±'+format(ranges[1])+' · '+format(duration*1000)+' ms'+(this.windowSelect.value==='auto'&&Number.isFinite(lowest)?' · '+format(duration*lowest)+' cycles':'');
  if(this.rangeLabel.textContent!==label)this.rangeLabel.textContent=label;
  if(scheduled){
   if(this.fpsStart===null)this.fpsStart=time;
   else{this.fpsFrames++;if(time-this.fpsStart>=1000){this.drawFps=Math.round(1000*this.fpsFrames/(time-this.fpsStart));this.fpsFrames=0;this.fpsStart=time;}}
  }
  const status=(this.drawFps===null?'':this.drawFps+' draw fps / '+this.refreshRate+' target · ')+this.canvas.width+'×'+this.canvas.height+' px · '+rate/1000+' kHz · '+fftSize+' samples · '+trace+(edge==='free'?' · Free run':(independent?'':' · Shared '+(this.triggerChannel?'R':'L'))+windows.map((w,c)=>' · '+(c?'R':'L')+' '+(fresh[c]?'locked':w.method==='flat'?'flat':'unlocked')).join(''));
  if(this.status.textContent!==status)this.status.textContent=status;
  this.diagnostics(result,rate,drawMs,late);
 }
}
