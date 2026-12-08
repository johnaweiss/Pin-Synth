import {exportHeader,validEnvelope,exchangeFormat} from './model.mjs';
const shapes={
 Stab:[0,0,.1,0,1,0],
 Pluck:[0,0,.7,0,1,0],
 Gated:[0,.5,.1,0,1,0],
 'Swell-Fade':[1,0,1,0,1,0],
 'Swell-Cut':[1,0,0,0,1,0],
 Infinite:[0,0,null,1,1,1]
};
export const builtinNames=Object.keys(shapes);
export const isBuiltinProfile=name=>builtinNames.some(n=>n.toLowerCase()===String(name).toLowerCase());
export function builtinProfiles(kind){
 return Object.fromEntries(Object.entries(shapes).map(([name,[attack,sustain,release,start,level,end]])=>[name,{delay:0,attack,sustain,release,startLevel:kind==='freq'?(start===0?.5:1):start,level,endLevel:kind==='freq'?(end===0?.5:1):end}]));
}
export function profileBundle(profiles,kind=null,keys=null){
 const records=[];
 for(const k of ['amp','freq'])if(!kind||kind===k)for(const [name,envelope] of Object.entries(profiles[k]??{}))if(!isBuiltinProfile(name)&&validEnvelope(envelope)&&(!keys||keys.includes(name)))records.push({kind:k,name,envelope});
 return {...exportHeader('envelope-profiles'),profiles:records};
}
export function decodeProfileBundle(data){
 if(data?.format!==exchangeFormat||data.version!==1||!Number.isInteger(data.applicationVersion)||data.kind!=='envelope-profiles'||!Array.isArray(data.profiles))throw Error('Not a supported envelope profile export.');
 const seen=new Set();
 for(const p of data.profiles){
  if(!['amp','freq'].includes(p?.kind)||typeof p.name!=='string'||!p.name.trim()||p.name.length>80||isBuiltinProfile(p.name)||!validEnvelope(p.envelope)||['delay','attack','sustain','release'].some(f=>p.envelope[f]!==null&&(p.envelope[f]<0||p.envelope[f]>60)))throw Error('Invalid or protected envelope profile.');
  const key=p.kind+':'+p.name.toLowerCase();if(seen.has(key))throw Error('Duplicate envelope profile name.');seen.add(key);
 }
 return data.profiles;
}
