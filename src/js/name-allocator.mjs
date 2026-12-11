// Immutable, alphabetically sorted fixed-width dictionaries in OPFS.
// Only the selected slot is read during ordinary allocation. Usage is a
// small bitmap; a Web Lock serializes read/modify/commit across tabs.
const version=1,lockName='pin-synth-name-allocator',metadataFile='usage.json';
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const unhex=s=>Uint8Array.from(s.match(/../g)??[],v=>parseInt(v,16));
const empty=()=>({format:version,lists:[]});
const sameList=(a,b)=>a.id===b.id&&a.count===b.count&&a.width===b.width&&a.sha256===b.sha256;
const has=(bits,i)=>!!(bits[i>>3]&(1<<(i&7)));
const mark=(bits,i)=>{bits[i>>3]|=1<<(i&7);};
const wordsOf=names=>new Set(names.flatMap(n=>typeof n==='string'?n.toLowerCase().match(/[a-z]+/g)??[]:[]));
function validList(l){
 return l&&Number.isSafeInteger(l.id)&&l.id>=0&&Number.isSafeInteger(l.count)&&l.count>0&&l.count<=1000000&&Number.isSafeInteger(l.width)&&l.width>=2&&l.width<=7&&/^[a-f0-9]{64}$/.test(l.sha256);
}
export function validateNameMetadata(raw){
 if(!raw||raw.format!==version||!Array.isArray(raw.lists))throw Error('Invalid naming metadata.');
 const seen=new Set();
 return {format:version,lists:raw.lists.map(l=>{
  if(!validList(l)||seen.has(l.id)||typeof l.used!=='string'||l.used.length!==2*Math.ceil(l.count/8)||!/^[a-f0-9]+$/.test(l.used))throw Error('Invalid naming list metadata.');
  seen.add(l.id);
  const bits=unhex(l.used);if(l.count%8&&bits.at(-1)>>(l.count%8))throw Error('Invalid usage bitmap.');
  return {id:l.id,count:l.count,width:l.width,sha256:l.sha256,used:l.used};
 }).sort((a,b)=>a.id-b.id)};
}
export function mergeNameMetadata(a,b){
 const out=validateNameMetadata(a),incoming=validateNameMetadata(b);
 for(const l of incoming.lists){
  const existing=out.lists.find(x=>x.id===l.id);
  if(!existing){out.lists.push(l);continue;}
  if(!sameList(existing,l))throw Error('Naming dictionary '+l.id+' conflicts with existing metadata.');
  const bits=unhex(existing.used),other=unhex(l.used);for(let i=0;i<bits.length;i++)bits[i]|=other[i];
  existing.used=hex(bits);
 }
 return validateNameMetadata(out);
}
function validateManifest(raw){
 if(!raw||raw.format!==version||!Array.isArray(raw.lists)||!raw.lists.length)throw Error('Invalid naming dictionary manifest.');
 return raw.lists.map((l,i)=>{
  if(!validList(l)||l.id!==i||l.file!==l.id+'.txt')throw Error('Invalid naming dictionary descriptor.');
  return l;
 });
}
async function getFile(dir,name){
 try{return await (await dir.getFileHandle(name)).getFile();}
 catch(e){if(e.name==='NotFoundError')return null;throw e;}
}
async function writeFile(dir,name,data){
 const writable=await (await dir.getFileHandle(name,{create:true})).createWritable();
 try{await writable.write(data);await writable.close();}
 catch(e){try{await writable.abort();}catch{}throw e;}
}
export function createNameAllocator({
 storage=globalThis.navigator?.storage,locks=globalThis.navigator?.locks,
 fetcher=globalThis.fetch?.bind(globalThis),crypto=globalThis.crypto,
 manifestURL=new URL('../../name-dictionaries/manifest.json',import.meta.url),
 random=n=>{const a=new Uint32Array(1),limit=2**32-(2**32%n);do{crypto.getRandomValues(a);}while(a[0]>=limit);return a[0]%n;}
}={}){
 let manifest=null;
 async function locked(fn){
  if(!storage?.getDirectory||!locks?.request)throw Error('Safe naming storage is unavailable in this browser.');
  return locks.request(lockName,async()=>fn(await (await storage.getDirectory()).getDirectoryHandle('pin-synth-names',{create:true})));
 }
 async function metadata(dir){
  const file=await getFile(dir,metadataFile);
  if(file)return validateNameMetadata(JSON.parse(await file.text()));
  // An orphaned dictionary implies a possibly lost usage file. Do not
  // silently name from it again; a preferences import can restore usage.
  for await(const name of dir.keys())if(/^list-\d+\.txt$/.test(name))throw Error('Naming history is missing. Import a preferences backup.');
  return empty();
 }
 async function refreshManifest(){
  const response=await fetcher(manifestURL,{cache:'no-cache'});
  if(!response.ok)throw Error('Cannot download naming dictionary manifest.');
  manifest=validateManifest(await response.json());return manifest;
 }
 async function getManifest(){return manifest??refreshManifest();}
 async function dictionary(dir,l){
  const name='list-'+l.id+'.txt';let file=await getFile(dir,name);
  if(file){if(file.size!==l.count*l.width)throw Error('Naming dictionary '+l.id+' is damaged.');return file;}
  const response=await fetcher(new URL(l.file,manifestURL));
  if(!response.ok)throw Error('Cannot download naming dictionary '+l.id+'.');
  const bytes=await response.arrayBuffer();
  if(bytes.byteLength!==l.count*l.width||hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)))!==l.sha256)throw Error('Naming dictionary '+l.id+' failed integrity verification.');
  await writeFile(dir,name,bytes);
  return (await getFile(dir,name));
 }
 async function word(file,l,index){
  const value=(await file.slice(index*l.width,(index+1)*l.width).text()).trimEnd();
  if(!/^[a-z]{2,7}$/.test(value))throw Error('Invalid naming dictionary slot.');
  return value;
 }
 async function reserveWords(file,l,bits,existing){
  for(const token of existing){
   if(token.length>l.width||token.length<2)continue;
   let low=0,high=l.count-1;
   while(low<=high){
    const mid=(low+high)>>1,name=await word(file,l,mid);
    if(token===name){mark(bits,mid);break;}
    if(token<name)high=mid-1;else low=mid+1;
   }
  }
 }
 async function entry(meta,l){
  let e=meta.lists.find(x=>x.id===l.id);
  if(e&&!sameList(e,l))throw Error('Naming dictionary '+l.id+' has changed.');
  if(!e){e={id:l.id,count:l.count,width:l.width,sha256:l.sha256,used:hex(new Uint8Array(Math.ceil(l.count/8)))};meta.lists.push(e);}
  return e;
 }
 async function allocate(dir,meta,existing,count){
  const names=[],tokens=wordsOf(existing);
  let lists=await getManifest();let refreshed=false;
  for(let i=0;i<lists.length||!refreshed;){
   if(i===lists.length){refreshed=true;lists=await refreshManifest();if(i>=lists.length)break;}
   const l=lists[i++],fresh=!meta.lists.some(e=>e.id===l.id),e=await entry(meta,l),bits=unhex(e.used);
   // Do not download exhausted lists. Record a list before downloading
   // its first file so interrupted downloads cannot orphan the bitmap.
   let free=0;for(let j=0;j<l.count;j++)if(!has(bits,j))free++;
   if(!free)continue;
   await writeFile(dir,metadataFile,JSON.stringify(meta));
   const file=await dictionary(dir,l);
   if(fresh)await reserveWords(file,l,bits,tokens);
   free=0;for(let j=0;j<l.count;j++)if(!has(bits,j))free++;
   while(free&&names.length<count){
    let k=random(free),slot=0;for(;slot<l.count;slot++)if(!has(bits,slot)&&k--===0)break;
    free--;
    const value=await word(file,l,slot);mark(bits,slot);
    if(tokens.has(value))continue;
    tokens.add(value);names.push(value[0].toUpperCase()+value.slice(1));
   }
   e.used=hex(bits);
   await writeFile(dir,metadataFile,JSON.stringify(meta));
   if(names.length===count)return names;
  }
  throw Error('Naming dictionaries are exhausted. A new list is required.');
 }
 return {
  requestPersistence:async()=>{try{return await storage?.persist?.()??false;}catch{return false;}},
  next:(existing=[],count=1)=>{if(!Number.isSafeInteger(count)||count<1)throw Error('Invalid name count.');return locked(async dir=>allocate(dir,await metadata(dir),existing,count));},
  reserveExisting:(existing=[])=>locked(async dir=>{
   const meta=await metadata(dir),lists=await getManifest();const tokens=wordsOf(existing);
   // Reserve the first list and all lists already in use, without
   // downloading future lists before they are needed.
   for(const l of lists.filter(l=>l.id===0||meta.lists.some(e=>e.id===l.id))){
    const e=await entry(meta,l),bits=unhex(e.used);
    await writeFile(dir,metadataFile,JSON.stringify(meta));
    const file=await dictionary(dir,l);await reserveWords(file,l,bits,tokens);e.used=hex(bits);
   }
   await writeFile(dir,metadataFile,JSON.stringify(meta));
  }),
  exportMetadata:()=>locked(metadata),
  importMetadata:raw=>locked(async dir=>{
   const incoming=validateNameMetadata(raw),lists=await getManifest();
   for(const l of incoming.lists){const known=lists.find(x=>x.id===l.id);if(known&&!sameList(known,l))throw Error('Naming dictionary '+l.id+' conflicts with the published list.');}
   let current;try{current=await metadata(dir);}catch(e){if(e.message!=='Naming history is missing. Import a preferences backup.')throw e;current=empty();}
   const result=mergeNameMetadata(current,incoming);
   await writeFile(dir,metadataFile,JSON.stringify(result));return result;
  })
 };
}
