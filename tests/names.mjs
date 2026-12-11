import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash,webcrypto} from 'node:crypto';
import {createNameAllocator,mergeNameMetadata,validateNameMetadata} from '../src/js/name-allocator.mjs';

let checks=0;
function check(value,label){assert.ok(value,label);console.log('PASS '+label);checks++;}
const root=new URL('../name-dictionaries/',import.meta.url);
const shipped=JSON.parse(readFileSync(new URL('manifest.json',root),'utf8'));
const allWords=new Set();
for(const [i,list] of shipped.lists.entries()){
 const data=readFileSync(new URL(list.file,root));
 check(list.id===i&&list.width===7&&data.length===list.count*list.width&&createHash('sha256').update(data).digest('hex')===list.sha256,'published list '+i+' has immutable identity and exact seven-byte slots');
 let previous='';
 for(let k=0;k<list.count;k++){
  const w=data.subarray(k*list.width,(k+1)*list.width).toString('ascii').trimEnd();
  assert.match(w,/^[a-z]{2,7}$/);assert.ok(w>previous);assert.ok(!allWords.has(w));allWords.add(w);previous=w;
 }
}
check(shipped.lists[0].count===15000&&allWords.size===shipped.lists.reduce((n,l)=>n+l.count,0),'list 0 contains 15,000 distinct alphabetic words; all lists are non-overlapping');
function fixture(words,id){
 const body=words.map(w=>w.padEnd(7,' ')).join('');
 return {body,descriptor:{id,count:words.length,width:7,file:id+'.txt',sha256:createHash('sha256').update(body).digest('hex')}};
}
const f0=fixture(['amber','birch','coral','dusk'],0),f1=fixture(['echo','fern'],1);
function harness(fixtures=[f0]){
 const files=new Map();let queue=Promise.resolve(),downloads=0,persisted=0,failWrite=false;
 const dir={
  async getDirectoryHandle(){return dir;},
  async *keys(){yield* files.keys();},
  async getFileHandle(name,{create=false}={}){
   if(!files.has(name)&&!create)throw Object.assign(Error('not found'),{name:'NotFoundError'});
   return {
    async getFile(){return files.get(name)??new Blob();},
    async createWritable(){
     let next;return {async write(value){if(failWrite&&name==='usage.json')throw Error('disk full');next=new Blob([value]);},async close(){files.set(name,next);},async abort(){}};
    }
   };
  }
 };
 const storage={getDirectory:async()=>dir,persist:async()=>{persisted++;return true;}};
 const locks={request(_name,fn){const result=queue.then(fn);queue=result.catch(()=>{});return result;}};
 const fetcher=async url=>{
  const path=new URL(url).pathname;
  if(path.endsWith('manifest.json'))return new Response(JSON.stringify({format:1,lists:fixtures.map(f=>f.descriptor)}));
  downloads++;const f=fixtures.find(x=>path.endsWith('/'+x.descriptor.file));return f?new Response(f.body):new Response('',{status:404});
 };
 return {files,make:()=>createNameAllocator({storage,locks,fetcher,crypto:webcrypto,random:()=>0,manifestURL:new URL('https://example.invalid/manifest.json')}),append:f=>fixtures.push(f),get downloads(){return downloads;},get persisted(){return persisted;},fail:()=>{failWrite=true;}};
}
{
 const h=harness(),a=h.make();check(await a.requestPersistence()&&h.persisted===1,'startup requests browser storage persistence');
 await a.reserveExisting(['Amber-OLD','Other Birch']);check(h.downloads===1,'dictionary downloaded once into OPFS');
 const first=await a.next(),second=await h.make().next();
 check(first[0]==='Coral'&&second[0]==='Dusk','existing words, names across reloads and deleted names are never allocated again');
 const usage=await a.exportMetadata();check(usage.lists[0].used==='0f'&&!JSON.stringify(usage).includes('Coral'),'preferences contain history bitmap and no dictionary words');
 await assert.rejects(a.next(),/exhausted/);check(true,'exhaustion never adds a random or numeric suffix');
 h.append(f1);const third=await a.next();
 check(third[0]==='Echo'&&h.downloads===2,'exhaustion refreshes manifest and downloads next immutable list');
}
{
 const h=harness(),a=h.make(),b=h.make();
 const result=await Promise.all([a.next(),b.next(),a.next(),b.next()]);
 check(new Set(result.flat()).size===4,'exclusive Web Lock prevents duplicate allocations across tabs');
}
{
 const left=harness(),right=harness(),a=left.make(),b=right.make();
 await a.reserveExisting(['Amber']);await b.reserveExisting(['Birch']);
 const merged=await b.importMetadata(await a.exportMetadata());
 check(merged.lists[0].used==='03','settings import merges independent installations with bitwise OR');
 check((await b.next())[0]==='Coral','merged installation avoids all historically used words');
 const corrupt=structuredClone(merged);corrupt.lists[0].sha256='0'.repeat(64);
 await assert.rejects(b.importMetadata(corrupt),/conflicts/);
 check((await b.exportMetadata()).lists[0].used==='07','incompatible list ID rejected without replacing usage metadata');
 const bad=structuredClone(merged);bad.lists[0].used='ff';assert.throws(()=>validateNameMetadata(bad),/bitmap/);
 check(true,'out-of-range bitmap bits rejected');
 const fresh=harness(),c=fresh.make();await c.importMetadata(await b.exportMetadata());
 check((await c.next())[0]==='Dusk','imported preference metadata restores history after full storage eviction');
}
{
 const h=harness(),a=h.make();await a.next();h.files.delete('list-0.txt');
 check((await a.next())[0]==='Birch'&&h.downloads===2,'evicted dictionary is downloaded again using retained bitmap');
 h.files.delete('usage.json');await assert.rejects(a.next(),/history is missing/);
 check(true,'orphaned dictionary never silently starts allocating used slots');
}
{
 const corrupt={...f0,body:f0.body.replace('amber','acorn')},h=harness([corrupt]);
 await assert.rejects(h.make().next(),/integrity verification/);check(true,'corrupt downloaded dictionary rejected by SHA-256');
 const disk=harness(),a=disk.make();disk.fail();await assert.rejects(a.next(),/disk full/);check(true,'storage write failure never returns an uncommitted name');
}
console.log(checks+' naming checks passed');
