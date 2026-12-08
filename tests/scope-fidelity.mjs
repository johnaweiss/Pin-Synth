import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
// Compare Current geometry with previous release and validate every actual
// vertex of each independent implementation against the original samples.
const [oldDir,newDir]=process.argv.slice(2);if(!oldDir||!newDir)throw Error('Pass both version directories');
const load=(root,file)=>import(pathToFileURL(resolve(root,file)));
const bo=await load(oldDir,'output-scope.mjs'),ao=await load(newDir,'output-scope.mjs');
const {drawVanillaScope:av}=await load(newDir,'vanilla-scope.mjs');
const {default:AL}=await load(newDir,'vendor/oscilloscope.mjs');
function ctx(w,h){return {canvas:{width:w,height:h},points:[],beginPath(){this.points=[]},moveTo(x,y){this.points.push([x,y])},lineTo(x,y){this.points.push([x,y])},stroke(){}}}
let checks=0,max=0,baselineChecks=0;
for(const [w,h] of [[320,150],[960,300],[1920,600]])for(const count of [2,240,640,24000])for(const range of [.05,.2,1,3])for(const mode of ['original','vanilla','library']){
 const from=13,data=Float32Array.from({length:count+from},(_,i)=>.51*Math.sin(i*.73)+.44*Math.cos(i*.197)+(i%737===0?2.1:0)-(i%253===0?1.3:0));const a=ctx(w,h),b=ctx(w,h),samples=data.slice(from);
 if(mode==='original'){bo.drawOriginalTrace(a,data,{from,count},range);ao.drawOriginalTrace(b,samples,{from:0,count},range);assert.equal(a.points.length,b.points.length);for(let i=0;i<a.points.length;i++)for(let j=0;j<2;j++)assert.ok(Math.abs(a.points[i][j]-b.points[i][j])<1e-7);baselineChecks++;}
 else if(mode==='vanilla')av(b,samples,0,count,range);
 else{const r=Object.create(AL.prototype);r.timeDomain=samples;r.drawWindow(b,0,0,w,h,0,count,range);}
 const indices=new Set();let previous=-1;
 for(const [x,y] of b.points){
  const index=Math.round(x*(count-1)/(w-1));assert.ok(index>=previous&&index<count);previous=index;indices.add(index);
  const dx=Math.abs(x-index*(w-1)/(count-1)),dy=Math.abs(y-(h/2-samples[index]*(h/2-2)/range));
  assert.ok(dx<1e-7&&dy<1e-7,'Retained vertices must be truthful sample coordinates: '+mode);max=Math.max(max,dx,dy);
 }
 assert.ok(indices.has(0)&&indices.has(count-1));
 if(mode==='vanilla'||count<=w*2)assert.equal(indices.size,count);
 else if(mode==='library'){assert.equal(indices.size,Math.ceil(count/2)+(count%2===0?1:0));for(let i=0;i<count-1;i++)assert.equal(indices.has(i),i%2===0);}
 else{
  for(let x=0;x<w;x++){const start=Math.floor(x*count/w),end=Math.floor((x+1)*count/w);let lo=start,hi=start;for(let j=start+1;j<end;j++){if(samples[j]<samples[lo])lo=j;if(samples[j]>samples[hi])hi=j;}assert.ok(indices.has(lo)&&indices.has(hi));}
 }
 checks++;
}
console.log(JSON.stringify({checks,baselineChecks,maxCoordinateDifferencePx:max}));
