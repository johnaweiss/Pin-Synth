import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {CurrentScope,scopeWindow,scopeAmplitudeRange} from '../v152/output-scope.mjs';
import {VanillaScope,vanillaWindow,vanillaRange} from '../v152/vanilla-scope.mjs';
import {MathiasScope,mathiasWindow,mathiasRange} from '../v152/vendor/oscilloscope.mjs';
import {ScopeComparison} from '../v152/scope-comparison.mjs';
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
  for(const multiplier of [.5,.75,1,1.25,1.5,2,2.5]){
   pts.length=0;scope.drawTrace(ctx,raw,w,r,multiplier);
   assert.equal(ctx.lineWidth,1.5*multiplier);assert.deepEqual(pts,reference);checks++;
  }
  checks++;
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
 // Real native raster confirms each multiplier changes visible width only,
 // with identical signal result and completed images across presentation methods.
 signals=[tone,dc];const baseline=render('direct'),defaultPixels=pixels(g);
 for(const multiplier of [.5,.75,1,1.25,1.5,2,2.5]){
  const options={...settings,lineWidthMultiplier:multiplier};
  assert.deepEqual(render('direct',options),baseline);
  const ref=pixels(g);
  if(multiplier===1)assert.deepEqual(ref,defaultPixels);else assert.notDeepEqual(ref,defaultPixels);
  for(const method of ['buffer','clear','opaque']){
   assert.deepEqual(render(method,options),baseline);assert.deepEqual(pixels(g),ref);checks++;
  }
 }
 present.releaseBackBuffer();scope.dispose();assert.equal(scope.buffers.length,0);
 // An omitted narrow peak still informs auto range, not geometry.
 const raw=new Float32Array(24000);raw[1]=.9;raw[50]=.1;const w={from:0,count:raw.length};assert.ok(Math.abs(range(raw,w)-.9)<1e-7);checks++;
 console.log('PASS',C.name,'real retained sample vertices, fractional time, live flat/zero/DC, 120 misses, four presentation methods, full-window auto range');
}
console.log(checks+' live-scope checks; native Skia Canvas raster, not browser compositor');
