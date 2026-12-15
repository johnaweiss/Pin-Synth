import assert from 'node:assert/strict';
import {createUpdateChecker} from '../src/js/update-checker.mjs';
import {readFileSync} from 'node:fs';
import {mountEnvelopeEditors,octaveSemitoneText,bindConsoleDropdown,mountSaveControl,jogSpinnerRate,renderRepeatButton,followScrollTarget,setTransportIcon} from '../src/js/ui-components.mjs';
import {mountPopupChrome,bindPopupPanel,popupOffset} from '../src/js/popup-panel.mjs';
import {ScopeComparison,scopeRefreshRates,scopeTraceColors,scopeColors} from '../src/js/scope-comparison.mjs';
import {VanillaScope,vanillaWindow,vanillaRange,drawVanillaScope} from '../src/js/vanilla-scope.mjs';
import Oscilloscope,{MathiasScope,mathiasWindow,mathiasRange} from '../src/js/vendor/oscilloscope.mjs';
import {CurrentScope,scopeWindow,scopeWindows,scopeAmplitudeRange,autoScopeMilliseconds,drawOriginalTrace,resizeScopeCanvas,scopePixelRatio} from '../src/js/output-scope.mjs';
import {bindPowerList} from '../src/js/plist.mjs';
import {createTopology,matrixSourceOrder} from '../src/js/topology-v103.mjs';
import {PinScope} from '../src/js/pin-scope.mjs';
let checks=0;
function check(value,label){assert.ok(value,label);checks++;console.log('PASS',label);}
class El{
 constructor(tag='div'){this.tagName=tag;this.children=[];this.textContent="";this.listeners=new Map();this.attrs={};this.classes=new Set();this.classList={add:x=>this.classes.add(x),remove:x=>this.classes.delete(x),toggle:(x,on)=>{if(on)this.classes.add(x);else this.classes.delete(x);}};this.style={setProperty:(k,v)=>this.style[k]=v};this.hidden=false;this.clientWidth=this.width=320;this.clientHeight=this.height=150;this.parentElement=null;this.checked=true;}
 setAttribute(k,v){this.attrs[k]=v;}
 getAttribute(k){return this.attrs[k]??null;}
 remove(){if(this.parentElement){const p=this.parentElement;p.children=p.children.filter(c=>c!==this);this.parentElement=null;}}
 append(...children){for(const e of children){e.parentElement=this;this.children.push(e);}}
 replaceChildren(...children){this.children=[];this.append(...children);}
 prepend(e){e.parentElement=this;this.children.unshift(e);}
 querySelector(selector){return this.children.find(c=>selector===':scope > form'?c.tagName==='form':selector===':scope > .popup-header'?c.className==='popup-header':false)??null;}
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
 connect(n,output=0){this.connections.add(n);this.lastConnectedOutput=output;}
 disconnect(n,output=0){if(n)this.connections.delete(n);else this.connections.clear();this.lastDisconnectedOutput=output;}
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
// Managed lists share filtering with selection and actions.
{
 const list=new El(),search=new El('input'),toolbar=new El();
 let keys=['a','b'],choices=[['current','Current patch'],['a','Alpha · unsaved','Alpha'],['b','Beta']],active='a',approve=false,removed=[];
 let library;
 const render=()=>library.render(choices,active,key=>{active=key;render();});
 library=bindPowerList(list,search,toolbar,{availableKeys:()=>keys,render,delete:ks=>{removed.push(ks);if(!approve)return false;keys=keys.filter(k=>!ks.includes(k));choices=choices.filter(([k])=>!ks.includes(k));return true;},duplicate:()=>false,exportSelected(){},exportAll(){},import(){},hasItems:()=>keys.length>0});
 render();const button=name=>toolbar.children.find(b=>b.textContent===name),del=button('Delete');
 check(!del.hidden&&!del.disabled&&!library.selecting,'Delete is always visible and enabled for an active saved item without Select mode');
 del.emit('click');check(removed.length===1&&removed[0].join(',')==='a'&&keys.includes('a'),'normal Delete uses exact active item and leaves it unchanged when canceled');
 active='current';render();check(!del.hidden&&del.disabled,'Delete remains visible but disabled for a protected Current entry');
 active='a';search.value='B*TA';search.emit('input');
 check(list.children.length===1&&list.children[0].value==='b'&&!del.hidden&&del.disabled,'shared wildcard search excludes nonmatching options from active-item actions');
 search.value='unsaved';search.emit('input');
 check(list.children.length===0,'PowerList matches the explicit name when the display label contains a status suffix');
 search.value='a*ha';search.emit('input');
 check(list.children.length===1&&list.children[0].textContent==='Alpha · unsaved','PowerList preserves the status suffix when the name matches');
 search.value='';active=null;render();check(!del.hidden&&del.disabled,'Delete is visible with no active selection');
 button('Select').emit('click');button('Select all').emit('click');check(!del.hidden&&!del.disabled&&library.highlighted.join(',')==='a,b','Delete is available for a multi-selection without including protected keys');
 approve=true;del.emit('click');await Promise.resolve();
 check(removed.at(-1).join(',')==='a,b'&&keys.length===0&&!del.hidden&&del.disabled&&!library.selecting,'confirmed multi-delete clears selection and leaves Delete visible');
}
const host={};
mountEnvelopeEditors(host);
for(const kind of ['amp','freq']) for(const field of ['delay','attack','sustain','release','startLevel','level','endLevel']){
 check(host.innerHTML.includes('id="'+kind+'-'+field+'-value"')&&host.innerHTML.includes('id="'+kind+'-'+field+'-distribution"'),kind+' '+field+' generated by shared editor');
}
check((host.innerHTML.match(/id="freq-scale"/g)||[]).length===1,'only frequency editor has octave viewport');
const panel=new El(),form=new El('form');panel.append(form);
const chrome=mountPopupChrome(panel,{doc:document,resizable:true});
check(form.children[0]===chrome.handle&&chrome.handle.children[1]===chrome.closeButton&&chrome.handle.children.length===2&&form.children.at(-1)===chrome.resizeBottom&&chrome.resizeBottom.children[1].textContent==='↕','common popup uses menu-style move grip, top X and bottom resize chrome inside form');
check(panel.classes.has('popup-panel')&&panel.classes.has('popup-resizable'),'common popup class and resize state');
{
 const titled=new El(),header=new El('header'),title=new El('h2');header.className='popup-header';header.setAttribute('data-popup-close-id','test-close');header.append(title);titled.append(header);
 const c=mountPopupChrome(titled,{doc:document});
 check(titled.children[0]===c.handle&&c.handle.children[1].id==='test-close'&&titled.children[1]===header&&header.children[0]===title&&header.children.length===1&&!c.resizeBottom,'titled non-resizable popup retains meaningful title below the identical menu-style grip');
 const untitled=new El(),empty=new El('header');empty.className='popup-header';untitled.append(empty);
 const d=mountPopupChrome(untitled,{doc:document});
 check(untitled.children.length===1&&untitled.children[0]===d.handle,'untitled popup has no empty heading row');
}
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
 const bottom=menu.children.at(-1),top=menu.children[0];
 bottom.emit('pointerdown',{clientY:170});bottom.emit('pointermove',{clientY:270});bottom.emit('pointerup');
 check(menu.classes.has('popup-resizable')&&menu.classes.has('popup-resized')&&menu.style['--popup-height']==='250px','resizable popup uses common bottom resize grip to increase height');
 top.emit('pointerdown',{clientY:20});top.emit('pointermove',{clientY:-100});top.emit('pointerup');
 check(menu.style['--popup-height']==='250px','common top grip moves without resizing');
}
{
 const menu=new El(),content=new El(),lastScreen=new El(),lastItem=new El();
 menu.append(content);content.append(lastScreen,lastItem);
 content.getBoundingClientRect=()=>({top:60,bottom:140,height:80,width:320});
 lastScreen.getBoundingClientRect=()=>({top:100,bottom:130,height:30,width:320});
 lastItem.getBoundingClientRect=()=>({top:160,bottom:190,height:30,width:320});
 bindPopupPanel(menu,{doc:document,host:window,resizable:true,resizeContent:content,resizeMinimum:()=>lastScreen,dismissOutside:false});
 const top=menu.children[0],bottom=menu.children.at(-1);
 check(top.children.length===2&&top.children[1].className==='popup-close'&&bottom.children[1].className==='popup-resize-icon'&&content.classes.has('popup-scroll-content'),'menu has move-only top grip and bottom size icon; content can scroll');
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
const active=[],refreshSelect=Object.assign(new El(),{value:'20'}),resolutionSelect=Object.assign(new El(),{value:'960x300'}),lineWidthSelect=Object.assign(new El(),{value:'1'});
const brightness=Object.assign(new El(),{value:'100'}),brightnessValue=new El();
check(scopeTraceColors(100)===scopeColors,'100% retains the original colors');
check(scopeTraceColors(0).every(c=>c==='#000000'),'0% produces black traces');
check(scopeTraceColors(200)[0]!==scopeTraceColors(200)[1],'maximum brightening preserves two distinct stereo colors');
for(let i=0;i<2;i++)for(const j of [1,3,5]){
 const component=v=>parseInt(scopeTraceColors(v)[i].slice(j,j+2),16);
 check(component(0)<=component(50)&&component(50)<=component(100)&&component(100)<=component(150)&&component(150)<=component(200),'trace RGB is monotonic across the brightness control');
}
const comparison=new ScopeComparison({modeSelect,refreshSelect,resolutionSelect,lineWidthSelect,brightness,brightnessValue,canvas,freeze,windowSelect,rangeSelect:Object.assign(new El(),{value:'auto'}),edgeSelect:Object.assign(new El(),{value:'rising'}),independent:new El(),rangeLabel:new El(),status:new El(),onAutoActive:enabled=>active.push(enabled)});
comparison.observer.callback([{isIntersecting:true}]);
comparison.setGraph(a,source,1);
check(source.connections.size===2&&source.lastConnectedOutput===1&&raf.size===1&&comparison.analysers.length===2,'scope attaches one stereo branch to the requested source output');
check(active.at(-1)===true,'auto time requests existing instantaneous frequency data');
comparison.setFrequencies([1000,200,750]);
check(comparison.windowMs()===35,'auto time uses lowest included oscillator frequency');
let time=1000;
const draw=()=>frame(time+=400);
const long=Float32Array.from({length:24000},(_,i)=>Math.sin(i*.21)*.01);long[115]=.9;long[223]=-.8;
const perfCanvas=new El(),perfContext=perfCanvas.getContext();
drawOriginalTrace(perfContext,long,{from:0,count:long.length},1);const currentPoints=perfContext.points.length;
check(currentPoints===320&&!perfContext.points.some(p=>Math.abs(p[1]-(75-.9*73))<.001),'Current caps vertices at pixel width without forcing skipped peaks');
drawVanillaScope(perfContext,long,0,long.length,1);
check(perfContext.points.length===320&&!perfContext.points.some(p=>Math.abs(p[1]-(75-.9*73))<.001),'Vanilla caps vertices at pixel width without forcing skipped peaks');
const nativeLibrary=Object.create(Oscilloscope.prototype);nativeLibrary.timeDomain=long;nativeLibrary.drawWindow(perfContext,0,0,320,150,0,long.length,1);
check(perfContext.points.length<=320&&!perfContext.points.some(p=>Math.abs(p[1]-(75-.9*73))<.001),'Mathias caps actual sample stride without forcing skipped peaks');
for(const rangeFn of [scopeAmplitudeRange,vanillaRange,mathiasRange]){check(Math.abs(rangeFn(long,{from:0,count:long.length})-.9)<1e-6&&rangeFn(long,{from:0,count:long.length},'.5')===.5,'auto range includes skipped peak; manual range stays fixed');}
drawVanillaScope(perfContext,Float32Array.from([.1,-.2,.3]),0,3,1);
check(perfContext.points.length===3&&perfContext.points.at(-1)[0]===319,'Vanilla short windows retain all samples');
nativeLibrary.timeDomain=Float32Array.from([.1,-.2,.3]);nativeLibrary.drawWindow(perfContext,0,0,320,150,0,3,1);
check(perfContext.points.length===3&&perfContext.points.at(-1)[0]===319,'Mathias short Float32 windows retain all samples');
const t=createTopology(3,3),order=matrixSourceOrder(t);
check(order.length===t.sources.length&&new Set(order).size===order.length&&order.map(i=>t.sources[i].id).slice(9).join(',')==='lfo1:triangle,lfo1:square,lfo2:triangle,lfo2:square,lfo3:triangle,lfo3:square','LFO rows interleaved by instrument without changing pin indices');
check(t.sources[9].id==='lfo1:triangle'&&t.sources[12].id==='lfo1:square'&&t.allowed(12,3),'stable LFO wire IDs and sync eligibility preserved');
const left=Float32Array.from([-1,-1,1,1,1,-1,-1,1,1,1,-1,-1]);
const right=Float32Array.from([-1,-1,-1,1,1,1,-1,-1,1,1,-1,-1]);
const tl=scopeWindow(left,1000,3),tr=scopeWindow(right,1000,3),tf=scopeWindow(right,1000,3,'falling');
check(tl.from+tl.offset===6.5&&tr.from+tr.offset===7.5,'independent rising channel triggers estimate sub-sample edge time');
check(tf.from+tf.offset===5.5,'falling edge trigger');
const bytes=scopeWindow(Uint8Array.from([120,120,140,140,120,140,140,120]),1000,3);
check(bytes.from+bytes.offset===4.5,'byte-domain midpoint edge trigger');
for(const dc of [-12,.9,8]){
 const shifted=Float32Array.from(left,v=>v+dc),rise=scopeWindow(shifted,1000,3),fall=scopeWindow(shifted,1000,3,'falling');
 check(Math.abs(rise.from+rise.offset-6.5)<1e-6&&Math.abs(fall.from+fall.offset-4.5)<1e-6,'adaptive triggers detect actual edges with DC offset '+dc);
}
const offsetSine=Float32Array.from({length:32768},(_,i)=>1.5+.1*Math.sin(i*Math.PI/80));
check(scopeWindow(offsetSine,48000,500).triggered&&scopeWindow(offsetSine,48000,500,'falling').triggered,'500 ms trigger locks both edge directions on a wholly positive periodic waveform');
const smallRise=Float32Array.from([10,9,8,7,6,5,4,4.1,4.2,4.3,4.4,4.5]);
const fallback=scopeWindow(smallRise,1000,3);
check(fallback.triggered&&smallRise[fallback.from]>smallRise[fallback.from-1],'directional-slope fallback detects a real rising edge below adaptive midpoint');
const risingOnly=Float32Array.from({length:2048},(_,i)=>2+i/2048);
check(scopeWindow(risingOnly,48000,5).triggered&&!scopeWindow(risingOnly,48000,5,'falling').triggered,'monotone rise does not manufacture a falling edge');
check(!scopeWindow(new Float32Array(32768).fill(1.4),48000,500).triggered&&!scopeWindow(new Float32Array(32768).fill(-1.4),48000,500,'falling').triggered,'constant nonzero signal has no edge in either direction');
check(autoScopeMilliseconds([1000,200])===35&&autoScopeMilliseconds([0])===5&&autoScopeMilliseconds([.1])===500,'parameter-based seven-cycle auto window, bounded by native history');
const linked=scopeWindows([left,right],1000,3,'rising',false,1);
check(linked[0]===linked[1]&&linked[0].from+linked[0].offset===7.5,'shared trigger uses same sample window based on lowest-frequency reference channel');
const weak=Float32Array.from([-.0002,.0005,-.0003]),strong=Float32Array.from([-.4,.5,-.7]),w={from:0,count:3};
check(Math.abs(scopeAmplitudeRange(weak,w)-.0005)<1e-10&&Math.abs(scopeAmplitudeRange(strong,w)-.7)<1e-6&&scopeAmplitudeRange(weak,w,'0.5')===.5,'auto fits each true peak independently; manual range stays shared');
for(const finder of [vanillaWindow,mathiasWindow])for(const edge of ['rising','falling','free'])for(const data of [left,right,offsetSine,risingOnly,smallRise,new Float32Array(64).fill(.4)]){
 const expected=scopeWindow(data,48000,5,edge);assert.deepEqual(finder(data,48000,5,edge),expected);
}
check(true,'independent trigger finders match the specified adaptive window policy for positive, negative, flat and monotonic data');
const narrow=new El();narrow.width=8;const flat=new Float32Array(64).fill(.0001);drawOriginalTrace(narrow.getContext(),flat,{from:0,count:64},.0001);
check(narrow.ctx.points.length===8&&narrow.ctx.points.every(p=>Number.isFinite(p[1]))&&narrow.ctx.points.at(-1)[0]===7,'dense flat wave connects across all pixel columns');

let previousMode=null;
for(const [mode,Constructor] of [['original',CurrentScope],['vanilla',VanillaScope],['library',MathiasScope]]){
 comparison.select(mode);const impl=comparison.implementation;
 check(impl instanceof Constructor&&source.connections.size===2&&source.connections.has(destination),mode+' selects real independent implementation and preserves speaker path');
 if(previousMode)check(previousMode!==impl&&previousMode.buffers.length===0&&previousMode.splitter===null,mode+' releases former implementation');
 previousMode=impl;
 windowSelect.value='5';windowSelect.emit('change');comparison.setFrequencies([1000,200],1);
 comparison.independent.checked=false;comparison.independent.emit('change');
 comparison.edgeSelect.value='rising';comparison.edgeSelect.emit('change');
 const buffers=comparison.buffers.slice(),analysers=comparison.analysers.slice();
 for(const meter of analysers)meter.getFloatTimeDomainData=b=>{meter.buffers.push(b);for(let i=0;i<b.length;i++)b[i]=i%16<8?.4:.7;};
 draw();draw();
 check(comparison.buffers.every((b,i)=>b===buffers[i])&&analysers.every((m,i)=>m.buffers.length===2&&m.buffers.every(b=>b===buffers[i])),mode+' reads and reuses its own Float32 analyser buffers');
 check(comparison.lastResult.fresh.every(Boolean)&&comparison.status.textContent.includes('Shared R')&&comparison.lastResult.windows.every(w=>w.count===241&&w.span===239),mode+' links actual positive-only rising trigger using actual 5ms window with boundary samples');
 check(comparison.lastResult.windows.every(w=>w===comparison.lastResult.windows[0]),mode+' shared trigger uses same actual sample coordinates');
 for(const meter of analysers)meter.getFloatTimeDomainData=b=>b.fill(.5);
 draw();
 check(comparison.lastResult.windows.every((w,c)=>w.from===buffers[c].length-w.count&&w.method==='flat')&&comparison.status.textContent.includes('L flat')&&!comparison.lastResult.fresh.some(Boolean)&&comparison.lastResult.ranges.every(v=>v===.5),mode+' flat edge miss displays fresh measured DC, not the old capture');
 freeze.emit('click');const frozenDraws=canvas.ctx.draws;draw();
 check(freeze.attrs['aria-pressed']==='true'&&raf.size===0&&active.at(-1)===false&&canvas.ctx.draws===frozenDraws,mode+' Freeze stops rendering and auto telemetry');
 freeze.emit('click');draw();
 check(comparison.analysers.every((x,i)=>x===analysers[i])&&comparison.status.textContent.includes('flat'),mode+' unfreeze resumes current measured data');
 comparison.edgeSelect.value='free';comparison.edgeSelect.emit('change');draw();
 check(comparison.lastResult.windows.every(w=>w.method==='free')&&comparison.status.textContent.includes('Free run'),mode+' free run displays current data');
 comparison.edgeSelect.value='falling';comparison.edgeSelect.emit('change');comparison.independent.checked=true;comparison.independent.emit('change');
 for(const meter of analysers)meter.getFloatTimeDomainData=b=>{for(let i=0;i<b.length;i++)b[i]=i%16<8?-.4:-.7;};
 draw();
 check(comparison.lastResult.fresh.every(Boolean)&&comparison.lastResult.windows.every(w=>w.triggered),mode+' independent falling edge works on entirely negative samples');
 comparison.rangeSelect.value='0.2';comparison.rangeSelect.emit('change');draw();
 check(comparison.lastResult.ranges.every(x=>x===.2)&&comparison.rangeLabel.textContent.includes('5 ms'),mode+' manual range applied without altering the time window');
 comparison.rangeSelect.value='auto';comparison.rangeSelect.emit('change');draw();
 check(comparison.lastResult.ranges.every(x=>Math.abs(x-.7)<1e-6),mode+' automatic amplitude range fits the real peak');
 check(canvas.width===960&&canvas.height===300&&canvas.clientWidth===320&&canvas.clientHeight===150&&comparison.status.textContent.includes('960×300 px')&&comparison.analysers.every((a,i)=>a===analysers[i]),mode+' fixed 960×300 and unchanged observation graph');
 const beforeResolution=structuredClone(comparison.lastResult),beforeDpr=globalThis.devicePixelRatio;
 globalThis.devicePixelRatio=2;
 resolutionSelect.value='native';resolutionSelect.emit('change');draw();
 check(canvas.width===640&&canvas.height===300&&scopePixelRatio(canvas.ctx)===2&&comparison.status.textContent.includes('640×300 px')&&comparison.analysers.every((a,i)=>a===analysers[i]),mode+' native resolution follows device pixel ratio without reconnecting audio');
 assert.deepEqual(comparison.lastResult,beforeResolution);
 freeze.emit('click');resolutionSelect.value='960x300';resolutionSelect.emit('change');draw();
 check(canvas.width===640&&canvas.height===300,mode+' selecting resolution while frozen retains frozen bitmap');
 freeze.emit('click');draw();
 check(canvas.width===960&&canvas.height===300&&scopePixelRatio(canvas.ctx)===1&&comparison.analysers.every((a,i)=>a===analysers[i]),mode+' unfreeze resumes selected fixed resolution with the same analysers');
 assert.deepEqual(comparison.lastResult,beforeResolution);
 if(beforeDpr===undefined)delete globalThis.devicePixelRatio;else globalThis.devicePixelRatio=beforeDpr;
 for(const multiplier of [.5,.75,1,1.25,1.5,2,2.5,3,3.5,4,4.5,5]){
  lineWidthSelect.value=String(multiplier);lineWidthSelect.emit('change');draw();
  check(canvas.ctx.lineWidth===1.5*multiplier&&comparison.analysers.every((a,i)=>a===analysers[i]),mode+' '+multiplier+'× trace width changes the actual Canvas stroke without reconnecting observation');
 }
 lineWidthSelect.value='1';lineWidthSelect.emit('change');
 for(const value of [0,50,100,150,200]){
  brightness.value=String(value);brightness.emit('input');draw();
  check(canvas.ctx.strokeStyle===scopeTraceColors(value)[1]&&brightnessValue.textContent===value+'%'&&comparison.analysers.every((a,i)=>a===analysers[i]),mode+' '+value+'% trace brightness changes only the stroke color without reconnecting observation');
 }
 brightness.value='100';brightness.emit('change');
 for(let fps=3;fps<=24;fps++){
  refreshSelect.value=String(fps);refreshSelect.emit('change');comparison.resetFrameMeter();
  let rendered=0;for(let i=0;i<120;i++){const before=comparison.last;frame(time+i*1000/60);if(comparison.last!==before)rendered++;}
  check(Math.abs(rendered-2*fps)<=1&&comparison.skippedDraws===0,mode+' '+fps+' FPS selectable deadline schedule');time+=3000;
 }
 refreshSelect.value='3';refreshSelect.emit('change');frame(time+=400);
 const d=canvas.ctx.draws,missed=comparison.skippedDraws;
 frame(time+410);check(canvas.ctx.draws>d&&comparison.skippedDraws===missed,mode+' draws late frame when next deadline has not passed');
 const before=comparison.skippedDraws;frame(time+=1900);
 check(comparison.skippedDraws>before,mode+' skips obsolete slots after a long stall');
 freeze.emit('click');
 check(canvas.width===960&&canvas.height===300,mode+' preserves frozen bitmap');
 freeze.emit('click');draw();check(canvas.width===960&&canvas.height===300,mode+' unfreeze keeps fixed backing resolution');
 comparison.observer.callback([{isIntersecting:false}]);
 check(source.connections.size===1&&source.connections.has(destination)&&source.lastDisconnectedOutput===1&&raf.size===0&&canvas.width===1&&canvas.height===1&&impl.buffers.length===0,mode+' hidden releases only scope graph, buffers and canvas');
 comparison.observer.callback([{isIntersecting:true}]);previousMode=comparison.implementation;
 check(previousMode instanceof Constructor&&source.connections.size===2&&canvas.width===960,mode+' reopens same selected implementation at fixed resolution');
}
comparison.setGraph(null,null);check(source.connections.size===1&&raf.size===0&&comparison.buffers.length===0,'stop releases all scope resources');
const hiDpi=new El();resizeScopeCanvas(hiDpi,2);check(hiDpi.width===640&&hiDpi.height===300&&scopePixelRatio(hiDpi.getContext())===2,'scope backing resolution follows display pixel ratio');
const exact=Float32Array.from([-2,0,2]),w3={from:0,count:3};
for(const [name,drawTrace] of [['Current',g=>drawOriginalTrace(g,exact,w3,1)],['Vanilla',g=>drawVanillaScope(g,exact,0,3,1)],['Mathias',g=>nativeLibrary.drawWindow(g,0,0,g.canvas.width,g.canvas.height,0,3,1,exact)]]){
 drawTrace(perfContext);
 check(perfContext.points[0][1]===221&&perfContext.points[2][1]===-71,name+' preserves actual out-of-range coordinates (no artificial clipping)');
}
const peaks=Float32Array.from([-4,0,5,0,-6]),peakWindow={from:0,count:peaks.length};
for(const [name,drawTrace,rangeFn] of [['Current',(g,r)=>drawOriginalTrace(g,peaks,peakWindow,r),scopeAmplitudeRange],['Vanilla',(g,r)=>drawVanillaScope(g,peaks,0,5,r),vanillaRange],['Mathias',(g,r)=>nativeLibrary.drawWindow(g,0,0,g.canvas.width,g.canvas.height,0,5,r,peaks),mathiasRange]]){
 drawTrace(hiDpi.getContext(),rangeFn(peaks,peakWindow));
 check(hiDpi.ctx.lineWidth===3&&hiDpi.ctx.points.every(([,y])=>y>=4&&y<=296)&&hiDpi.ctx.points.at(-1)[1]===296,name+' true auto range and high-DPI stroke margin fit all peaks without clipping');
}
const repeat=new El();renderRepeatButton(repeat,true);
check(repeat.attrs['data-icon']==='once'&&repeat.attrs['aria-label']==='Once playback','Once arrow icon and accessible label');
renderRepeatButton(repeat,false);check(repeat.attrs['data-icon']==='loop'&&repeat.attrs['aria-label']==='Loop playback','Loop arrow and accessible label');
setTransportIcon(repeat,'pause','Pause sequence');check(repeat.attrs['data-icon']==='pause'&&repeat.attrs['aria-label']==='Pause sequence','shared pause icon');
check(followScrollTarget(0,200,400,100)===0,'Follow does not invent space for a single visible row');
check(followScrollTarget(0,1000,400,-100)===0&&followScrollTarget(500,1000,400,300)===600,'Follow clamps first and last rows to content');
check(followScrollTarget(200,1000,400,140)===340,'Follow centers an interior row');
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const rateMarkup=html.match(/<select id="scope-refresh-rate"[^>]*>(.*?)<\/select>/s)?.[1]??'';check([...rateMarkup.matchAll(/<option value="(\d+)"/g)].map(x=>Number(x[1])).join(',')===scopeRefreshRates.join(',')&&rateMarkup.includes('value="20" selected')&&scopeRefreshRates.at(-1)===240,'scope refresh selector includes 3–24 FPS and higher supported targets through 240');
const editorMarkup=html.split('<dialog id="pwa-update"')[0];
check((editorMarkup.match(/class="popup-panel /g)||[]).length===12&&!html.includes('class="popup-grip"'),'all twelve editor popups use shared generated chrome');
check(html.indexOf('id="matrix-tuners"')<html.indexOf('id="matrix-envelope-drawer"')&&html.indexOf('id="pin-pan-control"')<html.indexOf('id="pin-editor"')&&html.indexOf('id="pin-editor"')<html.indexOf('id="frequency-editor"'),'shared matrix tuner section above envelopes in pan/amplitude/frequency order');
check((html.match(/src="src\/images\/logo.svg"/g)||[]).length===4&&html.indexOf('id="output-stop-audio"')>html.indexOf('id="output-screen-header"'),'shared logo on all four screens and stop-audio in Output');
check(html.includes('class="scope-trigger-controls"><label>Trigger')&&html.includes('checked> Independent</label></div><label>Window'),'trigger and Independent checkbox share layout group');
check((html.match(/<header class="palette-screen-header"/g)||[]).length===4&&html.includes('<h2>Output</h2>'),'uniform headers and Output title');
check(/id="sequence-stop"[^>]*><\/button><button id="sequence-play-mode"[^>]*><\/button><button[^>]*id="sequence-play"/.test(html),'loop/once immediately precedes play/pause, with stop to its left');
check(!html.includes('id="matrix-step-indicator"')&&!html.includes('id="matrix-return-step"')&&(html.match(/>Random Pitches<\/button>/g)||[]).length===2,'no step-edit indicator or return button; both Random Pitches labels');
check(html.includes('id="scope-independent"')&&html.includes('<h2>Frequency Offset</h2>'),'independent trigger control and new frequency heading');
const sharedCSS=readFileSync(new URL('../src/css/components.css',import.meta.url),'utf8');
const screenCSS=readFileSync(new URL('../src/css/screens.css',import.meta.url),'utf8');
check(/\.popup-list-content \.step-listbox\s*\{[^}]*flex:1 1 calc\(var\(--list-visible-lines,8\)\*var\(--list-row-height\)\);[^}]*min-height:calc\(var\(--list-row-height\) \+ 2px\);max-height:none/s.test(sharedCSS),'resizable shared list grows beyond its preferred line count and shrinks to one row');
check(html.includes('data-popup-close-id="global-menu-close"')&&html.includes('data-popup-close-label="Close main menu"')&&!html.includes('<h2>Menu</h2>')&&!html.includes('class="popup-close"'),'main menu has shared close button');
check((html.match(/<canvas class="scope-canvas"/g)||[]).length===2&&/\.scope-canvas\{[^}]*border:1px solid #000/.test(sharedCSS),'both pin and all output scope renderers share the one-pixel black frame');
check(html.includes('class="control control-wide"><label for="output-volume">')&&screenCSS.includes('grid-template-columns:repeat(2,minmax(0,1fr))')&&screenCSS.includes('.output-controls .control-wide{grid-column:1/-1;width:50%}')&&screenCSS.includes('@media(max-width:650px){.output-scroll .output-controls{grid-template-columns:1fr;'),'wide Output puts the reverb sliders side-by-side and stacks on narrow screens');
check(!screenCSS.includes('#sequence-more #saved-sequence-list{')&&!screenCSS.includes('.profile-dialog .step-listbox{'),'no panel-specific list height overrides');
{
 const canvas=new El(),trigger=Object.assign(new El(),{value:'rising'}),status=new El(),scope=new PinScope(canvas,trigger,status);
 const wave=Float32Array.from({length:1600},(_,i)=>Math.sin(i*Math.PI/24));
 scope.accept(wave,48000,1000);
 check(!status.textContent.includes('Waiting for edge')&&status.textContent.includes('1000.00 Hz')&&canvas.ctx.points.length>2,'pin scope draws weighted PCM with shared rising-edge trigger');
 trigger.value='falling';trigger.emit('change');check(!status.textContent.includes('Waiting for edge'),'pin scope falling-edge selection retriggers');
 for(let i=0;i<22;i++)scope.accept(wave,48000,1000);
 check(scope.count===32768,'pin scope keeps bounded history');
 scope.reset();check(scope.count===0&&status.textContent==='Waiting for signal','pin scope reset clears prior route history');
 scope.accept(new Float32Array(1600).fill(.25),48000,0);check(status.textContent.includes('Waiting for edge'),'pin scope reports missing trigger edge');
 trigger.value='free';trigger.emit('change');check(!status.textContent.includes('Waiting for edge'),'pin scope free run works after missing edge');
}
check(octaveSemitoneText(27)==='2 oct 3 semi'&&octaveSemitoneText(-27)==='-2 oct -3 semi'&&octaveSemitoneText(-7)==='0 oct -7 semi','octave/semitone readout preserves signed offset');
check(octaveSemitoneText(11.999)==='1 oct 0 semi'&&octaveSemitoneText(0)==='0 oct 0 semi'&&octaveSemitoneText(Infinity)==='','octave/semitone readout handles carry, zero and undefined frequency');
check(html.indexOf('id="projects-palette"')<html.indexOf('id="matrix-palette"')&&html.includes('id="global-screens-heading"')&&!html.includes('id="global-projects"'),'menu screen entries are generated from actual screen order');
check(html.includes('<synth-plist class="step-listbox" id="project-list"')&&!html.includes('import-modulation-demo-sequence'),'Projects shares the Power List and demo import is removed');
check((html.match(/data-save-kind=/g)||[]).length===3&&['patch','sequence','project'].every(kind=>html.includes('data-save-kind="'+kind+'"'))&&!html.includes('id="save-new"'),'all three saving screens mount the same split component; no separate Matrix Save As');
{
 let checksMade=0,online=true,version=138,available=null,announcedVersion=null;
 const checker=createUpdateChecker({currentVersion:137,fetchVersion:async()=>{checksMade++;return version;},online:()=>online,onAvailable:(value,release)=>{available=value;announcedVersion=release;}});
 await checker.check();check(checksMade===1&&available===true&&announcedVersion===138,'startup announces newer release');
 version=139;await checker.check();check(checksMade===2&&available===true&&announcedVersion===139,'opening menu can announce an update');
 online=false;const before=checksMade;await checker.check();check(checksMade===before,'offline startup skips network checks and keeps current version');
 online=true;version=137;await checker.check();check(available===false,'current release clears update availability');
 const app=readFileSync(new URL('../src/js/app.mjs',import.meta.url),'utf8');
 check(app.indexOf("approve('Install update?")<app.indexOf('await installPwaVersion(version)')&&(app.match(/await installPwaVersion\(version\)/g)||[]).length===1,'only the approved update action installs a newer app');
 const pwa=readFileSync(new URL('../src/js/pwa-startup.mjs',import.meta.url),'utf8');
 check(!pwa.includes('checkUpdate')&&!pwa.includes("'focus'"),'no focus listener or second background update checker');
}
console.log(checks+' component checks passed');
