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
  const {decodeArchive,encodeArchive}=await import('../src/js/archive-codec.mjs');
  const name='FM save check',picker=page.locator('#saved-patches');
  const ready=()=>page.waitForFunction(()=>!document.querySelector('#instrument').inert&&!document.querySelector('#random').disabled);
  const snapshot=()=>page.evaluate(async name=>{
   const {decodeArchive}=await import('/src/js/archive-codec.mjs');
   const read=request=>new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
   const db=await read(indexedDB.open('pin-synth-storage-v2',1));
   try{
    const store=db.transaction('records','readonly').objectStore('records');
    const rows=await read(store.getAll());
    const records=new Map(rows.map(row=>[row.key,decodeArchive(row.value)]));
    const {active}=records.get('pin-synth-project-manifest-v2');
    const {objects}=records.get('project-catalog:'+active);
    const saved=records.get('patch-matrix-presets-v1').find(p=>objects[p._id]===name);
    return {saved,editor:records.get('patch-matrix-state-v1')};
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
  await page.locator('#back').click();
  assert.equal(await picker.textContent(),name,'one Undo restores the patch saved status');
  await page.locator('#redo').click();
  assert.equal(await picker.textContent(),name+' · unsaved','Redo restores the patch edit');
  await page.locator('#save').click();await ready();
  assert.equal(await picker.textContent(),name,'overwriting the patch must clear the unsaved indicator');
  const {saved,editor}=await snapshot();
  const {_id,...settings}=saved;
  assert.equal(editor.workingPresetId,_id);
  assert.deepEqual({...settings,name:'Draft patch'},editor.draftPatch);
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
  assert.deepEqual(archive.patches,[{...settings,name}],'the normalized Matrix patch must match the saved contents');
  console.log('PASS center-panned FM patch shows saved after both save actions, detects edits, and matches stored content after reload');

  const go=async id=>{
   await page.locator('#global-menu-toggle').click();
   await page.locator('[data-screen="'+id+'"]').click();
   await page.locator('#global-menu-close').click();
  };
  const saveAs=async(kind,name)=>{
   await page.locator('#'+kind+'-save-options').click();
   await page.locator('#save-'+kind+'-as').click();
   await entry.fill(name);await entry.press('Enter');
   await page.waitForFunction(()=>!document.querySelector('dialog:modal')&&!document.querySelector('#instrument').inert);
  };
  await page.locator('#saved-patch-close').click();
  await go('sequencer-panel');
  const sequencePicker=page.locator('#sequence-more-toggle'),loop=page.locator('#sequence-play-mode');
  await saveAs('sequence','Undo Sequence');
  await page.waitForFunction(()=>document.querySelector('#sequence-more-toggle').textContent==='Undo Sequence');
  await loop.click();
  assert.equal(await sequencePicker.textContent(),'Undo Sequence · unsaved');
  await page.locator('#sequence-undo').click();
  assert.equal(await sequencePicker.textContent(),'Undo Sequence');
  await page.locator('#sequence-redo').click();
  assert.equal(await sequencePicker.textContent(),'Undo Sequence · unsaved');
  await loop.click();
  assert.equal(await sequencePicker.textContent(),'Undo Sequence · unsaved','manually returning to the saved value is a new edit');
  await go('projects-palette');
  await saveAs('project','Undo Project');
  const project=page.locator('#project-status');
  await page.waitForFunction(()=>document.querySelector('#project-status').textContent.startsWith('Undo Project · '));
  await go('output-palette');
  await page.locator('#reverb-unlock').click();
  await go('projects-palette');
  assert.match(await project.textContent(),/^Undo Project · unsaved/);
  const projectList=page.locator('#project-list');
  await projectList.getByRole('option',{name:'Demo',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#project-status').textContent.startsWith('Demo')&&!document.querySelector('#instrument').inert);
  await projectList.getByRole('option',{name:'Undo Project · unsaved',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#project-status').textContent.startsWith('Undo Project · unsaved')&&!document.querySelector('#instrument').inert);
  const storedLogs=await page.evaluate(async()=>{
   const {decodeArchive}=await import('/src/js/archive-codec.mjs');
   const read=request=>new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
   const db=await read(indexedDB.open('pin-synth-storage-v2',1));
   try{
    const rows=await read(db.transaction('records','readonly').objectStore('records').getAll());
    return rows.filter(record=>record.key.startsWith('undo:')).map(record=>[record.key,decodeArchive(record.value)]);
   }finally{db.close();}
  });
  assert.ok(storedLogs.some(([key])=>key.startsWith('undo:sequence:')));
  assert.ok(storedLogs.some(([key])=>key.startsWith('undo:patch:')));
  assert.ok(storedLogs.filter(([key])=>key.startsWith('undo:patch:')).some(([,records])=>records.some(record=>record.patchChanges?.length&&!record.editor)));
  assert.deepEqual(storedLogs.filter(([key])=>key.startsWith('undo:project:')).flatMap(([,records])=>records).map(record=>record.action),['Project reverb']);
  assert.ok(storedLogs.filter(([key])=>key.startsWith('undo:patch:')).every(([,records])=>records.every(record=>!record.projectOutputOnly)));
  await page.keyboard.press('Control+z');
  assert.match(await project.textContent(),/^Undo Project · \d+ patch/);
  await page.keyboard.press('Control+Shift+z');
  assert.match(await project.textContent(),/^Undo Project · unsaved/);
  await go('matrix-palette');
  const fm=page.locator('#matrix [data-pin-key="6:2"]');
  await fm.click({button:'right'});await page.locator('#pin-menu-delete').click();
  assert.doesNotMatch(await fm.getAttribute('class'),/\bconnected\b/);
  await page.locator('#back').click();
  assert.match(await fm.getAttribute('class'),/\bconnected\b/);
  await page.locator('#redo').click();
  assert.doesNotMatch(await fm.getAttribute('class'),/\bconnected\b/);
  assert.equal(await picker.textContent(),name+' · unsaved');

  // Loading a sequence can expand the instrument without making a Patch undo entry.
  const {createTopology,remapPatch}=await import('../src/js/topology-v103.mjs');
  const wide=remapPatch({...saved,name:'Wide Patch'},createTopology(3,2),()=>500,()=>saved.sourceEnvs[0]);
  const sequenceFile=encodeArchive({...archive,kind:'sequences',patches:[wide],sequences:[{
   name:'Wide Sequence',createdAt:1,sequence:{performanceData:{tempo:120,masterPitch:0,mode:'forward',playMode:'loop'},
    steps:[{pitch:0,patch:'saved:Wide Patch'}]}
  }]});
  const rows=await page.locator('#matrix tr').count();
  await page.locator('#sequence-file').setInputFiles({name:'wide.msgpack',mimeType:'application/msgpack',buffer:Buffer.from(sequenceFile)});
  await page.waitForFunction(rows=>document.querySelectorAll('#matrix tr').length>rows&&!document.querySelector('#instrument').inert,rows);
  await page.locator('#back').click();
  assert.match(await fm.getAttribute('class'),/\bconnected\b/);
  assert.equal(await picker.textContent(),name);
  assert.equal(await page.locator('#matrix tr').count(),rows);
  await page.locator('#matrix-add-toggle').click();await page.locator('#matrix-add-osc').click();
  await page.waitForFunction(rows=>document.querySelectorAll('#matrix tr').length>rows,rows);
  assert.equal(await picker.textContent(),name,'unused instrument capacity must stay saved');
  console.log('PASS Patch, Sequence and Project edits restore saved status with one Undo and replay with Redo in separate histories');
 }finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
