import { OutputScope } from './output-scope.mjs';
import Oscilloscope from './vendor/oscilloscope.mjs';

// Experimental modes deliberately retain their own drawing styles. Both use
// a single native analyser (the browser's mono mix), never an inserted node.
export const scopeModes=Object.freeze(['original','vanilla','library']);
export const vanillaFFTSize=1024;
export function drawVanillaScope(ctx,data){
 const {width,height}=ctx.canvas;
 ctx.fillRect(0,0,width,height);
 ctx.beginPath();
 const sliceWidth=width/data.length;
 let x=0;
 for(let i=0;i<data.length;i++){
  const y=(data[i]/128)*height/2;
  if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
  x+=sliceWidth;
 }
 ctx.stroke();
}

export class ScopeComparison{
 constructor({modeSelect,baselinePanel,alternateCanvas,alternateStatus,baseline}){
  this.modeSelect=modeSelect;this.baselinePanel=baselinePanel;this.canvas=alternateCanvas;
  this.status=alternateStatus;this.baseline=new OutputScope(baseline);
  this.mode='original';this.audio=null;this.source=null;this.visible=false;
  this.analyser=null;this.library=null;this.frame=null;this.data=null;
  this.vanillaContext=this.canvas.getContext('2d',{alpha:false});
  modeSelect.addEventListener('change',()=>this.select(modeSelect.value));
  document.addEventListener('visibilitychange',()=>this.sync());
  this.observer=new IntersectionObserver(([entry])=>{this.visible=entry.isIntersecting;this.sync();},{threshold:.02});
  this.observer.observe(alternateCanvas);
  this.resizeObserver=new ResizeObserver(()=>{if(this.mode!=='original'){this.resize();if(!this.analyser)this.clear();}});
  this.resizeObserver.observe(alternateCanvas);
 }
 select(mode){
  if(!scopeModes.includes(mode)||mode===this.mode)return;
  this.detach();this.baseline.setGraph(null,null);
  this.mode=mode;
  this.baselinePanel.hidden=mode!=='original';
  this.canvas.parentElement.hidden=mode==='original';
  this.resize();this.sync();
 }
 setGraph(audio,source){
  this.detach();this.audio=audio;this.source=source;
  if(this.mode==='original')this.baseline.setGraph(audio,source);
  this.sync();
 }
 resize(){
  const r=this.canvas.getBoundingClientRect();
  if(!r.width||!r.height)return;
  const w=Math.max(1,Math.round(this.canvas.clientWidth)),h=Math.max(1,Math.round(this.canvas.clientHeight));
  if(w!==this.canvas.width)this.canvas.width=w;
  if(h!==this.canvas.height)this.canvas.height=h;
  this.style();
 }
 style(){
  const g=this.vanillaContext;
  g.lineWidth=this.mode==='vanilla'?1.5:2;
  g.strokeStyle=this.mode==='vanilla'?'#00ff00':'#ffffff';
  g.fillStyle='#000000';
 }
 clear(){const g=this.vanillaContext;g.fillStyle='#000000';g.fillRect(0,0,this.canvas.width,this.canvas.height);}
 detach(){
  if(this.frame!==null)cancelAnimationFrame(this.frame);this.frame=null;
  this.library?.stop();this.library=null;
  if(this.analyser){try{this.source?.disconnect(this.analyser);}catch{}}
  this.analyser=null;this.data=null;
 }
 sync(){
  if(this.mode==='original'){
   this.detach();
   // The original owns its own visibility/Freeze behavior.
   if(this.baseline.audio!==this.audio||this.baseline.source!==this.source)this.baseline.setGraph(this.audio,this.source);
   return;
  }
  if(!this.visible||document.hidden||!this.audio||!this.source){
   this.detach();this.clear();this.status.textContent=this.audio?'Out of view':'Stopped';return;
  }
  if(this.analyser)return;
  try{
   this.resize();this.clear();
   this.analyser=this.audio.createAnalyser();
   this.source.connect(this.analyser);
   if(this.mode==='vanilla'){
    this.analyser.fftSize=vanillaFFTSize;
    // Same buffer size as the supplied vanilla example.
    this.data=new Uint8Array(this.analyser.frequencyBinCount);
    this.frame=requestAnimationFrame(()=>this.tick());
   }else{
    // Use upstream defaults and its own native animation loop verbatim.
    this.library=new Oscilloscope(this.analyser);
    this.library.animate(this.vanillaContext);
   }
   this.status.textContent='Mono mix · '+this.analyser.fftSize+' FFT size';
  }catch(err){this.detach();this.clear();this.status.textContent='Scope unavailable: '+err.message;}
 }
 tick(){
  this.frame=null;if(!this.analyser||this.mode!=='vanilla')return;
  this.analyser.getByteTimeDomainData(this.data);
  drawVanillaScope(this.vanillaContext,this.data);
  this.frame=requestAnimationFrame(()=>this.tick());
 }
}
