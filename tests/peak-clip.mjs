// Exercise the synth branches and the actual shared output processor.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createTopology,topologyStamp} from '../src/js/topology-v103.mjs';
import {parseIni} from '../src/js/model.mjs';
import {outputClipLookaheadFrames} from '../src/js/engine-outputs.mjs';

const config=parseIni(readFileSync(new URL('../src/config.ini',import.meta.url),'utf8'));
globalThis.sampleRate=48000;
globalThis.currentFrame=0;
const processors={};
globalThis.AudioWorkletProcessor=class{
 constructor(){this.messages=[];this.port={postMessage:m=>this.messages.push(m),onmessage:null};}
};
globalThis.registerProcessor=(name,processor)=>{processors[name]=processor;};
await import('../src/js/engine.mjs');
const Engine=processors['patch-matrix'],OutputStage=processors['patch-output-stage'];
const topology=createTopology(2,0);
const hold={delay:0,attack:0,sustain:0,startLevel:1,level:1,release:null,endLevel:1,enabled:false};
const pins=[{source:0,pan:-1},{source:4,pan:1}].map(pin=>({...pin,row:topology.output,gain:1,ampEnv:hold}));
const patch={_id:'output-check',name:'Output check',topology:topologyStamp(topology),frequency:[250,250],pins,masterEnv:hold,sourceEnvs:[hold,hold]};
const pair=(length=128)=>[new Float32Array(length),new Float32Array(length)];
const send=(worklet,data)=>worklet.port.onmessage({data});
const activity=worklet=>worklet.messages.filter(m=>m.type==='output-clip-activity').map(m=>m.active);
const hardBound=value=>Math.max(-1,Math.min(1,value));
const lookahead=outputClipLookaheadFrames(sampleRate);
function engine(factor=1,volume=1){
 return new Engine({processorOptions:{...patch,frequencies:patch.frequency,volume,wet:0,decay:1.2,
  oversampling:factor,modulation:config.modulation}});
}

function renderStage(stage,input){
 const rendered=pair(input[0].length+lookahead);
 for(let blockStart=0;blockStart<rendered[0].length;blockStart+=128){
  globalThis.currentFrame=blockStart;
  const block=rendered.map(channel=>channel.subarray(blockStart,blockStart+128));
  stage.process([input.map(channel=>channel.subarray(blockStart,blockStart+128))],[block]);
 }
 return rendered.map(channel=>channel.subarray(lookahead));
}

{
 // The second Shoe capture has a 9-sample dip between clipped crests.
 const input=pair(512);
 const dip=[.99749994,.93322194,.88631904,.85677153,.84436649,
  .84940207,.87280148,.91647279,.98364902];
 input[1].fill(1.25,115,127);
 input[1].set(dip,127);
 input[1].fill(1.25,136,201);
 input[0].set(input[1].map(sample=>-sample));
 const [left,right]=renderStage(new OutputStage(),input);
 const valley=131;
 assert.equal(right[valley],input[1][valley],'neighboring crests meet at the source valley');
 assert.ok(Math.abs(right[valley+1]-right[valley])<.04,'the rising shoulder joins the valley smoothly');
 assert.ok(Math.abs(right[valley-1]-right[valley])<.04,'the falling shoulder joins the valley smoothly');
 assert.ok(left.every((sample,i)=>sample===-right[i]),'negative crests use the same curve');
}

{
 const input=pair(512);
 // Tail of the long subthreshold dip from the first Shoe capture.
 const tail=[.34919313,.33273527,.31525373,.29671279,.27696353,.38370058,.85204315];
 input[1].fill(1.25,0,150);
 input[1].set(Float32Array.from({length:18},(_,i)=>.88-i*.028),150);
 input[1].set(tail,168);
 input[1].fill(1.25,175,182);
 const [,right]=renderStage(new OutputStage(),input);
 assert.equal(right[172],input[1][172],'the falling shoulder returns to the deep valley');
 assert.ok(Math.abs(right[172]-right[171])<.04,'Soft clip does not introduce a drop at the valley');
}

{
 const input=pair(1024);
 input[0].set([.4,1.2,1.5,.3],85);input[1].set([-.6,-1.1,-2,-.4],91);
 const capture=new OutputStage();send(capture,{type:'output-scope-capture',captureId:1});
 const output=renderStage(capture,input);
 assert.deepEqual(output,renderStage(new OutputStage(),input),'capturing does not alter speaker samples');
 const packets=capture.messages.filter(message=>message.type==='output-scope-samples');
 let found=0;
 for(const {frame,count,samples} of packets)for(let i=0;i<count;i++){
  const index=frame+i-lookahead;if(index<0||index>=input[0].length)continue;
  for(let c=0;c<2;c++){
   if(Math.abs(samples[i*5+c])>1)found++;
   assert.equal(samples[i*5+c],input[c][index]);
   assert.equal(samples[i*5+c+2],output[c][index]);
  }
 }
 assert.equal(found,4,'the captured pre-knee samples identify individual overloaded points');
}

