if ('serviceWorker' in navigator) window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(error=>console.error('Pin Synth offline setup:',error)));
// Never reload a running performance automatically. Check the deployed version
// on launch, return to foreground and opening the menu. This endpoint is not cached offline.
const updateButton=document.getElementById('update-available');
const currentVersion=Number(document.documentElement.dataset.version);
let checking=false,lastCheck=0;
async function checkUpdate(force=false){
 if(!updateButton||checking||(!force&&Date.now()-lastCheck<30000))return;
 checking=true;lastCheck=Date.now();
 try{
  const response=await fetch('./version.json',{cache:'no-store'});
  if(!response.ok)return;
  const {version}=await response.json();
  if(Number.isInteger(version))updateButton.hidden=version<=currentVersion;
 }catch{}finally{checking=false;}
}
window.addEventListener('load',()=>checkUpdate(true));
window.addEventListener('focus',()=>checkUpdate());
document.getElementById('global-menu-toggle')?.addEventListener('click',()=>checkUpdate(true));
