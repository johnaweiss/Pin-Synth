import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {ScopeComparison} from '../v151/scope-comparison.mjs';
import {autoScopeMilliseconds,CurrentScope} from '../v151/output-scope.mjs';
import {VanillaScope} from '../v151/vanilla-scope.mjs';
import {MathiasScope} from '../v151/vendor/oscilloscope.mjs';
const {createCanvas}=createRequire(import.meta.url)('@napi-rs/canvas');
class Node{connect(){}disconnect(){}}
let channel=0;
class Analyser extends Node{
 constructor(){super();this.fftSize=2048;this.channel=channel++;}
 getFloatTimeDomainData(b){for(let i=0;i<b.length;i++)b[i]=.8*Math.sin(i*2*Math.PI*(this.channel?315:250)/48000);}
}
globalThis.window={AudioNode:Node,AnalyserNode:Analyser};
globalThis.document={hidden:false,createElement:()=>createCanvas(1,1)};
globalThis.requestAnimationFrame=()=>1;
const settings={ms:28,edge:'rising',independent:true,triggerChannel:0,range:'1',colors:['#36e88b','#76a8ff']};
function harness(fields){const c=Object.assign(Object.create(ScopeComparison.prototype),{presentation:'direct',refreshRate:24,visible:true,frozen:false,blackVisible:false,blackStarted:null,lastRaf:null,displayInterval:null,backBuffer:null,backContext:null,blackDuration:{value:'0',setAttribute(){}},...fields});c.resetFrameMeter();return c;}
const image=g=>Buffer.from(g.getImageData(0,0,960,300).data);
function black(g){const p=image(g);for(let i=0;i<p.length;i+=4){assert.equal(p[i],0);assert.equal(p[i+1],0);assert.equal(p[i+2],0);assert.equal(p[i+3],255);}}
for(const Mode of [CurrentScope,VanillaScope,MathiasScope]){
 channel=0;const audio={sampleRate:48000,createChannelSplitter:()=>new Node(),createAnalyser:()=>new Analyser()};
 const canvas=createCanvas(960,300),g=canvas.getContext('2d',{alpha:false});
 const c=harness({canvas,g,implementation:new Mode(audio,new Node(),0)});
 c.renderFrame(settings);const r=c.renderFrame(settings),reference=image(g);
 c.presentation='black';c.paintBlack(10);black(g);
 c.blackVisible=false;assert.deepEqual(c.renderFrame(settings),r);assert.deepEqual(image(g),reference);
 c.blackDuration.value='100';c.paintBlack(20);assert.deepEqual(c.renderFrame(settings),r);assert.deepEqual(c.renderFrame(settings),r);black(g);assert.deepEqual(image(c.backContext),reference);
 c.blackDuration.value='0';c.blackVisible=false;c.releaseBackBuffer();assert.deepEqual(c.renderFrame(settings),r);assert.deepEqual(image(g),reference);
 for(const multiplier of [.5,.75,1,1.25,1.5,2,2.5]){
  const options={...settings,lineWidthMultiplier:multiplier};
  c.presentation='direct';const expected=c.renderFrame(options),trace=image(g);
  assert.equal(g.lineWidth,1.5*multiplier);
  c.presentation='black';c.paintBlack(30);black(g);
  c.blackVisible=false;assert.deepEqual(c.renderFrame(options),expected);assert.deepEqual(image(g),trace);
  c.blackDuration.value='100';c.paintBlack(40);
  assert.deepEqual(c.renderFrame(options),expected);black(g);assert.deepEqual(image(c.backContext),trace);
  c.blackDuration.value='0';c.blackVisible=false;c.releaseBackBuffer();
 }
 c.implementation.dispose();
 console.log('PASS',Mode.name,'true opaque blank, identical next waveform; full black renders matching waveform offscreen at every trace width');
}
function run(rate,hz,percent,presentation,{gap=false,jitter=false}={}){
 const drawn=[],blanks=[],events=[];
 const c=harness({presentation,refreshRate:rate,implementation:{},blackDuration:{value:String(percent)},drawWaveform(t){drawn.push(t);this.lastResult={};events.push(['wave',t]);if(this.fullBlack()&&!this.blackVisible)this.paintBlack(t);},paintBlack(t){this.blackVisible=true;this.blackStarted=t;blanks.push(t);events.push(['black',t]);}});
 for(let i=0;i<=hz*10;i++){
  if(gap&&i>hz*3&&i<hz*3+hz*.3)continue;
  c.tick(i*1000/hz+(jitter&&i>0?Math.sin(i*1.71)*.6:0));
 }
 return {drawn,blanks,events,c};
}
let comparisons=0;
for(const rate of [3,11,24])for(const hz of [30,60,75,90,120,144])for(const percent of [0,25,50,99,100])for(const scenario of [{},{gap:true},{jitter:true}]){
 const direct=run(rate,hz,percent,'direct',scenario),b=run(rate,hz,percent,'black',scenario);
 assert.deepEqual(b.drawn,direct.drawn,'Black must never change waveform deadlines');
 assert.equal(b.c.skippedDraws,direct.c.skippedDraws);
 if(percent===100){assert.equal(b.blanks.length,1);assert.equal(b.c.blackVisible,true);}
 else{
  for(let i=1;i<b.events.length;i++)if(b.events[i][0]==='black'){assert.equal(b.events[i-1][0],'wave');assert.ok(b.events[i][1]>b.events[i-1][1]);}
  if(hz>=2*rate&&!scenario.gap&&!scenario.jitter)assert.equal(b.c.omittedBlackFrames,0,'Enough refreshes for every blank');
 }
 comparisons++;
}
for(const rate of [3,11,24]){
 const c=harness({presentation:'black',refreshRate:rate,displayInterval:1000/60,cyclesSelect:{value:'7'},windowSelect:{value:'auto'},audio:{sampleRate:48000},frequencies:[250]});
 assert.ok(Math.abs(c.blackMilliseconds()-1000/60)<1e-9);
 c.blackDuration.value='100';assert.equal(c.blackMilliseconds(),1000/rate);
 c.blackDuration.value='50';assert.ok(Math.abs(c.blackMilliseconds()-(1000/60+1000/rate)/2)<1e-9);
 assert.equal(c.windowMs(),28);c.cyclesSelect.value='3';assert.equal(c.windowMs(),12);c.updateSettingsControls();assert.equal(c.cyclesSelect.disabled,false);assert.equal(c.blackDuration.disabled,false);
 c.windowSelect.value='50';c.updateSettingsControls();assert.equal(c.cyclesSelect.disabled,true);assert.equal(c.windowMs(),50);
 c.presentation='direct';c.updateSettingsControls();assert.equal(c.blackDuration.disabled,true);
}
assert.equal(autoScopeMilliseconds([.1],48000,32),500);
console.log('PASS',comparisons,'simulated cadence comparisons (3/11/24 FPS; 30–144 Hz; stable, jitter, gaps), controls and endpoints');
