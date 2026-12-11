// Entry 48 check (v138 main menu, shared Save split, End solo). Usage: node entry48-v138-menu-save.cjs <app-root> <out-dir>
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
const menuState=()=>{
 const m=document.getElementById('global-menu'),c=m.querySelector('.global-menu-content'),r=e=>{const b=e.getBoundingClientRect();return {top:b.top,bottom:b.bottom,h:b.height};};
 const vis=e=>{const b=e.getBoundingClientRect(),mb=m.getBoundingClientRect();return b.height>0&&b.top>=mb.top-0.5&&b.bottom<=mb.bottom+0.5&&b.top>=0&&b.bottom<=innerHeight;};
 const top=m.querySelector('.popup-resize-top'),bottom=m.querySelector('.popup-resize-bottom'),close=document.getElementById('global-menu-close');
 return {menu:r(m),contentScrollHeight:c.scrollHeight,contentClientHeight:c.clientHeight,contentScrollTop:c.scrollTop,contentOverflowY:getComputedStyle(c).overflowY,
  closeVisible:vis(close),topGripVisible:!!top&&vis(top),bottomGripVisible:!!bottom&&vis(bottom),topGrip:top&&r(top),bottomGrip:bottom&&r(bottom)};
};
const drag=async(page,sel,dy)=>{const b=await page.locator(sel).boundingBox();const x=b.x+b.width/2,y=b.y+b.height/2;await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x,y+dy,{steps:8});await page.mouse.up();await page.waitForTimeout(200);};
(async()=>{
 await mkdir(outDir,{recursive:true});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--autoplay-policy=no-user-gesture-required']});
 const out={pageErrors:[],menu:[],saves:[],solo:[]};
 try{
  // A. Main menu in a short viewport: inner content scrolls; header and both grips stay visible; grips resize.
  const p1=await browser.newPage({viewport:{width:1280,height:420},serviceWorkers:'block'});
  p1.on('pageerror',e=>out.pageErrors.push('A '+e.message));
  await p1.goto('http://127.0.0.1:'+server.address().port+'/');
  await p1.waitForSelector('#play:not([disabled])',{timeout:20000});
  await p1.click('#global-menu-toggle');await p1.waitForTimeout(300);
  out.menu.push({step:'opened',...await p1.evaluate(menuState)});
  await p1.evaluate(()=>{const c=document.querySelector('#global-menu .global-menu-content');c.scrollTop=c.scrollHeight;});await p1.waitForTimeout(200);
  out.menu.push({step:'content scrolled to end',...await p1.evaluate(menuState)});
  await p1.screenshot({path:join(outDir,'menu-scrolled.png')});
  await drag(p1,'#global-menu .popup-resize-bottom',-80);
  out.menu.push({step:'bottom grip dragged up 80',...await p1.evaluate(menuState)});
  await drag(p1,'#global-menu .popup-resize-top',40);
  out.menu.push({step:'top grip dragged down 40',...await p1.evaluate(menuState)});
  await p1.screenshot({path:join(outDir,'menu-resized.png')});
  await p1.close();
  // B. Each saving screen mounts the shared Save / Save As split control.
  const p2=await browser.newPage({viewport:{width:1280,height:900},serviceWorkers:'block'});
  p2.on('pageerror',e=>out.pageErrors.push('B '+e.message));
  await p2.goto('http://127.0.0.1:'+server.address().port+'/');
  await p2.waitForSelector('#play:not([disabled])',{timeout:20000});
  for(const [button,palette] of [['global-projects','projects-palette'],['global-matrix','matrix-palette'],['global-sequencer','sequencer-panel']]){
   if(await p2.locator('#global-menu').isHidden())await p2.click('#global-menu-toggle');
   await p2.click('#'+button);await p2.waitForTimeout(400);
   const info=await p2.evaluate(palette=>{const pal=document.getElementById(palette);const hosts=[...pal.querySelectorAll('[data-save-kind]')].filter(h=>h.offsetParent!==null);
    return {palette,visibleHosts:hosts.map(h=>({kind:h.dataset.saveKind,buttons:[...h.querySelectorAll('button')].map(b=>({id:b.id,text:b.textContent.trim(),cls:b.className,visible:b.offsetParent!==null,disabled:b.disabled}))}))};},palette);
   if(await p2.locator('#global-menu').isVisible())await p2.click('#global-menu-close');
   const toggle=p2.locator('#'+palette+' [data-save-kind] .console-dropdown-toggle').first();
   info.toggleEnabled=(await toggle.count())?await toggle.isEnabled():null;
   if(info.toggleEnabled){await toggle.click();await p2.waitForTimeout(200);
    info.dropdownItems=await p2.evaluate(palette=>{const h=document.querySelector('#'+palette+' [data-save-kind]');return [...document.querySelectorAll('#'+h.dataset.saveKind+'-save-menu button')].filter(b=>b.offsetParent!==null).map(b=>b.textContent.trim());},palette);
    await p2.screenshot({path:join(outDir,'save-'+palette+'.png')});await toggle.click();await p2.waitForTimeout(200);}
   else await p2.screenshot({path:join(outDir,'save-'+palette+'.png')});
   out.saves.push(info);
  }
  await p2.close();
  // C. Soloed pin context menu offers End solo.
  const p3=await browser.newPage({viewport:{width:1280,height:900},serviceWorkers:'block'});
  p3.on('pageerror',e=>out.pageErrors.push('C '+e.message));
  await p3.goto('http://127.0.0.1:'+server.address().port+'/');
  await p3.waitForSelector('#play:not([disabled])',{timeout:20000});
  await p3.click('#play');await p3.waitForTimeout(1500);
  const pin=p3.locator('.out-cell [data-pin-key].connected').first();
  await pin.click({button:'right'});
  out.solo.push({step:'context menu before solo',endSoloVisible:await p3.locator('#pin-menu-end-solo').isVisible()});
  await p3.click('#pin-menu-solo');await p3.waitForTimeout(800);
  await p3.click('#pin-scope-close');await p3.waitForTimeout(300);
  await pin.click({button:'right'});await p3.waitForTimeout(200);
  out.solo.push({step:'context menu while soloed',endSoloVisible:await p3.locator('#pin-menu-end-solo').isVisible(),endSoloText:await p3.locator('#pin-menu-end-solo').textContent()});
  await p3.screenshot({path:join(outDir,'pin-menu-soloed.png')});
  await p3.click('#pin-menu-end-solo');await p3.waitForTimeout(300);
  out.solo.push({step:'after End solo',soloPins:await p3.evaluate(()=>[...document.querySelectorAll('[data-pin-key].pin-solo')].map(p=>p.dataset.pinKey)),soloStopHidden:await p3.evaluate(()=>document.getElementById('pin-solo-stop').hidden)});
 }finally{await browser.close();server.close();}
 console.log(JSON.stringify(out,null,1));
})().catch(e=>{console.error('ERR',e.stack||e.message);process.exitCode=1;});
