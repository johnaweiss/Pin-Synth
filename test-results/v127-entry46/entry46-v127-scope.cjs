// Entry 46 check (v127 Output scope in the real app). Usage: node entry46-v127-scope.cjs <app-root> <out-dir>
// Plays the matrix; records the Independent checkbox, status and Auto-window label with Independent on, off and on again.
// Prints raw JSON; writes screenshots.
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
const read=()=>{const c=document.getElementById('scope-independent');return {independentExists:!!c,independentType:c?.type,independentChecked:c?.checked,independentLabel:c?.closest('label')?.textContent.trim(),
 status:document.getElementById('scope-status').textContent,rangeLabel:document.getElementById('scope-range-label').textContent,window:document.getElementById('scope-window').value};};
(async()=>{
 await mkdir(outDir,{recursive:true});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--autoplay-policy=no-user-gesture-required']});
 const out={pageErrors:[],steps:[]};
 try{
  const page=await browser.newPage({viewport:{width:1000,height:900},serviceWorkers:'block'});
  page.on('pageerror',e=>out.pageErrors.push(e.message));
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await page.waitForSelector('#play:not([disabled])',{timeout:20000});
  await page.click('#play');
  await page.waitForTimeout(1500);
  await page.click('#global-menu-toggle');await page.click('#global-output');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#output-palette:not([hidden])');
  await page.locator('#scope-canvas').scrollIntoViewIfNeeded();
  await page.waitForTimeout(2000);
  out.steps.push({step:'default',...await page.evaluate(read)});
  await page.locator('#output-scope').screenshot({path:join(outDir,'scope-independent-on.png')});
  await page.uncheck('#scope-independent');await page.waitForTimeout(1500);
  out.steps.push({step:'independent off',...await page.evaluate(read)});
  await page.locator('#output-scope').screenshot({path:join(outDir,'scope-independent-off.png')});
  await page.check('#scope-independent');await page.waitForTimeout(1500);
  out.steps.push({step:'independent on again',...await page.evaluate(read)});
 }finally{await browser.close();server.close();}
 console.log(JSON.stringify(out,null,1));
})().catch(e=>{console.error('ERR',e.stack||e.message);process.exitCode=1;});
