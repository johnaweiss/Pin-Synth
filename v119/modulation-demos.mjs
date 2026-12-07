import {createTopology, topologyStamp} from './topology-v103.mjs';
/** Three isolated 1 Hz LFO demos, then four audio-rate demos.
 * Names of the seven retained patches are stable for overwrite imports.
 */
export function modulationDemoBundle(){
 const bypass={delay:0,attack:0,sustain:0,startLevel:1,level:1,release:null,endLevel:1,enabled:false};
 const duration={delay:0,attack:19.95,sustain:0,startLevel:1,level:1,release:.05,endLevel:0,enabled:true};
 const patches=[];
 for(const [group,rate,isLFO] of [[1,1,true],[2,650,false]]){
  const t=createTopology(isLFO?1:2,isLFO?1:0);
  for(const [position,mod,row] of [[1,'FM',2],[2,'AM',1],[3,'PWM',0],[4,'Sync',3]]){
   if(isLFO&&mod==='Sync')continue;
   const sync=mod==='Sync',wave=sync?'Square':isLFO?'Triangle':'Sine';
   const source=t.sources.findIndex(s=>s.osc===1&&s.wave===wave);
   // Match the reference Reaktor Add pitch sweep (0 to +36 semitones):
   // fixed C4 square controller, triangle audible oscillator swept C4 to C7.
   const carrier=t.sources.findIndex(s=>s.osc===0&&s.wave===(mod==='PWM'?'Square':'Triangle'));
   const ramp={delay:0,attack:isLFO?18.95:10,sustain:0,startLevel:0,level:1,release:null,endLevel:1,enabled:true};
   const sweep={delay:sync?0:10,attack:sync?20:10,sustain:0,startLevel:sync?.25:375/650,level:2,release:null,endLevel:2,enabled:true};
   patches.push({name:'Demo '+group+'.'+position+' — '+(isLFO?rate:750)+' Hz '+(isLFO?'LFO':'OSC')+' '+mod,topology:topologyStamp(t),frequency:[sync?1047:1000,sync?261.63:rate],
    pins:[{source:carrier,row:t.output,gain:.2,pan:-1,ampEnv:{...bypass}},{source,row,gain:1,ampEnv:{...(sync?bypass:ramp)}}],
    sourceEnvs:[{...(sync?sweep:bypass)},{...(isLFO||sync?bypass:sweep)}],masterEnv:{...duration},volume:1,wet:0,decay:.05});
  }
 }
 return {format:'patch-matrix-synth',version:1,kind:'patches',scope:'all',patches};
}

/** One beat per demo: 20 seconds of sound plus 0.48 seconds of silence.
 * Use explicit dry reverb settings without changing listening preferences. */
export function modulationDemoSequenceBundle(){
 const {patches}=modulationDemoBundle();
 const sequence={performanceData:{tempo:2.93,masterPitch:0,mode:'forward',playMode:'once',reverbUnlocked:true,wet:0,decay:.05},
  steps:patches.map(p=>({patch:'saved:'+p.name,pitch:0})),
  voiceDrafts:{},currentPatch:patches[0]};
 return {format:'patch-matrix-synth',version:1,kind:'sequences',scope:'current',patches,
  sequences:[{name:'Modulation demos — 7 × 20 seconds',sequence}]};
}
