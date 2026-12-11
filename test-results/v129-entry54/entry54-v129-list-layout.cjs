// Entry 54 check (v129 shared resizable list layout). Usage: node entry54-v129-list-layout.cjs <app-root> <out-dir>
// For the patch, envelope-profile, sequence and step panels: records each list's visible-lines and height unresized,
// then at panel heights 400/550/700/900 records list heights, the lowest action button and the bottom grip relative
// to the panel's bottom edge. Prints raw JSON; writes one screenshot per panel at 900 px.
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
 const out={pageErrors:[],panels:{}};
 try{
  const page=await browser.newPage({viewport:{width:1280,height:1000},serviceWorkers:'block'});
  page.on('pageerror',e=>out.pageErrors.push(e.message));
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await page.waitForSelector('#play:not([disabled])',{timeout:20000});
  const measure=(id,height)=>page.evaluate(({id,height})=>{
   const panel=document.getElementById(id);
   for(const other of document.querySelectorAll('.popup-resizable')){if(other===panel)continue;if(other.tagName==='DIALOG'){if(other.open)other.close();}else other.hidden=true;}
   if(panel.tagName==='DIALOG'){if(!panel.open)panel.show();}else panel.hidden=false;
   if(id==='step-pane'){const g=document.querySelector('#step-random-group-panel');if(g)g.hidden=false;}
   if(height===null){panel.classList.remove('popup-resized');panel.style.removeProperty('--popup-height');}
   else{panel.classList.add('popup-resized');panel.style.setProperty('--popup-height',height+'px');}
   const b=panel.getBoundingClientRect(),cs=getComputedStyle(panel),inset=parseFloat(cs.paddingBottom)+parseFloat(cs.borderBottomWidth);
   const grip=panel.querySelector('.popup-resize-bottom')?.getBoundingClientRect();
   const buttons=[...panel.querySelectorAll('button')].filter(x=>{const r=x.getBoundingClientRect();return r.height>0&&!x.closest('.popup-header')&&!x.classList.contains('popup-resize-bottom')&&!x.closest('synth-listbox');});
   const lowest=buttons.reduce((m,x)=>{const r=x.getBoundingClientRect();return !m||r.bottom>m.bottom?{id:x.id||x.textContent.trim(),bottom:r.bottom}:m;},null);
   return {requested:height,panelHeight:b.height,panelBottom:b.bottom,inset,gripBottomGap:grip?b.bottom-grip.bottom:null,gripTopGap:grip?b.bottom-grip.top:null,
    lowestAction:lowest?{...lowest,gapToPanelBottom:b.bottom-lowest.bottom}:null,
    lists:[...panel.querySelectorAll('synth-listbox')].map(l=>{const r=l.getBoundingClientRect(),row=[...l.querySelectorAll('[role="option"]')][0]?.getBoundingClientRect().height??null;
     return {id:l.id,visibleLines:l.getAttribute('visible-lines'),height:r.height,bottom:r.bottom,maxHeight:getComputedStyle(l).maxHeight,minHeight:getComputedStyle(l).minHeight,flex:getComputedStyle(l).flex,optionHeight:row,options:l.querySelectorAll('[role="option"]').length};})};
  },{id,height});
  for(const id of ['saved-patch-pane','envelope-profile-dialog','sequence-more','step-pane']){
   if(id==='sequence-more'){await page.evaluate(()=>{const d=document.querySelector('#envelope-profile-dialog');if(d?.open)d.close();});await page.click('#global-menu-toggle');await page.click('#global-sequencer');await page.keyboard.press('Escape');await page.waitForTimeout(300);}
   const rows=[];for(const h of [null,400,550,700,900]){rows.push(await measure(id,h));await page.waitForTimeout(100);}
   out.panels[id]=rows;
   await page.screenshot({path:join(outDir,id+'-900.png')});
  }
 }finally{await browser.close();server.close();}
 console.log(JSON.stringify(out,null,1));
})().catch(e=>{console.error('ERR',e.stack||e.message);process.exitCode=1;});
