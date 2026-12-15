// Exercise the synth branches and the actual shared output processor.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createTopology,topologyStamp} from '../src/js/topology-v103.mjs';
import {parseIni} from '../src/js/model.mjs';
import {OUTPUT_CLIP_LOOKAHEAD_FRAMES} from '../src/js/engine-outputs.mjs';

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
const lookahead=OUTPUT_CLIP_LOOKAHEAD_FRAMES;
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
 const shoulders=new Set([127,128,129,250,251,252]);
 for(let i=0;i<input[0].length;i++){
  const value=rounded[0][i],bound=bounded[0][i];
  if(shoulders.has(i))assert.ok(Math.sign(value)===Math.sign(bound)&&Math.abs(value)<Math.abs(bound));
  else assert.equal(value,bound);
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
 input[0].set([.70,.80,.9,1,1.22,1.45,1.22,1,.9,.8,.70],120);
 input[1].set(input[0].map(sample=>-sample));
 const [rounded,negative]=renderStage(new OutputStage(),input);
 assert.ok(1-rounded[123]>.075,'soft clipping must materially round a driven corner');
 assert.equal(rounded[125],1);
 assert.equal(rounded[120],input[0][120]);
 assert.equal(rounded[130],input[0][130]);
 assert.ok(rounded.every((sample,i)=>sample===-negative[i]));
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
 let correct=true,scopeMatches=true,roundedPeak=false,previousMix=pair();
 for(let block=0;block<180;block++){
  globalThis.currentFrame=block*128;
  if(block===120)send(stage,{type:'output-soft-clip',enabled:false});
  const matrixOut=pair(),matrixScope=pair(),seqOut=pair(),seqScope=pair();
  matrix.process([], [matrixOut,matrixScope]);sequence.process([], [seqOut,seqScope]);
  const mix=matrixOut.map((channel,k)=>channel.map((sample,i)=>sample+seqOut[k][i]));
  const output=pair();stage.process([mix], [output]);
  if(block>=60)for(let k=0;k<output.length;k++)for(let i=0;i<output[k].length;i++){
   const dry=i>=lookahead?mix[k][i-lookahead]:previousMix[k][128+i-lookahead];
   const played=output[k][i],enabled=block<120,bound=hardBound(dry);
   correct&&=Math.abs(played)<=1&&(played===bound||enabled&&Math.abs(dry)>.6&&Math.sign(played)===Math.sign(dry)&&Math.abs(played)<Math.abs(bound));
   if(enabled&&played!==bound)roundedPeak=true;
   scopeMatches&&=matrixScope[k][i]===matrixOut[k][i]&&seqScope[k][i]===seqOut[k][i];
   peaks.matrix=Math.max(peaks.matrix,Math.abs(matrixOut[k][i]));
   peaks.sequence=Math.max(peaks.sequence,Math.abs(seqOut[k][i]));
   peaks.mix=Math.max(peaks.mix,Math.abs(dry));
   const mode=enabled?'enabled':'bypass';peaks[mode]=Math.max(peaks[mode],Math.abs(played));
  }
  previousMix=mix;
 }
 assert.ok(correct&&scopeMatches&&roundedPeak);
 assert.ok(peaks.matrix<1&&peaks.sequence<1&&peaks.mix>1);
 assert.deepEqual(activity(stage),[true]);
 console.log('PASS '+factor+'× DSP: combined signal engages the output knee; one bypass applies to both sources',peaks);
}
