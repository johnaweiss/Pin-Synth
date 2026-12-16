// Real app/browser regression: fixed physical resolution and processed Output signal.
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
  await page.context().grantPermissions(['clipboard-read','clipboard-write']);
  const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  await page.addInitScript(()=>{
   window.scopeTestGraph=[];
   window.scopeTraceVertices=[];window.scopeOverlayAtDraw=[];
   const proto=CanvasRenderingContext2D.prototype,begin=proto.beginPath,move=proto.moveTo,line=proto.lineTo,stroke=proto.stroke;
   proto.beginPath=function(...args){if(this.canvas.id==='scope-canvas')this._scopeVertices=0;return begin.apply(this,args);};
   proto.moveTo=function(...args){if(this.canvas.id==='scope-canvas')this._scopeVertices++;return move.apply(this,args);};
   proto.lineTo=function(...args){if(this.canvas.id==='scope-canvas')this._scopeVertices++;return line.apply(this,args);};
   proto.stroke=function(...args){if(this.canvas.id==='scope-canvas'&&['#36e88b','#76a8ff'].includes(this.strokeStyle)){window.scopeTraceVertices.push(this._scopeVertices);const overlay=document.querySelector('#scope-black-overlay'),select=document.querySelector('#scope-presentation'),duration=document.querySelector('#scope-black-duration');if(select?.value==='overlay'&&Number(duration?.value)<100){window.scopeOverlayAtDraw.push(overlay.hidden);if(window.scopeOverlayAtDraw.length>100)window.scopeOverlayAtDraw.shift();}if(window.scopeTraceVertices.length>12)window.scopeTraceVertices.shift();}return stroke.apply(this,args);};

   const Native=AudioWorkletNode;
   const gainConnect=GainNode.prototype.connect;
   GainNode.prototype.connect=function(dest,...args){
    if(dest.testName==='patch-output-stage')window.scopeTestOutputGain=this;
    return gainConnect.call(this,dest,...args);
   };
   window.AudioWorkletNode=class extends Native{
    constructor(ctx,name,options){super(ctx,name,options);this.testName=name;if(name==='patch-matrix')window.scopeTestNode=this;}
    connect(dest,output=0,...args){window.scopeTestGraph.push(['connect',this.testName,dest.constructor.name,output]);return super.connect(dest,output,...args);}
    disconnect(...args){window.scopeTestGraph.push(['disconnect',this.testName,args[0]?.constructor.name,args[1]]);return super.disconnect(...args);}
   };
  });
  console.log('Browser launched');
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.waitForFunction(()=>!document.querySelector('#random').disabled);
  const clipStates=await page.evaluate(async()=>{
   const {ScopeComparison}=await import('/src/js/scope-comparison.mjs');
   const scope=Object.create(ScopeComparison.prototype),states=[];
   const tracks=Array.from({length:5},()=>new Float32Array(8));
   const windows=[{from:1,count:4,offset:.5,span:2},{from:3,count:3}];
   Object.assign(scope,{
    audio:{sampleRate:48000},canvas:{width:10,height:10},
    windowSelect:{value:'5'},edgeSelect:{value:'rising'},independent:{checked:true},rangeSelect:{value:'auto'},
    rangeLabel:{},status:{},overlay:{active:false},frequencies:[],resize(){},implementation:{resize(){},buffers:tracks.slice(2,4)},
    capture:{read:()=>({frame:0,tracks,clipped:true})},getPlaybackInfo:()=>({}),
    renderFrame:()=>({windows,fresh:[true,false],ranges:[1,1]}),
    onClip:active=>states.push(active)
   });
   tracks[0][1]=1.1; // Before the fractional left boundary.
   tracks[1][6]=-1.1; // After the right channel's final sample.
   scope.drawWaveform(0,false);
   tracks[1][5]=-1.1; // One displayed sample is sufficient.
   scope.drawWaveform(1,false);
   tracks[1][5]=-1; // Exactly full scale.
   scope.drawWaveform(2,false);
   return states;
  });
  assert.deepEqual(clipStates,[false,true,false]);
  console.log('App initialized');
  const go=async(id)=>{const m=page.locator('#global-menu');if(!(await m.isVisible()))await page.locator('#global-menu-toggle').click();await m.locator('[data-screen="'+id+'"]').click();await page.locator('#global-menu-close').click();await page.locator('#'+id).waitFor({state:'visible'});};
  await go('matrix-palette');
  await page.locator('#random').click();
  await page.locator('#play').click();
  await page.waitForFunction(()=>window.scopeTestNode?.context.state==='running'&&document.querySelector('#play').getAttribute('data-icon')!=='play');
  console.log('Audio running');
  await go('output-palette');
  const slider=page.locator('#output-volume');
  await slider.evaluate(el=>{el.value='0.5';el.dispatchEvent(new Event('input',{bubbles:true}));});
  await page.waitForFunction(()=>Math.abs(window.scopeTestOutputGain?.gain.value-0.5)<.001);
  await page.locator('#scope-canvas').scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelector('#scope-status').textContent.includes('samples'));
  const playbackLabel=page.locator('#output-playback');
  await page.waitForFunction(()=>/Draft patch · L \d+\.\d{3} s · R \d+\.\d{3} s/.test(document.querySelector('#output-playback').textContent));
  await page.locator('#scope-freeze').click();
  const frozenLabel=await playbackLabel.textContent();
  const frozenClip=await page.locator('#output-clip-light').getAttribute('data-active');
  await page.locator('#scope-copy-window').click();
  const copied=await page.evaluate(async()=>JSON.parse(await navigator.clipboard.readText()));
  assert.equal(copied.patch,'Draft patch');
  assert.equal(String(copied.clipLight),frozenClip);
  assert.equal(copied.clipLight,copied.channels.some(channel=>channel.samples.some((sample,i)=>
   i>=Math.ceil(channel.triggerOffsetSamples)
   && i<=Math.floor(channel.triggerOffsetSamples+channel.samples.length-1-Number(channel.triggered))
   && sample[4])));
  for(const channel of copied.channels){
   assert.ok(channel.samples.length>1);
   assert.ok(channel.samples.every(([,seconds,before,after,clipped,softClip])=>Number.isFinite(seconds)&&Math.abs(after)<=1&&clipped===(Math.abs(before)>1)&&typeof softClip==='boolean'));
  }
  await page.waitForTimeout(80);
  assert.equal(await playbackLabel.textContent(),frozenLabel);
  await page.locator('#scope-freeze').click();
  await page.waitForFunction(previous=>document.querySelector('#output-playback').textContent!==previous,frozenLabel);
  const dims=()=>page.locator('#scope-canvas').evaluate(c=>({w:c.width,h:c.height,cw:c.clientWidth,ch:c.clientHeight,dpr:devicePixelRatio}));
  const native=await dims(),rate=await page.evaluate(()=>scopeTestNode.context.sampleRate);
  const denseSamples=Math.min(Math.round(rate*.5),32768-Math.min(8192,Math.max(1,Math.round(rate*.03)))),shortMs=Number((Math.round(rate*.005)*1000/rate).toPrecision(3));
  const setBlack=async value=>page.locator('#scope-black-duration').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));},String(value));
  const exerciseOverlay=async()=>{
   // Low target with spare callbacks: finite, actual browser animations and
   // binary opacity, identical canvas geometry, reveal on every waveform.
   await page.locator('#scope-refresh-rate').selectOption('3');
   await page.locator('#scope-presentation').selectOption('overlay');
   await setBlack(50);
   await page.evaluate(()=>scopeOverlayAtDraw.length=0);
   const checkPulse=await page.evaluate(async()=>{
    const el=document.querySelector('#scope-black-overlay'),c=document.querySelector('#scope-canvas'),phases=[],pulses=new Set();
    const rect=e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height];};
    const start=performance.now();
    while(performance.now()-start<1600){
     await new Promise(requestAnimationFrame);
     const opacity=Number(getComputedStyle(el).opacity);phases.push(el.hidden?0:opacity);
     for(const a of el.getAnimations())if(!pulses.has(a)){
      const timing=a.effect.getTiming();
      if(timing.iterations!==1||timing.duration<=0||timing.duration>1000/3*.5+.25||timing.fill!=='forwards')throw Error('unexpected repeated or overlong overlay animation');
      if(JSON.stringify(rect(el))!==JSON.stringify(rect(c)))throw Error('overlay bounds differ from the scope');
      pulses.add(a);
     }
    }
    return {phases,pulses:pulses.size,draws:scopeOverlayAtDraw.slice()};
   });
   assert.ok(checkPulse.pulses>0);assert.ok(checkPulse.phases.every(x=>x===0||x===1));
   assert.ok(checkPulse.phases.includes(0)&&checkPulse.phases.includes(1));
   assert.ok(checkPulse.draws.length>0&&checkPulse.draws.every(Boolean));
   // User's 240-FPS permanent-black bug: full-black may hold only at 100%;
   // lowering it must reveal instantly, and all subsequent draws stay visible.
   await page.locator('#scope-refresh-rate').selectOption('240');
   await setBlack(100);
   await page.waitForFunction(()=>{const el=document.querySelector('#scope-black-overlay');return !el.hidden&&getComputedStyle(el).opacity==='1'&&el.getAnimations().length===0;});
   const revealed=await page.locator('#scope-black-duration').evaluate(el=>{el.value='50';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));window.scopeOverlayAtDraw.length=0;return document.querySelector('#scope-black-overlay').hidden;});
   assert.ok(revealed);
   await page.waitForFunction(()=>scopeOverlayAtDraw.length>=6);
   assert.ok(await page.evaluate(()=>scopeOverlayAtDraw.every(Boolean)));
   await setBlack(1);
   assert.equal(await page.locator('#scope-black-duration-value').textContent(),'0.042 ms');
   await setBlack(0);
   await page.waitForFunction(()=>document.querySelector('#scope-black-duration-value').textContent==='0.000 ms'&&document.querySelector('#scope-black-overlay').hidden);
   await page.locator('#scope-presentation').selectOption('direct');
   await page.locator('#scope-refresh-rate').selectOption('3');
  };
  await exerciseOverlay();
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
   await exerciseOverlay();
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
  const graph=await page.evaluate(()=>scopeTestGraph);
  assert.equal(graph.filter(([action,source,destination,output])=>action==='connect'&&source==='patch-matrix'&&destination==='GainNode'&&output===0).length,2);
  assert.ok(graph.some(([action,source,destination,output])=>action==='connect'&&source==='patch-output-stage'&&destination==='ChannelSplitterNode'&&output===0),'the Output stage should feed the oscilloscope');
  await go('matrix-palette');
  await page.waitForFunction(()=>document.querySelector('#scope-canvas').width===1&&document.querySelector('#scope-canvas').height===1);
  assert.ok(await page.evaluate(start=>scopeTestGraph.slice(start).some(([action,source,destination])=>action==='disconnect'&&source==='patch-output-stage'&&destination==='ChannelSplitterNode'),graph.length));
  assert.deepEqual(errors,[]);
  console.log('PASS actual app: processed Output signal, distinct waveform paths and all options in every mode, fixed and native backing resolution, finite overlay pulses with waveform priority, full-black recovery, zero and sub-millisecond black duration, hidden release');
 }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