{
 const fullScale=Float32Array.from({length:400},(_,i)=>Math.sin(i*Math.PI/48));
 const input=[fullScale,fullScale.map(sample=>-sample)];
 const stage=new OutputStage();
 const output=renderStage(stage,input);
 assert.ok(output.every((channel,k)=>channel.every((sample,i)=>sample===input[k][i])));
 assert.deepEqual(activity(stage),[]);
 console.log('PASS exact stereo waveform preservation and no CLIP light at a full-scale peak');
}
{
 const input=pair(384);
 input[0].set([1,.5,.998,1.06,.998,-1],125);
 input[0].set([-1,-.5,-.998,-1.06,-.998,1],248);
 input[1].fill(.999);
 const clean=()=>new OutputStage({processorOptions:{softClip:false}});
 const stage=new OutputStage(),bypassed=clean();
 const rounded=renderStage(stage,input),bounded=renderStage(bypassed,input);
 assert.ok(bounded.every((channel,k)=>channel.every((sample,i)=>sample===hardBound(input[k][i]))));
 for(let i=0;i<input[0].length;i++){
  const value=rounded[0][i],bound=bounded[0][i];
  if(i<113||i>143&&i<236||i>266)assert.equal(value,bound);
  assert.equal(rounded[1][i],input[1][i]);
 }
 assert.deepEqual(activity(stage),[true,false]);
 assert.deepEqual(activity(bypassed),[true,false]);
 send(stage,{type:'output-soft-clip',enabled:false});
 globalThis.currentFrame=512;
 stage.process([pair().map(channel=>channel.fill(-1.1))],[pair()]);
 assert.equal(activity(stage).at(-1),true);
 globalThis.currentFrame=640;
 stage.process([], [pair()]);
 assert.equal(activity(stage).at(-1),false);
 console.log('PASS bounded output, rounded shoulders across block boundaries, isolated stereo channels, and CLIP in either switch position');
}

{
 const input=pair(512);
 input[0].set([.4,.55,.7,.85,1,1.15,1.3,1.45,1.45,1.45,1.3,1.15,1,.85,.7,.55,.4],120);
 input[0][109]=input[0][147]=.3;
 input[1].set(input[0].map(sample=>-sample));
 const [rounded,negative]=renderStage(new OutputStage(),input);
 const maxBend=(signal,start)=>Math.max(...Array.from({length:7},(_,i)=>{
  const k=start+i;return Math.abs(signal[k+1]-2*signal[k]+signal[k-1]);
 }));
 const hard=input[0].map(hardBound);
 for(const corner of [124,132]){
  assert.ok(1-rounded[corner]>.09,'soft clipping must materially round a driven corner');
  assert.ok(maxBend(rounded,corner-3)<maxBend(hard,corner-3)*.75,'the slope must change gradually on both sides of the plateau');
 }
 assert.ok(rounded[128]>=rounded[124]&&rounded[128]>=rounded[132]);
 assert.equal(rounded[109],input[0][109]);
 assert.equal(rounded[147],input[0][147]);
 assert.ok(rounded.every((sample,i)=>sample===-negative[i]));
}

{
 const input=pair(256);
 input[0].set(Float32Array.from({length:64},(_,i)=>2.4*Math.sin(i*Math.PI/32)),64);
 input[1].set(input[0].map(sample=>-sample));
 const [rounded,negative]=renderStage(new OutputStage(),input);
 const peak=80;
 assert.ok(input[0][peak-3]>1&&input[0][peak+3]>1);
 assert.ok(rounded[peak]<=1&&rounded[peak]>rounded[peak-3]&&rounded[peak]>rounded[peak+3]);
 assert.ok(rounded.every((sample,i)=>sample===-negative[i]));
 const greaterOverload=input.map(channel=>channel.map(sample=>Math.abs(sample)>1?sample*10:sample));
 assert.deepEqual(renderStage(new OutputStage(),greaterOverload),[rounded,negative]);
}

{
 const input=pair(128);
 input[0].set([.52,-.50],60);
 input[0].set([.99,1.17,1.4,1.1,.9],79);
 const [rounded]=renderStage(new OutputStage(),input);
 assert.equal(rounded[60],input[0][60],'rounding stays near the overload');
 assert.equal(rounded[61],input[0][61]);
}

