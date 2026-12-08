import assert from 'node:assert/strict';
import {createUpdateChecker,claimStartupUpdate} from '../v143/update-checker.mjs';
import {readFileSync} from 'node:fs';
import {mountEnvelopeEditors,octaveSemitoneText,bindConsoleDropdown,mountSaveControl,jogSpinnerRate,renderRepeatButton,followScrollTarget,setTransportIcon} from '../v143/ui-components.mjs';
import {mountPopupChrome,bindPopupPanel,popupOffset} from '../v143/popup-panel.mjs';
import {ScopeComparison,drawVanillaScope} from '../v143/scope-comparison.mjs';
import {scopeWindow,scopeWindows,scopeAmplitudeRange,autoScopeMilliseconds,drawOriginalTrace,resizeScopeCanvas,scopePixelRatio} from '../v143/output-scope.mjs';
import {bindPowerList} from '../v143/plist.mjs';
import {createTopology,matrixSourceOrder} from '../v143/topology-v103.mjs';
import {PinScope} from '../v143/pin-scope.mjs';
let checks=0;
function check(value,label){assert.ok(value,label);checks++;console.log('PASS',label);}
class El{
 constructor(tag='div'){this.tagName=tag;this.children=[];this.listeners=new Map();this.attrs={};this.classes=new Set();this.classList={add:x=>this.classes.add(x),remove:x=>this.classes.delete(x),toggle:(x,on)=>{if(on)this.classes.add(x);else this.classes.delete(x);}};this.style={setProperty:(k,v)=>this.style[k]=v};this.hidden=false;this.clientWidth=this.width=320;this.clientHeight=this.height=150;this.parentElement=null;this.checked=true;}
 setAttribute(k,v){this.attrs[k]=v;}
 append(...children){for(const e of children){e.parentElement=this;this.children.push(e);}}
 replaceChildren(...children){this.children=[];this.append(...children);}
 prepend(e){e.parentElement=this;this.children.unshift(e);}
 querySelector(){return this.children.find(c=>c.tagName==='form')??null;}
 contains(e){return e===this||this.children.some(c=>c.contains(e));}
 addEventListener(name,fn){(this.listeners.get(name)??this.listeners.set(name,[]).get(name)).push(fn);}
 emit(name,event={}){for(const fn of this.listeners.get(name)??[])fn({target:this,button:0,pointerId:1,clientX:100,clientY:100,preventDefault(){},stopPropagation(){},...event});}
 getBoundingClientRect(){return {left:20,top:20,right:340,bottom:170,width:320,height:150};}
 getContext(){return this.ctx??=new CanvasContext(this);}
}
class CanvasContext{
 constructor(canvas){this.canvas=canvas;this.points=[];this.draws=0;}
 beginPath(){this.points=[];}
 moveTo(x,y){this.points.push([x,y]);}
 lineTo(x,y){this.points.push([x,y]);}
 stroke(){this.draws++;}
 fillRect(){} clearRect(){} fillText(){}
}
let raf=new Map(),next=0;
globalThis.requestAnimationFrame=fn=>{raf.set(++next,fn);return next;};
globalThis.cancelAnimationFrame=id=>raf.delete(id);
function frame(now=100){const q=[...raf];raf.clear();for(const [,fn]of q)fn(now);}
class AudioNode{
 constructor(audio){this.context=audio;this.connections=new Set();}
 connect(n){this.connections.add(n);}
 disconnect(n){if(n)this.connections.delete(n);else this.connections.clear();}
}
class AnalyserNode extends AudioNode{
 constructor(audio){super(audio);this.fftSize=2048;this.buffers=[];}
 get frequencyBinCount(){return this.fftSize/2;}
 getByteTimeDomainData(a){this.buffers.push(a);for(let i=0;i<a.length;i++)a[i]=i%2===0?64:192;}
 getFloatTimeDomainData(a){this.buffers.push(a);for(let i=0;i<a.length;i++)a[i]=i%2?.5:-.5;}
}
globalThis.window={AudioNode,AnalyserNode,requestAnimationFrame,cancelAnimationFrame,innerWidth:600,innerHeight:800};
globalThis.document=Object.assign(new El('document'),{hidden:false,createElement:tag=>new El(tag)});
globalThis.getComputedStyle=()=>({getPropertyValue:()=>''});
globalThis.IntersectionObserver=class{constructor(callback){this.callback=callback;}observe(){}};
globalThis.ResizeObserver=class{constructor(callback){this.callback=callback;}observe(){}};
// All five managed list instances use this same reusable action.
{
 const list=new El(),search=new El('input'),toolbar=new El();
 let keys=['a','b'],choices=[['current','Current patch'],['a','Alpha'],['b','Beta']],active='a',approve=false,removed=[];
 let library;
 const render=()=>library.render(choices,active,key=>{active=key;render();});
 library=bindPowerList(list,search,toolbar,{availableKeys:()=>keys,render,delete:ks=>{removed.push(ks);if(!approve)return false;keys=keys.filter(k=>!ks.includes(k));choices=choices.filter(([k])=>!ks.includes(k));return true;},duplicate:()=>false,exportSelected(){},exportAll(){},import(){},hasItems:()=>keys.length>0});
 render();const button=name=>toolbar.children.find(b=>b.textContent===name),del=button('Delete');
 check(!del.hidden&&!del.disabled&&!library.selecting,'Delete is always visible and enabled for an active saved item without Select mode');
 del.emit('click');check(removed.length===1&&removed[0].join(',')==='a'&&keys.includes('a'),'normal Delete uses exact active item and leaves it unchanged when canceled');
 active='current';render();check(!del.hidden&&del.disabled,'Delete remains visible but disabled for a protected Current entry');
 active='a';choices=[['b','Beta']];render();check(!del.hidden&&del.disabled,'Delete cannot target an active item hidden by search');
 choices=[['current','Current patch'],['a','Alpha'],['b','Beta']];active=null;render();check(!del.hidden&&del.disabled,'Delete is visible with no active selection');
 button('Select').emit('click');button('Select all').emit('click');check(!del.hidden&&!del.disabled&&library.highlighted.join(',')==='a,b','Delete is available for a multi-selection without including protected keys');
 approve=true;del.emit('click');check(removed.at(-1).join(',')==='a,b'&&keys.length===0&&!del.hidden&&del.disabled&&!library.selecting,'confirmed multi-delete clears selection and leaves Delete visible');
}
const host={};
mountEnvelopeEditors(host);
for(const kind of ['amp','freq']) for(const field of ['delay','attack','sustain','release','startLevel','level','endLevel']){
 check(host.innerHTML.includes('id="'+kind+'-'+field+'-value"')&&host.innerHTML.includes('id="'+kind+'-'+field+'-distribution"'),kind+' '+field+' generated by shared editor');
}
check((host.innerHTML.match(/id="freq-scale"/g)||[]).length===1,'only frequency editor has octave viewport');
const panel=new El(),form=new El('form');panel.append(form);
const chrome=mountPopupChrome(panel,{doc:document,resizable:true});
check(form.children[0]===chrome.handle&&chrome.handle.children.includes(chrome.resizeTop)&&form.children.at(-1)===chrome.resizeBottom,'common popup builds drag and resize chrome inside form');
check(panel.classes.has('popup-panel')&&panel.classes.has('popup-resizable'),'common popup class and resize state');
{
 const toggle=new El('button'),menu=new El(),action=new El('button');menu.append(action);
 const dropdown=bindConsoleDropdown(toggle,menu,{doc:document});
 check(menu.hidden&&toggle.attrs['aria-expanded']==='false','toolbar dropdown starts closed');
 toggle.emit('click');check(!menu.hidden&&toggle.attrs['aria-expanded']==='true','toolbar dropdown toggles and exposes accessible state');
 document.emit('pointerdown',{target:action});check(!menu.hidden,'click inside dropdown leaves action available');
 document.emit('pointerdown',{target:new El()});check(menu.hidden,'outside click closes toolbar dropdown');
 toggle.emit('click');document.emit('keydown',{key:'Escape'});check(menu.hidden,'Escape closes toolbar dropdown');
 toggle.emit('click');dropdown.close();check(menu.hidden,'toolbar action can close dropdown');
}
{
 const toggle=new El('button'),menu=new El(),x=new El('button'),nav=new El('button');
 menu.append(x,nav);let opens=0,actions=0;nav.addEventListener('click',()=>actions++);
 bindConsoleDropdown(toggle,menu,{doc:document,dismissOutside:false,closeButton:x,onOpen:()=>opens++});
 bindPopupPanel(menu,{doc:document,host:window,dismissOutside:false});
 toggle.emit('click');
 nav.emit('click');document.emit('pointerdown',{target:new El()});document.emit('keydown',{key:'Escape'});
 check(!menu.hidden&&toggle.attrs['aria-expanded']==='true'&&opens===1&&actions===1,'persistent modeless main menu survives item click, outside click and Escape');
 x.emit('click');check(menu.hidden&&toggle.attrs['aria-expanded']==='false','main menu X closes and synchronizes expanded state');
 toggle.emit('click');toggle.emit('click');check(menu.hidden&&opens===2,'hamburger toggles main menu closed');
}
{
 const elements=new Map(),localDoc=Object.assign(new El(),{getElementById:id=>elements.get(id)});
 for(const kind of ['patch','sequence','project']){
  const host=new El();host.innerHTML='';const calls=[];
  const primary=kind==='patch'?'save':'save-'+kind,options=kind+'-save-options',menu=kind+'-save-menu',as='save-'+kind+'-as';
  for(const id of [primary,options,menu,as])elements.set(id,new El('button'));
  const control=mountSaveControl(host,kind,forceNew=>calls.push(forceNew),{doc:localDoc});
  control.setEnabled(true);elements.get(options).emit('click');
  check(host.innerHTML.includes('class="save-button console-button console-dropdown-toggle"')&&!elements.get(menu).hidden&&elements.get(options).attrs['aria-expanded']==='true',kind+' uses the shared split Save control');
  elements.get(as).emit('click');elements.get(primary).emit('click');
  check(calls.join(',')==='true,false'&&elements.get(menu).hidden,kind+' Save and Save As dispatch independent actions and close the dropdown');
  control.setEnabled(false);check(elements.get(primary).disabled&&elements.get(options).disabled&&elements.get(as).disabled,kind+' Save control disabled state is shared');
 }
}
{
 const menu=new El();bindPopupPanel(menu,{doc:document,host:window,resizable:true,dismissOutside:false});
 const bottom=menu.children.at(-1),top=menu.children[0].children.at(-1);
 bottom.emit('pointerdown',{clientY:170});bottom.emit('pointermove',{clientY:270});bottom.emit('pointerup');
 check(menu.classes.has('popup-resizable')&&menu.classes.has('popup-resized')&&menu.style['--popup-height']==='250px','dual-edge popup uses shared bottom resize grip to increase height');
 top.emit('pointerdown',{clientY:20});top.emit('pointermove',{clientY:-100});top.emit('pointerup');
 check(menu.style['--popup-height']==='270px','dual-edge popup uses shared top resize grip');
}
{
 const menu=new El(),content=new El(),lastScreen=new El(),lastItem=new El();
 menu.append(content);content.append(lastScreen,lastItem);
 content.getBoundingClientRect=()=>({top:60,bottom:140,height:80,width:320});
 lastScreen.getBoundingClientRect=()=>({top:100,bottom:130,height:30,width:320});
 lastItem.getBoundingClientRect=()=>({top:160,bottom:190,height:30,width:320});
 bindPopupPanel(menu,{doc:document,host:window,resizable:true,resizeFromTop:false,resizeContent:content,resizeMinimum:()=>lastScreen,dismissOutside:false});
 const top=menu.children[0],bottom=menu.children.at(-1);
 check(top.children.length===1&&bottom.children[1].className==='popup-resize-icon'&&content.classes.has('popup-scroll-content'),'menu has move-only top grip and bottom size icon; content can scroll');
 bottom.emit('pointerdown',{clientY:170});bottom.emit('pointermove',{clientY:700});bottom.emit('pointerup');
 check(menu.style['--popup-height']==='200px','menu cannot grow beyond last actual item');
 bottom.emit('pointerdown',{clientY:170});bottom.emit('pointermove',{clientY:-100});bottom.emit('pointerup');
 check(menu.style['--popup-height']==='140px','menu minimum includes the last generated screen entry');
 top.emit('pointerdown',{clientY:20});top.emit('pointermove',{clientY:80});top.emit('pointerup');
 check(menu.style['--popup-height']==='140px','top grip moves without resizing');
}
{
 const panel=new El(),close=new El('button'),trigger=new El('button');panel.append(close);let dismissals=0;
 bindPopupPanel(panel,{doc:document,host:window,close:()=>{dismissals++;panel.hidden=true;},closeButton:close,triggers:()=>[trigger]});
 document.emit('pointerdown',{target:trigger});check(dismissals===0,'shared popup keeps trigger active');
 document.emit('pointerdown',{target:close});check(dismissals===0,'click inside shared popup does not dismiss');
 close.emit('click');check(dismissals===1&&panel.hidden,'shared popup X dismisses');
 panel.hidden=false;document.emit('pointerdown',{target:new El()});check(dismissals===2&&panel.hidden,'shared popup dismisses on outside pointer');
}
const popup=new El();let closed=0;
bindPopupPanel(popup,{doc:document,host:window,close:()=>closed++});
const grip=popup.children[0];grip.emit('pointerdown');grip.emit('pointermove',{clientX:130,clientY:140});grip.emit('pointerup');
check(popup.style['--popup-offset']==='30px 40px','common popup drag updates offset');
document.emit('pointerdown',{target:popup});check(closed===0,'inside tap does not dismiss');
document.emit('pointerdown',{target:new El()});check(closed===1,'outside tap dismisses');
check(popupOffset({left:20,right:340,top:20,bottom:170},{left:4,right:596,top:4,bottom:796},-1000,1000).x===-16,'panel cannot drag off viewport');
const a={sampleRate:48000,createAnalyser(){return new AnalyserNode(this);},createChannelSplitter(){return new AudioNode(this);}};
const source=new AudioNode(a),destination=new AudioNode(a);source.connect(destination);
const canvas=new El(),modeSelect=Object.assign(new El(),{value:'original'}),freeze=new El(),windowSelect=Object.assign(new El(),{value:'auto'});
const active=[],refreshSelect=Object.assign(new El(),{value:'20'});
const comparison=new ScopeComparison({modeSelect,refreshSelect,canvas,freeze,windowSelect,rangeSelect:Object.assign(new El(),{value:'auto'}),edgeSelect:Object.assign(new El(),{value:'rising'}),independent:new El(),rangeLabel:new El(),status:new El(),onAutoActive:enabled=>active.push(enabled)});
comparison.observer.callback([{isIntersecting:true}]);
comparison.setGraph(a,source);
check(source.connections.size===2&&raf.size===1&&comparison.analysers.length===2,'scope attaches one stereo observation branch');
check(active.at(-1)===true,'auto time requests existing instantaneous frequency data');
comparison.setFrequencies([1000,200,750]);
check(comparison.windowMs()===35,'auto time uses lowest included oscillator parameter');
comparison.select('vanilla');
check(source.connections.size===2&&comparison.buffers.every(b=>b instanceof Float32Array)&&raf.size===1,'vanilla has two preallocated Float32 buffers');
const buffers=comparison.buffers.slice(),analysers=comparison.analysers.slice();
frame(120);frame(170);
check(analysers.every((a,i)=>a.buffers.length===2&&a.buffers.every(b=>b===buffers[i])),'vanilla reuses both channel buffers');
comparison.select('library');
check(comparison.libraries.length===2&&comparison.libraries.every((l,i)=>l.timeDomain===comparison.buffers[i])&&source.connections.size===2,'Mathiasvr uses native float buffers for both channels');
check(comparison.analysers.every((a,i)=>a===analysers[i])&&comparison.buffers.every((b,i)=>b===buffers[i]),'switching renderers reuses the analyser graph and read buffers');
frame(220);
check(canvas.ctx.points.length<=2*canvas.width+2,'library dense float trace uses at most two extrema per pixel plus endpoints');
const long=Float32Array.from({length:24000},(_,i)=>Math.sin(i*.21)*.01);long[115]=.9;long[223]=-.8;
const perfCanvas=new El();const perfContext=perfCanvas.getContext();
drawVanillaScope(perfContext,long,0,long.length,1);const vanillaPoints=perfContext.points.length;
check(vanillaPoints<=642&&perfContext.points.some(p=>Math.abs(p[1]-(75-.9*73))<.001)&&perfContext.points.some(p=>Math.abs(p[1]-(75+.8*73))<.001),'vanilla 500 ms trace preserves both single-sample peaks with bounded path size');
const nativeLibrary=comparison.libraries[0];const originalBuffer=nativeLibrary.timeDomain;nativeLibrary.timeDomain=long;nativeLibrary.drawWindow(perfContext,0,0,320,150,0,long.length,1);
check(perfContext.points.length===vanillaPoints&&perfContext.points.some(p=>Math.abs(p[1]-(75-.9*73))<.001),'library dense path shares peak-preserving renderer without skipping spikes');nativeLibrary.timeDomain=originalBuffer;
check(perfContext.points.every((p,i,arr)=>i===0||p[0]>=arr[i-1][0]),'dense peak vertices retain time ordering');
drawVanillaScope(perfContext,Float32Array.from([.1,-.2,.3]),0,3,1);
check(perfContext.points.length===3&&perfContext.points.at(-1)[0]===319,'short windows retain all samples');
console.log('500 ms / 48 kHz / 320 px: per-channel path vertices v2 24000 → '+vanillaPoints+', v3 12000 → '+vanillaPoints);
const t=createTopology(3,3),order=matrixSourceOrder(t);
check(order.length===t.sources.length&&new Set(order).size===order.length&&order.map(i=>t.sources[i].id).slice(9).join(',')==='lfo1:triangle,lfo1:square,lfo2:triangle,lfo2:square,lfo3:triangle,lfo3:square','LFO rows interleaved by instrument without changing pin indices');
check(t.sources[9].id==='lfo1:triangle'&&t.sources[12].id==='lfo1:square'&&t.allowed(12,3),'stable LFO wire IDs and sync eligibility preserved');
const left=Float32Array.from([-1,-1,1,1,1,-1,-1,1,1,1,1,1]);
const right=Float32Array.from([-1,-1,-1,1,1,1,-1,-1,1,1,1,1]);
check(scopeWindow(left,1000,3).from===7&&scopeWindow(right,1000,3).from===8,'independent rising channel triggers');
check(scopeWindow(right,1000,3,0,'falling').from===6,'falling edge trigger');
check(scopeWindow(Uint8Array.from([120,120,140,140,120,140,140,140]),1000,3,128).from===5,'byte-domain midpoint edge trigger');
check(autoScopeMilliseconds([1000,200])===35&&autoScopeMilliseconds([0])===5&&autoScopeMilliseconds([.1])===500,'parameter-based seven-cycle auto window, bounded by native history');
const linked=scopeWindows([left,right],1000,3,'rising',false,1);
check(linked[0]===linked[1]&&linked[0].from===8,'shared trigger uses same sample window based on lowest-frequency reference channel');
const weak=Float32Array.from([-.0002,.0005,-.0003]),strong=Float32Array.from([-.4,.5,-.7]),w={from:0,count:3};
check(Math.abs(scopeAmplitudeRange(weak,w)-.0005)<1e-10&&Math.abs(scopeAmplitudeRange(strong,w)-.7)<1e-6&&scopeAmplitudeRange(weak,w,'0.5')===.5,'auto fits each true peak independently; manual range stays shared');
const narrow=new El();narrow.width=8;const flat=new Float32Array(64).fill(.0001);drawOriginalTrace(narrow.getContext(),flat,{from:0,count:64},.0001);
check(narrow.ctx.points.length>8&&narrow.ctx.points.every(p=>Number.isFinite(p[1]))&&narrow.ctx.points.at(-1)[0]===7,'dense flat wave connects across all pixel columns');
comparison.independent.checked=false;comparison.independent.emit('change');comparison.setFrequencies([1000,200],1);frame(270);
check(comparison.heldWindows[0]===comparison.heldWindows[1]&&comparison.status.textContent.includes('Shared R'),'shared trigger mode locks both channels to right reference');
comparison.independent.checked=true;comparison.independent.emit('change');frame(320);
const beforeFreeze=comparison.analysers.slice();
freeze.emit('click');
check(freeze.attrs['aria-pressed']==='true'&&source.connections.size===2&&raf.size===0&&active.at(-1)===false,'freeze retains stereo trigger history while pausing animation and telemetry');
freeze.emit('click');frame(370);
check(comparison.analysers.every((a,i)=>a===beforeFreeze[i])&&comparison.edgeSelect.value==='rising'&&comparison.heldWindows[0].triggered,'unfreeze resumes selected edge without rebuilding analysers');
check(!scopeWindow(new Float32Array(64).fill(.2),1000,64).triggered&&scopeWindow(new Float32Array(64),1000,64,0,'free').triggered,'missing edge distinguished from free run');
comparison.observer.callback([{isIntersecting:false}]);
check(source.connections.size===1&&source.connections.has(destination)&&raf.size===0&&canvas.width===1&&canvas.height===1,'out-of-view scope releases analyser, animation and non-frozen backing canvas without disconnecting speakers');
comparison.observer.callback([{isIntersecting:true}]);
comparison.select('original');
check(source.connections.size===2&&source.connections.has(destination)&&raf.size===1,'switch back preserves output');
const originals=comparison.analysers.slice();
for(const a of originals)a.getFloatTimeDomainData=b=>{for(let i=0;i<b.length;i++)b[i]=i%8<4?-.5:.5;};
frame(500);const previous=comparison.heldWindows.slice();
freeze.emit('click');
for(const a of originals)a.getFloatTimeDomainData=b=>b.fill(.4);
freeze.emit('click');frame(560);
check(comparison.heldWindows.every((w,i)=>w===previous[i]&&w.triggered)&&comparison.status.textContent.includes('L held')&&comparison.edgeSelect.value==='rising','original scope retains individually locked traces through freeze and a missing edge');
check(comparison.heldBuffers.every((b,i)=>b.length===previous[i].count&&previous[i].from===0),'trigger hold buffers contain only the selected display window');
for(let i=1;i<=65;i++)frame(560+i*48);
check(comparison.drawFps===20&&comparison.status.textContent.includes('draw fps'),'scope reports measured deadline-based render cadence');
// Test exact locked samples and both paths without conflating trigger offsets
// with packed display-window indices.
comparison.windowSelect.value='5';comparison.windowSelect.emit('change');
for(const a of originals)a.getFloatTimeDomainData=b=>{for(let i=0;i<b.length;i++)b[i]=i%16<8?-.6:.7;};
frame(3900);
for(let c=0;c<2;c++){
 const raw=comparison.buffers[c],w=scopeWindow(raw,48000,5,0,'rising');
 assert.deepEqual(comparison.heldBuffers[c],raw.slice(w.from,w.from+w.count));
}
check(comparison.heldBuffers.every(b=>b.length===240),'5 ms rising-edge hold stores exactly 240 samples per channel at 48 kHz');
const held=comparison.heldBuffers.slice();
for(const a of originals)a.getFloatTimeDomainData=b=>b.fill(.4);
frame(3950);
check(comparison.heldBuffers.every((b,c)=>b===held[c]&&b.includes(Math.fround(-.6)))&&comparison.status.textContent.includes('L held'),'missing edge preserves exact previous waveform samples');
comparison.edgeSelect.value='free';comparison.edgeSelect.emit('change');frame(4000);
check(comparison.heldBuffers.length===0&&comparison.heldWindows.length===0&&comparison.buffers.length===2,'free run releases all hold allocations');
comparison.edgeSelect.value='falling';comparison.edgeSelect.emit('change');
for(const a of originals)a.getFloatTimeDomainData=b=>{for(let i=0;i<b.length;i++)b[i]=i%16<8?.6:-.7;};
frame(4050);check(comparison.heldWindows.every(w=>w.triggered),'packed hold also preserves falling-edge trigger');
const exact=Float32Array.from([-2,0,2]);drawOriginalTrace(perfContext,exact,{from:0,count:3},1);
check(perfContext.points[0][1]===221&&perfContext.points[2][1]===-71,'Current preserves true out-of-range sample coordinates instead of fabricating a flat boundary');
drawVanillaScope(perfContext,exact,0,3,1);check(perfContext.points[0][1]===221&&perfContext.points[2][1]===-71,'Vanilla preserves unclamped coordinates for native Canvas clipping');
comparison.setGraph(null,null);
check(source.connections.size===1&&raf.size===0&&comparison.buffers.length===0&&comparison.heldBuffers.length===0,'audio stop releases all scope resources');
comparison.setGraph(a,source);let simulatedTime=5000;
for(const fps of [3,12,24])for(const mode of ['original','vanilla','library']){
 comparison.select(mode);refreshSelect.value=String(fps);refreshSelect.emit('change');comparison.resetFrameMeter();let rendered=0;
 for(let i=0;i<120;i++){const before=comparison.last;frame(simulatedTime+i*1000/60);if(comparison.last!==before)rendered++;}
 check(Math.abs(rendered-2*fps)<=1&&comparison.skippedDraws===0,mode+' follows '+fps+' FPS deadline schedule at 60 Hz');simulatedTime+=3000;
}
const graph=comparison.analysers.slice();refreshSelect.value='3';refreshSelect.emit('change');frame(simulatedTime);const missedBefore=comparison.skippedDraws;frame(simulatedTime+1500);check(comparison.skippedDraws-missedBefore>=3&&comparison.analysers.every((x,i)=>x===graph[i]),'late updates skip expired deadlines without replaying frames or rebuilding audio graph');
comparison.setGraph(null,null);
const hiDpi=new El();resizeScopeCanvas(hiDpi,2);check(hiDpi.width===640&&hiDpi.height===300&&scopePixelRatio(hiDpi.getContext())===2,'scope backing resolution follows display pixel ratio');
drawOriginalTrace(hiDpi.getContext(),Float32Array.from([-1,0,1]),{from:0,count:3},1);check(hiDpi.ctx.lineWidth===3&&hiDpi.ctx.points[0][1]===296&&hiDpi.ctx.points[2][1]===4,'high-DPI trace keeps identical CSS stroke width and padding without sample stairsteps');
const peaks=Float32Array.from([-4,0,5,0,-6]),peakWindow={from:0,count:peaks.length};drawOriginalTrace(hiDpi.getContext(),peaks,peakWindow,scopeAmplitudeRange(peaks,peakWindow));
check(hiDpi.ctx.points.every(([,y])=>y>=4&&y<=296)&&hiDpi.ctx.lineJoin==='round'&&hiDpi.ctx.lineCap==='round'&&hiDpi.ctx.points.at(-1)[1]===296,'true auto range fits peaks with enough stroke padding and without clamping or invented samples');
const repeat=new El();renderRepeatButton(repeat,true);
check(repeat.attrs['data-icon']==='once'&&repeat.attrs['aria-label']==='Once playback','Once arrow icon and accessible label');
renderRepeatButton(repeat,false);check(repeat.attrs['data-icon']==='loop'&&repeat.attrs['aria-label']==='Loop playback','Loop arrow and accessible label');
setTransportIcon(repeat,'pause','Pause sequence');check(repeat.attrs['data-icon']==='pause'&&repeat.attrs['aria-label']==='Pause sequence','shared pause icon');
check(followScrollTarget(0,200,400,100)===0,'Follow does not invent space for a single visible row');
check(followScrollTarget(0,1000,400,-100)===0&&followScrollTarget(500,1000,400,300)===600,'Follow clamps first and last rows to content');
check(followScrollTarget(200,1000,400,140)===340,'Follow centers an interior row');
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const rateMarkup=html.match(/<select id="scope-refresh-rate"[^>]*>(.*?)<\/select>/s)?.[1]??'';check([...rateMarkup.matchAll(/<option value="(\d+)"/g)].map(x=>Number(x[1])).join(',')===Array.from({length:22},(_,i)=>i+3).join(',')&&rateMarkup.includes('value="20" selected'),'scope refresh selector includes all integers 3–24 FPS with default 20');
check((html.match(/class="popup-panel /g)||[]).length===11&&!html.includes('class="popup-grip"'),'all eleven popups use shared generated chrome');
check(html.indexOf('id="matrix-tuners"')<html.indexOf('id="matrix-envelope-drawer"')&&html.indexOf('id="pin-pan-control"')<html.indexOf('id="pin-editor"')&&html.indexOf('id="pin-editor"')<html.indexOf('id="frequency-editor"'),'shared matrix tuner section above envelopes in pan/amplitude/frequency order');
check((html.match(/src="v143\/logo.svg"/g)||[]).length===4&&html.indexOf('id="output-stop-audio"')>html.indexOf('id="output-screen-header"'),'shared logo on all four screens and stop-audio in Output');
check(html.includes('class="scope-trigger-controls"><label>Trigger')&&html.includes('checked> Independent</label></div><label>Window'),'trigger and Independent checkbox share layout group');
check((html.match(/<header class="palette-screen-header"/g)||[]).length===4&&html.includes('<h2>Output</h2>'),'uniform headers and Output title');
check(/id="sequence-stop"[^>]*><\/button><button id="sequence-play-mode"[^>]*><\/button><button[^>]*id="sequence-play"/.test(html),'loop/once immediately precedes play/pause, with stop to its left');
check(html.includes('id="matrix-step-indicator"')&&html.includes('id="matrix-return-step"')&&(html.match(/>Random Pitches<\/button>/g)||[]).length===2,'explicit step-edit indicator, return button and both Random Pitches labels');
check(html.includes('id="scope-independent"')&&html.includes('<h2>Frequency Offset</h2>'),'independent trigger control and new frequency heading');
const sharedCSS=readFileSync(new URL('../v143/components.css',import.meta.url),'utf8');
const screenCSS=readFileSync(new URL('../v143/screens.css',import.meta.url),'utf8');
check(/\.popup-resizable \.step-listbox\s*\{[^}]*flex:1 1 calc\(var\(--list-visible-lines,8\)\*var\(--list-row-height\)\);[^}]*max-height:none/s.test(sharedCSS),'resizable shared list grows beyond preferred line count and can shrink');
check(html.includes('data-popup-close-id="global-menu-close"')&&html.includes('data-popup-close-label="Close main menu"')&&!html.includes('<h2>Menu</h2>')&&!html.includes('class="popup-close"'),'main menu has shared close button');
check((html.match(/<canvas class="scope-canvas"/g)||[]).length===2&&/\.scope-canvas\{[^}]*border:1px solid #000/.test(sharedCSS),'both pin and all output scope renderers share the one-pixel black frame');
check(html.includes('class="control control-wide"><label for="output-volume">')&&screenCSS.includes('grid-template-columns:repeat(2,minmax(0,1fr))')&&screenCSS.includes('.output-controls .control-wide{grid-column:1/-1;width:50%}')&&screenCSS.includes('@media(max-width:650px){.output-scroll .output-controls{grid-template-columns:1fr;'),'wide Output puts the reverb sliders side-by-side and stacks on narrow screens');
check(!screenCSS.includes('#sequence-more #saved-sequence-list{')&&!screenCSS.includes('.profile-dialog .step-listbox{'),'no panel-specific list height overrides');
{
 const canvas=new El(),trigger=Object.assign(new El(),{value:'rising'}),status=new El(),scope=new PinScope(canvas,trigger,status);
 const wave=Float32Array.from({length:1600},(_,i)=>Math.sin(i*Math.PI/24));
 scope.accept(wave,48000,1000);
 check(scope.locked&&status.textContent.includes('1000.00 Hz')&&canvas.ctx.points.length>2,'pin scope draws weighted PCM with shared rising-edge trigger');
 trigger.value='falling';trigger.emit('change');check(scope.locked,'pin scope falling-edge selection retriggers');
 for(let i=0;i<22;i++)scope.accept(wave,48000,1000);
 check(scope.count===32768,'pin scope keeps bounded history');
 scope.reset();check(!scope.locked&&scope.count===0&&status.textContent==='Waiting for signal','pin scope reset clears prior route history');
 scope.accept(new Float32Array(1600).fill(.25),48000,0);check(!scope.locked&&status.textContent.includes('Waiting for edge'),'pin scope reports missing trigger edge');
 trigger.value='free';trigger.emit('change');check(scope.locked&&!status.textContent.includes('Waiting for edge'),'pin scope free run works after missing edge');
}
check(octaveSemitoneText(27)==='2 oct 3 semi'&&octaveSemitoneText(-27)==='-2 oct -3 semi'&&octaveSemitoneText(-7)==='0 oct -7 semi','octave/semitone readout preserves signed offset');
check(octaveSemitoneText(11.999)==='1 oct 0 semi'&&octaveSemitoneText(0)==='0 oct 0 semi'&&octaveSemitoneText(Infinity)==='','octave/semitone readout handles carry, zero and undefined frequency');
check(html.indexOf('id="projects-palette"')<html.indexOf('id="matrix-palette"')&&html.includes('id="global-screens-heading"')&&!html.includes('id="global-projects"'),'menu screen entries are generated from actual screen order');
check(html.includes('<synth-plist class="step-listbox" id="project-list"')&&!html.includes('import-modulation-demo-sequence'),'Projects shares the Power List and demo import is removed');
check((html.match(/data-save-kind=/g)||[]).length===3&&['patch','sequence','project'].every(kind=>html.includes('data-save-kind="'+kind+'"'))&&!html.includes('id="save-new"'),'all three saving screens mount the same split component; no separate Matrix Save As');
{
 let checksMade=0,reloads=0,online=true,version=138,available=null;
 const data=new Map(),session={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
 const checker=createUpdateChecker({currentVersion:137,fetchVersion:async()=>{checksMade++;return version;},online:()=>online,onAvailable:v=>available=v,claimStartup:v=>claimStartupUpdate(v,session),install:async()=>{reloads++;}});
 check(await checker.check(true)&&reloads===1&&available===true,'startup automatically installs newer available release');
 check(!await checker.check(true)&&reloads===1,'startup reload loop is prevented for same target version');
 version=139;await checker.check();check(reloads===1&&available===true,'opening menu can announce update but never auto reload active app');
 online=false;const before=checksMade;await checker.check(true);check(checksMade===before&&reloads===1,'offline startup skips network checks and keeps current version');
 online=true;version=137;await checker.check();check(available===false&&reloads===1,'current release clears update availability');
 const pwa=readFileSync(new URL('../pwa.js',import.meta.url),'utf8');
 check(!pwa.includes('checkUpdate')&&!pwa.includes("'focus'"),'no focus listener or second background update checker');
}
console.log(checks+' component checks passed');
