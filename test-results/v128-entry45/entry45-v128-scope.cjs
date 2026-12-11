// Entry 45 check (v128 Output scope in the real app). Usage: node entry45-v128-scope.cjs <app-root> <out-dir>
// Plays the matrix, then per scope mode records the status text, scope draw times and display-frame times; checks the
// Trigger/Independent grouping. Prints raw JSON; writes screenshots.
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
// Records each scope clear (one per draw) and each display-frame timestamp.
const hooks=()=>{
 window.__draws=[];window.__frames=new Set();
 const fill=CanvasRenderingContext2D.prototype.fillRect;
 CanvasRenderingContext2D.prototype.fillRect=function(...a){if(this.canvas.id==='scope-canvas')window.__draws.push(performance.now());return fill.apply(this,a);};
 const raf=window.requestAnimationFrame.bind(window);
 window.requestAnimationFrame=cb=>raf(t=>{window.__frames.add(t);cb(t);});
};
(async()=>{
 await mkdir(outDir,{recursive:true});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--autoplay-policy=no-user-gesture-required']});
 const out={pageErrors:[],modes:[]};
 try{
  const page=await browser.newPage({viewport:{width:1000,height:900},serviceWorkers:'block'});
  page.on('pageerror',e=>out.pageErrors.push(e.message));
  await page.addInitScript(hooks);
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await page.waitForSelector('#play:not([disabled])',{timeout:20000});
  await page.click('#play');
  await page.waitForTimeout(1500);
  await page.click('#global-menu-toggle');await page.click('#global-output');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#output-palette:not([hidden])');
  await page.locator('#scope-canvas').scrollIntoViewIfNeeded();
  out.grouping=await page.evaluate(()=>{
   const edge=document.getElementById('scope-edge').closest('label'),ind=document.getElementById('scope-independent').closest('label');
   const r=e=>{const b=e.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height};};
   return {edgeParentClass:edge.parentElement.className,independentParentClass:ind.parentElement.className,sameParent:edge.parentElement===ind.parentElement,
    parentChildren:[...edge.parentElement.children].map(c=>c.textContent.trim().slice(0,30)),parentRect:r(edge.parentElement),edgeRect:r(edge),independentRect:r(ind)};
  });
  for(const mode of ['original','vanilla','library']){
   await page.selectOption('#scope-implementation',mode);
   await page.waitForTimeout(1500);
   await page.evaluate(()=>{window.__draws=[];window.__frames.clear();});
   await page.waitForTimeout(2000);
   const m=await page.evaluate(()=>({status:document.getElementById('scope-status').textContent,draws:window.__draws.slice(),frames:[...window.__frames]}));
   const gaps=m.draws.slice(1).map((t,i)=>t-m.draws[i]);
   out.modes.push({mode,status:m.status,drawCount:m.draws.length,frameCount:m.frames.length,minDrawGapMs:gaps.length?Math.min(...gaps):null,drawTimes:m.draws,frameTimes:m.frames});
   await page.locator('#output-scope').screenshot({path:join(outDir,'scope-'+mode+'.png')});
  }
  await page.screenshot({path:join(outDir,'page.png'),fullPage:true});
 }finally{await browser.close();server.close();}
 console.log(JSON.stringify(out,null,1));
})().catch(e=>{console.error('ERR',e.stack||e.message);process.exitCode=1;});
