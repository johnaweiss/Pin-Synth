/** Power List (plist): reusable accessible listbox, with keyed DOM reuse and selection-state updates. */
import {literalFilter} from './library-data.mjs';

/** @typedef {[string,string,string?]} Choice Value, display label and optional search label. */
/** @typedef {string|Set<string>|null|undefined} Selection */
/** @typedef {boolean|((value:string)=>boolean)} Disabled */
/** @typedef {{element:HTMLButtonElement,label:string,selected:boolean,disabled:boolean,tabIndex:number}} Option */
/** @typedef {{options:Map<string,Option>,keys:string[],reveal:boolean,choose:(value:string,event?:MouseEvent)=>void}} ListState */
/** @type {WeakMap<HTMLElement,ListState>} */
const lists=new WeakMap();
/**
 * @param {HTMLElement} list
 * @param {Choice[]} choices
 * @param {Selection} selected
 * @param {(value:string,event?:MouseEvent)=>void} choose
 * @param {Disabled} [disabled]
 */
export function renderPowerList(list,choices,selected,choose,disabled=false){
 let state=lists.get(list);
 if(!state){state={options:new Map(),keys:[],reveal:true,choose};lists.set(list,state);}
 state.choose=choose;
 const isSelected=value=>selected instanceof Set?selected.has(value):selected===value;
 const isDisabled=value=>typeof disabled==='function'?disabled(value):disabled;
 const keys=choices.map(([value])=>value);
 const sameOrder=keys.length===state.keys.length&&keys.every((key,i)=>key===state.keys[i]);
 const scroll=list.scrollTop;
 const wanted=new Set(keys);
 for(const key of state.options.keys())if(!wanted.has(key))state.options.delete(key);
 let focusKey=choices.find(([value])=>isSelected(value)&&!isDisabled(value))?.[0]??choices.find(([value])=>!isDisabled(value))?.[0];
 const elements=[];
 for(const [value,label] of choices){
  let row=state.options.get(value);
  if(!row){
   const element=list.ownerDocument?.createElement('button')??document.createElement('button');
   element.type='button';element.className='step-list-option';element.value=value;
   element.setAttribute('role','option');
   element.addEventListener('click',event=>state.choose(value,event));
   row={element,label:'',selected:false,disabled:false,tabIndex:-2};state.options.set(value,row);
   element.setAttribute('aria-selected','false');
  }
  const active=isSelected(value),blocked=isDisabled(value),tab=!blocked&&value===focusKey?0:-1;
  if(row.label!==label){row.element.textContent=label;row.label=label;}
  if(row.selected!==active){row.element.setAttribute('aria-selected',String(active));row.selected=active;}
  if(row.disabled!==blocked){row.element.disabled=blocked;row.disabled=blocked;}
  if(row.tabIndex!==tab){row.element.tabIndex=tab;row.tabIndex=tab;}
  elements.push(row.element);
 }
 if(!sameOrder){
  list.replaceChildren(...elements);state.keys=keys;
  if(Number.isFinite(scroll))list.scrollTop=scroll;
 }
 if(state.reveal){
  const bounds=list.getBoundingClientRect?.();
  // Hidden panels have no layout yet. Keep the request until visible.
  if(bounds?.height>0){
   const active=choices.find(([key])=>isSelected(key));
   const row=active&&state.options.get(active[0])?.element.getBoundingClientRect();
   list.scrollTop=row&&row.height>0&&Number.isFinite(row.top)?Math.max(0,(list.scrollTop||0)+row.top-bounds.top-(bounds.height-row.height)/2):0;
   state.reveal=false;
  }
 }
}
/** Start a fresh opening, without discarding keyed option nodes. */
export function reopenPowerList(list){
 const state=lists.get(list);if(state)state.reveal=true;
}
/** Register a native element without an extra framework or shadow-tree cost. */
export function registerPowerList(){
 if(typeof customElements==='undefined'||customElements.get('synth-plist'))return;
 customElements.define('synth-plist',class extends HTMLElement{
  /** @param {Choice[]} choices @param {Selection} selected @param {(value:string,event?:MouseEvent)=>void} choose @param {Disabled} [disabled] */
  connectedCallback(){setListVisibleLines(this,Number(this.getAttribute('visible-lines')));}
  render(choices,selected,choose,disabled=false){renderPowerList(this,choices,selected,choose,disabled);}
 });
}

/** @typedef {{availableKeys:()=>string[],render:()=>void,delete:(keys:string[])=>boolean|Promise<boolean>,duplicate:(keys:string[])=>boolean|Promise<boolean>,exportSelected:(keys:string[])=>void,exportAll:()=>void,exportCurrent?:()=>void,import:()=>void,hasItems:()=>boolean}} LibraryActions */
/** Shared library management mode, separate from ordinary audition/recall.
 * @param {HTMLElement} list @param {HTMLInputElement} search @param {HTMLElement} toolbar @param {LibraryActions} actions */
