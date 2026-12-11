import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {CurrentScope,scopeWindow,scopeAmplitudeRange} from '../src/js/output-scope.mjs';
import {VanillaScope,vanillaWindow,vanillaRange} from '../src/js/vanilla-scope.mjs';
import {MathiasScope,mathiasWindow,mathiasRange} from '../src/js/vendor/oscilloscope.mjs';
import {ScopeComparison,scopeTraceColors} from '../src/js/scope-comparison.mjs';
import {resizeScopeCanvas,scopePixelRatio} from '../src/js/scope-canvas.mjs';
const {createCanvas}=createRequire(import.meta.url)('@napi-rs/canvas');
class Node{connect(){}disconnect(){}}
let signals=[],channel=0;
class Analyser extends Node{
 constructor(){super();this.fftSize=2048;this.channel=channel++;}
 getFloatTimeDomainData(a){const gen=signals[this.channel];for(let i=0;i<a.length;i++)a[i]=gen(i,a.length);}
}
globalThis.window={AudioNode:Node,AnalyserNode:Analyser};
globalThis.document={createElement:tag=>{assert.equal(tag,'canvas');return createCanvas(1,1);}};
const tone=(i)=>.6*Math.sin(i*2*Math.PI*250/48000),flat=()=>0,dc=()=>.25;
const graph={sampleRate:48000,createAnalyser:()=>new Analyser(),createChannelSplitter:()=>new Node()};
const settings={ms:28,edge:'rising',independent:true,triggerChannel:0,range:'auto',colors:['#36e88b','#76a8ff']};
const pixels=g=>Buffer.from(g.getImageData(0,0,960,300).data);
let checks=0;
for(const [C,find,range] of [[CurrentScope,scopeWindow,scopeAmplitudeRange],[VanillaScope,vanillaWindow,vanillaRange],[MathiasScope,mathiasWindow,mathiasRange]]){
 channel=0;const scope=new C(graph,new Node(),0),canvas=createCanvas(960,300),g=canvas.getContext('2d',{alpha:false}),present={canvas,g,implementation:scope,releaseBackBuffer:ScopeComparison.prototype.releaseBackBuffer};
 const render=(method,s)=>{present.presentation=method;return ScopeComparison.prototype.renderFrame.call(present,s??settings);};
 // Truthful geometry at both sub-sample and reduced-sample zoom.
 for(const ms of [2.258,28,500]){
  signals=[i=>.4*Math.sin(i*2*Math.PI*7200/48000),tone];
  scope.render(g,{...settings,ms});
  const raw=scope.buffers[0],w=find(raw,48000,ms,'rising'),r=range(raw,w,'auto'),pts=[];
  const ctx={canvas:{width:960,height:300},beginPath(){},moveTo(x,y){pts.push([x,y]);},lineTo(x,y){pts.push([x,y]);},stroke(){}};
  scope.drawTrace(ctx,raw,w,r);
  assert.ok(pts.length<=960);
  const dx=959/(w.span??(w.count-1));
  for(const [x,y] of pts){const i=Math.round(x/dx+(w.offset??0));assert.ok(i>=0&&i<w.count);assert.ok(Math.abs(x-(i-(w.offset??0))*dx)<1e-7);assert.ok(Math.abs(y-(150-raw[w.from+i]*148/r))<1e-7);}
  const reference=pts.slice();assert.equal(ctx.lineWidth,1.5);
  for(const multiplier of [.5,.75,1,1.25,1.5,2,2.5,3,3.5,4,4.5,5]){
   pts.length=0;scope.drawTrace(ctx,raw,w,r,multiplier);
   assert.equal(ctx.lineWidth,1.5*multiplier);
   if(multiplier<=2.5)assert.deepEqual(pts,reference);
   else {
    // Only stroke padding may alter the vertical affine scale; every
    // x position and sample value must match the baseline.
    assert.equal(pts.length,reference.length);
    const gain=(150-Math.max(2,ctx.lineWidth/2))/r;
    for(let j=0;j<pts.length;j++){
     const [x,y]=pts[j],i=Math.round(x/dx+(w.offset??0));
     assert.equal(x,reference[j][0]);
     assert.ok(Math.abs(y-(150-raw[w.from+i]*gain))<1e-7);
     assert.ok(y>=ctx.lineWidth/2-1e-7&&y<=300-ctx.lineWidth/2+1e-7);
    }
   }checks++;
  }
  checks++;
 }
 // Full-scale endpoints at maximum width: the entire vertical stroke fits
 // in the canvas and the original range and time coordinates are unchanged.
 {
  const pts=[],ctx={canvas:{width:960,height:300},beginPath(){},moveTo(x,y){pts.push([x,y]);},lineTo(x,y){pts.push([x,y]);},stroke(){}},raw=Float32Array.of(1,0,-1);
  scope.drawTrace(ctx,raw,{from:0,count:3},1,5);
  assert.equal(ctx.lineWidth,7.5);assert.deepEqual(pts,[[0,3.75],[479.5,150],[959,296.25]]);checks++;
 }
 // Exact silence and a real DC signal must replace a previous sound,
 // even when older data in the current analyser history still has edges.
 signals=[tone,tone];render('direct');
 signals=[tone,(i,n)=>i<n-1344?tone(i):0];let r=render('direct');assert.equal(r.windows[1].method,'flat');assert.equal(r.ranges[1],1);checks++;
 signals=[flat,dc];for(let i=0;i<120;i++){r=render('direct');assert.ok(r.windows.every(w=>w.method==='flat'));assert.deepEqual(r.ranges,[1,.25]);}
 checks++;
 signals=[flat,flat];r=render('direct',{...settings,independent:false});assert.ok(r.windows.every(w=>w.method==='flat'));assert.deepEqual(r.ranges,[1,1]);checks++;
 // Pixels, not a guessed visual: all presentation modes must produce the
 // same completed image after a different preceding waveform.
 signals=[tone,dc];render('direct');const target=pixels(g);
 for(const mode of ['direct','buffer','clear','opaque']){
  signals=[i=>.5*Math.cos(i*2*Math.PI*377/48000),i=>.35*Math.sin(i*2*Math.PI*997/48000)];render(mode);
  assert.notDeepEqual(pixels(g),target);
  signals=[tone,dc];render(mode);assert.deepEqual(pixels(g),target, C.name+' '+mode+' must completely replace old pixels');
  checks++;
 }
 // Real native raster confirms the stroke-width and required padding changes,
 // with identical signal result and completed images across presentation methods.
 signals=[tone,dc];const baseline=render('direct'),defaultPixels=pixels(g);
 for(const multiplier of [.5,.75,1,1.25,1.5,2,2.5,3,3.5,4,4.5,5]){
  const options={...settings,lineWidthMultiplier:multiplier};
  assert.deepEqual(render('direct',options),baseline);
  const ref=pixels(g);
  if(multiplier===1)assert.deepEqual(ref,defaultPixels);else assert.notDeepEqual(ref,defaultPixels);
  for(const method of ['buffer','clear','opaque']){
   assert.deepEqual(render(method,options),baseline);assert.deepEqual(pixels(g),ref);checks++;
  }
 }
 // Brightness alters actual raster values without changing signal data or
 // the completed image between presentation methods, including the overlay.
 signals=[tone,dc];const colorBaseline=render('direct'),normal=pixels(g);
 let previous=-1;
 for(const value of [0,50,100,150,200]){
  const options={...settings,colors:scopeTraceColors(value)};
  assert.deepEqual(render('direct',options),colorBaseline);
  const reference=pixels(g),total=reference.reduce((sum,v,i)=>sum+(i%4===3?0:v),0);
  assert.ok(total>previous);previous=total;
  if(value===100)assert.deepEqual(reference,normal);
  for(const method of ['buffer','clear','opaque','overlay']){
   assert.deepEqual(render(method,options),colorBaseline);
   assert.deepEqual(pixels(g),reference);checks++;
  }
 }
 // Native backing size follows a device-pixel ratio, but all presentation
 // methods must use identical scale and PCM-derived geometry at that size.
 canvas.clientWidth=600;canvas.clientHeight=200;
 for(const dpr of [1,1.5,2]){
  resizeScopeCanvas(canvas,dpr);
  assert.equal(canvas.width,600*dpr);assert.equal(canvas.height,200*dpr);
  assert.equal(scopePixelRatio(g),dpr);
  assert.deepEqual(render('direct'),colorBaseline);
  const capture=()=>Buffer.from(g.getImageData(0,0,canvas.width,canvas.height).data);
  const reference=capture();assert.equal(g.lineWidth,1.5*dpr);
  for(const method of ['buffer','clear','opaque','overlay']){
   assert.deepEqual(render(method),colorBaseline);
   assert.deepEqual(capture(),reference, C.name+' '+method+' native scale '+dpr);
   checks++;
  }
 }
 present.releaseBackBuffer();scope.dispose();assert.equal(scope.buffers.length,0);
 // An omitted narrow peak still informs auto range, not geometry.
 const raw=new Float32Array(24000);raw[1]=.9;raw[50]=.1;const w={from:0,count:raw.length};assert.ok(Math.abs(range(raw,w)-.9)<1e-7);checks++;
 console.log('PASS',C.name,'real retained sample vertices, fractional time, live flat/zero/DC, 120 misses, four presentation methods, full-window auto range');
}
console.log(checks+' live-scope checks; native Skia Canvas raster, not browser compositor');
