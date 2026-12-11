// Entry 56 check (v125 Undo placement). Usage: node entry56-v125-undo-position.cjs <app-root> <out-dir>
// At 1280 and 390 px wide, records the on-screen boxes of Random Envelopes, Undo and Trigger and the order of all
// visible buttons in their row. Prints raw JSON; writes screenshots.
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
(async()=>{
 await mkdir(outDir,{recursive:true});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 const out={pageErrors:[],views:{}};
 try{
  for(const [name,w,h] of [['desktop',1280,900],['narrow',390,844]]){
   const page=await browser.newPage({viewport:{width:w,height:h},serviceWorkers:'block'});
   page.on('pageerror',e=>out.pageErrors.push(name+': '+e.message));
   await page.goto('http://127.0.0.1:'+server.address().port+'/');
   await page.waitForSelector('#play:not([disabled])',{timeout:20000});
   out.views[name]=await page.evaluate(()=>{
    const box=id=>{const e=document.getElementById(id);if(!e)return null;const r=e.getBoundingClientRect();return {text:e.textContent.trim(),x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),visible:r.width>0&&r.height>0};};
    const ids=['random','random-envelopes','back','trigger','play'];
    const visible=[...document.querySelectorAll('button')].filter(b=>{const r=b.getBoundingClientRect();return r.width>0&&r.height>0;}).map(b=>{const r=b.getBoundingClientRect();return {id:b.id,text:b.textContent.trim().slice(0,20),x:Math.round(r.x),y:Math.round(r.y)};});
    return {boxes:Object.fromEntries(ids.map(id=>[id,box(id)])),visibleButtonsTopToBottomLeftToRight:visible.sort((a,b)=>a.y-b.y||a.x-b.x).slice(0,30)};
   });
   await page.screenshot({path:join(outDir,name+'.png')});
   await page.close();
  }
 }finally{await browser.close();server.close();}
 console.log(JSON.stringify(out,null,1));
})().catch(e=>{console.error('ERR',e.stack||e.message);process.exitCode=1;});