export function bindPowerList(list,search,toolbar,actions){
 /** @type {Set<string>} */ const highlights=new Set();
 let mode=false,anchor=null,hold=null,suppress=null;
 /** @type {Selection} */ let activeKey=null;
 let available=new Set(actions.availableKeys());
 /** @type {Choice[]} */ let visible=[];
 const make=(text,callback)=>{
  const b=list.ownerDocument?.createElement('button')??document.createElement('button');
  b.type='button';b.textContent=text;b.className='save-button';b.addEventListener('click',callback);return b;
 };
 const select=make('Select',()=>{mode=!mode;highlights.clear();anchor=null;actions.render();});
 const all=make('Select all',()=>{mode=true;for(const [key] of visible)if(available.has(key))highlights.add(key);actions.render();});
 const duplicate=make('Copy',async()=>{if(await actions.duplicate(selectedKeys())){clear();actions.render();}});
 duplicate.title='Create independent saved copies of the selected items';
 const rename=actions.rename?make('Rename',async()=>{const keys=selectedKeys().filter(key=>available.has(key));if(keys.length===1&&await actions.rename(keys[0])){clear();actions.render();}}):null;
 const selected=make('Export Selected',()=>actions.exportSelected([...highlights]));
 const everything=make('Export All',()=>actions.exportAll());
 const current=actions.exportCurrent?make('Export current',()=>actions.exportCurrent()):null;
 const creating=actions.create?make(actions.createLabel??'New',()=>actions.create()):null;
 const importing=make('Import',()=>actions.import());
 const deleting=make('Delete',async()=>{const keys=deletionKeys();if(keys.length&&await actions.delete(keys)){clear();actions.render();}});
 deleting.classList.add('library-delete');deleting.title='Permanently remove selected saved items (confirmation required)';
 const summary=list.ownerDocument?.createElement('span')??document.createElement('span');summary.className='library-selected-count';
 toolbar.replaceChildren(...(creating?[creating]:[]),select,all,duplicate,...(rename?[rename]:[]),selected,everything,...(current?[current]:[]),importing,deleting);
 if(list.after)list.after(summary);else toolbar.prepend?.(summary);
 function clear(){mode=false;highlights.clear();anchor=null;suppress=null;}
 function selectedKeys(){return mode?[...highlights]:typeof activeKey==='string'?[activeKey]:[];}
 // Outside multi-select mode, delete only the visible, active library
 // item. Protected entries (e.g. Current or built-in profiles) are excluded.
 function deletionKeys(){return selectedKeys().filter(key=>available.has(key)&&(mode||visible.some(([value])=>value===key)));}
 function selectedLabels(){const keys=new Set(selectedKeys());return visible.filter(([key])=>keys.has(key)).map(([,label])=>label);}
 async function copyLabels(labels){
  if(!labels.length)return;
  try{await navigator.clipboard.writeText(labels.join('\n'));}catch{}
 }
 function update(){
  for(const key of highlights)if(!available.has(key))highlights.delete(key);
  const busy=actions.busy?.()===true;
  list.classList.toggle('library-selecting',mode);list.setAttribute('aria-multiselectable',String(mode));
  select.textContent=mode?'Done':'Select';select.setAttribute('aria-pressed',String(mode));
  all.hidden=summary.hidden=selected.hidden=!mode;
  if(rename){rename.hidden=!mode;rename.disabled=selectedKeys().filter(key=>available.has(key)).length!==1;}
  duplicate.hidden=!mode;
  duplicate.disabled=!selectedKeys().some(key=>available.has(key));
  selected.disabled=!highlights.size;deleting.disabled=!deletionKeys().length;all.disabled=!visible.some(([key])=>available.has(key));
  everything.disabled=!actions.hasItems();summary.textContent=highlights.size+' selected';
  if(current)current.hidden=mode;
  importing.hidden=mode;if(creating)creating.hidden=mode;
  if(busy){for(const el of toolbar.children)if(el.tagName==='BUTTON')el.disabled=true;}
  else {select.disabled=false;importing.disabled=false;if(creating)creating.disabled=false;if(current)current.disabled=actions.canExportCurrent?!actions.canExportCurrent():!actions.hasItems();}
 }
 function toggle(key,range=false){
  if(!available.has(key))return;
  mode=true;
  if(range&&anchor!==null){
   const a=visible.findIndex(([v])=>v===anchor),b=visible.findIndex(([v])=>v===key);
   if(a>=0&&b>=0)for(const [value] of visible.slice(Math.min(a,b),Math.max(a,b)+1))if(available.has(value))highlights.add(value);
   else highlights.add(key);
  }else if(highlights.has(key))highlights.delete(key);else highlights.add(key);
  anchor=key;actions.render();
 }
 const cancelHold=()=>{if(hold){clearTimeout(hold.timer);hold=null;}};
 list.addEventListener('pointerdown',e=>{
  cancelHold();suppress=null;
  const row=(/** @type {Element} */ (e.target)).closest?.('[role=option]'),key=row?.getAttribute('value')??(/** @type {HTMLButtonElement} */ (row))?.value;
  if(e.button!==0||!key||!available.has(key)||e.ctrlKey||e.metaKey||e.shiftKey||mode)return;
  hold={id:e.pointerId,x:e.clientX,y:e.clientY,timer:setTimeout(()=>{hold=null;suppress=key;toggle(key);},500)};
 });
 list.addEventListener('pointermove',e=>{if(hold&&hold.id===e.pointerId&&Math.hypot(e.clientX-hold.x,e.clientY-hold.y)>9)cancelHold();});
 for(const event of ['pointerup','pointercancel','pointerleave','lostpointercapture'])list.addEventListener(event,cancelHold);
 list.addEventListener('contextmenu',e=>{if(hold||mode||suppress)e.preventDefault();});
 search.addEventListener('input',actions.render);
 search.addEventListener('keydown',e=>{
  if(!['ArrowDown','ArrowUp','Enter'].includes(e.key))return;
  const options=Array.from(list.children).filter(el=>!(/** @type {HTMLButtonElement} */ (el)).disabled);
  const option=/** @type {HTMLButtonElement} */ (e.key==='ArrowUp'?options.at(-1):options[0]);
  if(option){e.preventDefault();option.focus();if(!mode)option.click();}
 });
 list.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='c'){
   e.preventDefault();e.stopPropagation();
   const row=(/** @type {HTMLButtonElement} */ (e.target)).closest?.('[role=option]');
   const key=(/** @type {HTMLButtonElement} */ (row))?.value;
   const labels=mode?selectedLabels():visible.filter(([v])=>v===key).map(([,label])=>label);
   void copyLabels(labels);return;
  }
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a'){e.preventDefault();e.stopPropagation();mode=true;for(const [key] of visible)if(available.has(key))highlights.add(key);actions.render();return;}
  if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
  const options=Array.from(list.children).filter(el=>!(/** @type {HTMLButtonElement} */ (el)).disabled);
  const index=options.indexOf(/** @type {Element} */ (e.target)),last=options.length-1;
  const next=e.key==='Home'?0:e.key==='End'?last:index<0?(e.key==='ArrowDown'?0:last):Math.max(0,Math.min(last,index+(e.key==='ArrowDown'?1:-1)));
  e.preventDefault();const option=/** @type {HTMLButtonElement} */ (options[next]);
  if(!option||next===index)return;
  option.focus();if(!mode)option.click();else if(e.shiftKey)toggle(option.value,true);
 });
 return {
  clear(){cancelHold();clear();reopenPowerList(list);},
  /** @param {Choice[]} choices @param {Selection} active @param {(key:string)=>void} choose @param {Disabled} disabled */
  render(choices,active,choose,disabled=false){
   visible=search.value?literalFilter(choices,([,label,searchLabel])=>searchLabel??label,search.value):choices;
   activeKey=active;available=new Set(actions.availableKeys());update();
   renderPowerList(list,visible,mode?highlights:active,(key,e)=>{
    if(suppress===key){suppress=null;return;}
    if(mode||e?.ctrlKey||e?.metaKey||e?.shiftKey){toggle(key,!!e?.shiftKey);return;}
    choose(key);
   },actions.busy?.()?true:mode?key=>!available.has(key):disabled);
  },
  get highlighted(){return [...highlights];},
  get selecting(){return mode;}
 };
}

/** A collapsed picker always names its current item, including its edit state. */
export function pickerLabel(name,modified=false){
 return name?(modified?name+' · unsaved':name):'Unsaved';
}
export function setPickerLabel(element,name,modified=false){
 const kind=element.dataset?.pickerKind;
 element.textContent=!name&&kind?kind+' · Unsaved':pickerLabel(name,modified);
 if(kind)element.setAttribute('aria-label',kind+' picker: '+pickerLabel(name,modified));
 element.title=name?(modified?name+' — modified, unsaved':name):'Unsaved';
}
export function setListVisibleLines(list,lines){
 if(Number.isInteger(lines)&&lines>0)list.style.setProperty('--list-visible-lines',String(lines));
 else list.style.removeProperty('--list-visible-lines');
}
