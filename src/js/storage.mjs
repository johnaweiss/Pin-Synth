import {encodeArchive,decodeArchive} from './archive-codec.mjs';
/** Local, asynchronously persisted editor data. No storage on the audio thread.
 * Database namespace is a storage format identifier, not an app release number.
 * Future app releases must continue using it. */
/** @typedef {'patch'|'sequence'|'project'} UndoKind */
/** @typedef {{undoOrder:number,[key:string]:any}} UndoEntry */
/** @typedef {{key:string,value:any}} RecordEntry */
/** @typedef {{factory?:IDBFactory,journal?:Storage,onError?:(message:string)=>void,dbName?:string,codec?:any}} StoreOptions */
const recoveryKey='pin-synth-pagehide-journal-v2';
const undoBlock=32;
const undoKinds=['patch','sequence','project'];
const journalKey=(kind,block)=>'undo:'+kind+':'+block;
/** @template T @param {IDBRequest<T>} req @returns {Promise<T>} */
function request(req){return new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
/** @param {IDBTransaction} tx */
function transactionDone(tx){return new Promise((resolve,reject)=>{tx.oncomplete=()=>resolve(true);tx.onabort=tx.onerror=()=>reject(tx.error??Error('Storage transaction aborted'));});}
/** @param {Storage|undefined} journal @param {string} key @param {any} fallback */
function journalRead(journal,key,fallback){const value=journal?.getItem(key);return value==null?fallback:decodeArchive(Uint8Array.from(atob(value),c=>c.charCodeAt(0)));}
function journalWrite(journal,key,value){
 const bytes=encodeArchive(value);let binary='';
 for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
 journal.setItem(key,btoa(binary));
}
/** @param {unknown} value @returns {UndoEntry[]} */
function validUndo(value){
 if(!Array.isArray(value))return [];
 return value.filter(e=>e&&Number.isSafeInteger(e.undoOrder)&&e.undoOrder>0).sort((a,b)=>a.undoOrder-b.undoOrder);
}
/** @param {StoreOptions} [options] */
export function createPersistentStore(options={}){
 const {factory,journal,onError=()=>{},dbName='pin-synth-storage-v2',codec}=options;
 /** @type {IDBDatabase|null} */ let db=null;
 /** @type {Map<string,any>} */ const values=new Map();
 /** @type {Map<string,any>} */ const pending=new Map();
 /** @type {Record<UndoKind,UndoEntry[]>} */ const restored={patch:[],sequence:[],project:[]};
 /** @type {Record<UndoKind,number[]>} */ const known={patch:[],sequence:[],project:[]};
 const removed=Symbol('delete');
 let scheduled=false,held=false,mode='memory',failureWarned=false;
 let lastFlush=Promise.resolve(true);
 const latest=new Map();
 function report(e){if(!failureWarned){failureWarned=true;onError('Browser storage: '+(e?.message??String(e)));}}
 /** @param {string[]} keys @param {(data:Map<string,any>)=>void} [validate] */
 async function open(keys,validate){
  if(!factory){report(Error('IndexedDB unavailable; changes will not persist. Export a backup.'));return mode;}
  try{
   const req=factory.open(dbName,1);
   req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('records'))req.result.createObjectStore('records',{keyPath:'key'});};
   db=await new Promise((resolve,reject)=>{
    let settled=false;
    const timer=setTimeout(()=>{settled=true;reject(Error('IndexedDB opening timed out; changes will not persist.'));},3500);
    req.onsuccess=()=>{clearTimeout(timer);if(settled)req.result.close();else{settled=true;resolve(req.result);}};
    req.onerror=()=>{clearTimeout(timer);settled=true;reject(req.error);};
    req.onblocked=()=>{clearTimeout(timer);settled=true;reject(Error('IndexedDB blocked by another tab; changes will not persist.'));};
   });
   db.onversionchange=()=>{db?.close();db=null;mode='memory';report(Error('Database version changed; reload to restore persistent storage.'));};
   let records=await request(db.transaction('records','readonly').objectStore('records').getAll());
   const data=new Map(await codec.decodeRecords(records.map(r=>[r.key,r.value])));
   const checkpoint=journalRead(journal,recoveryKey,[]);
   const recovery=new Map();
   if(Array.isArray(checkpoint))for(const record of checkpoint){
    if(typeof record?.key!=='string')continue;
    if(record.deleted){data.delete(record.key);recovery.set(record.key,removed);}
    else {data.set(record.key,record.value);recovery.set(record.key,record.value);}
   }
   validate?.(data);
   records=[...data].map(([key,value])=>({key,value}));
   for(const key of keys)if(data.has(key))values.set(key,data.get(key));
   for(const kind of undoKinds){
    const prefix='undo:'+kind+':';
    const entries=validUndo(records.filter(r=>r.key.startsWith(prefix)).flatMap(r=>r.value));
    restored[kind]=entries;known[kind]=entries.map(e=>e.undoOrder);
   }
   if(recovery.size){
    const encoded=new Map(await codec.encodeRecords([...recovery].filter(([,value])=>value!==removed)));
    const tx=db.transaction('records','readwrite'),done=transactionDone(tx),store=tx.objectStore('records');
    for(const [key,value] of recovery)if(value===removed)store.delete(key);else store.put({key,value:encoded.get(key)});
    await done;
   }
   try{journal?.removeItem(recoveryKey);}catch{}
   mode='indexeddb';return mode;
  }catch(e){db?.close();db=null;values.clear();for(const kind of undoKinds){restored[kind]=[];known[kind]=[];}report(e);return mode;}
 }
 async function purge(onBlocked){
  const req=factory.deleteDatabase(dbName);
  req.onblocked=onBlocked;
  await request(req);
  journal?.removeItem(recoveryKey);
 }
 /** Return the boot snapshot or latest value, with no synchronous DB read. */
 function read(key,fallback){return values.get(key)??fallback;}
 /** @param {UndoKind} kind */
 function readUndo(kind){
  const entries=restored[kind];restored[kind]=[];return entries;
 }
 function schedule(){if(!scheduled&&!held){scheduled=true;queueMicrotask(()=>{scheduled=false;if(!held)void flush();});}}
 function hold(){held=true;}
 function release(){held=false;if(pending.size)schedule();}
 function resetUndo(kind){if(db)for(let block=0;block<Math.ceil(known[kind].length/undoBlock);block++)pending.set(journalKey(kind,block),removed);known[kind].length=0;restored[kind]=[];if(db)schedule();}
 function write(key,value){
  values.set(key,value);
  if(db){pending.set(key,value);schedule();}
 }
 // The undo stack is append/pop only. Its ordered unique IDs allow us to
 // find the unchanged prefix in constant time for the usual push/pop, or
 // logarithmic time for a multi-entry divergence. Never serialize the full
 // history on each edit in IndexedDB mode; just the changed block(s).
 /** @param {UndoKind} kind @param {UndoEntry[]} entries @param {Map<string,any>} writes */
 function planUndo(kind,entries,writes){
  const ids=known[kind];let common=Math.min(ids.length,entries.length);
  if(common&&ids[common-1]!==entries[common-1].undoOrder){
   let lo=0,hi=common;
   while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(ids[mid-1]===entries[mid-1].undoOrder)lo=mid;else hi=mid-1;}
   common=lo;
  }
  // Blocks keep normal append/pop to one record.
  const first=Math.floor(common/undoBlock),end=Math.ceil(entries.length/undoBlock);
  if(db&&(common!==ids.length||common!==entries.length)){
   for(let block=end;block<Math.ceil(ids.length/undoBlock);block++)writes.set(journalKey(kind,block),removed);
   for(let block=first;block<end;block++)writes.set(journalKey(kind,block),entries.slice(block*undoBlock,(block+1)*undoBlock));
  }
  return ()=>{ids.length=common;for(let i=common;i<entries.length;i++)ids.push(entries[i].undoOrder);};
 }
 function syncUndo(kind,entries){
  planUndo(kind,entries,pending)();
  if(db&&pending.size)schedule();
 }
 // Keep a project's active pointer and editor records in one held batch.
 // The previous editor has already been committed before a switch is held.
 function flush(changes=null){
  if(held&&!changes)return lastFlush;
  if(!db)return changes?Promise.resolve(false):lastFlush;
  if(!pending.size&&!changes?.size)return lastFlush;
  const batch=new Map(pending);pending.clear();
  const writes=changes?new Map([...batch,...changes]):batch;
  const token={},journaled=!held;
  if(journaled)for(const key of batch.keys())latest.set(key,{token,value:batch.get(key)});
  const prior=lastFlush;
  const encoding=codec.encodeRecords([...writes].filter(([,value])=>value!==removed));
  // Handle an early worker error while an earlier transaction is pending.
  const encoded=encoding.then(value=>({value}),error=>({error}));
  const outcome=prior.then(async()=>{
   const result=await encoded;if(result.error)throw result.error;
   if(!db)throw Error('Storage database closed.');
   const packed=new Map(result.value),tx=db.transaction('records','readwrite'),done=transactionDone(tx),store=tx.objectStore('records');
   try{for(const [key,value] of writes)if(value===removed)store.delete(key);else store.put({key,value:packed.get(key)});}
   catch(e){try{tx.abort();}catch{}await done.catch(()=>{});throw e;}
   await done;
  }).then(()=>{
   for(const key of batch.keys())if(latest.get(key)?.token===token)latest.delete(key);
   if(changes)for(const [key,value] of changes){
    if(value===removed)values.delete(key);else values.set(key,value);
   }
   failureWarned=false;return true;
  },e=>{
   for(const [key,value] of batch)if(latest.get(key)?.token===token){
    latest.delete(key);if(!pending.has(key))pending.set(key,value);
   }
   report(Error('Changes could not be saved. Export a backup. '+(e?.message??e)));return false;
  });
  lastFlush=outcome;return outcome;
 }
 // Commit explicit catalog changes with queued editor writes. Failed catalog
 // operations stay out of the editor journal and must be retried by the caller.
 async function commit(writes,deletes=[],undo=null){
  const changes=new Map(writes);
  for(const key of deletes)changes.set(key,removed);
  const accept=undo&&planUndo(undo.kind,undo.entries,changes);
  const committed=await flush(changes);
  if(committed)accept?.();
  return committed;
 }
 // On pagehide only, write a small replayable journal of uncommitted deltas.
 // This covers an immediate refresh, where a pending IDB transaction may
 // be cancelled by navigation. Normal edits remain asynchronous.
 function checkpoint(){
  if(held||!db||!journal)return;
  try{
   const remaining=new Map([...latest].map(([key,entry])=>[key,entry.value]));
   for(const [key,value] of pending)remaining.set(key,value);
   if(remaining.size)journalWrite(journal,recoveryKey,[...remaining].map(([key,value])=>value===removed?{key,deleted:true}:{key,value}));
   else journal.removeItem(recoveryKey);
  }catch(e){report(Error('Unable to checkpoint pending edits: '+(e?.message??e)));}
 }
 return {open,purge,read,write,readUndo,syncUndo,resetUndo,hold,release,flush,commit,checkpoint};
}
