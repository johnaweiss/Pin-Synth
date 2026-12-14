/** One codec/storage worker for project files and patch/sequence exports. */
export function createArchiveClient({WorkerClass=globalThis.Worker}={}){
 if(!WorkerClass)throw Error('Storage worker unavailable.');
 const worker=new WorkerClass(new URL('./archive-worker.mjs',import.meta.url),{type:'module'});
 let serial=0,failed=false;const pending=new Map();
 function fail(e){failed=true;for(const {reject} of pending.values())reject(e);pending.clear();worker.terminate();}
 worker.addEventListener('error',e=>fail(Error(e.message||'Storage worker failed.')));
 worker.addEventListener('messageerror',()=>fail(Error('Storage worker communication failed.')));
 worker.addEventListener('message',({data})=>{
  const request=pending.get(data.id);if(!request)return;
  pending.delete(data.id);if(data.error)request.reject(Error(data.error));else request.resolve(data.value);
 });
 function call(op,args={}){
  if(failed)return Promise.reject(Error('Storage worker unavailable.'));
  return new Promise((resolve,reject)=>{
   const id=++serial;pending.set(id,{resolve,reject});
   try{worker.postMessage({op,id,...args});}catch(e){pending.delete(id);reject(e);}
  });
 }
 return {open:()=>call('open'),purge:()=>call('purge'),store:(value,verify=false)=>call('store',{value,verify}),read:file=>call('read',{file}),file:file=>call('file',{file}),remove:file=>call('remove',{file}),encode:value=>call('encode',{value}),encodeRecords:value=>call('encodeRecords',{value}),decodeRecords:value=>call('decodeRecords',{value}),decode:value=>call('decode',{value}),decodeProjects:value=>call('decodeProjects',{value}),close:()=>fail(Error('Storage worker closed.'))};
}
