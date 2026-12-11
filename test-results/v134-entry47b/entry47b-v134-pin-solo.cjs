// Entry 47 check (rerun b) (v134 pin Solo scope in the real app). Usage: node entry47-v134-pin-solo.cjs <app-root> <out-dir>
// Plays the matrix, solos a connected output pin from its context menu, checks the scope dialog is modeless,
// closes it, then ends solo. Prints raw JSON; writes screenshots.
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
const state=()=>{const d=document.getElementById('pin-scope-dialog');return {dialogOpen:d.open,dialogModal:d.matches(':modal'),scopeStatus:document.getElementById('pin-scope-status').textContent,
 route:document.getElementById('pin-scope-route')?.textContent,soloStopHidden:document.getElementById('pin-solo-stop').hidden,soloReopenHidden:document.getElementById('pin-solo-reopen').hidden,
 soloPins:[...document.querySelectorAll('[data-pin-key].pin-solo')].map(p=>p.dataset.pinKey),menuOpen:!document.getElementById('global-menu').hidden};};
(async()=>{
 await mkdir(outDir,{recursive:true});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--autoplay-policy=no-user-gesture-required']});
 const out={pageErrors:[],steps:[]};
 try{
  const page=await browser.newPage({viewport:{width:1280,height:900},serviceWorkers:'block'});
  page.on('pageerror',e=>out.pageErrors.push(e.message));
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await page.waitForSelector('#play:not([disabled])',{timeout:20000});
  await page.click('#play');await page.waitForTimeout(1500);
  const pin=page.locator('.out-cell [data-pin-key].connected').first();
  out.soloKey=await pin.getAttribute('data-pin-key');
  await pin.click({button:'right'});await page.click('#pin-menu-solo');await page.waitForTimeout(2000);
  out.steps.push({step:'solo opened',...await page.evaluate(state)});
  await page.screenshot({path:join(outDir,'solo-open.png')});
  // Modeless: the page behind stays usable while the scope is open.
  // Click a page control outside the scope panel (a source button not covered by the dialog).
  await page.evaluate(()=>{window.__clicks=[];document.addEventListener('click',e=>window.__clicks.push(e.target.closest('button')?.className||e.target.tagName),true);});
  const target=await page.evaluateHandle(()=>[...document.querySelectorAll('button.source')].find(b=>{const r=b.getBoundingClientRect(),c=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return b.contains(c);}));
  out.outsideTarget=await target.evaluate(b=>b.getAttribute('aria-label'));
  await target.asElement().click();await page.waitForTimeout(300);
  out.steps.push({step:'clicked page control outside scope',clicks:await page.evaluate(()=>window.__clicks),...await page.evaluate(state)});
  await page.click('#pin-scope-close');await page.waitForTimeout(500);
  const a=await page.evaluate(state);await page.waitForTimeout(1500);const b=await page.evaluate(state);
  out.steps.push({step:'scope closed',...a},{step:'scope closed +1.5 s',...b});
  await page.screenshot({path:join(outDir,'solo-closed.png')});
  await page.click('#pin-solo-stop');await page.waitForTimeout(500);
  out.steps.push({step:'solo ended',...await page.evaluate(state)});
  await page.screenshot({path:join(outDir,'solo-ended.png')});
 }finally{await browser.close();server.close();}
 console.log(JSON.stringify(out,null,1));
})().catch(e=>{console.error('ERR',e.stack||e.message);process.exitCode=1;});
