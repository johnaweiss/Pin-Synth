import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
// Usage: node tests/scope-fidelity.mjs /path/to/old-version-dir /path/to/new-version-dir
const [oldDir,newDir]=process.argv.slice(2);if(!oldDir||!newDir)throw Error('Pass both version directories');
const load=(root,file)=>import(pathToFileURL(resolve(root,file)));
const bo=await load(oldDir,'output-scope.mjs'),ao=await load(newDir,'output-scope.mjs');
const {drawVanillaScope:bv}=await load(oldDir,'scope-comparison.mjs'),{drawVanillaScope:av}=await load(newDir,'scope-comparison.mjs');
const {default:BL}=await load(oldDir,'vendor/oscilloscope.mjs'),{default:AL}=await load(newDir,'vendor/oscilloscope.mjs');
function ctx(w,h){return {canvas:{width:w,height:h},points:[],beginPath(){this.points=[]},moveTo(x,y){this.points.push([x,y])},lineTo(x,y){this.points.push([x,y])},stroke(){}}}
let checks=0,max=0;
for(const [w,h] of [[320,150],[960,300],[125,67]])for(const count of [2,240,640,24000])for(const range of [.05,.2,1,3])for(const mode of ['original','vanilla','library']){
 const from=13,data=Float32Array.from({length:count+from},(_,i)=>.51*Math.sin(i*.73)+.44*Math.cos(i*.197)+(i%737===0?2.1:0)-(i%253===0?1.3:0)); const a=ctx(w,h),b=ctx(w,h);
 if(mode==='original'){
  // The legacy Current renderer artificially clamped manual-range excursions.
  // Use the legacy unclamped renderer as reference when there are excursions.
  if(data.subarray(from).some(v=>Math.abs(v)>range))bv(a,data,from,count,range);else bo.drawOriginalTrace(a,data,{from,count},range);
  ao.drawOriginalTrace(b,data.slice(from),{from:0,count},range);
 }
 else if(mode==='vanilla'){bv(a,data,from,count,range);av(b,data.slice(from),0,count,range);}
 else{const l=Object.create(BL.prototype),r=Object.create(AL.prototype);l.timeDomain=data;r.timeDomain=data.slice(from);l.drawWindow(a,0,0,w,h,from,count,range);r.drawWindow(b,0,0,w,h,0,count,range);}
 assert.equal(a.points.length,b.points.length);for(let i=0;i<a.points.length;i++)for(let j=0;j<2;j++){const delta=Math.abs(a.points[i][j]-b.points[i][j]);assert.ok(delta<1e-7);max=Math.max(max,delta);}checks++;
}
console.log(JSON.stringify({checks,maxCoordinateDifferencePx:max}));