for(const frequency of [100,10000]){
 const input=pair(4800);
 input[0].set(Float32Array.from({length:4800},(_,i)=>1.5*Math.sin(2*Math.PI*frequency*i/sampleRate)));
 input[1].set(input[0].map(sample=>-sample));
 const [rounded,negative]=renderStage(new OutputStage(),input);
 // No multi-sample flat cap in either the slow or fast periodic signal.
 assert.ok(rounded.every((sample,i)=>Math.abs(sample)!==1||rounded[i+1]!==sample));
 assert.ok(rounded.every((sample,i)=>sample===-negative[i]));
 assert.ok(rounded.some((sample,i)=>sample!==hardBound(input[0][i])));
}

{
 const input=pair(128);
 input[0].set([.4,.55,.7,.9,1.2,1.2,1.2,1.2,.9,.7,.55,.4],40);
 const [rounded]=renderStage(new OutputStage(),input);
 for(let i=0;i<6;i++)assert.equal(rounded[40+i],rounded[51-i]);
}

{
 const input=pair(128);
 input[0].fill(1.4,25,75);input[0][50]=.99;
 const [rounded]=renderStage(new OutputStage(),input);
 assert.ok(rounded[49]-rounded[50]<.15,'the curve preserves a shallow notch without a deep dip');
 assert.ok(Math.abs(rounded[49]-rounded[51])<.001);
}

{
 globalThis.currentFrame=0;
 const e=engine(),bus=e.buses[0],pin=e.routes[topology.output][0];
 e.level=1;e.stepVolume=2;pin.gain=pin.target=1;pin.left=pin.leftTarget=1;pin.signal=.75;
 e.mixBus(bus,1,false,0);
 assert.equal(bus.internalDry,1.5);
 assert.equal(e.outputBus(bus,1.5,1.5,false,0,1),1.5);
 assert.equal(e.outputBus(bus,-1.5,-1.5,true,1,1),1.5);
 assert.equal(e.outputBus(bus,-1.5,-1.5,false,.5,1),0);
 assert.equal(e.outputBus(bus,-1.5,-1.5,false,0,1),-1.5);
 console.log('PASS boosted steps pass audio above full scale to the shared output; de-click preserves both endpoints');
}

for(const factor of [1,2,4,8]){
 globalThis.currentFrame=0;
 const matrix=engine(factor,.4),sequence=engine(factor,.31),stage=new OutputStage();
 send(matrix,{type:'matrix-start',patch,id:1});
 send(sequence,{type:'sequence-config',tempo:60,masterPitch:0,mode:'forward',playMode:'loop',
  steps:[{patch:'saved:'+patch._id,pitch:0,volume:2}],patches:[patch]});
 send(sequence,{type:'sequence-start',id:2,startIndex:0});
 const peaks={matrix:0,sequence:0,mix:0,enabled:0,bypass:0};
 let correct=true,scopeMatches=true,roundedPeak=false;const mixes=[];
 for(let block=0;block<180;block++){
  globalThis.currentFrame=block*128;
  if(block===120)send(stage,{type:'output-soft-clip',enabled:false});
  const matrixOut=pair(),matrixScope=pair(),seqOut=pair(),seqScope=pair();
  matrix.process([], [matrixOut,matrixScope]);sequence.process([], [seqOut,seqScope]);
  const mix=matrixOut.map((channel,k)=>channel.map((sample,i)=>sample+seqOut[k][i]));
  const output=pair();stage.process([mix], [output]);mixes.push(mix);
  if(block>=60)for(let k=0;k<output.length;k++)for(let i=0;i<output[k].length;i++){
   const sourceIndex=block*128+i-lookahead,dry=mixes[Math.floor(sourceIndex/128)][k][sourceIndex%128];
   const played=output[k][i],enabled=block<120,bound=hardBound(dry);
   correct&&=Math.abs(played)<=1&&(enabled||played===bound);
   if(enabled&&played!==bound)roundedPeak=true;
   scopeMatches&&=matrixScope[k][i]===matrixOut[k][i]&&seqScope[k][i]===seqOut[k][i];
   peaks.matrix=Math.max(peaks.matrix,Math.abs(matrixOut[k][i]));
   peaks.sequence=Math.max(peaks.sequence,Math.abs(seqOut[k][i]));
   peaks.mix=Math.max(peaks.mix,Math.abs(dry));
   const mode=enabled?'enabled':'bypass';peaks[mode]=Math.max(peaks[mode],Math.abs(played));
  }
 }
 assert.ok(correct&&scopeMatches&&roundedPeak);
 assert.ok(peaks.matrix<1&&peaks.sequence<1&&peaks.mix>1);
 assert.deepEqual(activity(stage),[true]);
 console.log('PASS '+factor+'× DSP: combined signal engages the output knee; one bypass applies to both sources',peaks);
}
