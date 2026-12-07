/** Low-cost, display-only oscilloscope. The native analyser is a parallel
 * observation branch; no nodes are inserted in the actual audio path. */
export function scopeWindow(samples,rate,milliseconds){
 const count=Math.max(2,Math.min(samples.length,Math.round(rate*milliseconds/1000)));
 const latest=samples.length-count;
 // Find a rising zero crossing shortly before the newest available window.
 // A bound keeps a slowly changing or DC waveform from searching old audio.
 const first=Math.max(1,latest-Math.round(rate*.03));
 let from=latest;
 for(let i=latest;i>=first;i--)if(samples[i-1]<=0&&samples[i]>0){from=i;break;}
 return {from,count};
}
export function scopeAmplitudeRange(samples,from,count,setting='auto',other=null){
 if(setting!=='auto')return Math.max(.001,Number(setting)||1);
 let peak=0;for(let i=from;i<from+count;i++)peak=Math.max(peak,Math.abs(samples[i]),other?Math.abs(other[i]):0);
 if(peak<1e-7)return 1;
 return [.005,.01,.02,.05,.1,.2,.5,1].find(r=>r>=peak*1.15)??Math.max(1,Math.ceil(peak*1.15));
}
export class OutputScope{
 constructor({panel,canvas,enabled,freeze,channel,windowSelect,rangeSelect,rangeLabel,status}){
  this.panel=panel;this.canvas=canvas;this.enabled=enabled;this.channel=channel;this.windowSelect=windowSelect;this.rangeSelect=rangeSelect;this.rangeLabel=rangeLabel;this.status=status;
  this.audio=null;this.source=null;this.analyser=null;this.splitter=null;this.samples=null;this.frame=null;this.visible=false;this.last=-Infinity;this.channelIndex=-1;
  this.enabled.addEventListener('change',()=>this.sync());
  freeze.addEventListener('click',()=>{this.enabled.checked=!this.enabled.checked;freeze.setAttribute('aria-pressed',String(!this.enabled.checked));freeze.textContent=this.enabled.checked?'Freeze':'Resume';this.sync();});
  this.channel.addEventListener('change',()=>{this.detach();this.sync();});
  this.windowSelect.addEventListener('change',()=>{this.last=-Infinity;if(!this.analyser&&this.enabled.checked)this.draw();});
  this.rangeSelect.addEventListener('change',()=>{this.last=-Infinity;if(!this.analyser&&this.enabled.checked)this.draw();});
  document.addEventListener('visibilitychange',()=>this.sync());
  this.observer=new IntersectionObserver(([entry])=>{this.visible=entry.isIntersecting;this.sync();},{threshold:0.02});
  this.observer.observe(canvas);
  this.draw();
 }
 setGraph(audio,source){this.detach();this.audio=audio;this.source=source;this.sync();}
 detach(){
  if(this.frame!==null)cancelAnimationFrame(this.frame);this.frame=null;
  if(this.splitter){try{this.source?.disconnect(this.splitter);}catch{}try{this.splitter.disconnect();}catch{}}
  this.analyser=null;this.rightAnalyser=null;this.rightSamples=null;this.splitter=null;this.samples=null;this.channelIndex=-1;
 }
 sync(){
  const active=this.visible&&!document.hidden&&this.enabled.checked&&this.audio&&this.source;
  if(!active){
   this.detach();this.status.textContent=!this.enabled.checked?'Frozen':!this.audio?'Stopped':'Out of view';
   if(this.enabled.checked&&this.visible&&!this.audio)this.draw();
   return;
  }
  if(!this.analyser){
   try{
    const analyser=this.audio.createAnalyser(),splitter=this.audio.createChannelSplitter(2);
    analyser.fftSize=Math.min(32768,2**Math.ceil(Math.log2(Math.max(2048,this.audio.sampleRate*.13))));this.analyser=analyser;this.splitter=splitter;
    this.samples=new Float32Array(analyser.fftSize);this.channelIndex=this.channel.value==='both'?0:Number(this.channel.value)===1?1:0;
    this.source.connect(splitter);splitter.connect(analyser,this.channelIndex);
    if(this.channel.value==='both'){this.rightAnalyser=this.audio.createAnalyser();this.rightAnalyser.fftSize=analyser.fftSize;this.rightSamples=new Float32Array(analyser.fftSize);splitter.connect(this.rightAnalyser,1);}
    this.last=-Infinity;
   }catch{this.detach();this.status.textContent='Scope unavailable';return;}
  }
  this.status.textContent=Math.round(this.audio.sampleRate/100)/10+' kHz';
  if(this.frame===null)this.frame=requestAnimationFrame(t=>this.tick(t));
 }
 tick(time){
  this.frame=null;if(!this.analyser)return;
  // A bounded 25 fps display, not per-audio-block UI messages.
  if(time-this.last>=40){this.last=time;this.analyser.getFloatTimeDomainData(this.samples);this.rightAnalyser?.getFloatTimeDomainData(this.rightSamples);const trigger=this.rightSamples&&!this.samples.some(v=>Math.abs(v)>1e-5)?this.rightSamples:this.samples;const {from,count}=scopeWindow(trigger,this.audio.sampleRate,Number(this.windowSelect.value)||5);this.draw(this.samples,from,count,this.rightSamples);}
  if(this.analyser)this.frame=requestAnimationFrame(t=>this.tick(t));
 }
 draw(samples=null,from=0,count=0,right=null){
  const c=this.canvas,rect=c.getBoundingClientRect(),dpr=Math.min(2,globalThis.devicePixelRatio||1);
  const w=Math.max(1,Math.round((rect.width||320)*dpr)),h=Math.max(1,Math.round((rect.height||150)*dpr));
  if(c.width!==w)c.width=w;if(c.height!==h)c.height=h;
  const g=c.getContext('2d');if(!g)return;
  const css=getComputedStyle(this.panel),color=k=>css.getPropertyValue(k).trim();
  g.clearRect(0,0,w,h);g.strokeStyle=color('--muted')||'#7c9290';g.globalAlpha=.24;g.lineWidth=dpr;
  g.beginPath();for(let i=0;i<=8;i++){const x=.5+i*(w-1)/8;g.moveTo(x,0);g.lineTo(x,h);}for(let i=0;i<=4;i++){const y=.5+i*(h-1)/4;g.moveTo(0,y);g.lineTo(w,y);}g.stroke();
  g.globalAlpha=1;g.strokeStyle=color('--accent')||'#40ac86';g.lineWidth=1.5*dpr;
  const range=scopeAmplitudeRange(samples,from,count,this.rangeSelect.value,right);
  const label='±'+range+' · auto trigger';if(this.rangeLabel.textContent!==label)this.rangeLabel.textContent=label;
  const trace=(samples,stroke)=>{g.strokeStyle=stroke;g.beginPath();const y=v=>h/2-Math.max(-1,Math.min(1,v/range))*(h/2-2*dpr);
  if(!samples){g.moveTo(0,y(0));g.lineTo(w,y(0));}
  else if(count<=w*2){
   for(let i=0;i<count;i++){const x=i*(w-1)/(count-1),sy=y(samples[from+i]);if(i)g.lineTo(x,sy);else g.moveTo(x,sy);}
  }else{
   // Preserve short peaks at longer time windows rather than aliasing a
   // lone sample per pixel. Each column displays its true min/max.
   for(let x=0;x<w;x++){let lo=Infinity,hi=-Infinity;const start=from+Math.floor(x*count/w),end=from+Math.floor((x+1)*count/w);for(let i=start;i<end;i++){const v=samples[i];lo=Math.min(lo,v);hi=Math.max(hi,v);}g.moveTo(x,y(lo));g.lineTo(x,y(hi));}
  }
  g.stroke();};trace(samples,this.channel.value==='1'?'#76a8ff':color('--accent')||'#40ac86');if(right){trace(right,'#76a8ff');g.font=(10*dpr)+'px sans-serif';g.fillStyle=color('--accent')||'#40ac86';g.fillText('L',5*dpr,12*dpr);g.fillStyle='#76a8ff';g.fillText('R',19*dpr,12*dpr);}
 }
}
