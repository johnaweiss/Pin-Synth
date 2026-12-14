// Exercise the synth branches and the actual shared output processor.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createTopology,topologyStamp} from '../src/js/topology-v103.mjs';
import {parseIni} from '../src/js/model.mjs';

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
const patch={name:'Output check',topology:topologyStamp(topology),frequency:[250,250],pins,masterEnv:hold,sourceEnvs:[hold,hold]};
const pair=(length=128)=>[new Float32Array(length),new Float32Array(length)];
const send=(worklet,data)=>worklet.port.onmessage({data});
const activity=worklet=>worklet.messages.filter(m=>m.type==='soft-clip-activity').map(m=>m.active);
const expected=value=>{
 const amplitude=Math.abs(value);
 return amplitude<=.99?value:Math.sign(value)*(amplitude>=1.01?1:amplitude-25*(amplitude-.99)**2);
};
function engine(factor=1,volume=1){
 return new Engine({processorOptions:{...patch,frequencies:patch.frequency,volume,wet:0,decay:1.2,
  oversampling:factor,modulation:config.modulation}});
}

{
 const stage=new OutputStage();
 const values=Float32Array.from({length:40001},(_,i)=>(i-20000)/10000);
 const output=pair(values.length);
 stage.process([[values,values]], [output]);
 let maxError=0;
 for(let i=0;i<values.length;i++)maxError=Math.max(maxError,Math.abs(output[0][i]-expected(values[i])));
 assert.ok(maxError<3.1e-8);
 assert.deepEqual(output[0],output[1]);
 assert.deepEqual(activity(stage),[true]);
 send(stage,{type:'output-soft-clip',enabled:false});
 stage.process([[values,values]], [output]);
 assert.ok(output[0].every((value,i)=>value===Math.max(-1,Math.min(1,values[i]))));
 assert.deepEqual(activity(stage),[true,false]);
 console.log('PASS shared knee transfer curve and hard safety bound during bypass');

 const brief=new OutputStage();
 brief.process([[Float32Array.of(.997),Float32Array.of(0)]],[pair(1)]);
 globalThis.currentFrame=4480;
 brief.process([], [pair()]);
 assert.deepEqual(activity(brief),[true]);
 globalThis.currentFrame=4864;
 brief.process([], [pair()]);
 assert.deepEqual(activity(brief),[true,false]);
 console.log('PASS clip light holds a brief peak and clears when the hold expires');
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
 const matrix=engine(factor,.4),sequence=engine(factor,.3),stage=new OutputStage();
 send(matrix,{type:'matrix-start',patch,id:1});
 send(sequence,{type:'sequence-config',tempo:60,masterPitch:0,mode:'forward',playMode:'loop',
  steps:[{patch:'saved:'+patch.name,pitch:0,volume:2}],patches:[patch]});
 send(sequence,{type:'sequence-start',id:2,startIndex:0});
 const peaks={matrix:0,sequence:0,mix:0,enabled:0,bypass:0};
 let correct=true,scopeMatches=true;
 for(let block=0;block<180;block++){
  globalThis.currentFrame=block*128;
  if(block===120)send(stage,{type:'output-soft-clip',enabled:false});
  const matrixOut=pair(),matrixScope=pair(),seqOut=pair(),seqScope=pair();
  matrix.process([], [matrixOut,matrixScope]);sequence.process([], [seqOut,seqScope]);
  const mix=matrixOut.map((channel,k)=>channel.map((sample,i)=>sample+seqOut[k][i]));
  const output=pair();stage.process([mix], [output]);
  if(block<60)continue;
  for(let k=0;k<output.length;k++)for(let i=0;i<output[k].length;i++){
   const dry=mix[k][i],played=output[k][i],enabled=block<120;
   correct&&=Math.abs(played-(enabled?expected(dry):Math.max(-1,Math.min(1,dry))))<3.1e-8;
   scopeMatches&&=matrixScope[k][i]===matrixOut[k][i]&&seqScope[k][i]===seqOut[k][i];
   peaks.matrix=Math.max(peaks.matrix,Math.abs(matrixOut[k][i]));
   peaks.sequence=Math.max(peaks.sequence,Math.abs(seqOut[k][i]));
   peaks.mix=Math.max(peaks.mix,Math.abs(dry));
   const mode=enabled?'enabled':'bypass';peaks[mode]=Math.max(peaks[mode],Math.abs(played));
  }
 }
 assert.ok(correct&&scopeMatches);
 assert.ok(peaks.matrix<.99&&peaks.sequence<.99&&peaks.mix>.99);
 assert.deepEqual(activity(stage),[true,false]);
 console.log('PASS '+factor+'× DSP: combined signal engages the output knee; one bypass applies to both sources',peaks);
}
