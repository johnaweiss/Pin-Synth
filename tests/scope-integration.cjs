// Real app/browser regression: physical resolution selection and dry scope branch.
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
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 let browser;
 try{
  browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--autoplay-policy=no-user-gesture-required',...JSON.parse(process.env.CHROMIUM_ARGS||'[]')]});
  const page=await browser.newPage({viewport:{width:1440,height:920},deviceScaleFactor:1.5,serviceWorkers:'block'});
  const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  await page.addInitScript(()=>{
   window.scopeTestGraph=[];
   window.scopeTraceVertices=[];
   const proto=CanvasRenderingContext2D.prototype,begin=proto.beginPath,move=proto.moveTo,line=proto.lineTo,stroke=proto.stroke;
   proto.beginPath=function(...args){if(this.canvas.id==='scope-canvas')this._scopeVertices=0;return begin.apply(this,args);};
   proto.moveTo=function(...args){if(this.canvas.id==='scope-canvas')this._scopeVertices++;return move.apply(this,args);};
   proto.lineTo=function(...args){if(this.canvas.id==='scope-canvas')this._scopeVertices++;return line.apply(this,args);};
   proto.stroke=function(...args){if(this.canvas.id==='scope-canvas'&&['#36e88b','#76a8ff'].includes(this.strokeStyle)){window.scopeTraceVertices.push(this._scopeVertices);if(window.scopeTraceVertices.length>12)window.scopeTraceVertices.shift();}return stroke.apply(this,args);};

   const Native=AudioWorkletNode;
   window.AudioWorkletNode=class extends Native{
    constructor(ctx,name,options){super(ctx,name,options);this.testName=name;if(name==='patch-matrix')window.scopeTestNode=this;}
    connect(dest,output=0,...args){window.scopeTestGraph.push(['connect',this.testName,dest.constructor.name,output]);return super.connect(dest,output,...args);}
    disconnect(...args){window.scopeTestGraph.push(['disconnect',this.testName,args[0]?.constructor.name,args[1]]);return super.disconnect(...args);}
   };
  });
  console.log('Browser launched');
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.waitForFunction(()=>!document.querySelector('#random').disabled);
  console.log('App initialized');
  const go=async(id)=>{const m=page.locator('#global-menu');if(!(await m.isVisible()))await page.locator('#global-menu-toggle').click();await m.locator('[data-screen="'+id+'"]').click();await page.locator('#global-menu-close').click();await page.locator('#'+id).waitFor({state:'visible'});};
  await go('matrix-palette');
  await page.locator('#random').click();
  await page.locator('#play').click();
  await page.waitForFunction(()=>window.scopeTestNode?.context.state==='running'&&document.querySelector('#play').getAttribute('data-icon')!=='play');
  console.log('Audio running');
  await go('output-palette');
  await page.locator('#scope-canvas').scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelector('#scope-status').textContent.includes('samples'));
  const dims=()=>page.locator('#scope-canvas').evaluate(c=>({w:c.width,h:c.height,cw:c.clientWidth,ch:c.clientHeight,dpr:devicePixelRatio}));
  const native=await dims(),rate=await page.evaluate(()=>scopeTestNode.context.sampleRate);
  const denseSamples=Math.min(Math.round(rate*.5),32768-Math.min(8192,Math.max(1,Math.round(rate*.03)))),mathiasSamples=Math.ceil(denseSamples/2)+(denseSamples%2===0?1:0),shortMs=Number((Math.round(rate*.005)*1000/rate).toPrecision(3));
  await page.locator('#scope-refresh-rate').selectOption('3');
  await page.locator('#scope-window').selectOption('500');
  await page.locator('#scope-edge').selectOption('rising');
  for(const mode of ['original','vanilla','library']){
   console.log('Testing '+mode);await page.locator('#scope-implementation').selectOption(mode);
   for(const [resolution,w,h] of [['320x150',320,150],['960x300',960,300],['1920x600',1920,600]]){
    await page.locator('#scope-resolution').selectOption(resolution);
    await page.waitForFunction(([w,h])=>{const c=document.querySelector('#scope-canvas');return c.width===w&&c.height===h&&document.querySelector('#scope-status').textContent.includes(w+'×'+h+' px')},[w,h]);
    const actual=await dims();assert.equal(actual.cw,native.cw);assert.equal(actual.ch,native.ch);
    const expect=mode==='original'?n=>n>=2&&n<=2*w+2:mode==='vanilla'?n=>n===denseSamples:n=>n===mathiasSamples;
    await page.waitForFunction(({mode,w,denseSamples,mathiasSamples})=>{const n=scopeTraceVertices.at(-1);return mode==='original'?n>=2&&n<=2*w+2:mode==='vanilla'?n===denseSamples:n===mathiasSamples;},{mode,w,denseSamples,mathiasSamples});
    assert.ok(expect(await page.evaluate(()=>scopeTraceVertices.at(-1))));console.log('  '+resolution+' path count verified');

   }
   await page.locator('#scope-window').selectOption('5');
   await page.locator('#scope-refresh-rate').selectOption('12');
   await page.waitForFunction(()=>document.querySelector('#scope-status').textContent.includes('/ 12 target'));
   await page.locator('#scope-edge').selectOption('falling');
   await page.locator('#scope-independent').uncheck();
   await page.locator('#scope-range').selectOption('0.2');
   await page.waitForTimeout(500);console.log('  controls',await page.locator('#scope-range-label').textContent(),await page.locator('#scope-status').textContent());
   await page.waitForFunction(ms=>document.querySelector('#scope-range-label').textContent.includes('L ±0.2 · R ±0.2 · '+ms+' ms')&&document.querySelector('#scope-status').textContent.includes('Shared'),shortMs);
   await page.locator('#scope-edge').selectOption('free');
   await page.waitForFunction(()=>document.querySelector('#scope-status').textContent.includes('Free run'));
   await page.locator('#scope-freeze').click();
   await page.waitForFunction(()=>document.querySelector('#scope-status').textContent==='Frozen');
   await page.locator('#scope-freeze').click();
   await page.locator('#scope-refresh-rate').selectOption('3');
   await page.locator('#scope-window').selectOption('500');
   await page.locator('#scope-edge').selectOption('rising');
   await page.locator('#scope-independent').check();
   await page.locator('#scope-range').selectOption('auto');
  }
  await page.locator('#scope-resolution').selectOption('native');
  await page.waitForFunction(()=>{const c=document.querySelector('#scope-canvas');return c.width===Math.round(c.clientWidth*devicePixelRatio)&&c.height===Math.round(c.clientHeight*devicePixelRatio)});
  assert.deepEqual(await dims(),native);
  const graph=await page.evaluate(()=>({connections:scopeTestGraph,outputs:scopeTestNode.numberOfOutputs}));
  assert.equal(graph.outputs,2);assert.ok(graph.connections.some(r=>r[0]==='connect'&&r[2]==='GainNode'&&r[3]===0));assert.ok(graph.connections.some(r=>r[0]==='connect'&&r[2]==='ChannelSplitterNode'&&r[3]===1));
  await go('matrix-palette');
  await page.waitForFunction(()=>document.querySelector('#scope-canvas').width===1&&document.querySelector('#scope-canvas').height===1);
  assert.ok(await page.evaluate(()=>scopeTestGraph.some(r=>r[0]==='disconnect'&&r[2]==='ChannelSplitterNode'&&r[3]===1)));
  assert.deepEqual(errors,[]);
  console.log('PASS actual app: distinct waveform paths and all options in every mode, isolated pre-effects branch, native DPR, hidden release');
 }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
