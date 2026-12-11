// Entry 49 check (v137 main menu persistence). Usage: node entry49-v137-menu.cjs <app-root> <out-dir>
// Opens the main menu and records whether it stays open through screen changes, actions, settings, keyboard shortcuts,
// outside clicks and Escape; then closes it with X and with the hamburger. Prints raw JSON; writes screenshots.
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
const state=()=>{const m=document.getElementById('global-menu'),t=document.getElementById('global-menu-toggle'),q=id=>document.getElementById(id);
 const visibleText=id=>{const e=q(id);return e&&!e.hidden&&e.offsetParent!==null?e.textContent.trim():null;};
 return {menuOpen:!m.hidden,toggleExpanded:t.getAttribute('aria-expanded'),closeX:!!q('global-menu-close'),closeXLabel:q('global-menu-close')?.getAttribute('aria-label'),closeXClass:q('global-menu-close')?.className,
  current:['global-projects','global-matrix','global-sequencer','global-output'].filter(id=>q(id)?.getAttribute('aria-current')==='page'),
  editHeading:visibleText('global-edit-heading'),copy:visibleText('global-copy'),paste:visibleText('global-paste'),cut:visibleText('global-cut'),
  shortcutsOpen:!!q('shortcut-dialog')?.open,settingsOpen:!!q('instrument-settings')?.open||(q('instrument-settings')&&!q('instrument-settings').hidden)};};
(async()=>{
 await mkdir(outDir,{recursive:true});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 const out={pageErrors:[],steps:[]};
 try{
  const page=await browser.newPage({viewport:{width:1280,height:900},serviceWorkers:'block'});
  page.on('pageerror',e=>out.pageErrors.push(e.message));
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await page.waitForSelector('#play:not([disabled])',{timeout:20000});
  const tryClick=async id=>{const l=page.locator('#'+id);if(!(await l.count())||!(await l.isVisible())||!(await l.isEnabled())){out.steps.push({step:'skipped (missing, hidden or disabled) '+id});return false;}await l.click();return true;};
  const rec=async step=>{await page.waitForTimeout(300);out.steps.push({step,...await page.evaluate(state)});};
  await page.click('#global-menu-toggle');await rec('hamburger opens menu');
  for(const id of ['global-matrix','global-sequencer','global-output','global-projects','global-matrix']){await page.click('#'+id);await rec('screen change via '+id);}
  // Select a connected pin so pin actions apply, then use a menu action.
  await page.locator('.out-cell [data-pin-key].connected').first().click();await rec('pin selected on matrix');
  if(await tryClick('global-copy'))await rec('menu action Copy');
  if(await tryClick('global-shortcuts'))await rec('menu Keyboard shortcuts');
  await page.evaluate(()=>{const d=document.getElementById('shortcut-dialog');if(d?.open)d.close();});
  if(await tryClick('global-settings'))await rec('menu Settings');
  await page.evaluate(()=>{const d=document.getElementById('instrument-settings');if(d?.open)d.close();else if(d)d.hidden=true;});
  await page.keyboard.press('Control+z');await rec('keyboard shortcut Ctrl+Z');
  await page.mouse.click(640,892);await rec('outside click on page');
  await page.keyboard.press('Escape');await rec('Escape');
  await page.screenshot({path:join(outDir,'menu-still-open.png')});
  await page.click('#global-menu-close');await rec('X clicked');
  await page.click('#global-menu-toggle');await rec('hamburger reopens');
  await page.click('#global-menu-toggle');await rec('hamburger clicked again');
 }finally{await browser.close();server.close();}
 console.log(JSON.stringify(out,null,1));
})().catch(e=>{console.error('ERR',e.stack||e.message);process.exitCode=1;});
