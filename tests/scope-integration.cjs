// Real app/browser regression: fixed physical resolution and dry scope branch.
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
  const denseSamples=Math.min(Math.round(rate*.5),32768-Math.min(8192,Math.max(1,Math.round(rate*.03)))),shortMs=Number((Math.round(rate*.005)*1000/rate).toPrecision(3));
  // Real browser must present the separate overlay without altering the canvas or page position.
  await page.locator('#scope-refresh-rate').selectOption('12');
  await page.locator('#scope-presentation').selectOption('overlay');
  await page.locator('#scope-black-duration').evaluate(el=>{el.value='50';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});
  await page.waitForFunction(()=>document.querySelector('#scope-black-overlay').getAnimations().length===1);
  const overlay=page.locator('#scope-black-overlay');
  const overlayTest=await overlay.evaluate(async el=>{
   const a=el.getAnimations()[0],period=a.effect.getTiming().duration;
   const rect=el.getBoundingClientRect(),canvas=document.querySelector('#scope-canvas').getBoundingClientRect();
   const phases=[];const start=performance.now();
   while(performance.now()-start<750){await new Promise(requestAnimationFrame);phases.push(Number(getComputedStyle(el).opacity));}
   return {period,phases,same:el.getAnimations()[0]===a,rect:[rect.x,rect.y,rect.width,rect.height],canvas:[canvas.x,canvas.y,canvas.width,canvas.height]};
  });
  assert.ok(Math.abs(overlayTest.period-1000/12)<1e-6);assert.ok(overlayTest.same);assert.deepEqual(overlayTest.rect,overlayTest.canvas);
  assert.ok(overlayTest.phases.every(x=>x===0||x===1));assert.ok(overlayTest.phases.includes(0)&&overlayTest.phases.includes(1));
  await page.locator('#scope-black-duration').evaluate(el=>{el.value='100';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});
  await page.waitForFunction(()=>{const el=document.querySelector('#scope-black-overlay');return getComputedStyle(el).opacity==='1'&&el.getAnimations().length===0;});
  await page.locator('#scope-presentation').selectOption('direct');
  await page.waitForFunction(()=>document.querySelector('#scope-black-overlay').hidden);
  await page.locator('#scope-refresh-rate').selectOption('240');
  await page.waitForFunction(()=>document.querySelector('#scope-status').textContent.includes('/ 240 target'));
  await page.locator('#scope-presentation').selectOption('overlay');
  await page.locator('#scope-black-duration').evaluate(e=>{e.value='1';e.dispatchEvent(new Event('input'));e.dispatchEvent(new Event('change'));});
  await page.waitForFunction(()=>document.querySelector('#scope-black-duration-value').textContent==='0.042 ms'&&document.querySelector('#scope-black-overlay').getAnimations().length===1);
  await page.locator('#scope-black-duration').evaluate(e=>{e.value='0';e.dispatchEvent(new Event('input'));e.dispatchEvent(new Event('change'));});
  await page.waitForFunction(()=>document.querySelector('#scope-black-duration-value').textContent==='0.000 ms'&&document.querySelector('#scope-black-overlay').hidden);
  await page.locator('#scope-presentation').selectOption('direct');
  await page.locator('#scope-refresh-rate').selectOption('3');
  await page.locator('#scope-window').selectOption('500');
  await page.locator('#scope-edge').selectOption('rising');
  for(const mode of ['original','vanilla','library']){
   console.log('Testing '+mode);
   await page.locator('#scope-implementation').scrollIntoViewIfNeeded();
   // Monitor every visible refresh while replacing the analyser and footer.
   const positions=await page.evaluate(async mode=>{
    const select=document.querySelector('#scope-implementation'),canvas=document.querySelector('#scope-canvas'),footer=document.querySelector('#scope-diag-channels');
    const coordinates=()=>[canvas.getBoundingClientRect().top,footer.getBoundingClientRect().top,footer.getBoundingClientRect().height];
    const before=coordinates(),samples=[];
    select.value=mode;select.dispatchEvent(new Event('change'));
    const start=performance.now();
    while(performance.now()-start<750){await new Promise(requestAnimationFrame);samples.push(coordinates());}
    return {before,samples};
   },mode);
   for(const entry of positions.samples)assert.deepEqual(entry,positions.before,mode+' switching must not shift canvas or diagnostic footer');
   await page.waitForFunction(()=>{const c=document.querySelector('#scope-canvas');return c.width===960&&c.height===300&&document.querySelector('#scope-status').textContent.includes('960×300 px')});
   assert.deepEqual(await page.locator('#scope-resolution option').evaluateAll(options=>options.map(o=>o.value)),['960x300','native']);
   await page.locator('#scope-resolution').selectOption('native');
   await page.waitForFunction(()=>{const c=document.querySelector('#scope-canvas');return c.width===Math.round(c.clientWidth*devicePixelRatio)&&c.height===Math.round(c.clientHeight*devicePixelRatio);});
   const nativeBacking=await dims();assert.equal(nativeBacking.cw,native.cw);assert.equal(nativeBacking.ch,native.ch);
   await page.locator('#scope-resolution').selectOption('960x300');
   await page.waitForFunction(()=>{const c=document.querySelector('#scope-canvas');return c.width===960&&c.height===300;});
   assert.deepEqual(await dims(),native);
   for(const width of ['0.5','1','2.5','5']){
    await page.locator('#scope-line-width').selectOption(width);
    await page.waitForFunction(width=>document.querySelector('#scope-canvas').getContext('2d').lineWidth===1.5*Number(width),width);
   }
   await page.locator('#scope-line-width').selectOption('1');
   for(const [value,color] of [['200','#cfe1ff'],['100','#76a8ff']]){
    await page.locator('#scope-trace-brightness').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));},value);
    await page.waitForFunction(({value,color})=>document.querySelector('#scope-trace-brightness-value').textContent===value+'%'&&document.querySelector('#scope-canvas').getContext('2d').strokeStyle===color,{value,color});
   }
   const actual=await dims();assert.equal(actual.cw,native.cw);assert.equal(actual.ch,native.ch);
   await page.waitForFunction(()=>{const n=scopeTraceVertices.at(-1);return n>=2&&n<=960;});
   assert.ok((await page.evaluate(()=>scopeTraceVertices.at(-1)))<=960);console.log('  fixed 960x300 path count verified');
   await page.waitForFunction(()=>document.querySelector('#scope-diag-channels').textContent.includes('end lag'));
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
   // Real browser must present the separate overlay without altering the canvas or page position.
  await page.locator('#scope-refresh-rate').selectOption('12');
  await page.locator('#scope-presentation').selectOption('overlay');
  await page.locator('#scope-black-duration').evaluate(el=>{el.value='50';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});
  await page.waitForFunction(()=>document.querySelector('#scope-black-overlay').getAnimations().length===1);
  const overlay=page.locator('#scope-black-overlay');
  const overlayTest=await overlay.evaluate(async el=>{
   const a=el.getAnimations()[0],period=a.effect.getTiming().duration;
   const rect=el.getBoundingClientRect(),canvas=document.querySelector('#scope-canvas').getBoundingClientRect();
   const phases=[];const start=performance.now();
   while(performance.now()-start<750){await new Promise(requestAnimationFrame);phases.push(Number(getComputedStyle(el).opacity));}
   return {period,phases,same:el.getAnimations()[0]===a,rect:[rect.x,rect.y,rect.width,rect.height],canvas:[canvas.x,canvas.y,canvas.width,canvas.height]};
  });
  assert.ok(Math.abs(overlayTest.period-1000/12)<1e-6);assert.ok(overlayTest.same);assert.deepEqual(overlayTest.rect,overlayTest.canvas);
  assert.ok(overlayTest.phases.every(x=>x===0||x===1));assert.ok(overlayTest.phases.includes(0)&&overlayTest.phases.includes(1));
  await page.locator('#scope-black-duration').evaluate(el=>{el.value='100';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});
  await page.waitForFunction(()=>{const el=document.querySelector('#scope-black-overlay');return getComputedStyle(el).opacity==='1'&&el.getAnimations().length===0;});
  await page.locator('#scope-presentation').selectOption('direct');
  await page.waitForFunction(()=>document.querySelector('#scope-black-overlay').hidden);
  await page.locator('#scope-refresh-rate').selectOption('240');
  await page.waitForFunction(()=>document.querySelector('#scope-status').textContent.includes('/ 240 target'));
  await page.locator('#scope-presentation').selectOption('overlay');
  await page.locator('#scope-black-duration').evaluate(e=>{e.value='1';e.dispatchEvent(new Event('input'));e.dispatchEvent(new Event('change'));});
  await page.waitForFunction(()=>document.querySelector('#scope-black-duration-value').textContent==='0.042 ms'&&document.querySelector('#scope-black-overlay').getAnimations().length===1);
  await page.locator('#scope-black-duration').evaluate(e=>{e.value='0';e.dispatchEvent(new Event('input'));e.dispatchEvent(new Event('change'));});
  await page.waitForFunction(()=>document.querySelector('#scope-black-duration-value').textContent==='0.000 ms'&&document.querySelector('#scope-black-overlay').hidden);
  await page.locator('#scope-presentation').selectOption('direct');
  await page.locator('#scope-refresh-rate').selectOption('3');
   await page.locator('#scope-window').selectOption('500');
   await page.locator('#scope-edge').selectOption('rising');
   await page.locator('#scope-independent').check();
   await page.locator('#scope-range').selectOption('auto');
  }
  // New controls are checked against the real UI, graph, and Canvas.
  await page.locator('#scope-window').selectOption('auto');
  assert.equal(await page.locator('#scope-cycles').isEnabled(),true);
  await page.locator('#scope-cycles').selectOption('3');
  await page.locator('#scope-window').selectOption('5');
  assert.equal(await page.locator('#scope-cycles').isDisabled(),true);
  await page.locator('#scope-window').selectOption('auto');
  assert.equal(await page.locator('#scope-cycles').inputValue(),'3');
  await page.locator('#scope-presentation').selectOption('black');
  assert.equal(await page.locator('#scope-black-duration').isEnabled(),true);
  await page.locator('#scope-black-duration').evaluate(e=>{e.value='100';e.dispatchEvent(new Event('input'));e.dispatchEvent(new Event('change'));});
  await page.waitForFunction(()=>document.querySelector('#scope-diag-timing').textContent.includes('black continuous'));
  assert.ok(await page.locator('#scope-canvas').evaluate(c=>{const p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;return p.every((v,i)=>v===(i%4===3?255:0));}));
  await page.locator('#scope-presentation').selectOption('direct');
  assert.equal(await page.locator('#scope-black-duration').isDisabled(),true);
  assert.deepEqual(await dims(),native);
  const graph=await page.evaluate(()=>({connections:scopeTestGraph,outputs:scopeTestNode.numberOfOutputs}));
  assert.equal(graph.outputs,2);assert.ok(graph.connections.some(r=>r[0]==='connect'&&r[2]==='GainNode'&&r[3]===0));assert.ok(graph.connections.some(r=>r[0]==='connect'&&r[2]==='ChannelSplitterNode'&&r[3]===1));
  await go('matrix-palette');
  await page.waitForFunction(()=>document.querySelector('#scope-canvas').width===1&&document.querySelector('#scope-canvas').height===1);
  assert.ok(await page.evaluate(()=>scopeTestGraph.some(r=>r[0]==='disconnect'&&r[2]==='ChannelSplitterNode'&&r[3]===1)));
  assert.deepEqual(errors,[]);
  console.log('PASS actual app: distinct waveform paths and all options in every mode, isolated pre-effects branch, fixed and native backing resolution, zero and sub-millisecond black duration, hidden release');
 }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
