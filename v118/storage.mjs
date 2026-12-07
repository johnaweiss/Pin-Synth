/** Local, asynchronously persisted editor data. No storage on the audio thread. */
/** @typedef {'patch'|'sequence'} UndoKind */
/** @typedef {{undoOrder:number,[key:string]:any}} UndoEntry */
/** @typedef {{key:string,value:any}} RecordEntry */
/** @typedef {{factory?:IDBFactory,journal?:Storage,onError?:(message:string)=>void,dbName?:string}} StoreOptions */
const recoveryKey='patch-matrix-pagehide-journal-v1';
const journalKey=(kind,id)=>'undo:'+kind+':'+id;
/** @template T @param {IDBRequest<T>} req @returns {Promise<T>} */
function request(req){return new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
/** @param {IDBTransaction} tx */
function transactionDone(tx){return new Promise((resolve,reject)=>{tx.oncomplete=()=>resolve(true);tx.onabort=tx.onerror=()=>reject(tx.error??Error('Storage transaction aborted'));});}
/** @param {Storage|undefined} journal @param {string} key @param {any} fallback */
function journalRead(journal,key,fallback){try{const value=journal?.getItem(key);return value==null?fallback:JSON.parse(value);}catch{return fallback;}}
/** @param {unknown} value @returns {UndoEntry[]} */
function validUndo(value){
 if(!Array.isArray(value))return [];
 return value.filter(e=>e&&Number.isSafeInteger(e.undoOrder)&&e.undoOrder>0).sort((a,b)=>a.undoOrder-b.undoOrder);
}
/** @param {StoreOptions} [options] */
export function createPersistentStore(options={}){
 const {factory,journal,onError=()=>{},dbName='patch-matrix-storage-v1'}=options;
 /** @type {IDBDatabase|null} */ let db=null;
 /** @type {Map<string,any>} */ const values=new Map();
 /** @type {Map<string,any>} */ const pending=new Map();
 /** @type {{patch:UndoEntry[],sequence:UndoEntry[]}} */ const restored={patch:[],sequence:[]};
 /** @type {{patch:number[],sequence:number[]}} */ const known={patch:[],sequence:[]};
 const removed=Symbol('delete');
 let scheduled=false,mode='memory',failureWarned=false;
 let lastFlush=Promise.resolve(true);
 const latest=new Map();
 function report(e){if(!failureWarned){failureWarned=true;onError('Browser storage: '+(e?.message??String(e)));}}
 /** @param {string[]} keys */
 async function open(keys){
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
   const data=new Map(records.map(r=>[r.key,r.value]));
   const checkpoint=journalRead(journal,recoveryKey,[]);
   const recovery=new Map();
   if(Array.isArray(checkpoint))for(const record of checkpoint){
    if(typeof record?.key!=='string')continue;
    if(record.deleted){data.delete(record.key);recovery.set(record.key,removed);}
    else {data.set(record.key,record.value);recovery.set(record.key,record.value);}
   }
   records=[...data].map(([key,value])=>({key,value}));
   for(const key of keys)if(data.has(key))values.set(key,data.get(key));
   for(const kind of ['patch','sequence']){
    const prefix='undo:'+kind+':';
    const entries=validUndo(records.filter(r=>r.key.startsWith(prefix)).map(r=>r.value));
    restored[kind]=entries;known[kind]=entries.map(e=>e.undoOrder);
   }
   if(recovery.size){
    const tx=db.transaction('records','readwrite'),done=transactionDone(tx),store=tx.objectStore('records');
    for(const [key,value] of recovery)if(value===removed)store.delete(key);else store.put({key,value});
    await done;
   }
   try{journal?.removeItem(recoveryKey);}catch{}
   mode='indexeddb';return mode;
  }catch(e){db?.close();db=null;values.clear();restored.patch=[];restored.sequence=[];known.patch=[];known.sequence=[];report(e);return mode;}
 }
 /** Return the boot snapshot or latest value, with no synchronous DB read. */
 function read(key,fallback){return values.get(key)??fallback;}
 /** @param {UndoKind} kind */
 function readUndo(kind){
  const entries=restored[kind];restored[kind]=[];return entries;
 }
 function schedule(){if(!scheduled){scheduled=true;queueMicrotask(()=>{scheduled=false;void flush();});}}
 function write(key,value){
  values.set(key,value);
  if(db){pending.set(key,value);schedule();}
 }
 // The undo stack is append/pop only. Its ordered unique IDs allow us to
 // find the unchanged prefix in constant time for the usual push/pop, or
 // logarithmic time for a multi-entry divergence. Never serialize the full
 // history on each edit in IndexedDB mode.
 /** @param {UndoKind} kind @param {UndoEntry[]} entries */
 function syncUndo(kind,entries){
  const ids=known[kind];let common=Math.min(ids.length,entries.length);
  if(common&&ids[common-1]!==entries[common-1].undoOrder){
   let lo=0,hi=common;
   while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(ids[mid-1]===entries[mid-1].undoOrder)lo=mid;else hi=mid-1;}
   common=lo;
  }
  if(common===ids.length&&common===entries.length)return;
  if(db){
   for(let i=common;i<ids.length;i++)pending.set(journalKey(kind,ids[i]),removed);
   for(let i=common;i<entries.length;i++)pending.set(journalKey(kind,entries[i].undoOrder),entries[i]);
   schedule();
  }
  ids.length=common;for(let i=common;i<entries.length;i++)ids.push(entries[i].undoOrder);
 }
 // Creation of the transaction is synchronous (also safe on pagehide);
 // actual disk I/O is asynchronous. All queued state/history changes in
 // this edit are committed together; a failed transaction never half-writes.
 function flush(){
  if(!db||!pending.size)return lastFlush;
  const batch=new Map(pending);pending.clear();
  const token={};for(const key of batch.keys())latest.set(key,{token,value:batch.get(key)});
  const prior=lastFlush;
  let tx,done;
  try{
   tx=db.transaction('records','readwrite');done=transactionDone(tx);
   const store=tx.objectStore('records');
   for(const [key,value] of batch)if(value===removed)store.delete(key);else store.put({key,value});
  }catch(e){
   if(tx){try{tx.abort();}catch{}}
   done=Promise.resolve(done).catch(()=>{}).then(()=>{throw e;});
  }
  const outcome=done.then(()=>{
   for(const key of batch.keys())if(latest.get(key)?.token===token)latest.delete(key);
   failureWarned=false;return true;
  },e=>{
   for(const [key,value] of batch)if(latest.get(key)?.token===token){
    latest.delete(key);if(!pending.has(key))pending.set(key,value);
   }
   report(Error('Changes could not be saved. Export a backup. '+(e?.message??e)));return false;
  });
  lastFlush=Promise.all([prior,outcome]).then(([,ok])=>ok);
  return lastFlush;
 }
 // On pagehide only, write a small replayable journal of uncommitted deltas.
 // This covers an immediate refresh, where a pending IDB transaction may
 // be cancelled by navigation. Normal edits remain asynchronous.
 function checkpoint(){
  if(!db||!journal)return;
  try{
   const remaining=new Map([...latest].map(([key,entry])=>[key,entry.value]));
   for(const [key,value] of pending)remaining.set(key,value);
   if(remaining.size)journal.setItem(recoveryKey,JSON.stringify([...remaining].map(([key,value])=>value===removed?{key,deleted:true}:{key,value})));
   else journal.removeItem(recoveryKey);
  }catch(e){report(Error('Unable to checkpoint pending edits: '+(e?.message??e)));}
 }
 return {open,read,write,readUndo,syncUndo,flush,checkpoint,get mode(){return mode;}};
}
