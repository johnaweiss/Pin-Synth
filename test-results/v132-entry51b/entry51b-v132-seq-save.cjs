// Entry 51b check (rerun: answers the tempo prompt, reads the saved list with its panel open) (v132 sequencer Save / Save As / Undo). Usage: node entry51b-v132-seq-save.cjs <app-root> <out-dir>
// On the Sequencer: Save (unnamed), change tempo, Save (overwrite), Save As (dropdown), then Undo four times.
// After each step records the active sequence name, Save button title, the saved-sequence list and tempo. Prints raw JSON.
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
const state=()=>{const q=id=>document.getElementById(id),list=q('saved-sequence-list');
 const opts=list?[...list.querySelectorAll('[role="option"]')].map(o=>o.textContent.trim()):null;
 return {active:q('saved-sequences')?.value,toggleLabel:q('sequence-more-toggle')?.textContent.trim(),saveTitle:q('save-sequence')?.title,
  saveEnabled:!q('save-sequence')?.disabled,optionsEnabled:!q('sequence-save-options')?.disabled,undoEnabled:!q('sequence-undo')?.disabled,
  savedOptions:opts,savedListText:list?.textContent.trim().slice(0,400),tempo:q('sequence-tempo')?.getAttribute('aria-valuenow')};};
(async()=>{
 await mkdir(outDir,{recursive:true});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 const out={pageErrors:[],dialogs:[],layout:null,steps:[]};
 try{
  const page=await browser.newPage({viewport:{width:1280,height:900},serviceWorkers:'block'});
  page.on('pageerror',e=>out.pageErrors.push(e.message));
  page.on('dialog',async d=>{out.dialogs.push({type:d.type(),message:d.message()});await d.accept(d.type()==='prompt'?'125':undefined);});
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await page.waitForSelector('#play:not([disabled])',{timeout:20000});
  await page.click('#global-menu-toggle');await page.click('#global-sequencer');await page.keyboard.press('Escape');await page.waitForTimeout(500);
  const rec=async step=>{await page.waitForTimeout(300);const s=await page.evaluate(state);await page.click('#sequence-more-toggle');await page.waitForTimeout(300);
   const lib=await page.evaluate(()=>{const l=document.getElementById('saved-sequence-list');return {panelOpen:!document.getElementById('sequence-more').hidden,items:l?[...l.querySelectorAll('*')].filter(e=>!e.children.length&&e.textContent.trim()).map(e=>e.textContent.trim()):null,text:l?.textContent.trim().slice(0,400)};});
   await page.click('#sequence-more-toggle');await page.waitForTimeout(200);out.steps.push({step,...s,library:lib});};
  await rec('initial');
  try{await page.waitForSelector('#save-sequence:not([disabled])',{timeout:10000});}catch{out.steps.push({step:'Save stayed disabled'});}
  // Save button and its dropdown toggle sit side by side.
  out.layout=await page.evaluate(()=>{const r=id=>{const b=document.getElementById(id).getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height};};
   return {save:r('save-sequence'),toggle:r('sequence-save-options'),sameParent:document.getElementById('save-sequence').parentElement===document.getElementById('sequence-save-options').parentElement};});
  await page.click('#save-sequence');await rec('Save (unnamed)');
  await page.focus('#sequence-tempo');await page.keyboard.press('F2');await rec('tempo set to 125 (F2 prompt answered 125)');
  await page.click('#save-sequence');await rec('Save (named, changed)');
  await page.click('#sequence-save-options');await page.waitForTimeout(200);
  out.steps.push({step:'dropdown opened',menuHidden:await page.evaluate(()=>document.getElementById('sequence-save-menu').hidden),items:await page.evaluate(()=>[...document.querySelectorAll('#sequence-save-menu button')].map(b=>b.textContent.trim()))});
  await page.screenshot({path:join(outDir,'save-dropdown.png')});
  await page.click('#save-sequence-as');await rec('Save As');
  for(let i=1;i<=4;i++){if(await page.locator('#sequence-undo').isDisabled()){out.steps.push({step:'Undo '+i+' disabled'});break;}await page.click('#sequence-undo');await rec('Undo '+i);}
 }finally{await browser.close();server.close();}
 console.log(JSON.stringify(out,null,1));
})().catch(e=>{console.error('ERR',e.stack||e.message);process.exitCode=1;});
