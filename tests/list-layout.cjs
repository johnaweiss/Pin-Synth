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
  // Real gestures against the generated main menu.
  await page.locator('#global-menu-toggle').click();
  const menu=page.locator('#global-menu'),bottom=menu.locator('.popup-resize-bottom'),top=menu.locator('.popup-grip');
  assert.equal(await top.locator('.popup-resize-top').count(),0);
  assert.equal(await bottom.locator('.popup-resize-icon').innerText(),'↕');
  const menuGeometry=()=>page.evaluate(()=>{
   const m=document.querySelector('#global-menu'),c=m.querySelector('.global-menu-content'),r=m.getBoundingClientRect(),b=m.querySelector('.popup-resize-bottom').getBoundingClientRect(),cr=c.getBoundingClientRect();
   const screens=[...m.querySelectorAll('[data-screen]')],items=[...c.children].filter(x=>x.getBoundingClientRect().height>0);
   return {height:r.height,top:r.top,bottomGap:r.bottom-b.bottom,inset:parseFloat(getComputedStyle(m).paddingBottom)+parseFloat(getComputedStyle(m).borderBottomWidth),contentBottom:cr.bottom,lastScreen:screens.at(-1).getBoundingClientRect().bottom,lastItem:items.at(-1).getBoundingClientRect().bottom,
    screens:screens.map(x=>x.dataset.screen),actual:[...document.querySelectorAll('#instrument > .palette[id]')].map(x=>x.id),scroll:c.scrollHeight,client:c.clientHeight};
  });
  const drag=async(locator,x,y)=>{const b=await locator.boundingBox();await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.mouse.move(x??b.x+b.width/2,y,{steps:6});await page.mouse.up();await page.waitForTimeout(50);};
  await page.evaluate(()=>document.querySelector('#update-available').hidden=false);
  assert.equal(await menu.locator('#update-available').innerText(),'Update Available');
  assert.ok(await menu.locator('#update-available').evaluate(el=>!!(el.compareDocumentPosition(document.querySelector('[data-screen]'))&Node.DOCUMENT_POSITION_FOLLOWING)));
  const initial=await menuGeometry();assert.deepEqual(initial.screens,initial.actual);
  await drag(bottom,null,5);const small=await menuGeometry();
  assert.ok(Math.abs(small.contentBottom-small.lastScreen)<=2,'minimum must include exactly the last screen: '+JSON.stringify(small));
  assert.ok(Math.abs(small.bottomGap-small.inset)<2,'bottom grip must remain exposed at minimum');
  await drag(bottom,null,875);const large=await menuGeometry();
  assert.ok(Math.abs(large.contentBottom-large.lastItem)<=2,'maximum cannot exceed menu items: '+JSON.stringify(large));
  assert.ok(Math.abs(large.bottomGap-large.inset)<2,'bottom grip at maximum');
  const topBox=await top.boundingBox();await drag(top,topBox.x+topBox.width/2-35,topBox.y+topBox.height/2+20);const moved=await menuGeometry();
  assert.ok(Math.abs(moved.height-large.height)<2&&Math.abs(moved.top-large.top)>5,'top grip moves but cannot resize');
  console.log('PASS actual main menu navigation, constrained resize and move-only top grip');
  await menu.locator('[data-screen="matrix-palette"]').click();
  await menu.locator('#global-menu-close').click();
  const add=page.locator('#matrix-add-menu');
  await page.locator('#matrix-add-toggle').click();assert.ok(await add.isVisible());
  let rows=await page.locator('#matrix tr').count();
  await add.locator('#matrix-add-osc').click();await page.waitForFunction(n=>document.querySelectorAll('#matrix tr').length>n,rows);
  assert.ok(await add.isVisible(),'Add remains open after oscillator');
  rows=await page.locator('#matrix tr').count();
  await add.locator('#matrix-add-lfo').click();await page.waitForFunction(n=>document.querySelectorAll('#matrix tr').length>n,rows);
  assert.ok(await add.isVisible(),'Add remains open after LFO');
  await add.locator('#matrix-add-close').click();assert.ok(!(await add.isVisible()),'shared X closes Add');
  await page.locator('#matrix-add-toggle').click();await page.locator('#matrix-control-title').click();assert.ok(!(await add.isVisible()),'outside click closes Add');
  console.log('PASS repeated instrument adds, shared close and outside dismissal');
  // Select two connected modulation pins; set their times independently.
  const a=page.locator('[data-pin-key="0:1"]'),b=page.locator('[data-pin-key="3:1"]');
  await a.click();
  assert.equal(await page.locator('#envelope-target-pin').getAttribute('aria-pressed'),'true');
  assert.ok(await page.locator('#amp-editor').isVisible());
  for(const id of ['freq-editor','pin-pan-control','frequency-editor'])assert.ok(!(await page.locator('#'+id).isVisible()),'mod pin hides '+id);
  const set=async(field,value)=>{
   const el=page.locator('#amp-'+field+'-value');await el.focus();await el.press('F2');
   const entry=page.locator('.spinner-entry-input');await entry.fill(String(value));await entry.press('Enter');
  };
  await set('attack',1);await set('level',.3);
  await b.click();await set('attack',2);await set('level',.7);
  await a.click({modifiers:['Control']});
  assert.equal(await page.locator('#amp-attack-value').innerText(),'—');
  assert.equal(await page.locator('#amp-level-value').innerText(),'—');
  assert.equal(await page.locator('#amp-graph .env-line').getAttribute('d'),'');
  assert.equal(await page.locator('#amp-graph .mixed-stage').count(),4);
  await set('attack',3);
  assert.equal(await page.locator('#amp-attack-value').innerText(),'3 s');
  assert.equal(await page.locator('#amp-level-value').innerText(),'—');
  await set('level',.5);
  assert.equal(await page.locator('#amp-level-value').innerText(),'50%');
  // Other fields may still disagree. No concrete curve until every parameter agrees.
  for(const [field,value] of Object.entries({delay:1,sustain:4,release:5,startLevel:.2,endLevel:.1}))await set(field,value);
  await page.locator('#amp-envelope-enabled').check();
  assert.equal(await page.locator('#amp-graph').getAttribute('data-mixed'),null);
  assert.ok((await page.locator('#amp-graph .env-line').getAttribute('d')).length>0);
  await page.locator('#instrument-heading-0').click();
  assert.equal(await page.locator('#envelope-target-source').getAttribute('aria-pressed'),'true');
  assert.ok(await page.locator('#freq-editor').isVisible());assert.ok(await page.locator('#frequency-editor').isVisible());
  for(const id of ['amp-editor','pin-editor','pin-pan-control'])assert.ok(!(await page.locator('#'+id).isVisible()),'source hides '+id);
  await page.locator('#envelope-target-pin').click();
  assert.equal(await page.locator('#amp-attack-value').innerText(),'3 s');
  assert.equal(await page.locator('#selected-pin-id').innerText(),'2 pins selected');
  assert.equal(await page.locator('#matrix-deselect').count(),0);
  assert.equal(await page.locator('[id^="global-"][id$="-envelopes"]').count(),0);
  for(const id of ['amp-enable-label','freq-enable-label'])assert.equal(await page.locator('#'+id).textContent(),'Enabled');
  await page.locator('#envelope-target-all').click();
  assert.ok(await page.locator('#amp-editor').isVisible());assert.ok(await page.locator('#freq-editor').isVisible());
  assert.equal(await page.locator('#matrix-frequencies').count(),0);
  assert.ok((await page.locator('#instrument-heading-0 .instrument-frequency').innerText()).endsWith(' Hz'));
  console.log('PASS Pin and Source ownership, mixed fields, individual edits, restored multi-selection and header center readouts');
  await page.locator('#matrix tbody tr').first().locator('td.out-cell button').click();
  assert.ok(await page.locator('#pin-editor').isVisible());assert.ok(await page.locator('#pin-pan-control').isVisible());
  assert.ok(!(await page.locator('#freq-editor').isVisible()));assert.ok(!(await page.locator('#frequency-editor').isVisible()));
  await page.locator('#envelope-target-master').click();
  assert.ok(await page.locator('#amp-editor').isVisible());assert.ok(await page.locator('#freq-envelope-enabled').isDisabled());assert.ok(!(await page.locator('#matrix-tuners').isVisible()));
  await page.locator('#envelope-target-random').click();
  assert.ok(await page.locator('#amp-editor').isVisible());assert.ok(await page.locator('#freq-editor').isVisible());assert.ok(!(await page.locator('#matrix-tuners').isVisible()));
  assert.match(await page.locator('#amp-envelope-enabled').getAttribute('title'),/fully random/);
  await page.locator('#envelope-target-all').click();
  await page.locator('#global-menu-toggle').click();await menu.locator('[data-screen="output-palette"]').click();await menu.locator('#global-menu-close').click();
  const volume=await page.locator('#output-volume').boundingBox(),controls=await page.locator('.output-controls').boundingBox(),wet=await page.locator('#wet').boundingBox(),tail=await page.locator('#tail').boundingBox();
  assert.ok(volume.width<=controls.width*.51&&volume.width>=controls.width*.45);
  assert.equal(volume.height,24);assert.equal(wet.height,volume.height);assert.equal(tail.height,volume.height);
  await page.locator('#global-menu-toggle').click();await menu.locator('[data-screen="matrix-palette"]').click();await menu.locator('#global-menu-close').click();
  console.log('PASS output connection and Master/Random editor ownership, compact shared Output sliders');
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
   const body=panel.querySelector('.popup-list-content');
   const bounds=panel.getBoundingClientRect(),grip=panel.querySelector('.popup-resize-bottom').getBoundingClientRect(),scrollArea=body.getBoundingClientRect();
   const outside=[...body.querySelectorAll('.library-list-actions button, .step-group-actions button')].filter(b=>b.offsetWidth).filter(button=>{
    button.scrollIntoView({block:'nearest',inline:'nearest'});
    const rect=button.getBoundingClientRect();
    return rect.top<scrollArea.top-1||rect.bottom>scrollArea.bottom+1||rect.left<scrollArea.left-1||rect.right>scrollArea.right+1;
   }).map(button=>button.textContent);
   body.scrollTop=0;
   return {height:bounds.height,gap:bounds.bottom-grip.bottom,
    bottomInset:parseFloat(getComputedStyle(panel).paddingBottom)+parseFloat(getComputedStyle(panel).borderBottomWidth),
    outside,
    lists:[...panel.querySelectorAll('synth-plist')].map(list=>({id:list.id,height:list.getBoundingClientRect().height,max:getComputedStyle(list).maxHeight}))};
  },{id,height});
  for(const id of ['saved-patch-pane','envelope-profile-dialog','sequence-more','step-pane']){
   if(id==='sequence-more'){
    await page.evaluate(()=>{const d=document.querySelector('#envelope-profile-dialog');if(d.open)d.close();});
    await page.locator('#global-menu-toggle').click();
    await page.locator('[data-screen="sequencer-panel"]').click();
   }
   for(const height of id==='step-pane'?[400,360,700,550]:[210,500,700,550]){
    const result=await measure(id,height);
    assert.ok(Math.abs(result.height-height)<2,id+' height');
    assert.ok(Math.abs(result.gap-result.bottomInset)<2,id+' resize grip must stay at bottom: '+JSON.stringify(result));
    assert.ok(result.lists.every(l=>l.height>=38&&l.max==='none'),id+' lists keep a row: '+JSON.stringify(result));
    assert.deepEqual(result.outside,[],id+' actions must scroll inside the panel at '+height+'px');
    console.log('PASS',id,height,result.lists.map(l=>l.id+': '+Math.round(l.height)+'px').join(', '));
   }
  }
  await page.locator('#step-pane').evaluate(panel=>{
   panel.hidden=true;panel.classList.remove('popup-resized');panel.style.removeProperty('--popup-height');
  });
  await page.locator('#global-menu-toggle').click();
  await page.locator('[data-screen="projects-palette"]').click();await menu.locator('#global-menu-close').click();
  await page.locator('#project-list').getByRole('option',{name:'Demo',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('#instrument').inert&&document.querySelector('#project-status').textContent.startsWith('Demo'));
  await page.locator('#global-menu-toggle').click();
  await page.locator('[data-screen="sequencer-panel"]').click();await menu.locator('#global-menu-close').click();
  const step=page.locator('#step-pane'),stepGrip=step.locator('.popup-resize-bottom'),action=step.locator('#step-group-add');
  const openRandomGroup=async()=>{
   if(!(await step.isVisible()))await page.getByRole('button',{name:'Step 1 patch',exact:true}).click();
   const random=page.locator('#step-random-patch');
   if(await random.getAttribute('aria-pressed')!=='true')await random.click();
   await page.locator('#step-random-group-panel').waitFor({state:'visible'});
  };
  const viewport=async size=>{
   await page.setViewportSize(size);
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   await openRandomGroup();
  };
  await viewport({width:740,height:360});
  await page.waitForFunction(()=>document.querySelector('#step-pane .popup-resize-bottom').getBoundingClientRect().bottom<innerHeight);
  await viewport({width:1280,height:880});
  const originalStep=await step.boundingBox(),originalGrip=await stepGrip.boundingBox();
  await drag(stepGrip,null,originalGrip.y+originalGrip.height/2+400-originalStep.height);
  assert.equal(Math.round((await step.boundingBox()).height),400);
  const group=step.locator('#step-random-group');
  const candidate=await step.evaluate(panel=>{
   const assigned=new Set(Array.from(panel.querySelectorAll('#step-random-group button'),button=>button.value));
   return [...panel.querySelectorAll('#step-patch-list button')].find(button=>!assigned.has(button.value))?.textContent;
  });
  assert.ok(candidate,'Demo should have a patch available to add');
  await step.locator('#step-patch-list').getByRole('option',{name:candidate,exact:true}).click();
  assert.ok(await action.isEnabled(),'Add must be enabled with a new patch selected');
  await action.click();
  await group.getByRole('option',{name:candidate,exact:true}).waitFor({state:'visible'});
  for(const size of [{width:360,height:640},{width:740,height:360}]){
   await viewport(size);
   await action.scrollIntoViewIfNeeded();
   const reachable=await action.evaluate(button=>{
    const panel=button.closest('#step-pane'),body=panel.querySelector('.popup-list-content').getBoundingClientRect();
    const rect=button.getBoundingClientRect(),grip=panel.querySelector('.popup-resize-bottom').getBoundingClientRect();
    return rect.top>=body.top-1&&rect.bottom<=grip.top&&grip.bottom<=innerHeight&&
     button.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
   });
   assert.ok(reachable,'Random Group Add must be reachable on a '+size.width+'x'+size.height+' viewport');
  }
  console.log('PASS live Random Group Add works at 400px, and the resize grip and actions remain reachable on narrow and short viewports');
 }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
