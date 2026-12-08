// Standalone MessagePack records. Each file contains its own structure definitions.
// Do not use a shared external schema or JSON as an intermediate representation.
import './vendor/msgpackr.mjs';
const {Packr,Unpackr}=globalThis.msgpackr;
export function encodeArchive(value){
 const packed=new Packr({useRecords:true,structuredClone:true,moreTypes:true}).pack(value);
 return Uint8Array.from(packed);
}
export function decodeArchive(input){
 const bytes=input instanceof Uint8Array?input:new Uint8Array(input);
 return new Unpackr({useRecords:true,structuredClone:true,moreTypes:true}).unpack(bytes);
}
export function equalArchive(a,b,seen=new WeakMap()){
 if(Object.is(a,b))return true;
 if(!a||!b||typeof a!=='object'||typeof b!=='object'||a.constructor!==b.constructor)return false;
 if(seen.has(a))return seen.get(a)===b;
 seen.set(a,b);
 if(a instanceof Date)return a.getTime()===b.getTime();
 if(a instanceof Map){if(a.size!==b.size)return false;const x=[...a],y=[...b];return x.every((p,i)=>equalArchive(p,y[i],seen));}
 if(a instanceof Set){if(a.size!==b.size)return false;const x=[...a],y=[...b];return x.every((p,i)=>equalArchive(p,y[i],seen));}
 if(a instanceof ArrayBuffer)return equalArchive(new Uint8Array(a),new Uint8Array(b),seen);
 const keys=Object.keys(a);
 return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&equalArchive(a[k],b[k],seen));
}
