// Entry 50 check (v133 shared number spinners). Usage: node entry50-v133-spinners.cjs <app-root> <out-dir>
// On Matrix and Sequencer, opens in-place entry (F2) on every visible spinner (role=spinbutton, incl. SVG graph handles)
// and cancels it with Escape; then exercises Enter, blur, signed/decimal typing and arrow increments on the sequencer
// Tempo and Pitch Offset spinners and on an envelope graph handle. Prints raw JSON; writes screenshots.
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
// Opens entry with F2 on spinner i, records the editor, then cancels with Escape.
const probeOne=async(page,i)=>{
 const before=await page.evaluate(i=>{const s=[...document.querySelectorAll('[role="spinbutton"]')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(e).visibility!=='hidden';})[i];
  s.scrollIntoView({block:'center'});s.focus();window.__s=s;const r=s.getBoundingClientRect();
  return {label:s.getAttribute('aria-label')||s.id||s.dataset.handle,svg:!!s.ownerSVGElement,value:s.getAttribute('aria-valuenow'),text:s.textContent.trim().slice(0,30),rect:{x:r.x,y:r.y,w:r.width,h:r.height}};},i);
 await page.keyboard.press('F2');await page.waitForTimeout(80);
 const open=await page.evaluate(()=>{const a=document.activeElement,s=window.__s;if(!a||a.tagName!=='INPUT')return {editor:false,active:a?.tagName};
  const r=a.getBoundingClientRect(),h=s.getBoundingClientRect(),overlap=Math.max(0,Math.min(r.right,h.right)-Math.max(r.left,h.left))*Math.max(0,Math.min(r.bottom,h.bottom)-Math.max(r.top,h.top));
  return {editor:true,cls:a.className,type:a.type,inputMode:a.inputMode,inForeignObject:!!a.closest('foreignObject'),insideSpinner:s.contains(a),overlapsSpinner:overlap>0,value:a.value};});
 await page.keyboard.press('Escape');await page.waitForTimeout(80);
 const after=await page.evaluate(()=>({value:window.__s.getAttribute('aria-valuenow'),editorGone:!document.querySelector('.spinner-entry-input')}));
 return {...before,open,after};
};
const visibleCount=page=>page.evaluate(()=>[...document.querySelectorAll('[role="spinbutton"]')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(e).visibility!=='hidden';}).length);
const val=(page,id)=>page.evaluate(id=>{const e=document.getElementById(id);return {now:e.getAttribute('aria-valuenow'),text:e.textContent.trim()};},id);
(async()=>{
 await mkdir(outDir,{recursive:true});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 const out={pageErrors:[],screens:{},sequencer:[],graph:[]};
 try{
  const page=await browser.newPage({viewport:{width:1280,height:900},serviceWorkers:'block'});
  page.on('pageerror',e=>out.pageErrors.push(e.message));
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await page.waitForSelector('#play:not([disabled])',{timeout:20000});
  const go=async id=>{await page.click('#global-menu-toggle');await page.click('#'+id);await page.keyboard.press('Escape');await page.waitForTimeout(400);};
  // Matrix: select a connected pin so its envelope editors (with graph handles) are shown.
  await page.locator('.out-cell [data-pin-key].connected').first().click();await page.waitForTimeout(300);
  for(const [name,id] of [['matrix',null],['sequencer','global-sequencer']]){
   if(id)await go(id);
   const n=await visibleCount(page),rows=[];
   for(let i=0;i<n;i++)rows.push(await probeOne(page,i));
   out.screens[name]={visibleSpinners:n,rows};
   await page.screenshot({path:join(outDir,name+'.png')});
  }
  // Sequencer Tempo / Pitch Offset: Enter, blur, Escape, signed and decimal typing, arrows.
  const step=async (label,fn)=>{await fn();await page.waitForTimeout(120);out.sequencer.push({label,tempo:await val(page,'sequence-tempo'),pitch:await val(page,'sequence-master-pitch')});};
  await step('initial',async()=>{});
  await step('tempo F2, type 133, Enter',async()=>{await page.focus('#sequence-tempo');await page.keyboard.press('F2');await page.keyboard.press('Control+a');await page.keyboard.type('133');await page.keyboard.press('Enter');});
  await step('tempo F2, type 77, blur',async()=>{await page.focus('#sequence-tempo');await page.keyboard.press('F2');await page.keyboard.press('Control+a');await page.keyboard.type('77');await page.evaluate(()=>document.activeElement.blur());});
  await step('tempo F2, type 99, Escape',async()=>{await page.focus('#sequence-tempo');await page.keyboard.press('F2');await page.keyboard.press('Control+a');await page.keyboard.type('99');await page.keyboard.press('Escape');});
  await step('tempo ArrowUp',async()=>{await page.focus('#sequence-tempo');await page.keyboard.press('ArrowUp');});
  await step('tempo ArrowDown',async()=>{await page.focus('#sequence-tempo');await page.keyboard.press('ArrowDown');});
  await step('pitch type -5 directly, Enter',async()=>{await page.focus('#sequence-master-pitch');await page.keyboard.press('-');await page.keyboard.type('5');await page.keyboard.press('Enter');});
  await step('pitch ArrowUp',async()=>{await page.focus('#sequence-master-pitch');await page.keyboard.press('ArrowUp');});
  await step('tempo type 1.5 then Enter (decimal key accepted by editor)',async()=>{await page.focus('#sequence-tempo');await page.keyboard.press('F2');await page.keyboard.press('Control+a');await page.keyboard.type('1.5');out.sequencer.push({label:'editor text before Enter',text:await page.evaluate(()=>document.activeElement.value)});await page.keyboard.press('Enter');});
  // Envelope graph handle on Matrix: in-place SVG entry and arrow behaviour.
  await go('global-matrix');await page.locator('.out-cell [data-pin-key].connected').first().click();await page.waitForTimeout(300);
  const handles=await page.evaluate(()=>[...document.querySelectorAll('svg [data-handle][role="spinbutton"]')].filter(e=>e.getBoundingClientRect().width>0).map(e=>({handle:e.dataset.handle,label:e.getAttribute('aria-label'),now:e.getAttribute('aria-valuenow')})));
  out.graph.push({handles});
  if(handles.length){
   const sel='svg [data-handle="'+handles[0].handle+'"][role="spinbutton"]';
   const read=()=>page.evaluate(sel=>{const e=document.querySelector(sel);return {now:e.getAttribute('aria-valuenow'),text:e.getAttribute('aria-valuetext'),transform:e.getAttribute('transform'),cx:e.getAttribute('cx'),cy:e.getAttribute('cy')};},sel);
   out.graph.push({step:'before',...await read()});
   await page.focus(sel);await page.keyboard.press('ArrowRight');await page.waitForTimeout(120);out.graph.push({step:'ArrowRight',...await read()});
   await page.focus(sel);await page.keyboard.press('ArrowLeft');await page.waitForTimeout(120);out.graph.push({step:'ArrowLeft',...await read()});
   await page.focus(sel);await page.keyboard.press('ArrowUp');await page.waitForTimeout(120);out.graph.push({step:'ArrowUp',...await read()});
   await page.focus(sel);await page.keyboard.press('ArrowDown');await page.waitForTimeout(120);out.graph.push({step:'ArrowDown',...await read()});
   await page.focus(sel);await page.keyboard.press('F2');await page.waitForTimeout(80);
   out.graph.push({step:'F2 editor',editor:await page.evaluate(()=>{const a=document.activeElement;return {tag:a.tagName,inForeignObject:!!a.closest('foreignObject'),value:a.value};})});
   await page.screenshot({path:join(outDir,'graph-entry.png')});
   await page.keyboard.press('Escape');
  }
 }finally{await browser.close();server.close();}
 console.log(JSON.stringify(out,null,1));
})().catch(e=>{console.error('ERR',e.stack||e.message);process.exitCode=1;});
