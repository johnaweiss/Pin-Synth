// Keep startup recovery independent of the editor and of legacy cached scripts.
import {installPwaVersion, registerPwaWorker, workerVersion} from './pwa-update.mjs';

const version=Number(document.documentElement.dataset.version);
const workers=navigator.serviceWorker;
const registration=await workers?.getRegistration();
const active=workers?.controller??registration?.active;
if(active&&workerVersion(active)!==String(version)){
 const prompt=document.querySelector('#pwa-update'),status=prompt.querySelector('[role="status"]');
 const install=prompt.querySelector('button');
 prompt.addEventListener('cancel',event=>event.preventDefault());
 install.addEventListener('click',async()=>{
  install.disabled=true;
  status.textContent='Installing update…';
  try{await installPwaVersion(version);location.reload();}
  catch(error){status.textContent=error.message;install.disabled=false;}
 });
 prompt.showModal();
}else{
 if(workers&&!registration)void registerPwaWorker(version).catch(error=>console.error('Pin Synth offline setup:',error));
 await import('./app.mjs');
}
