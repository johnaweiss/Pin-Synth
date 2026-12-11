// Entry 43 check (v137 Output layout). Usage: node entry43-v137-output-layout.cjs <app-root> <out-dir>
// Prints raw JSON measurements per viewport width; writes screenshots to <out-dir>.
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
const caption=()=>{const c=document.getElementById('reverb-mode-description');return {hidden:c.hidden,text:c.textContent,visible:c.offsetParent!==null&&c.getBoundingClientRect().height>0};};
(async()=>{
 await mkdir(outDir,{recursive:true});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 const out={};
 try{
  for(const width of [1000,700,651,650,600,400]){
   const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto('http://127.0.0.1:'+server.address().port+'/');
   await page.waitForFunction(()=>!document.getElementById('reverb-unlock').disabled,null,{timeout:15000}).catch(()=>{});
   await page.click('#global-menu-toggle');await page.click('#global-output');
   await page.click('#global-menu-close').catch(()=>{});
   await page.waitForSelector('#output-palette:not([hidden])');
   const m=await page.evaluate(caption=>{
    const box=id=>{const r=document.getElementById(id).closest('.control').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};};
    const g=document.querySelector('.output-scroll .output-controls'),gr=g.getBoundingClientRect(),cs=getComputedStyle(g);
    return {innerWidth,grid:{x:gr.x,w:gr.width,columns:cs.gridTemplateColumns,paddingLeft:cs.paddingLeft,paddingRight:cs.paddingRight},volume:box('output-volume'),wet:box('wet'),tail:box('tail'),unlockDisabled:document.getElementById('reverb-unlock').disabled,lockedCaption:(new Function('return ('+caption+')()'))()};
   },caption.toString());
   await page.screenshot({path:join(outDir,'output-'+width+'-locked.png'),fullPage:true});
   if(!m.unlockDisabled){
    await page.click('#reverb-unlock');m.unlockedCaption=await page.evaluate(caption);
    await page.screenshot({path:join(outDir,'output-'+width+'-unlocked.png'),fullPage:true});
    await page.click('#reverb-unlock');m.relockedCaption=await page.evaluate(caption);
   }
   m.pageErrors=errors;out[width]=m;await page.close();
  }
 }finally{await browser.close();server.close();}
 console.log(JSON.stringify(out,null,1));
})().catch(e=>{console.error('ERR',e.stack||e.message);process.exitCode=1;});
