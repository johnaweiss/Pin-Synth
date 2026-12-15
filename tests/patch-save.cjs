// Chromium regression for the Matrix Save action, picker label and binary storage.
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {readFile}=require('node:fs/promises');
const {resolve,extname,sep}=require('node:path');
const {chromium}=require('playwright');

const root=resolve(__dirname,'..');
const types={'.html':'text/html','.css':'text/css','.mjs':'text/javascript','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.ini':'text/plain','.png':'image/png'};
const server=createServer(async(req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname;
 const file=resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
 if(!file.startsWith(root+sep)){res.writeHead(403).end();return;}
 try{const body=await readFile(file);res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Cache-Control':'no-store'}).end(body);}
 catch{res.writeHead(404).end();}
});

async function run(){
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 try{
  const page=await browser.newPage({viewport:{width:1280,height:880},serviceWorkers:'block',acceptDownloads:true});
  const {decodeArchive}=await import('../src/js/archive-codec.mjs');
  const name='FM save check',picker=page.locator('#saved-patches');
  const ready=()=>page.waitForFunction(()=>!document.querySelector('#instrument').inert&&!document.querySelector('#random').disabled);
  const snapshot=()=>page.evaluate(async name=>{
   const {decodeArchive}=await import('/src/js/archive-codec.mjs');
   const read=request=>new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
   const db=await read(indexedDB.open('pin-synth-storage-v2',1));
   try{
    const store=db.transaction('records','readonly').objectStore('records');
    const [patches,editor]=await Promise.all([read(store.get('patch-matrix-presets-v1')),read(store.get('patch-matrix-state-v1'))]);
    return {saved:decodeArchive(patches.value).find(p=>p.name===name),editor:decodeArchive(editor.value)};
   }finally{db.close();}
  },name);
  await page.goto('http://127.0.0.1:'+server.address().port);await ready();

  // The fresh Matrix already has a center-panned sine. Connect an LFO to its frequency input.
  await page.locator('#matrix [data-pin-key="6:2"]').click();
  await page.locator('#patch-save-options').click();await page.locator('#save-patch-as').click();
  const entry=page.locator('#library-name-input');
  await entry.fill(name);await entry.press('Enter');
  await page.waitForFunction(name=>document.querySelector('#saved-patches').textContent.includes(name),name);await ready();
  assert.equal(await picker.textContent(),name,'a newly saved patch must display as saved');

  await page.locator('#matrix [data-pin-key="7:2"]').click();
  assert.equal(await picker.textContent(),name+' · unsaved','the new FM route must mark the patch as edited');
  await page.locator('#save').click();await ready();
  assert.equal(await picker.textContent(),name,'overwriting the patch must clear the unsaved indicator');
  const {saved,editor}=await snapshot();
  assert.equal(editor.workingPresetName,name);
  assert.deepEqual({...saved,name:'Draft patch'},editor.draftPatch);
  assert.deepEqual(saved.pins.map(({source,row})=>[source,row]),[[0,8],[6,2],[7,2]]);
  assert.equal(saved.pins[0].pan,0);

  await page.reload();await ready();
  assert.equal(await picker.textContent(),name,'reload must preserve the saved indicator');
  assert.deepEqual((await snapshot()).saved,saved);
  await picker.click();
  const downloading=page.waitForEvent('download');
  await page.locator('#saved-patch-list-actions').getByRole('button',{name:'Export current',exact:true}).click();
  const archive=decodeArchive(await readFile(await (await downloading).path()));
  assert.equal(archive.scope,'current');
  assert.deepEqual(archive.patches,[saved],'the normalized Matrix patch must match the saved contents');
  console.log('PASS center-panned FM patch shows saved after both save actions, detects edits, and matches stored content after reload');
 }finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
