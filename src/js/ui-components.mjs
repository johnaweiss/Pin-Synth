import {bindPopupPanel} from './popup-panel.mjs';
/** Reusable number spinner; drag in ticks, fling with exponential friction. */
/** @typedef {{min:number,max:number,step:number,getValue:()=>number,setValue:(v:number)=>void,pixelsPerTick?:number|(()=>number),friction?:number,axis?:"x"|"xy",desktopJog?:boolean,vertical?:{min:number,max:number|(()=>number),step:number,getValue:()=>number,setValue:(v:number)=>void,pixelsPerTick:number|(()=>number)},horizontalEnabled?:()=>boolean,fling?:boolean,coalesce?:boolean,onStart?:()=>void,onEnd?:()=>void,onTap?:()=>void,isEnabled?:()=>boolean}} SpinnerOptions */
/** @param {number} value @param {number} min @param {number} max @param {number} step */
export function snapSpinner(value,min,max,step){
 return Number((min+Math.max(0,Math.min(Math.floor((max-min)/step+1e-9),Math.round((value-min)/step)))*step).toPrecision(12));
}
/** @param {number} velocity @param {number} elapsed @param {number} friction */
export function glideSpinner(velocity,elapsed,friction){
 // Analytic integral: refresh-rate-independent flywheel displacement.
 const damping=Math.exp(-elapsed/friction);
 return {delta:velocity*friction*(1-damping),velocity:velocity*damping};
}
/** @param {number} velocity @param {number} age @param {number} distance */
export function shouldThrowSpinner(velocity,age,distance){
 return Math.abs(velocity)>=.012&&age<=100&&Math.abs(distance)>=1;
}
/** Exponential jog response, in ticks per millisecond. Dead zone near center. */
export function jogSpinnerRate(distance){
 const d=Math.max(0,Math.min(300,Math.abs(distance))-3);
 return Math.sign(distance)*.004*Math.expm1(d/35);
}
/** Lock at the first movement beyond the dead zone; never reclassify it.
 * @param {"x"|"y"|null} prior @param {number} dx @param {number} dy */
