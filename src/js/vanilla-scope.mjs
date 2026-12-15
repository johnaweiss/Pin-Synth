// Restored v121 Vanilla Canvas drawing loop: one vertex per input sample at sample-resolved zoom,
// with the original incremental horizontal coordinate. Float32 input avoids
// byte quantization. This module does not import the Current or Mathias code.
import {scopePixelRatio} from './scope-canvas.mjs';
export function drawVanillaScope(ctx,data,from=0,count=data.length,range=1,offset=0,span=count-1,lineWidthMultiplier=1){
 const {width,height}=ctx.canvas,scale=scopePixelRatio(ctx);
 ctx.lineWidth=1.5*scale*lineWidthMultiplier;
 const sliceWidth=(width-1)/Math.max(1,span),half=height/2,amplitude=(half-Math.max(2*scale,ctx.lineWidth/2))/range;
 ctx.lineCap='round';ctx.lineJoin=count>width?'bevel':'round';
 ctx.beginPath();
 const vertices=Math.min(count,Math.max(1,Math.floor(width))),sampleStep=(count-1)/Math.max(1,vertices-1);
 for(let point=0;point<vertices;point++){
  const i=Math.round(point*sampleStep),x=(i-offset)*sliceWidth,y=half-data[from+i]*amplitude;
  if(point===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
 }
 ctx.stroke();
}
// Independent forward scan: latest adaptive-level crossing or strongest
// directional change. Same trigger policy, not a call into Pin Synth's finder.
export function vanillaWindow(data,rate,ms,edge){
 const reserve=edge==='free'?0:Math.min(Math.trunc(data.length/4),Math.max(1,Math.round(rate*0.03)));
 const count=Math.max(2,Math.min(data.length-reserve,Math.round(ms*rate/1000))),latest=data.length-count;
 const recent={from:latest,count,triggered:false,method:'unlocked'};
 if(edge==='free')return {...recent,triggered:true,method:'free'};
 let variable=false;
 for(let j=data.length-1;j>latest;j--)if(data[j]!==data[latest]){variable=true;break;}
 if(!variable)return {...recent,method:'flat'};
 const first=Math.max(1,latest-Math.max(count,Math.round(rate*0.03))),direction=edge==='falling'?-1:1;
 let min=Infinity,max=-Infinity,best=latest,bestRise=0;
 for(let i=first;i<=latest;i++){
  const before=data[i-1],after=data[i];if(!Number.isFinite(before)||!Number.isFinite(after))continue;
  min=Math.min(min,before,after);max=Math.max(max,before,after);
  const change=direction*(after-before);
  if(change>0&&change>=bestRise){best=i;bestRise=change;}
 }
 if(bestRise===0)return recent;
 const middle=min+(max-min)/2,threshold=(max-min)*.35;
 let last=-1,accepted=-1,candidate=-1,armed=false;
 for(let i=first;i<data.length;i++){
  const before=direction*(data[i-1]-middle),after=direction*(data[i]-middle);
  if(before<=-threshold)armed=true;
  if(i<=latest&&before<=0&&after>0){last=i;candidate=armed?i:-1;}
  if(after<=0)candidate=-1;
  if(candidate!==-1&&after>=threshold){accepted=candidate;candidate=-1;armed=false;}
  if(i>=latest&&candidate===-1)break;
 }
 const index=accepted===-1?last:accepted;
 if(index===-1)return {from:best,count,triggered:true,method:'slope'};
 const offset=Math.max(0,Math.min(1,(middle-data[index-1])/(data[index]-data[index-1])));
 return {from:index-1,count:count+1,span:count-1,offset,triggered:true,method:accepted===-1?'midpoint':'qualified',level:middle};
}
export function vanillaRange(data,w,setting='auto'){
 if(setting!=='auto')return Math.max(.001,Number(setting)||1);
 let peak=0;
 for(let i=w.from+w.count-1;i>=w.from;i--)peak=Math.max(peak,Math.abs(data[i]));
 return peak>1e-12?peak:1;
}
export class VanillaScope {
 constructor(audio,source,output){
  this.audio=audio;this.source=source;this.output=output;this.splitter=audio.createChannelSplitter(2);
  this.analysers=[];this.buffers=[];
  try{source.connect(this.splitter,output);for(let channel=0;channel<2;channel++){const meter=audio.createAnalyser();this.analysers.push(meter);this.splitter.connect(meter,channel);}}
  catch(error){this.dispose();throw error;}
 }
 resize(ms){
  const rate=this.audio.sampleRate,needed=Math.max(2,Math.ceil(ms*rate/1000));let length=512;
  const history=needed+Math.max(needed,Math.ceil(rate*.03));
  while(length<history&&length<32768)length*=2;
  if(this.buffers[0]?.length===length)return;
  this.buffers=[];
  for(const analyser of this.analysers){analyser.fftSize=length;this.buffers.push(new Float32Array(length));}
 }
 clear(ctx){ctx.fillStyle='#000';ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height);}
 drawTrace(ctx,data,w,range,lineWidthMultiplier=1){drawVanillaScope(ctx,data,w.from,w.count,range,w.offset,w.span,lineWidthMultiplier);}
 render(ctx,settings){
  this.resize(settings.ms);
  const {ms,edge,independent,triggerChannel,range,colors,lineWidthMultiplier=1}=settings,rate=this.audio.sampleRate,raw=this.buffers;
  if(!settings.captured){this.analysers[0].getFloatTimeDomainData(raw[0]);this.analysers[1].getFloatTimeDomainData(raw[1]);}
  const linked=independent||edge==='free'?null:vanillaWindow(raw[triggerChannel]||raw[0],rate,ms,edge);
  const windows=[],fresh=[],ranges=[];
  this.clear(ctx);
  for(let channel=0;channel<2;channel++){
   let w=linked||vanillaWindow(raw[channel],rate,ms,edge),data=raw[channel];
   fresh.push(w.triggered);
   const gain=vanillaRange(data,w,range);windows.push(w);ranges.push(gain);
   ctx.strokeStyle=colors[channel];this.drawTrace(ctx,data,w,gain,lineWidthMultiplier);
  }
  return {windows,fresh,ranges,fftSize:raw[0].length,trace:windows[0].count>ctx.canvas.width?'Reduced samples':'All samples'};
 }
 dispose(){
  try{this.source.disconnect(this.splitter,this.output);}catch{}
  try{this.splitter.disconnect();}catch{}
  this.analysers=[];this.buffers=[];this.splitter=null;
 }
}
