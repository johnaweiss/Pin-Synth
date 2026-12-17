// End-to-end tests against real Chromium IndexedDB, OPFS, worker and UI.
const assert=require('node:assert/strict');
const {existsSync}=require('node:fs');
const {createServer}=require('node:http');
const {readFile}=require('node:fs/promises');
const {resolve,extname,sep}=require('node:path');
const {chromium}=require('playwright');
const root=resolve(__dirname,'..');
let servedRoot=process.env.PREVIOUS_APP_ROOT?resolve(process.env.PREVIOUS_APP_ROOT):root;
const types={'.html':'text/html','.css':'text/css','.mjs':'text/javascript','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.ini':'text/plain','.png':'image/png'};
const server=createServer(async(req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname;
 if(pathname==='/seed'){res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>Storage seed</title>');return;}
 const file=resolve(servedRoot,'.'+pathname.replace(/^\/$/,'/index.html'));if(!file.startsWith(servedRoot+sep)){res.writeHead(403).end();return;}
 try{res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Cache-Control':'no-store'}).end(await readFile(file));}catch{if(!res.headersSent)res.writeHead(404);res.end();}
});
async function run(){
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 try{
  const page=await browser.newPage({viewport:{width:1280,height:880},serviceWorkers:'block',acceptDownloads:true});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  page.on('console',async m=>{if(m.text().startsWith('Pin Synth project'))console.log(m.text(),await m.args().at(-1)?.jsonValue().catch(()=>null));});
  const {decodeArchive,encodeArchive}=await import('../src/js/archive-codec.mjs');
  const {identifyProject,projectExport}=await import('../src/js/projects.mjs');
  const url='http://127.0.0.1:'+server.address().port;
  await page.goto(url+'/seed');
  await page.evaluate(async()=>{
   // Simulate a prior installation. No legacy project is migrated.
   const open=indexedDB.open('patch-matrix-storage-v1',1);
   open.onupgradeneeded=()=>open.result.createObjectStore('records',{keyPath:'key'});
   const db=await new Promise((r,j)=>{open.onsuccess=()=>r(open.result);open.onerror=()=>j(open.error);});
   const tx=db.transaction('records','readwrite');tx.objectStore('records').put({key:'pin-synth-project-catalog-v1',value:{active:'Old Project',projects:[{name:'Old Project',patches:[],sequences:[]}]}});
   await new Promise((r,j)=>{tx.oncomplete=r;tx.onerror=()=>j(tx.error);});db.close();
  });
  await page.goto(url);
  const waitForEditor=()=>page.waitForFunction(()=>document.querySelector('#random')?.disabled===false&&!document.querySelector('#instrument').inert);
  await waitForEditor();
  await page.locator('#global-menu-toggle').click();
  const go=async id=>{
   const menu=page.locator('#global-menu');if(!(await menu.isVisible()))await page.locator('#global-menu-toggle').click();
   await menu.locator('[data-screen="'+id+'"]').click();await menu.locator('#global-menu-close').click();await page.locator('#'+id).waitFor({state:'visible'});
  };
  const waitReady=()=>page.waitForFunction(()=>!document.querySelector('#instrument').inert&&document.querySelector('#save-project')?.disabled===false&&document.querySelector('#project-status').textContent.includes('patches'));
  const status=()=>page.locator('#project-status').innerText();
  const projectOption=name=>page.locator('#project-list').getByRole('option',{name:new RegExp('^'+name+'(?: · unsaved)?$')});
  const waitSequenceName=name=>page.waitForFunction(label=>document.querySelector('#sequence-more-toggle').textContent.trim().startsWith(label),name);
  await page.locator('[data-screen="projects-palette"]').click();await page.locator('#global-menu-close').click();await waitReady();
  assert.match(await status(),/^Unsaved/);assert.equal(await projectOption('Old Project').count(),0);
  const snapshot=()=>page.evaluate(async version=>{
   const {decodeArchive}=await import('/'+version+'/archive-codec.mjs');
   const db=await new Promise((r,j)=>{const open=indexedDB.open('pin-synth-storage-v2',1);open.onsuccess=()=>r(open.result);open.onerror=()=>j(open.error);});
   const records=await new Promise((r,j)=>{const q=db.transaction('records','readonly').objectStore('records').getAll();q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error);});db.close();
   const raw=Object.fromEntries(records.map(x=>[x.key,decodeArchive(x.value)]));
   const header=raw['pin-synth-project-manifest-v2'],prefix='project-catalog:';
   const projectRecords=Object.entries(raw).filter(([key])=>key.startsWith(prefix))
    .map(([key,value])=>({...value,id:key.slice(prefix.length)})).sort((a,b)=>a.order-b.order);
   const active=projectRecords.find(record=>record.id===header.active);
   const manifest=header.projects?header:{version:header.version,active:active.name,projects:projectRecords.filter(record=>record.saved)};
   const dir=await (await navigator.storage.getDirectory()).getDirectoryHandle('pin-synth-projects-v2');
   const files={};for await(const [name,handle] of dir.entries()){const blob=await handle.getFile();files[name]={size:blob.size};}
   const editor={...raw};
   for(const key of ['patch-matrix-presets-v1','patch-matrix-saved-sequences-v1'])if(active?.objects&&editor[key])
    editor[key]=editor[key].map(item=>({...item,name:active.objects[item._id]}));
   return {manifest,projectRecords,records:editor,raw,files,binary:records.every(x=>x.value instanceof Uint8Array)};
  },existsSync(resolve(servedRoot,'src/js/archive-codec.mjs'))?'src/js':'v145');
  const first=await snapshot();assert.ok(first.binary);assert.deepEqual(first.manifest.projects.map(p=>p.name),['Demo']);assert.equal(Object.keys(first.files).length,2);
  if(servedRoot===root){
   assert.equal(first.manifest.active,null);
   assert.deepEqual(first.records['patch-matrix-state-v1'].draftPatch.pins,[]);
   assert.deepEqual(first.records['patch-matrix-sequence-v1'].draftSequence.steps,[]);
  }
  console.log('PASS fresh binary storage ignores old app data');
  await go('matrix-palette');
  // A change while the sequencer is hidden must not construct its rows.
  assert.equal(await page.locator('#sequence-steps .seq-step').count(),0);
  await page.locator('#random').click();
  async function saveAs(kind,name){
   await page.locator('#'+kind+'-save-options').click();await page.locator('#save-'+kind+'-as').click();
   const input=page.locator('#library-name-input');await input.waitFor({state:'visible'});assert.equal(await input.inputValue(),'');
   await input.fill(name);await input.press('Enter');
   await input.waitFor({state:'hidden'});
  }
  async function exportCurrent(toggle,panel,close){
   await page.locator(toggle).click();
   const pending=page.waitForEvent('download');
   await page.locator(panel).getByRole('button',{name:'Export current',exact:true}).click();
   const bytes=await readFile(await (await pending).path());
   await page.locator(close).click();
   return bytes;
  }
  async function exportCurrentProject(){
   const pending=page.waitForEvent('download');
   await page.locator('#project-list-actions').getByRole('button',{name:'Export current',exact:true}).click();
   const download=await pending;await waitReady();
   return {name:download.suggestedFilename(),data:decodeArchive(await readFile(await download.path()))};
  }
  const draftPatchFile=servedRoot===root?await exportCurrent('#saved-patches','#saved-patch-pane','#saved-patch-close'):null;
  await saveAs('patch','Test Patch');
  await page.waitForFunction(()=>document.querySelector('#saved-patches').textContent.includes('Test Patch'));
  await go('sequencer-panel');
  if(servedRoot===root){
   await page.locator('#sequence-more-toggle').click();
   await page.locator('#sequence-add-row').click();
  }
  assert.ok(await page.locator('#sequence-steps .seq-step').count());
  const draftSequenceFile=servedRoot===root?await exportCurrent('#sequence-more-toggle','#sequence-more','#sequence-more .popup-close'):null;
  await saveAs('sequence','Test Sequence');await waitSequenceName('Test Sequence');
  await go('projects-palette');
  let draftProject;
  if(servedRoot===root){
   const before=await snapshot();
   await page.locator('#project-search').fill('No matching project');
   const exported=await exportCurrentProject();
   await page.locator('#project-search').clear();
   draftProject=exported.data;
   assert.equal(exported.name,'Draft project.project.msgpack');
   assert.equal(draftProject.name,null);
   assert.deepEqual(draftProject.patches.map(p=>p.name),['Test Patch']);
   assert.deepEqual(draftProject.sequences.map(s=>s.name),['Test Sequence']);
   const after=await snapshot();
   assert.deepEqual(after.projectRecords,before.projectRecords);
   assert.deepEqual(after.files,before.files);
   console.log('PASS Export current captures an unsaved project with a filtered catalog and does not save an archive');
  }
  await saveAs('project','Test Project');await page.waitForFunction(()=>document.querySelector('#project-status').textContent.startsWith('Test Project'));await waitReady();
  assert.match(await status(),/^Test Project.*1 patch.*1 sequence/);
  if(servedRoot!==root){
   await page.goto(url+'/seed');
   const previous=await snapshot();
   const journalKey='pin-synth-pagehide-journal-v2';
   const checkpoint=await page.evaluate(async({journalKey,codecPath})=>{
    const {encodeArchive}=await import('/'+codecPath+'/archive-codec.mjs');
    const bytes=encodeArchive([{key:'incompatible-index-test',value:'keep pending'}]);
    const text=btoa(String.fromCharCode(...bytes));
    localStorage.setItem(journalKey,text);
    return text;
   },{journalKey,codecPath:existsSync(resolve(servedRoot,'src/js/archive-codec.mjs'))?'src/js':'v145'});
   servedRoot=root;
   await page.goto(url);
   await page.waitForFunction(()=>document.querySelector('body > #error.startup-error')?.textContent.includes('Stored project index uses an incompatible format.'));
   const next=await snapshot();
   assert.deepEqual(next.manifest,previous.manifest);
   assert.deepEqual(next.records,previous.records);
   assert.deepEqual(next.files,previous.files);
   assert.equal(await page.evaluate(key=>localStorage.getItem(key),journalKey),checkpoint);
   assert.deepEqual(errors,[]);
   console.log('PASS incompatible preview data rejected before altering IndexedDB records, project files or the pending storage journal');
   return;
  }
  async function verifyPowerList(listId,searchId,query,value){
   const list=page.locator('#'+listId),search=page.locator('#'+searchId);
   const options=list.getByRole('option'),toolbar=page.locator('#'+listId+'-actions');
   assert.equal(await list.evaluate(list=>list.constructor===customElements.get('synth-plist')),true);
   await search.fill('No match 80247');
   assert.equal(await options.count(),0);
   await search.fill(query);
   assert.deepEqual(await options.evaluateAll(rows=>rows.map(row=>row.textContent)),[value]);
   await toolbar.getByRole('button',{name:'Select',exact:true}).click();
   await options.first().click();
   assert.equal(await options.first().getAttribute('aria-selected'),'true');
   await toolbar.getByRole('button',{name:'Done',exact:true}).click();
   await search.fill('');
  }
  await verifyPowerList('project-list','project-search','tEsT*project','Test Project');
  await go('matrix-palette');
  await page.locator('#saved-patches').click();
  await verifyPowerList('saved-patch-list','saved-patch-search','tEsT*patch','Test Patch');
  await page.locator('#saved-patch-close').click();
  await go('sequencer-panel');
  await page.locator('#sequence-more-toggle').click();
  await verifyPowerList('saved-sequence-list','saved-sequence-search','tEsT*sequence','Test Sequence');
  await page.locator('#sequence-more .popup-close').click();
  await go('projects-palette');
  console.log('PASS Projects, patches and sequences use the same PowerList element, wildcard search and selection');

  let saved=await snapshot();assert.ok(saved.binary);assert.equal(saved.manifest.active,'Test Project');assert.equal(saved.manifest.projects[0].file,first.manifest.projects[0].file);
  assert.equal(saved.manifest.version,6);
  assert.equal(saved.manifest.projects.find(p=>p.name==='Test Project').hasDraftProject,false);
  const exportButton=page.locator('#project-list-actions button').filter({hasText:/^Export current$/i});
  const downloadPromise=page.waitForEvent('download');await exportButton.click();const download=await downloadPromise;
  const exported=decodeArchive(await readFile(await download.path()));
  assert.equal(exported.name,'Test Project');assert.equal(exported.patches[0].name,'Test Patch');assert.equal(exported.sequences[0].name,'Test Sequence');assert.ok(exported.workspace.history.length);
  assert.equal(exported.workspace.state.draftPatch.name,'Draft patch');
  assert.ok(exported.workspace.draftSequence.steps.length);
  assert.equal(Object.hasOwn(exported.workspace.state,'current'),false);
  assert.equal(Object.hasOwn(exported.workspace,'sequence'),false);
  assert.deepEqual(saved.records['patch-matrix-state-v1'].draftPatch,exported.workspace.state.draftPatch);
  assert.deepEqual(saved.records['patch-matrix-sequence-v1'].draftSequence,exported.workspace.draftSequence);
  console.log('PASS shared blank Save As, binary project export with editor state and undo');
  await waitReady();
  // Rename with actual long press. The input is prefilled and fully selected.
  const project=projectOption('Test Project');
  await project.click({delay:600});await page.locator('#project-list-actions button').filter({hasText:/^Rename$/}).click();
  await page.locator('#library-name-input').waitFor({state:'visible'});
  assert.equal(await page.locator('#library-name-input').inputValue(),'Test Project');assert.equal(await page.locator('#library-name-input').evaluate(e=>e.selectionEnd-e.selectionStart),'Test Project'.length);
  await page.locator('#library-name-input').fill('Renamed Project');await page.locator('#library-name-input').press('Enter');
  await page.waitForFunction(()=>document.querySelector('#project-status').textContent.startsWith('Renamed Project'));
  const renamed=await snapshot();
  const originalProject=saved.projectRecords.find(row=>row.name==='Test Project');
  assert.deepEqual(renamed.projectRecords.find(row=>row.id===originalProject.id),{...originalProject,name:'Renamed Project'});
  assert.deepEqual(renamed.files,saved.files);
  const renamedExport=await exportCurrentProject();
  assert.equal(renamedExport.name,'Renamed Project.project.msgpack');
  assert.equal(renamedExport.data.name,'Renamed Project');
  for(const item of [...renamedExport.data.patches,...renamedExport.data.sequences])assert.equal(Object.hasOwn(item,'_id'),false);
  // Activate another project and switch back, without rebuilding either hidden editor.
  const hiddenRows=await page.locator('#sequence-steps .seq-step').count();
  await projectOption('Demo').click();await page.waitForFunction(()=>document.querySelector('#project-status').textContent.startsWith('Demo'));await waitReady();
  assert.equal(await page.locator('#sequence-steps .seq-step').count(),hiddenRows);
  await projectOption('Renamed Project').click();await page.waitForFunction(()=>document.querySelector('#project-status').textContent.startsWith('Renamed Project'));await waitReady();
  assert.match(await status(),/1 patch.*1 sequence/);
  await page.reload();await waitReady();assert.match(await status(),/^Renamed Project.*1 patch.*1 sequence/);
  saved=await snapshot();assert.equal(saved.manifest.active,'Renamed Project');assert.ok(saved.binary);
  assert.ok(Object.keys(saved.records).some(x=>x.startsWith('undo:patch:')));
  const before=saved.manifest.projects.find(x=>x.name==='Renamed Project').file;
  await page.locator('#save-project').click();await page.waitForFunction(()=>document.querySelector('#project-status').textContent.startsWith('Renamed Project'));await waitReady();
  const after=(await snapshot()).manifest.projects.find(x=>x.name==='Renamed Project').file;
  assert.equal(after,before,'unchanged saved project retains the same file');
  // Staged edits survive a project switch and reload without changing the saved library.
  await go('matrix-palette');await saveAs('patch','Draft Project Patch');
  await page.waitForFunction(()=>document.querySelector('#saved-patches').textContent.includes('Draft Project Patch'));
  await go('sequencer-panel');await saveAs('sequence','Draft Project Sequence');
  await waitSequenceName('Draft Project Sequence');
  await go('projects-palette');
  assert.match(await status(),/^Renamed Project · unsaved · 2 patches · 2 sequences/);
  await projectOption('Demo').click();
  await page.waitForFunction(()=>document.querySelector('#project-status').textContent.startsWith('Demo'));
  await waitReady();
  await page.reload();await waitReady();
  assert.match(await projectOption('Renamed Project').innerText(),/unsaved/);
  const projectSummary=(await snapshot()).manifest.projects.find(p=>p.name==='Renamed Project');
  assert.equal(projectSummary.hasDraftProject,true);
  assert.equal(Object.hasOwn(projectSummary,'hasDraft'),false);
  await projectOption('Renamed Project').click();
  await page.waitForFunction(()=>document.querySelector('#project-status').textContent.startsWith('Renamed Project'));
  await waitReady();
  assert.match(await status(),/^Renamed Project · unsaved · 2 patches · 2 sequences/);
  const draftProjectDownload=page.waitForEvent('download');await exportButton.click();
  const draftProjectExport=decodeArchive(await readFile(await (await draftProjectDownload).path()));
  assert.deepEqual(draftProjectExport.patches.map(p=>p.name),['Test Patch']);
  assert.deepEqual(draftProjectExport.sequences.map(s=>s.name),['Test Sequence']);
  assert.ok(draftProjectExport.draftProject.patches.some(p=>p.name==='Draft Project Patch'));
  assert.ok(draftProjectExport.draftProject.sequences.some(s=>s.name==='Draft Project Sequence'));
  assert.equal(Object.hasOwn(draftProjectExport,'draft'),false);
  await waitReady();
  console.log('PASS draft project libraries survive switching, reload and export without changing the saved library');
  // Reimport the exported pre-rename project and restore its complete workspace.
  await page.locator('#project-file').setInputFiles({name:'Test-Project.project.msgpack',mimeType:'application/msgpack',buffer:await readFile(await download.path())});
  await projectOption('Test Project').waitFor({state:'visible'});await waitReady();
  await projectOption('Test Project').click();await page.waitForFunction(()=>document.querySelector('#project-status').textContent.startsWith('Test Project'));await waitReady();
  assert.match(await status(),/1 patch.*1 sequence/);const restored=await snapshot();assert.ok(Object.keys(restored.records).some(x=>x.startsWith('undo:patch:')));
  await go('matrix-palette');await page.locator('#saved-patches').click();
  const patchExport=page.waitForEvent('download');await page.locator('#saved-patch-pane').getByRole('button',{name:'Export All',exact:true}).click();
  const patchFile=await patchExport;const patchData=decodeArchive(await readFile(await patchFile.path()));assert.equal(patchData.kind,'patches');assert.equal(patchData.patches[0].name,'Test Patch');
  await page.locator('#saved-patch-close').click();await go('sequencer-panel');await page.locator('#sequence-more-toggle').click();
  const seqExport=page.waitForEvent('download');await page.locator('#sequence-more').getByRole('button',{name:'Export All',exact:true}).click();
  const seqFile=await seqExport;const seqData=decodeArchive(await readFile(await seqFile.path()));assert.equal(seqData.kind,'sequences');assert.equal(seqData.sequences[0].name,'Test Sequence');
  console.log('PASS unchanged project save retains file, reimport restores workspace and undo, patch/sequence MessagePack exports');
  assert.equal(decodeArchive(draftPatchFile).scope,'draft-patch');
  assert.equal(decodeArchive(draftSequenceFile).scope,'draft-sequence');
  await page.locator('#sequence-more .popup-close').click();
  await page.locator('#sequence-file').setInputFiles({name:'draft-sequence.msgpack',mimeType:'application/msgpack',buffer:draftSequenceFile});
  await page.waitForFunction(()=>document.querySelector('#saved-sequences').value==='');
  await page.reload();await waitForEditor();
  assert.equal(await page.locator('#saved-sequences').inputValue(),'');
  assert.deepEqual((await snapshot()).records['patch-matrix-saved-sequences-v1'].map(s=>s.name),['Test Sequence']);
  await page.locator('#save-sequence').click();
  await page.waitForFunction(()=>!['','Test Sequence','Draft sequence'].includes(document.querySelector('#saved-sequences').value));
  await go('matrix-palette');
  await page.locator('#patch-file').setInputFiles({name:'draft-patch.msgpack',mimeType:'application/msgpack',buffer:draftPatchFile});
  const waitForUnnamedPatch=()=>page.waitForFunction(()=>document.querySelector('#save')?.title==='Save and name this patch');
  await waitForUnnamedPatch();
  await page.reload();await waitForEditor();await waitForUnnamedPatch();
  const matrixBeforeSave=(await snapshot()).records;
  assert.equal(matrixBeforeSave['patch-matrix-state-v1'].workingPresetId,null);
  assert.deepEqual(matrixBeforeSave['patch-matrix-presets-v1'].map(p=>p.name),['Test Patch']);
  assert.equal(decodeArchive(await exportCurrent('#saved-patches','#saved-patch-pane','#saved-patch-close')).scope,'draft-patch');
  await page.locator('#save').click();
  await page.waitForFunction(()=>{
   const title=document.querySelector('#save').title;
   return title.startsWith('Overwrite ')&&!title.includes('Test Patch')&&!title.includes('Draft patch');
  });
  console.log('PASS unnamed patches and sequences export, import, and reload without inheriting names, then receive new names on Save');
  if(process.env.LARGE_PROJECT_TEST){
   const {fixture}=await import('./project-fixture.mjs'),{encodeArchive}=await import('../src/js/archive-codec.mjs'),{projectExport}=await import('../src/js/projects.mjs');
   const large=fixture('Large Project',2000,60,1000,12000),packed=encodeArchive(projectExport([identifyProject(large)]));
   console.log('Large project export bytes:',packed.byteLength);
   await go('projects-palette');
   await page.evaluate(()=>{window.longTasks=[];window.longTaskObserver=new PerformanceObserver(list=>window.longTasks.push(...list.getEntries().map(x=>x.duration)));window.longTaskObserver.observe({type:'longtask',buffered:false});});
   await page.locator('#project-file').setInputFiles({name:'Large.project.msgpack',mimeType:'application/msgpack',buffer:Buffer.from(packed)});
   await projectOption('Large Project').waitFor({state:'visible',timeout:90000});await waitReady();
   await projectOption('Large Project').click();await page.waitForFunction(()=>document.querySelector('#project-status').textContent.startsWith('Large Project')||document.querySelector('#error.visible'),null,{timeout:90000});if(await page.locator('#error.visible').count())throw Error(await page.locator('#error').innerText());await waitReady();
   assert.match(await status(),/2000 patches.*60 sequences/);
   console.log('Import/activate long tasks:',await page.evaluate(()=>{window.longTaskObserver.disconnect();return window.longTasks.map(x=>Math.round(x));}));
   const big=await snapshot();assert.equal(Object.entries(big.records).filter(([k])=>k.startsWith('undo:patch:')).flatMap(([,v])=>v).length,12000);assert.equal(Object.entries(big.records).filter(([k])=>k.startsWith('undo:sequence:')).flatMap(([,v])=>v).length,12000);
   // Keep the 1000-step sequencer hidden while selecting and saving the project.
   assert.ok(await page.locator('#sequence-steps .seq-step').count()<1000);
   await page.evaluate(()=>{window.longTasks=[];window.longTaskObserver.observe({type:'longtask',buffered:false});});
   await page.locator('#save-project').click();await waitReady();
   const largeDownload=page.waitForEvent('download');await exportButton.click();
   const largeExport=decodeArchive(await readFile(await (await largeDownload).path()));
   assert.equal(largeExport.patches.length,2000);
   assert.equal(largeExport.sequences.length,60);
   assert.ok(largeExport.sequences.every(s=>s.sequence.steps.length===1000));
   assert.equal(largeExport.workspace.history.length,12000);
   assert.equal(largeExport.workspace.sequenceHistory.length,12000);
   console.log('PASS large project export retains 60,000 steps and both complete undo histories');
   await projectOption('Demo').click();await page.waitForFunction(()=>document.querySelector('#project-status').textContent.startsWith('Demo'),null,{timeout:90000});await waitReady();
   console.log('Large project long-task durations (ms):',await page.evaluate(()=>window.longTasks.map(x=>Math.round(x))));
   console.log('PASS large project import, activation, save and switch with 24,000 undo entries');
  }
  assert.deepEqual(errors,[]);assert.equal(await page.locator('#error.visible').count(),0);
  console.log('PASS long-press rename, hidden row deferral, switching and reload preserve new-format data and undo');

  await go('projects-palette');
  if(!(await status()).startsWith('Test Project')){
   await projectOption('Test Project').click();
   await waitReady();
  }
  const beforeSwitch=await snapshot();
  await page.evaluate(()=>{
   const put=IDBObjectStore.prototype.put;
   const journalKey='pin-synth-pagehide-journal-v2';
   localStorage.removeItem(journalKey);
   window.interruptedProjectSwitch=false;
   IDBObjectStore.prototype.put=function(record,...args){
    const request=put.call(this,record,...args);
    if(!interruptedProjectSwitch&&record.key==='pin-synth-project-manifest-v2'){
     interruptedProjectSwitch=true;
     window.dispatchEvent(new Event('pagehide'));
     window.projectSwitchJournal=localStorage.getItem(journalKey);
     this.transaction.abort();
    }
    return request;
   };
  });
  await projectOption('Demo').click();
  await page.waitForFunction(()=>window.interruptedProjectSwitch&&!document.querySelector('#instrument').inert);
  assert.equal(await page.evaluate(()=>window.projectSwitchJournal),null);
  assert.match(await status(),/^Test Project/);
  await page.reload();await waitReady();
  assert.match(await status(),/^Test Project/);
  const afterSwitch=await snapshot();
  assert.equal(afterSwitch.records['pin-synth-project-manifest-v2'].active,beforeSwitch.records['pin-synth-project-manifest-v2'].active);
  assert.deepEqual(afterSwitch.records['patch-matrix-state-v1'].draftPatch,beforeSwitch.records['patch-matrix-state-v1'].draftPatch);
  assert.deepEqual(afterSwitch.records['patch-matrix-sequence-v1'],beforeSwitch.records['patch-matrix-sequence-v1']);
  console.log('PASS interrupting the active-pointer transaction retains the previous editor and records no mixed pagehide journal');

  const beforeDelete=await snapshot();
  const toDelete=beforeDelete.projectRecords.find(row=>row.name==='Renamed Project');
  assert.ok(toDelete?.saved);
  const deleteProject=async name=>{
   const actions=page.locator('#project-list-actions');
   const select=actions.getByRole('button',{name:'Select',exact:true});
   if(await select.isVisible())await select.click();
   const row=projectOption(name);
   if(await row.getAttribute('aria-selected')!=='true')await row.click();
   const pending=page.waitForEvent('dialog');
   const click=actions.getByRole('button',{name:'Delete',exact:true}).click();
   const confirmation=await pending;
   assert.match(confirmation.message(),/Delete.*saved project/);
   await confirmation.accept();await click;await waitReady();
  };
  const deleteKey='project-catalog:'+toDelete.id;
  await page.evaluate(key=>{
   const remove=IDBObjectStore.prototype.delete,put=IDBObjectStore.prototype.put;
   const post=Worker.prototype.postMessage;
   window.checkCloseWarning=()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true}));
   window.catalogWrites=[];
   window.deleteCloseWarnings=[];
   window.abortDeleteKey=key;
   Worker.prototype.postMessage=function(message,...args){
    if(message.op==='remove'&&message.file===window.testDeleteFile){
     deleteCloseWarnings.push(['archive',checkCloseWarning()]);
     window.finishArchiveCleanup=()=>post.call(this,message,...args);
     return;
    }
    return post.call(this,message,...args);
   };
   IDBObjectStore.prototype.delete=function(key){
    const request=remove.call(this,key);
    if(key===window.testDeleteKey){
     catalogWrites.push(['delete',key]);
     deleteCloseWarnings.push(['catalog',checkCloseWarning()]);
    }
    if(key===abortDeleteKey){abortDeleteKey=null;this.transaction.abort();}
    return request;
   };
   IDBObjectStore.prototype.put=function(record,...args){
    if(record?.key?.startsWith('project-catalog:'))catalogWrites.push(['put',record.key]);
    return put.call(this,record,...args);
   };
   window.testDeleteKey=key;
   window.restoreWorkerPost=()=>{Worker.prototype.postMessage=post;};
  },deleteKey);
  const idleCloseWarning=await page.evaluate(()=>checkCloseWarning());
  assert.equal(idleCloseWarning,false);
  await deleteProject('Renamed Project');
  await page.waitForFunction(()=>document.querySelector('#error')?.textContent.includes('Could not commit project catalog'));
  assert.equal(await projectOption('Renamed Project').count(),1);
  assert.equal(await projectOption('Renamed Project').getAttribute('aria-selected'),'true');
  assert.deepEqual((await snapshot()).projectRecords,beforeDelete.projectRecords);
  assert.ok(Object.hasOwn((await snapshot()).files,toDelete.file));
  assert.equal(await page.evaluate(()=>checkCloseWarning()),idleCloseWarning);
  await page.evaluate(async file=>{
   catalogWrites.length=0;
   window.testDeleteFile=file;
   const dir=await (await navigator.storage.getDirectory()).getDirectoryHandle('pin-synth-projects-v2');
   await dir.removeEntry(file);
  },toDelete.file);
  const deleting=deleteProject('Renamed Project');
  await page.waitForFunction(()=>window.finishArchiveCleanup);
  assert.equal(await page.evaluate(()=>checkCloseWarning()),true);
  const closing=page.waitForEvent('dialog');
  await page.evaluate(()=>{setTimeout(()=>location.reload(),0);});
  const warning=await closing;
  assert.equal(warning.type(),'beforeunload');
  await warning.dismiss();
  await page.evaluate(()=>{restoreWorkerPost();finishArchiveCleanup();});
  await deleting;
  assert.equal(await page.evaluate(()=>checkCloseWarning()),idleCloseWarning);
  assert.deepEqual(await page.evaluate(()=>deleteCloseWarnings),[['catalog',true],['catalog',true],['archive',true]]);
  await projectOption('Renamed Project').waitFor({state:'detached'});
  assert.deepEqual(await page.evaluate(()=>catalogWrites),[['delete',deleteKey]]);
  assert.deepEqual((await snapshot()).projectRecords,beforeDelete.projectRecords.filter(row=>row.id!==toDelete.id));
  console.log('PASS aborted catalog delete keeps selection, project and archive; retry with archive already missing deletes only the targeted IndexedDB key');

  const activeBefore=await snapshot();
  const activeRecord=activeBefore.projectRecords.find(row=>row.name==='Test Project');
  assert.ok(activeRecord?.saved);
  await page.evaluate(()=>catalogWrites.length=0);
  await deleteProject('Test Project');
  assert.match(await status(),/^Test Project · unsaved/);
  const activeAfter=await snapshot();
  assert.equal(activeAfter.records['pin-synth-project-manifest-v2'].active,activeRecord.id);
  assert.deepEqual(activeAfter.projectRecords.find(row=>row.id===activeRecord.id),{...activeRecord,saved:false});
  assert.deepEqual(await page.evaluate(()=>catalogWrites),[['put','project-catalog:'+activeRecord.id]]);
  for(const key of ['patch-matrix-state-v1','patch-matrix-sequence-v1','patch-matrix-presets-v1','patch-matrix-saved-sequences-v1']){
   assert.deepEqual(activeAfter.records[key],activeBefore.records[key]);
  }
  assert.ok(!activeAfter.manifest.projects.some(row=>row.name==='Test Project'));
  const deletedProjectExport=await exportCurrentProject();
  assert.equal(deletedProjectExport.name,'Test Project.project.msgpack');assert.equal(deletedProjectExport.data.name,null);
  await page.reload();await waitReady();assert.match(await status(),/^Test Project · unsaved/);
  await page.locator('#save-project').click();await waitReady();
  assert.equal((await snapshot()).manifest.projects.find(row=>row.name==='Test Project').id,activeRecord.id);
  console.log('PASS deleting the open project retains its name, matrix, sequence and library through reload and lets Save reuse its name');

  const setArchive=(kind,value)=>page.locator('#'+kind+'-file').setInputFiles({
   name:kind+'.msgpack',mimeType:'application/msgpack',buffer:Buffer.from(encodeArchive(value))
  });
  const chooseImport=async value=>{
   const modal=page.locator('#import-conflict-dialog');
   await modal.waitFor({state:'visible'});
   assert.equal(await page.locator('#global-menu-toggle').evaluate(b=>b.inert),true);
   await modal.locator('[value="cancel"]').press('Alt+ArrowLeft');
   assert.equal(await page.locator('#projects-palette').isVisible(),true);
   await modal.locator('[value="'+value+'"]').click();await waitReady();
  };
  const demoBefore=(await snapshot()).manifest.projects.find(row=>row.name==='Demo');
  const batch=projectExport([{...exported,name:'TEST PROJECT'},{...exported,name:'demo'}].map(identifyProject));
  const userOutput=await page.evaluate(()=>{
   localStorage.setItem('pin-synth-output-level','0.37');
   localStorage.setItem('pin-synth-output-soft-clip','false');
   return [localStorage.getItem('pin-synth-output-level'),localStorage.getItem('pin-synth-output-soft-clip')];
  });
  const beforeImport=await snapshot();
  await setArchive('project',batch);await chooseImport('cancel');
  assert.deepEqual((await snapshot()).projectRecords,beforeImport.projectRecords);
  await setArchive('project',batch);await chooseImport('new');
  const afterCreate=(await snapshot()).projectRecords;
  assert.equal(afterCreate.length,beforeImport.projectRecords.length+2);
  for(const row of beforeImport.projectRecords)assert.deepEqual(afterCreate.find(p=>p.id===row.id),row);
  await page.evaluate(key=>{
   const put=IDBObjectStore.prototype.put;
   window.overwriteAborted=false;
   IDBObjectStore.prototype.put=function(record,...args){
    const request=put.call(this,record,...args);
    if(record.key===key&&!window.overwriteAborted){
     window.overwriteAborted=true;
     window.selectionDuringOverwrite=localStorage.getItem('pin-synth-selected-sequence');
     this.transaction.abort();
    }
    return request;
   };
  },'project-catalog:'+activeRecord.id);
  const oldSelection=await page.evaluate(()=>localStorage.getItem('pin-synth-selected-sequence'));
  await setArchive('project',batch);await chooseImport('overwrite');
  assert.equal(await page.evaluate(()=>window.overwriteAborted),true);
  assert.equal(await page.evaluate(()=>window.selectionDuringOverwrite),oldSelection);
  const afterAbort=await snapshot();
  assert.deepEqual(afterAbort.projectRecords,afterCreate);
  for(const key of ['patch-matrix-state-v1','patch-matrix-sequence-v1','patch-matrix-presets-v1','patch-matrix-saved-sequences-v1']){
   assert.deepEqual(afterAbort.records[key],beforeImport.records[key]);
  }
  assert.match(await status(),/^Test Project/);
  await setArchive('project',batch);await chooseImport('overwrite');
  const afterOverwrite=await snapshot(),importedActive=afterOverwrite.projectRecords.find(p=>p.id===activeRecord.id);
  assert.equal(importedActive.name,'Test Project');assert.notEqual(importedActive.file,activeRecord.file);
  assert.equal(afterOverwrite.projectRecords.find(p=>p.id===demoBefore.id).name,'Demo');
  assert.notEqual(afterOverwrite.projectRecords.find(p=>p.id===demoBefore.id).file,demoBefore.file);
  assert.equal(afterOverwrite.projectRecords.length,afterCreate.length);
  assert.deepEqual(afterOverwrite.records['patch-matrix-state-v1'].draftPatch,exported.workspace.state.draftPatch);
  const comparedWorkspace={state:afterOverwrite.records['patch-matrix-state-v1'],draftSequence:afterOverwrite.records['patch-matrix-sequence-v1'].draftSequence};
  for(const [kind,field] of [['patch','history'],['sequence','sequenceHistory']]){
   const history=Object.entries(afterOverwrite.records).filter(([key])=>key.startsWith('undo:'+kind+':')).flatMap(([,value])=>value);
   comparedWorkspace[field]=history.sort((a,b)=>a.undoOrder-b.undoOrder);
  }
  const {workspace:comparison}=projectExport([{workspace:comparedWorkspace,_summary:importedActive}]);
  for(const key of ['draftSequence','history','sequenceHistory'])assert.deepEqual(comparison[key],exported.workspace[key]);
  assert.deepEqual(await page.evaluate(()=>[localStorage.getItem('pin-synth-output-level'),localStorage.getItem('pin-synth-output-soft-clip')]),userOutput);
  await page.reload();await waitReady();
  assert.equal((await snapshot()).manifest.active,'Test Project');
  assert.deepEqual((await snapshot()).records['patch-matrix-presets-v1'].map(p=>p.name),['Test Patch']);
  console.log('PASS project batch conflict applies shared Cancel, Create New and Overwrite to active and inactive matches and preserves both on an aborted write');

  const editorSequence={...seqData.sequences[0],name:'Workflow Sequence',
   sequence:{...seqData.sequences[0].sequence,steps:[{pitch:0,patch:'saved:Test Patch'}]}};
  await go('sequencer-panel');
  await setArchive('sequence',{...seqData,scope:'current',patches:[],sequences:[editorSequence]});
  await waitSequenceName('Workflow Sequence');await waitForEditor();
  await go('matrix-palette');await page.locator('#saved-patches').click();
  const patchRow=name=>page.locator('#saved-patch-list').getByRole('option',{name,exact:true});
  const selectLibraryItem=async(actions,row)=>{
   const select=actions.getByRole('button',{name:'Select',exact:true});
   if(await select.isVisible())await select.click();
   if(await row.getAttribute('aria-selected')!=='true')await row.click();
  };
  const patchActions=page.locator('#saved-patch-list-actions');
  const patchCodename=await patchRow('Test Patch').getAttribute('value');
  const beforePatchRename=await snapshot();
  await selectLibraryItem(patchActions,patchRow('Test Patch'));
  await patchActions.getByRole('button',{name:'Rename',exact:true}).click();
  await page.locator('#library-name-input').fill('Renamed Patch');
  await page.locator('#library-name-input').press('Enter');
  await patchRow('Renamed Patch').waitFor({state:'visible'});await waitForEditor();
  assert.equal(await patchRow('Renamed Patch').getAttribute('value'),patchCodename);
  const afterPatchRename=await snapshot();
  assert.deepEqual(afterPatchRename.files,beforePatchRename.files);
  for(const key of ['patch-matrix-state-v1','patch-matrix-presets-v1','patch-matrix-saved-sequences-v1','patch-matrix-sequence-v1'])
   assert.deepEqual(afterPatchRename.raw[key],beforePatchRename.raw[key]);
  const assignment=async()=>{const {records}=await snapshot();return [
   records['patch-matrix-sequence-v1'].draftSequence.steps[0].patch,
   records['patch-matrix-saved-sequences-v1'].find(s=>s.name===editorSequence.name).sequence.steps[0].patch
  ];};
  assert.deepEqual(await assignment(),[patchCodename,patchCodename]);
  await page.locator('#saved-patch-close').click();
  await go('sequencer-panel');
  const stepPatch=page.locator('.seq-step .seq-patch').first();
  assert.equal(await stepPatch.textContent(),'Renamed Patch');
  await stepPatch.click();
  assert.match(await page.locator('#step-pane-title').textContent(),/Renamed Patch$/);
  await go('matrix-palette');
  await saveAs('patch','New Patch Name');await waitForEditor();
  assert.deepEqual(await assignment(),[patchCodename,patchCodename]);
  await page.locator('#saved-patches').click();

  const testEditorDelete=async (kind,key,actions,row)=>{
   await selectLibraryItem(actions,row);
   await page.evaluate(key=>{
    const post=Worker.prototype.postMessage,put=IDBObjectStore.prototype.put;
    window.releaseLibraryWrite=null;
    Worker.prototype.postMessage=function(message,...args){
     if(message.op==='encodeRecords'&&message.value.some(([name])=>name===key)){
      Worker.prototype.postMessage=post;
      window.releaseLibraryWrite=()=>post.call(this,message,...args);
      return;
     }
     return post.call(this,message,...args);
    };
    IDBObjectStore.prototype.put=function(record,...args){
     const request=put.call(this,record,...args);
     if(record.key===key){IDBObjectStore.prototype.put=put;this.transaction.abort();}
     return request;
    };
   },key);
   const remove=async()=>{
    const dialog=page.waitForEvent('dialog'),click=actions.getByRole('button',{name:'Delete',exact:true}).click();
    await (await dialog).accept();await click;
   };
   await remove();await page.waitForFunction(()=>typeof window.releaseLibraryWrite==='function');
   assert.equal(await row.count(),1);
   assert.equal(await row.getAttribute('aria-selected'),'true');
   assert.equal(await page.locator('#global-menu-toggle').evaluate(b=>b.inert),true);
   assert.equal(await page.locator('#instrument-settings').evaluate(d=>d.inert),true);
   await page.evaluate(()=>window.releaseLibraryWrite());await waitForEditor();
   assert.equal(await row.count(),1);assert.equal(await row.getAttribute('aria-selected'),'true');
   assert.match(await page.locator('#error').textContent(),new RegExp('Delete '+kind+' failed'));
   await remove();await row.waitFor({state:'detached'});await waitForEditor();
  };
  await testEditorDelete('patch','patch-matrix-presets-v1',patchActions,patchRow('Renamed Patch'));
  await page.locator('#saved-patch-close').click();
  await page.locator('#back').click();await page.locator('#saved-patches').click();
  await patchRow('Renamed Patch').waitFor({state:'visible'});
  assert.deepEqual(await assignment(),[patchCodename,patchCodename]);
  await page.locator('#saved-patch-close').click();
  await page.locator('#redo').click();
  await page.locator('#saved-patches').click();
  assert.equal(await patchRow('Renamed Patch').count(),0);
  await page.locator('#saved-patch-close').click();
  await page.locator('#back').click();
  await page.reload();await waitForEditor();
  await page.locator('#redo').click();
  await page.locator('#saved-patches').click();
  assert.equal(await patchRow('Renamed Patch').count(),0);
  await page.reload();await waitForEditor();
  const afterRedo=(await snapshot()).records['patch-matrix-presets-v1'];
  assert.ok(!afterRedo.some(p=>p.name==='Renamed Patch'));
  assert.ok(afterRedo.some(p=>p.name==='New Patch Name'));
  assert.deepEqual(await assignment(),[patchCodename,patchCodename]);
  console.log('PASS Redo deletes the restored patch again immediately and after reload, preserving other patches and step assignments');
  await go('sequencer-panel');await page.locator('#sequence-more-toggle').click();
  const sequenceActions=page.locator('#saved-sequence-list-actions');
  const originalSequenceRow=page.locator('#saved-sequence-list').getByRole('option',{name:'Workflow Sequence',exact:true});
  const sequenceCodename=await originalSequenceRow.getAttribute('value');
  await selectLibraryItem(sequenceActions,originalSequenceRow);
  await sequenceActions.getByRole('button',{name:'Rename',exact:true}).click();
  await page.locator('#library-name-input').fill('Renamed Sequence');
  await page.locator('#library-name-input').press('Enter');
  const seqRow=page.locator('#saved-sequence-list').getByRole('option',{name:'Renamed Sequence',exact:true});
  await seqRow.waitFor({state:'visible'});await waitSequenceName('Renamed Sequence');
  assert.equal(await seqRow.getAttribute('value'),sequenceCodename);
  await page.locator('#sequence-more .popup-close').click();
  const portableSequence=await exportCurrent('#sequence-more-toggle','#sequence-more','#sequence-more .popup-close');
  const decodedSequence=decodeArchive(portableSequence);
  assert.equal(decodedSequence.sequences[0].name,'Renamed Sequence');
  assert.equal(decodedSequence.sequences[0].sequence.steps[0].patch,'missing:Renamed Patch');
  await page.locator('#sequence-more-toggle').click();
  await testEditorDelete('sequence','patch-matrix-saved-sequences-v1',sequenceActions,seqRow);
  await page.locator('#sequence-undo').click();
  await seqRow.waitFor({state:'visible'});
  await page.reload();await waitForEditor();
  assert.ok((await snapshot()).records['patch-matrix-saved-sequences-v1'].some(s=>s.name==='Renamed Sequence'));
  console.log('PASS Patch and Sequence Rename and Save As preserve references, and both libraries retain deleted rows until commit and preserve undo');

  await go('projects-palette');await waitReady();
  const beforeDraftImport=await snapshot();
  const oldId=beforeDraftImport.records['pin-synth-project-manifest-v2'].active;
  await page.evaluate(ids=>{
   const existing=new Set(ids.map(id=>'project-catalog:'+id)),put=IDBObjectStore.prototype.put;
   window.draftImportAborted=false;
   IDBObjectStore.prototype.put=function(record,...args){
    const request=put.call(this,record,...args);
    if(record.key.startsWith('project-catalog:')&&!existing.has(record.key)){
     IDBObjectStore.prototype.put=put;window.draftImportAborted=true;this.transaction.abort();
    }
    return request;
   };
  },beforeDraftImport.projectRecords.map(row=>row.id));
  await setArchive('project',draftProject);
  await page.waitForFunction(()=>window.draftImportAborted&&!document.querySelector('#instrument').inert);
  const afterDraftAbort=await snapshot();
  assert.equal(afterDraftAbort.records['pin-synth-project-manifest-v2'].active,oldId);
  assert.deepEqual(afterDraftAbort.projectRecords.map(row=>row.id),beforeDraftImport.projectRecords.map(row=>row.id));
  assert.deepEqual(afterDraftAbort.records['patch-matrix-state-v1'],beforeDraftImport.records['patch-matrix-state-v1']);
  assert.deepEqual(afterDraftAbort.records['patch-matrix-sequence-v1'],beforeDraftImport.records['patch-matrix-sequence-v1']);
  await setArchive('project',draftProject);
  await page.waitForFunction(()=>document.querySelector('#project-status').textContent.startsWith('Unsaved')&&!document.querySelector('#instrument').inert);
  await page.reload();await waitReady();
  const restoredDraft=await snapshot(),draftId=restoredDraft.records['pin-synth-project-manifest-v2'].active;
  const draft=restoredDraft.projectRecords.find(row=>row.id===draftId);
  assert.notEqual(draftId,oldId);
  assert.equal(draft.name,null);assert.equal(draft.saved,false);
  assert.deepEqual(restoredDraft.manifest.projects,afterDraftAbort.manifest.projects);
  assert.deepEqual(restoredDraft.records['patch-matrix-state-v1'].draftPatch,draftProject.workspace.state.draftPatch);
  assert.deepEqual(restoredDraft.records['patch-matrix-sequence-v1'].draftSequence,draftProject.workspace.draftSequence);
  await page.locator('#save-project').click();await waitReady();
  const namedDraft=(await snapshot()).projectRecords.find(row=>row.id===draftId);
  assert.ok(namedDraft.saved&&namedDraft.name&&namedDraft.name!=='Draft project');
  console.log('PASS importing an exported draft opens independent unnamed work that survives reload and gets a name on Save');

  await setArchive('project',{...draftProject,workspace:{...draftProject.workspace,
   state:{...draftProject.workspace.state,workingPresetName:'Missing saved patch'}}});
  await page.waitForFunction(()=>document.querySelector('#project-status').textContent.startsWith('Unsaved')&&!document.querySelector('#instrument').inert);
  await go('matrix-palette');
  const restoredPatch=decodeArchive(await exportCurrent('#saved-patches','#saved-patch-pane','#saved-patch-close'));
  assert.equal(restoredPatch.scope,'draft-patch');assert.equal(restoredPatch.patches[0].name,'Draft patch');

  await go('projects-palette');
  const projectActions=page.locator('#project-list-actions');
  await projectActions.getByRole('button',{name:'Select',exact:true}).click();
  await projectActions.getByRole('button',{name:'Select all',exact:true}).click();
  const confirmEmpty=page.waitForEvent('dialog'),deleteSaved=projectActions.getByRole('button',{name:'Delete',exact:true}).click();
  await (await confirmEmpty).accept();await deleteSaved;await waitReady();
  assert.equal((await snapshot()).manifest.projects.length,0);
  assert.equal((await exportCurrentProject()).data.name,null);
  console.log('PASS a stale patch name still exports as a draft, and Export current works with zero saved projects');
  const previousProject=await snapshot();
  await projectActions.getByRole('button',{name:'New project',exact:true}).click();
  await waitReady();
  const fresh=await snapshot(),freshId=fresh.records['pin-synth-project-manifest-v2'].active;
  assert.notEqual(freshId,previousProject.records['pin-synth-project-manifest-v2'].active);
  assert.equal(fresh.manifest.active,null);
  assert.deepEqual(fresh.manifest.projects,[]);
  assert.deepEqual(fresh.records['patch-matrix-state-v1'].draftPatch.pins,[]);
  assert.deepEqual(fresh.records['patch-matrix-sequence-v1'].draftSequence.steps,[]);
  await page.reload();await waitReady();
  assert.equal((await snapshot()).records['pin-synth-project-manifest-v2'].active,freshId);
  await page.locator('#save-project').click();await waitReady();
  const savedFresh=(await snapshot()).projectRecords.find(row=>row.id===freshId);
  assert.ok(savedFresh.saved&&savedFresh.name&&savedFresh.name!=='New Project');
  console.log('PASS New project opens blank unnamed work, resumes its identity after reload and uses ordinary naming on Save');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
