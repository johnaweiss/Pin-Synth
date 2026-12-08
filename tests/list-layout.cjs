// Browser regression: run with Node and Playwright's Chromium installed.
// Checks the actual shared list sizes and resize grip geometry, not CSS text.
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {readFile}=require('node:fs/promises');
const {resolve,extname,sep}=require('node:path');
const {chromium}=require('playwright');
const root=resolve(__dirname,'..');
const types={'.html':'text/html','.css':'text/css','.mjs':'text/javascript','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.ini':'text/plain','.png':'image/png'};
const server=createServer(async(req,res)=>{
 const file=resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/^\/$/,'/index.html'));
 if(!file.startsWith(root+sep)){res.writeHead(403).end();return;}
 try{const body=await readFile(file);res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Cache-Control':'no-store'}).end(body);}
 catch{if(!res.headersSent)res.writeHead(404);res.end();}
});
async function run(){
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 try{
  const page=await browser.newPage({viewport:{width:1280,height:880},serviceWorkers:'block'});
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.waitForSelector('.popup-resizable',{state:'attached'});
  const measure=async(id,height)=>page.evaluate(({id,height})=>{
   const panel=document.getElementById(id);
   for(const other of document.querySelectorAll('.popup-resizable')){
    if(other===panel)continue;
    if(other.tagName==='DIALOG'){if(other.open)other.close();}
    else other.hidden=true;
   }
   if(panel.tagName==='DIALOG'){if(!panel.open)panel.show();}else panel.hidden=false;
   if(id==='step-pane')document.querySelector('#step-random-group-panel').hidden=false;
   panel.classList.add('popup-resized');panel.style.setProperty('--popup-height',height+'px');
   const bounds=panel.getBoundingClientRect(),grip=panel.querySelector('.popup-resize-bottom').getBoundingClientRect();
   return {height:bounds.height,gap:bounds.bottom-grip.bottom,
    bottomInset:parseFloat(getComputedStyle(panel).paddingBottom)+parseFloat(getComputedStyle(panel).borderBottomWidth),
    lists:[...panel.querySelectorAll('synth-listbox')].map(list=>({id:list.id,height:list.getBoundingClientRect().height,max:getComputedStyle(list).maxHeight}))};
  },{id,height});
  for(const id of ['saved-patch-pane','envelope-profile-dialog','sequence-more','step-pane']){
   if(id==='sequence-more'){
    await page.evaluate(()=>{const d=document.querySelector('#envelope-profile-dialog');if(d.open)d.close();});
    await page.locator('#global-menu-toggle').click();
    await page.locator('#global-sequencer').click();
   }
   for(const height of [500,700,550]){
    const result=await measure(id,height);
    assert.ok(Math.abs(result.height-height)<2,id+' height');
    assert.ok(Math.abs(result.gap-result.bottomInset)<2,id+' resize grip must stay at bottom: '+JSON.stringify(result));
    assert.ok(result.lists.every(l=>l.height>0&&l.max==='none'),id+' lists fill available space: '+JSON.stringify(result));
    console.log('PASS',id,height,result.lists.map(l=>l.id+': '+Math.round(l.height)+'px').join(', '));
   }
  }
 }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
