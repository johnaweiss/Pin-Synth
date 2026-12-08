// A startup check may reload before editing begins. Later checks only
// announce availability. No focus, interval or background polling.
export function createUpdateChecker({currentVersion,fetchVersion,online=()=>true,onAvailable,claimStartup,install}){
 let checking=false;
 return {async check(startup=false){
  if(checking||!online())return false;
  checking=true;
  try{
   const version=await fetchVersion();
   if(!Number.isInteger(version))return false;
   const newer=version>currentVersion;onAvailable(newer);
   if(startup&&newer&&claimStartup(version)){await install();return true;}
  }catch{}finally{checking=false;}
  return false;
 }};
}
export async function fetchDeployedVersion(){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),3000);
 try{
  const response=await fetch('./version.json',{cache:'no-store',signal:controller.signal});
  if(response.ok)return (await response.json()).version;
 }finally{clearTimeout(timer);}
}
// One automatic attempt per target version and browser tab prevents a
// deployment/cache mismatch from trapping startup in a reload loop.
export function claimStartupUpdate(version,storage=globalThis.sessionStorage){
 const key='pin-synth-startup-update-attempt';
 try{if(storage.getItem(key)===String(version))return false;storage.setItem(key,String(version));return true;}catch{return false;}
}
