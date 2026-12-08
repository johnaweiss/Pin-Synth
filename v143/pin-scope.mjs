import {scopeWindow,autoScopeMilliseconds,scopeAmplitudeRange,drawOriginalGrid,drawOriginalTrace} from './output-scope.mjs';

/** A bounded history only for an explicitly opened pin monitor. */
export class PinScope {
 constructor(canvas,trigger,status,visible=()=>true){
  this.visible=visible;this.canvas=canvas;this.trigger=trigger;this.status=status;this.history=new Float32Array(32768);this.reset();
  trigger.addEventListener('change',()=>{this.locked=false;this.draw();});
 }
 reset(){this.count=0;this.rate=48000;this.frequency=0;this.locked=false;this.status.textContent='Waiting for signal';this.clear();}
 clear(){if(!this.visible())return;const g=this.canvas.getContext('2d');if(g)drawOriginalGrid(g);}
 accept(samples,rate,frequency){
  this.rate=rate;this.frequency=frequency;
  const length=Math.min(samples.length,this.history.length),keep=Math.min(this.count,this.history.length-length);
  if(keep)this.history.copyWithin(0,this.count-keep,this.count);
  this.history.set(samples.subarray(samples.length-length),keep);this.count=keep+length;
  this.draw();
 }
 draw(){
  if(!this.visible()||this.count<2)return;
  const samples=this.history.subarray(0,this.count),ms=autoScopeMilliseconds([this.frequency],this.rate);
  const window=scopeWindow(samples,this.rate,ms,0,this.trigger.value);
  if(!window.triggered&&this.locked)return;
  const g=this.canvas.getContext('2d');if(!g)return;
  drawOriginalGrid(g);g.strokeStyle='#69eaa4';drawOriginalTrace(g,samples,window,scopeAmplitudeRange(samples,window));
  this.locked=window.triggered;
  this.status.textContent=(Number.isFinite(this.frequency)?this.frequency.toFixed(2)+' Hz · ':'')+(window.count/this.rate*1000).toFixed(1)+' ms'+(window.triggered?'':' · Waiting for edge');
 }
}
