import {encodeArchive,decodeArchive,equalArchive} from './archive-codec.mjs';
import {decodeProjects,projectArchive} from './projects.mjs';
import {newCodename} from './library-data.mjs';
// OPFS access and all full-file codec work happen outside the editor thread.
const projectDirectory='pin-synth-projects-v2';
let directory;
async function root(){return directory??=await (await navigator.storage.getDirectory()).getDirectoryHandle(projectDirectory,{create:true});}
function validFile(name){if(typeof name!=='string'||!/^[a-f0-9-]{36}\.msgpack$/.test(name))throw Error('Invalid project storage key.');return name;}
async function readFile(file){return (await (await root()).getFileHandle(validFile(file))).getFile();}
async function run({op,value,file,verify=false}){
 switch(op){
  case 'open': await root();return true;
  case 'purge': {
   const origin=await navigator.storage.getDirectory();
   try{await origin.removeEntry(projectDirectory,{recursive:true});}
   catch(e){if(e.name!=='NotFoundError')throw e;}
   directory=undefined;
   return true;
  }
  case 'encode': return encodeArchive(value);
  case 'encodeRecords': return value.map(([key,record])=>[key,encodeArchive(record)]);
  case 'decodeRecords': return value.map(([key,bytes])=>[key,decodeArchive(bytes)]);
  case 'decode': return decodeArchive(await value.arrayBuffer());
  case 'read': return decodeArchive(await (await readFile(file)).arrayBuffer());
  case 'decodeProjects': return decodeProjects(decodeArchive(await value.arrayBuffer()));
  case 'remove':
   try{await (await root()).removeEntry(validFile(file));}
   catch(e){if(e.name!=='NotFoundError')throw e;}
   return true;
  case 'store': {
   const name=newCodename()+'.msgpack',dir=await root(),handle=await dir.getFileHandle(name,{create:true});
   try{
    const archive=projectArchive(value),bytes=encodeArchive(archive),stream=await handle.createWritable();
    try{await stream.write(bytes);await stream.close();}catch(e){await stream.abort().catch(()=>{});throw e;}
    if(verify&&!equalArchive(archive,decodeArchive(await (await handle.getFile()).arrayBuffer())))throw Error('Archive verification failed.');
    return {file:name,bytes:bytes.byteLength};
   }catch(e){await dir.removeEntry(name).catch(()=>{});throw e;}
  }
  default:throw Error('Unknown archive operation.');
 }
}
self.onmessage=async({data})=>{
 try{
  const value=await run(data);
  const transfer=value instanceof Uint8Array?[value.buffer]:data.op==='encodeRecords'?value.map(([,bytes])=>bytes.buffer):[];
  self.postMessage({id:data.id,value},transfer);
 }catch(e){self.postMessage({id:data.id,error:e.message??String(e)});}
};