export function lockedDragAxis(prior,dx,dy){
 return prior??(Math.max(Math.abs(dx),Math.abs(dy))<3?null:Math.abs(dx)>=Math.abs(dy)?'x':'y');
}
// Keep the live readout in the DOM: renderer updates may continue while
// the user types. For SVG handles, place the same native editor at the node.
function mountSpinnerEntry(handle,initial){
 const doc=handle.ownerDocument,input=doc.createElement('input');
 input.type='text';input.inputMode='decimal';input.autocomplete='off';input.spellcheck=false;
 input.className='spinner-entry-input';input.value=String(initial);
 input.setAttribute('aria-label',handle.getAttribute('aria-label')??'Enter numeric value');
 if(handle.ownerSVGElement){
  const svg=handle.ownerSVGElement,box=handle.getBBox(),view=svg.viewBox.baseVal;
  const slot=doc.createElementNS('http://www.w3.org/2000/svg','foreignObject');
  const w=Math.min(85,view.width),h=Math.min(28,view.height);
  slot.setAttribute('class','spinner-svg-entry');
  slot.setAttribute('x',String(Math.max(view.x,Math.min(view.x+view.width-w,box.x+box.width/2-w/2))));
  slot.setAttribute('y',String(Math.max(view.y,Math.min(view.y+view.height-h,box.y+box.height/2-h/2))));
  slot.setAttribute('width',String(w));slot.setAttribute('height',String(h));
  slot.append(input);svg.append(slot);
  return {input,remove:()=>slot.remove()};
 }
 const slot=doc.createElement('span');slot.className='spinner-entry-slot';
 handle.before(slot);slot.append(handle,input);handle.classList.add('spinner-entry-display');
 return {input,remove(){handle.classList.remove('spinner-entry-display');slot.before(handle);slot.remove();}};
}
let activeSpinner=null;
/** @param {HTMLElement|SVGElement} element @param {SpinnerOptions} options */
export function bindNumberSpinner(element,options){
 // SVG and HTML support the same pointer and keyboard events.
 const handle=/** @type {HTMLElement} */(/** @type {unknown} */(element));
 const {min,max,step,getValue,setValue,pixelsPerTick=12,friction=240,axis="xy",desktopJog=true,vertical,horizontalEnabled=()=>true,fling=true,coalesce=false,onStart=()=>{},onEnd=()=>{},onTap,isEnabled=()=>true,isMixed=()=>false}=options;
 let drag=null,frame=null,position=0,velocity=0,lastTime=0,active=false,pending=null,moveFrame=null,entry=null;
 const start=()=>{if(!active){if(activeSpinner&&activeSpinner!==stop)activeSpinner();activeSpinner=stop;active=true;onStart();}};
 const coord=e=>(e.clientX-(axis==="x"?0:e.clientY))/(drag?.pixels??1);
 const maxTick=Math.floor((max-min)/step+1e-9);
 const tickValue=()=>Math.max(0,Math.min(maxTick,(getValue()-min)/step));
 function setTick(tick){
  position=Math.max(0,Math.min(maxTick,tick));
  const value=snapSpinner(min+position*step,min,max,step);
  if(value===getValue()&&!isMixed())return;
  setValue(value);
  // A consumer may clamp the edit to a tighter effective limit (e.g. an
  // envelope's remaining time). Do not accumulate invisible jog overshoot.
  const accepted=getValue();
  if(Math.abs(accepted-value)>step*1e-7)position=tickValue();
 }
 function flush(){if(moveFrame!==null&&typeof cancelAnimationFrame==='function')cancelAnimationFrame(moveFrame);moveFrame=null;const fn=pending;pending=null;fn?.();}
 function queue(fn){if(!coalesce||typeof requestAnimationFrame!=='function'){fn();return;}pending=fn;if(moveFrame===null)moveFrame=requestAnimationFrame(flush);}
 function setVertical(value){const v=snapSpinner(value,vertical.min,typeof vertical.max==='function'?vertical.max():vertical.max,vertical.step);if(v!==vertical.getValue())vertical.setValue(v);}
 function stop(){if(entry){finishEntry(true,false);return;}flush();drag=null;if(activeSpinner===stop)activeSpinner=null;if(frame!==null&&typeof cancelAnimationFrame==='function')cancelAnimationFrame(frame);frame=null;velocity=0;if(active){active=false;onEnd();}}
 function jog(now){
  frame=null;if(!drag?.jog&&!drag?.verticalJog)return;
  const elapsed=Math.max(0,Math.min(100,now-lastTime));lastTime=now;
  if(drag.verticalJog){drag.verticalPosition+=jogSpinnerRate(drag.startY-drag.currentY)*elapsed*vertical.step;setVertical(drag.verticalPosition);const accepted=vertical.getValue();if(Math.abs(accepted-drag.verticalPosition)>vertical.step)drag.verticalPosition=accepted;}else setTick(position+jogSpinnerRate(drag.offset)*elapsed);
  frame=requestAnimationFrame(jog);
 }
 function finishEntry(commit,refocus){
  if(!entry)return;
  const current=entry,value=current.input.value.trim();entry=null;
  if(activeSpinner===stop)activeSpinner=null;
  current.remove();
  if(commit&&value!==''&&Number.isFinite(Number(value))&&isEnabled()&&horizontalEnabled()){
   const next=snapSpinner(Number(value),min,max,step);
   if(next!==getValue()||isMixed()){start();setTick((next-min)/step);stop();}
  }
  if(refocus)handle.focus?.({preventScroll:true});
 }
 function typeValue(initial){
  if(!isEnabled()||!horizontalEnabled()||entry)return;
  stop();
  if(activeSpinner&&activeSpinner!==stop)activeSpinner();
  const value=initial??(isMixed()?'':getValue());
  entry=mountSpinnerEntry(handle,value);activeSpinner=stop;
  const input=entry.input;
  // Signed fields need a minus key even on mobile keyboards.
  if(min<0)input.inputMode='text';else if(Number.isInteger(step))input.inputMode='numeric';
  const labelledby=handle.getAttribute('aria-labelledby');
  if(labelledby)input.setAttribute('aria-labelledby',labelledby);
  input.title='Enter a value from '+min+' to '+max+'. Enter accepts; Escape cancels.';
  input.setAttribute('aria-description',input.title);
  input.addEventListener('blur',()=>finishEntry(true,false));
  input.addEventListener('keydown',e=>{
   if(e.key==='Enter'||e.key==='Escape'){e.preventDefault();e.stopPropagation();finishEntry(e.key==='Enter',true);return;}
   if(e.key==='ArrowUp'||e.key==='ArrowDown'){
    e.preventDefault();e.stopPropagation();const parsed=input.value.trim()!==''?Number(input.value):NaN;
    const base=Number.isFinite(parsed)?snapSpinner(parsed,min,max,step):getValue();
    input.value=String(snapSpinner(base+(e.key==='ArrowUp'?step:-step),min,max,step));
   }
  });
  input.focus({preventScroll:true});if(initial===undefined)input.select();else input.setSelectionRange(input.value.length,input.value.length);
 }
 function coast(now){
  frame=null;
  const elapsed=Math.max(0,Math.min(100,now-lastTime));lastTime=now;
  const next=glideSpinner(velocity,elapsed,friction);velocity=next.velocity;setTick(position+next.delta);
  if(Math.abs(velocity)>.001&&position>0&&position<maxTick)frame=requestAnimationFrame(coast);else stop();
 }
 handle.addEventListener('pointerdown',e=>{
  if(e.button!==0||!isEnabled())return;
  handle.focus?.({preventScroll:true});stop();const pixels=typeof pixelsPerTick==="function"?pixelsPerTick():pixelsPerTick;
  const point=(e.clientX-(axis==="x"?0:e.clientY))/pixels;start();
  drag={id:e.pointerId,start:point,last:point,origin:tickValue(),time:e.timeStamp,velocity:0,pixels,moved:false,jog:desktopJog&&e.pointerType==='mouse',mouse:e.pointerType==='mouse',centerY:e.clientY,offset:0,startX:e.clientX,startY:e.clientY,axis:null,verticalOrigin:vertical?.getValue(),verticalPixels:typeof vertical?.pixelsPerTick==='function'?vertical.pixelsPerTick():vertical?.pixelsPerTick};
  position=drag.origin;if(drag.jog&&typeof requestAnimationFrame==='function'){lastTime=performance.now();frame=requestAnimationFrame(jog);}
  handle.setPointerCapture?.(e.pointerId);e.preventDefault();
 });
 handle.addEventListener('pointermove',e=>{
  if(drag?.id!==e.pointerId)return;
  if(drag.jog){drag.offset=drag.centerY-e.clientY;drag.moved=drag.moved||Math.abs(drag.offset)>=3;e.preventDefault();return;}
  if(vertical){
   drag.axis=lockedDragAxis(drag.axis,e.clientX-drag.startX,e.clientY-drag.startY);
   if(!drag.axis)return;
   drag.moved=true;
   if(drag.axis==='y'){if(vertical.jog&&drag.mouse){drag.currentY=e.clientY;if(!drag.verticalJog){drag.verticalJog=true;drag.verticalPosition=vertical.getValue();lastTime=performance.now();frame=requestAnimationFrame(jog);}e.preventDefault();return;}const value=drag.verticalOrigin-(e.clientY-drag.startY)/drag.verticalPixels*vertical.step;queue(()=>setVertical(value));e.preventDefault();return;}
   if(!horizontalEnabled()){e.preventDefault();return;}
  }
  const point=coord(e),dt=Math.max(1,e.timeStamp-drag.time),instant=(point-drag.last)/dt;
  drag.velocity=dt>100?instant:drag.velocity*.25+instant*.75;
  drag.moved=drag.moved||Math.abs((point-drag.start)*drag.pixels)>=3;drag.last=point;drag.time=e.timeStamp;if(drag.moved){const tick=drag.origin+point-drag.start;queue(()=>setTick(tick));}e.preventDefault();
 });
 handle.addEventListener('pointerup',e=>{
  if(drag?.id!==e.pointerId)return;
  flush();
  if(drag.jog||drag.verticalJog){const tap=!drag.moved;stop();if(tap&&onTap){start();onTap();stop();}return;}
  const age=e.timeStamp-drag.time,canThrow=fling&&horizontalEnabled()&&(!vertical||drag.axis==='x')&&!drag.mouse&&shouldThrowSpinner(drag.velocity,age,drag.last-drag.start)&&typeof requestAnimationFrame==='function';
  velocity=Math.max(-.18,Math.min(.18,drag.velocity));const tap=!drag.moved;drag=null;
  if(tap&&onTap){onTap();stop();return;}
  if(canThrow){lastTime=e.timeStamp;frame=requestAnimationFrame(coast);}else stop();
 });
 for(const event of ['pointercancel','lostpointercapture'])handle.addEventListener(event,e=>{if(drag?.id===(/** @type {PointerEvent} */ (e)).pointerId){drag=null;stop();}});
 handle.addEventListener('wheel',e=>{if(!isEnabled()||!horizontalEnabled())return;e.preventDefault();stop();start();setTick(tickValue()+(e.deltaY<0?1:-1));stop();},{passive:false});
 handle.addEventListener('dblclick',e=>{e.preventDefault();typeValue();});
 handle.addEventListener('keydown',e=>{
  if(!isEnabled())return;
  const typed=!e.ctrlKey&&!e.altKey&&!e.metaKey&&(/^[0-9.]$/.test(e.key)||e.key==='-'&&min<0||e.key==='+'&&max>0);
  if(e.key==='F2'||(!onTap&&e.key==='Enter')||typed){e.preventDefault();typeValue(typed?e.key:undefined);return;}
  if(onTap&&['Enter',' '].includes(e.key)){e.preventDefault();stop();start();onTap();stop();return;}
  if(e.altKey||e.ctrlKey||e.metaKey||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
  if(vertical&&['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();e.stopPropagation?.();stop();start();setVertical(vertical.getValue()+(e.key==='ArrowUp'?1:-1)*vertical.step);stop();return;}
  if(!horizontalEnabled())return;
  e.preventDefault();e.stopPropagation?.();stop();start();setTick(e.key==='Home'?0:e.key==='End'?maxTick:tickValue()+(['ArrowUp','ArrowRight'].includes(e.key)?1:-1));stop();
 });
 handle.setAttribute('role','spinbutton');handle.setAttribute("tabindex","0");
 handle.setAttribute('aria-valuemin',String(min));handle.setAttribute('aria-valuemax',String(max));
 return {stop,refresh(){if(isMixed()){handle.removeAttribute?.('aria-valuenow');handle.setAttribute('aria-valuetext','Mixed values');}else{handle.setAttribute('aria-valuenow',String(getValue()));if(options.isMixed)handle.removeAttribute?.('aria-valuetext');}}};
}

// Build the two envelope editors from one structure, before binding controls.
// Field names are the model's canonical schema; visual labels are shared.
// A signed decomposition preserves negative offsets and imported fractional semitones.
export function octaveSemitoneText(value){
 if(!Number.isFinite(value))return '';
 const semis=Math.round(Math.abs(value)*100)/100,sign=value<0?-1:1;
 const oct=Math.floor(semis/12),remainder=Number((semis-oct*12).toFixed(2));
 return (oct*sign)+' oct '+(remainder*sign)+' semi';
}
const envelopeTimeControls=[['delay','Delay'],['attack','Attack'],['sustain','Sustain'],['release','Release']];
const envelopeLevelControls=[['startLevel','Start'],['level','Max'],['endLevel','End']];
export function mountEnvelopeEditors(host){
 const row=(kind,fields,style)=>'<div class="env-'+style+'-row"><span class="env-row-label">'+(style==='time'?'Duration':kind==='freq'?'Frequency':'Amplitude')+'</span>'+fields.map(([field,label])=>'<div class="env-value"><span>'+label+'</span><output id="'+kind+'-'+field+'-value" tabindex="0">—</output>'+ (kind==='freq'&&style==='level'?'<span class="octave-semitone-readout" id="'+kind+'-'+field+'-octaves"></span>':'')+'<button class="distribution-spin" id="'+kind+'-'+field+'-distribution" type="button" aria-label="'+label+' Random envelope distribution" hidden>0%</button></div>').join('')+'</div>';
 host.innerHTML=[['amp','Amplitude'],['freq','Frequency']].map(([kind,title])=>{
  const graph='<synth-envelope id="'+kind+'-graph"></synth-envelope>';
  const viewport=kind==='freq'?'<div class="freq-graph-row"><div class="freq-scale-control"><output id="freq-scale" tabindex="0" aria-label="Vertical frequency scale in octaves" title="Drag, scroll or type to set visible octave span">4</output><span id="freq-scale-unit">oct</span></div>'+graph+'</div>':graph;
  return '<div class="envelope-editor" id="'+kind+'-editor"><div class="env-heading"><div class="env-title"><h3 id="'+kind+'-heading">'+title+' envelope</h3><span class="env-bypass-status" id="'+kind+'-envelope-status" hidden></span></div></div><div class="envelope-editor-toggles"><label class="envelope-enable target-envelope-toggle"><input id="'+kind+'-envelope-enabled" type="checkbox"><span id="'+kind+'-enable-label">Enabled</span></label></div><div class="env-profile"><button type="button" class="profile-picker" id="'+kind+'-profile" aria-haspopup="dialog">Unsaved</button><button type="button" id="'+kind+'-profile-save">Save</button><button type="button" id="'+kind+'-profile-delete">Delete</button></div>'+viewport+'<div class="env-values" aria-label="'+title+' envelope parameters">'+row(kind,envelopeTimeControls,'time')+row(kind,envelopeLevelControls,'level')+'</div></div>';
 }).join('');
}

/** Shared toolbar button presentation, without replacing native controls/events. */
export function mountConsoleToolbar(root){
 for(const actions of root.querySelectorAll('.console-actions, .sequence-row-actions')){
  for(const button of actions.querySelectorAll('button')){
   if(button.closest('.popup-panel'))continue;
   button.classList.add('console-button');
   if(button.classList.contains('patch-picker'))button.classList.add('console-picker');
  }
 }
 if(typeof ResizeObserver==='function')for(const header of root.querySelectorAll('.palette-screen-header')){
  const update=()=>{if(header.getBoundingClientRect().height)header.style.setProperty('--console-header-bottom',Math.ceil(header.getBoundingClientRect().bottom)+'px');};
  new ResizeObserver(update).observe(header);
 }
}
/** Reusable toolbar dropdown. A separate primary button remains a normal action. */
export function bindConsoleDropdown(toggle,menu,{doc=globalThis.document,dismissOutside=true,closeButton,onOpen}={}){
 const setOpen=open=>{menu.hidden=!open;toggle.setAttribute('aria-expanded',String(open));if(open)onOpen?.();};
 const close=()=>setOpen(false);
 setOpen(false);
 toggle.addEventListener('click',()=>setOpen(menu.hidden));
 closeButton?.addEventListener('click',()=>{close();toggle.focus?.();});
 if(dismissOutside){
  doc?.addEventListener('pointerdown',e=>{if(!menu.hidden&&!menu.contains(e.target)&&!toggle.contains(e.target))close();});
  doc?.addEventListener('keydown',e=>{if(e.key==='Escape'&&!menu.hidden){close();toggle.focus?.();e.preventDefault();}});
 }
 return {close};
}
/** One native split Save button, shared markup and event handling on each saving console. */
export function mountSaveControl(host,kind,save,{doc=globalThis.document,chooseName}={}){
 const primary=kind==='patch'?'save':'save-'+kind,options=kind+'-save-options',menu=kind+'-save-menu',as='save-'+kind+'-as';
 const label=kind[0].toUpperCase()+kind.slice(1)+' save options';
 host.innerHTML='<button class="save-button console-button" id="'+primary+'" type="button" disabled>Save</button><button class="save-button console-button console-dropdown-toggle" id="'+options+'" type="button" aria-label="'+label+'" title="Save options" aria-expanded="false" aria-controls="'+menu+'" disabled></button><div class="console-dropdown-menu" id="'+menu+'" role="group" aria-label="'+label+'" hidden><button class="save-button" id="'+as+'" type="button">Save As</button></div>'+host.innerHTML;
 const button=doc.getElementById(primary),toggle=doc.getElementById(options),action=doc.getElementById(as);
 const dropdown=bindConsoleDropdown(toggle,doc.getElementById(menu),{doc});
 button.addEventListener('click',()=>{dropdown.close();save(false);});
 action.addEventListener('click',async()=>{dropdown.close();if(!chooseName)return save(true);const name=await chooseName(kind);if(name!==null)return save(true,name);});
 return {close:dropdown.close,setEnabled(enabled,asEnabled=enabled){button.disabled=!enabled;toggle.disabled=action.disabled=!asEnabled;if(!asEnabled)dropdown.close();},setTitle(title){button.title=title;}};
}
/** Shared naming dialog for Save As and Rename. */
export function mountLibraryNameDialog({doc=globalThis.document}={}){
 const dialog=doc.createElement('dialog');dialog.className='popup-panel duplicate-dialog';dialog.setAttribute('aria-labelledby','library-name-title');dialog.setAttribute('data-library-dialog','');
 dialog.innerHTML='<form method="dialog"><header class="popup-header"><h2 id="library-name-title"></h2></header><label for="library-name-input">Name</label><input id="library-name-input" class="patch-search" type="text" required maxlength="80" autocomplete="off"><div class="duplicate-actions"><button type="button" class="save-button" data-name-cancel>Cancel</button><button type="submit" class="save-button" value="confirm"></button></div></form>';
 doc.body.append(dialog);bindPopupPanel(dialog,{dialog:true,modal:true,doc,host:doc.defaultView});
 const input=dialog.querySelector('input'),title=dialog.querySelector('h2'),form=dialog.querySelector('form'),confirm=dialog.querySelector('[value=confirm]');
 let pending=null,validate=()=>null;
 input.addEventListener('input',()=>input.setCustomValidity(''));
 dialog.querySelector('[data-name-cancel]').addEventListener('click',()=>dialog.close('cancel'));
 form.addEventListener('submit',e=>{
  e.preventDefault();const name=input.value.trim(),problem=validate(name)||(!name?'Enter a name.':'');
  input.setCustomValidity(problem);if(problem){input.reportValidity();return;}dialog.close('confirm');
 });
 dialog.addEventListener('close',()=>{const resolve=pending;pending=null;resolve?.(dialog.returnValue==='confirm'?input.value.trim():null);});
 return {open({title:heading,initial='',action='Save',validate:check=()=>null}){
  if(pending)return Promise.resolve(null);
  title.textContent=heading;confirm.textContent=action;input.value=initial;input.setCustomValidity('');validate=check;dialog.returnValue='cancel';
  return new Promise(resolve=>{pending=resolve;dialog.showModal();input.focus();input.select();});
 }};
}
/** Icon geometry and visual presentation are entirely in shared CSS. */
export function setTransportIcon(button,icon,label){
 button.classList.add('icon-button');
 if(button.dataset?.icon!==icon)button.setAttribute('data-icon',icon);
 if(button.getAttribute?.('aria-label')!==label)button.setAttribute('aria-label',label);
 if(button.title!==label)button.title=label;
}
export function renderRepeatButton(button,once){
 setTransportIcon(button,once?'once':'loop',once?'Once playback':'Loop playback');
 button.title+=' · click to switch';
}
export function followScrollTarget(scrollTop,scrollHeight,clientHeight,centerDelta){
 return Math.max(0,Math.min(Math.max(0,scrollHeight-clientHeight),scrollTop+centerDelta));
}
