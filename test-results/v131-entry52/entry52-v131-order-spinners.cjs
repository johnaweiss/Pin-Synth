// Entry 52 check (v131). Usage: node entry52-v131-order-spinners.cjs <app-root> <out-dir>
// Desktop: menu order, document order of the screens, Alt+Arrow screen order, and typed/limit entry on the
// sequencer Tempo and Pitch Offset spinners (F2 opens a prompt; answers are queued). Mobile (touch emulation):
// left/right/up/down touch swipes on each screen, recording which screen is shown after each. Prints raw JSON.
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
const shown=()=>['matrix-palette','sequencer-panel','output-palette'].filter(id=>{const e=document.getElementById(id);return e&&!e.hidden&&e.getBoundingClientRect().height>0;});
(async()=>{
 await mkdir(outDir,{recursive:true});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+server.address().port+'/';
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 const out={pageErrors:[],dialogs:[],desktop:{},spinners:[],mobile:{swipes:[]}};
 try{
  const page=await browser.newPage({viewport:{width:1280,height:900},serviceWorkers:'block'});
  page.on('pageerror',e=>out.pageErrors.push('desktop: '+e.message));
  const answers=[];
  page.on('dialog',async d=>{const a=answers.shift();out.dialogs.push({type:d.type(),message:d.message(),answer:a??null});await d.accept(d.type()==='prompt'&&a!==undefined?a:undefined);});
  await page.goto(url);await page.waitForSelector('#play:not([disabled])',{timeout:20000});
  out.desktop.menuOrder=await page.evaluate(()=>[...document.querySelectorAll('#global-menu [id^="global-"]')].filter(e=>['global-matrix','global-sequencer','global-output','global-projects'].includes(e.id)).map(e=>e.id+' '+e.textContent.trim()));
  out.desktop.documentOrder=await page.evaluate(()=>[...document.querySelectorAll('#matrix-palette,#sequencer-panel,#output-palette')].map(e=>e.id));
  out.desktop.altArrow=[await page.evaluate(shown)];
  for(const k of ['Alt+ArrowRight','Alt+ArrowRight','Alt+ArrowRight','Alt+ArrowLeft','Alt+ArrowLeft','Alt+ArrowLeft']){await page.mouse.click(5,5);await page.keyboard.press(k);await page.waitForTimeout(250);out.desktop.altArrow.push(k+' -> '+(await page.evaluate(shown)).join(','));}
  // Sequencer spinners: role, range attributes, typed values (prompt answers) and limits.
  await page.click('#global-menu-toggle');await page.click('#global-sequencer');await page.keyboard.press('Escape');await page.waitForTimeout(400);
  const attrs=id=>page.evaluate(id=>{const e=document.getElementById(id);return {tag:e.tagName,role:e.getAttribute('role'),min:e.getAttribute('aria-valuemin'),max:e.getAttribute('aria-valuemax'),now:e.getAttribute('aria-valuenow'),text:e.textContent.trim()};},id);
  out.spinners.push({step:'initial',tempo:await attrs('sequence-tempo'),pitch:await attrs('sequence-master-pitch')});
  for(const [id,value] of [['sequence-tempo','133.27'],['sequence-tempo','5000'],['sequence-tempo','0.2'],['sequence-tempo','1000'],['sequence-master-pitch','-7'],['sequence-master-pitch','200'],['sequence-master-pitch','-200'],['sequence-master-pitch','96']]){
   answers.push(value);await page.focus('#'+id);await page.keyboard.press('F2');await page.waitForTimeout(250);
   out.spinners.push({step:id+' typed '+value,result:await attrs(id),unansweredLeft:answers.length});answers.length=0;
  }
  await page.close();
  // Mobile touch swipes.
  const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  const m=await ctx.newPage();m.on('pageerror',e=>out.pageErrors.push('mobile: '+e.message));
  await m.goto(url);await m.waitForSelector('#play:not([disabled])',{timeout:20000});
  const cdp=await ctx.newCDPSession(m);
  const swipe=async(x0,y0,x1,y1)=>{await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x0,y:y0}]});
   for(let i=1;i<=10;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x0+(x1-x0)*i/10,y:y0+(y1-y0)*i/10}]});await m.waitForTimeout(16);}
   await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await m.waitForTimeout(600);};
  out.mobile.initial=await m.evaluate(shown);
  await m.screenshot({path:join(outDir,'mobile-initial.png')});
  for(const [name,a] of [['left',[340,420,40,420]],['left',[340,420,40,420]],['left',[340,420,40,420]],['right',[40,420,340,420]],['right',[40,420,340,420]],['up',[195,700,195,150]],['up',[195,700,195,150]],['down',[195,150,195,700]]]){
   const before=await m.evaluate(shown);await swipe(...a);
   out.mobile.swipes.push({swipe:name,before,after:await m.evaluate(shown),scrollY:await m.evaluate(()=>scrollY)});
  }
  await m.screenshot({path:join(outDir,'mobile-after-swipes.png')});
  await ctx.close();
 }finally{await browser.close();server.close();}
 console.log(JSON.stringify(out,null,1));
})().catch(e=>{console.error('ERR',e.stack||e.message);process.exitCode=1;});
