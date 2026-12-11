// Entry 44 check (v137 shared scope frame). Usage: node entry44-v137-scope-frame.cjs <app-root> <out-dir>
// Prints raw JSON per canvas/mode: computed frame style, geometry, bitmap size, and frame/inner pixels; writes screenshots.
const {createServer}=require('node:http');
const {readFile,mkdir}=require('node:fs/promises');
const {resolve,extname,sep,join}=require('node:path');
const {chromium}=require('playwright');
const root=resolve(process.argv[2]),outDir=resolve(process.argv[3]);
const types={'.html':'text/html','.css':'text/css','.mjs':'text/javascript','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.ini':'text/plain','.png':'image/png'};
const server=createServer(async(req,res)=>{
 const file=resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/^\/$/,'/index.html'));
 if(!file.startsWith(root+sep)){res.writeHead(403).end();return;}
 try{const body=await readFile(file);res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Cache-Control':'no-store'}).end(body);}
 catch{if(!res.headersSent)res.writeHead(404);res.end();}
});
const measure=id=>{
 const c=document.getElementById(id),cs=getComputedStyle(c),r=c.getBoundingClientRect();
 const rules=[];for(const sheet of document.styleSheets){let list;try{list=sheet.cssRules;}catch{continue;}for(const rule of list)if(rule.selectorText&&c.matches(rule.selectorText)&&/border/.test(rule.style.cssText))rules.push(rule.selectorText+'{'+rule.style.cssText+'}');}
 return {id,className:c.className,border:['Top','Right','Bottom','Left'].map(s=>cs['border'+s+'Width']+' '+cs['border'+s+'Style']+' '+cs['border'+s+'Color']),borderRadius:cs.borderRadius,boxSizing:cs.boxSizing,rect:{x:r.x,y:r.y,w:r.width,h:r.height},client:{w:c.clientWidth,h:c.clientHeight},bitmap:{w:c.width,h:c.height},borderRules:rules};
};
// Reads pixels of a PNG element screenshot inside the page: frame ring (x or y = 0 or last) and the ring just inside it.
const pixels=async b64=>{
 const img=new Image();img.src='data:image/png;base64,'+b64;await img.decode();
 const cv=document.createElement('canvas');cv.width=img.width;cv.height=img.height;const g=cv.getContext('2d');g.drawImage(img,0,0);
 const d=g.getImageData(0,0,cv.width,cv.height).data,W=cv.width,H=cv.height,at=(x,y)=>{const i=(y*W+x)*4;return d[i]+','+d[i+1]+','+d[i+2];};
 const ring=(k)=>{const s=new Map();for(let x=k;x<W-k;x++){for(const y of [k,H-1-k]){const p=at(x,y);s.set(p,(s.get(p)||0)+1);}}for(let y=k;y<H-k;y++){for(const x of [k,W-1-k]){const p=at(x,y);s.set(p,(s.get(p)||0)+1);}}return Object.fromEntries(s);};
 return {png:{w:W,h:H},outerRing:ring(0),innerRing:ring(1),center:at(W>>1,H>>1)};
};
(async()=>{
 await mkdir(outDir,{recursive:true});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 const out={pageErrors:[],results:[]};
 try{
  const page=await browser.newPage({viewport:{width:1000,height:900},deviceScaleFactor:1,serviceWorkers:'block'});
  page.on('pageerror',e=>out.pageErrors.push(e.message));
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await page.waitForFunction(()=>!document.getElementById('reverb-unlock').disabled,null,{timeout:15000}).catch(()=>{});
  await page.click('#global-menu-toggle');await page.click('#global-output');
  await page.click('#global-menu-close').catch(()=>{});
  await page.waitForSelector('#output-palette:not([hidden])');
  for(const mode of ['original','vanilla','library']){
   await page.selectOption('#scope-implementation',mode);
   await page.waitForTimeout(500);
   const m=await page.evaluate(measure,'scope-canvas');m.mode=mode;
   const shot=await page.locator('#scope-canvas').screenshot({path:join(outDir,'output-scope-'+mode+'.png')});
   m.pixels=await page.evaluate(pixels,shot.toString('base64'));
   out.results.push(m);
  }
  await page.evaluate(()=>{const d=document.getElementById('pin-scope-dialog');if(!d.open)d.show();});
  await page.waitForTimeout(500);
  const p=await page.evaluate(measure,'pin-scope-canvas');p.mode='pin-solo';
  const shot=await page.locator('#pin-scope-canvas').screenshot({path:join(outDir,'pin-scope.png')});
  p.pixels=await page.evaluate(pixels,shot.toString('base64'));
  out.results.push(p);
  await page.screenshot({path:join(outDir,'page.png'),fullPage:true});
 }finally{await browser.close();server.close();}
 console.log(JSON.stringify(out,null,1));
})().catch(e=>{console.error('ERR',e.stack||e.message);process.exitCode=1;});
