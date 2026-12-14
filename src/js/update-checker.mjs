// Check at startup and on demand. Installation requires the update action.
export function createUpdateChecker({currentVersion,fetchVersion,online=()=>true,onAvailable}){
 let checking=false;
 return {async check(){
  if(checking||!online())return;
  checking=true;
  try{
   const version=await fetchVersion();
   if(Number.isInteger(version))onAvailable(version>currentVersion,version);
  }catch{}finally{checking=false;}
 }};
}
export async function fetchDeployedVersion(){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),3000);
 try{
  const response=await fetch('./version.json',{cache:'no-store',signal:controller.signal});
  if(response.ok)return (await response.json()).version;
 }finally{clearTimeout(timer);}
}
