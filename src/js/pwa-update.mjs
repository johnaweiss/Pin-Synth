// Register the release selected by the user and wait until it can serve the app.
export function workerVersion(worker){
 return new URL(worker.scriptURL).searchParams.get('v');
}

export function registerPwaWorker(version){
 return navigator.serviceWorker.register('./sw.js?v='+version,{updateViaCache:'none'});
}

function waitForWorker(worker,states){
 return new Promise((resolve,reject)=>{
  const signal=AbortSignal.timeout(20000);
  function check(){
   if(states.includes(worker.state))resolve();
   else if(worker.state==='redundant')reject(Error('Pin Synth could not download the update. Please try again.'));
   else return;
   worker.removeEventListener('statechange',check);
  }
  worker.addEventListener('statechange',check,{signal});
  signal.addEventListener('abort',()=>reject(Error('Pin Synth update timed out. Please try again.')),{once:true});
  check();
 });
}

export async function installPwaVersion(version){
 if(!navigator.serviceWorker)return;
 const registration=await registerPwaWorker(version);
 const worker=[registration.installing,registration.waiting,registration.active].find(candidate=>candidate&&workerVersion(candidate)===String(version));
 if(!worker)throw Error('Pin Synth could not find the update. Please try again.');
 await waitForWorker(worker,['installed','activating','activated']);
 if(worker.state==='installed'){
  const channel=new MessageChannel();
  try{
   const response=new Promise((resolve,reject)=>{
    channel.port1.onmessage=event=>event.data.error?reject(Error(event.data.error)):resolve();
    AbortSignal.timeout(5000).addEventListener('abort',()=>reject(Error('Pin Synth could not activate the update. Please try again.')),{once:true});
   });
   worker.postMessage({type:'activate-update'},[channel.port2]);
   await response;
  }finally{channel.port1.close();}
 }
 await waitForWorker(worker,['activated']);
}
