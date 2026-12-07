/** Shared native SVG editor with independently editable time/level handles. */
import {bindNumberSpinner} from './ui-components.mjs';
// @ts-ignore Browser version query imports the same typed module.
import {MAX_ENVELOPE_SECONDS,limitEnvelopeDuration} from './envelope-time.mjs?v=109';
import {envelopeShape} from './envelope-shape.mjs';
/** @typedef {{delay?:number,attack:number,startLevel:number,level:number,release:number|null,endLevel:number,enabled?:boolean}} Env */
/** @typedef {{width:number,height:number,maxDuration:number,maxLevel:number,centerLevel?:number}} GraphOptions */
const defaults={width:300,height:92,maxDuration:MAX_ENVELOPE_SECONDS,maxLevel:1,centerLevel:0};
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
const round=v=>Math.round(v*10)/10;
// Keep the plotting height and handle radii in the same coordinate system,
// but use all the horizontal space actually available in the pane.
export function graphPlotWidth(clientWidth,clientHeight){
 return Math.max(64,Math.round(clientWidth/clientHeight*116-26));
}
export const envelopeHandles=[
 {id:'delay',className:'env-start',radius:7,label:'Start: horizontal for delay, vertical for starting level'},
 {id:'duration',className:'env-end',radius:7,label:'End: horizontal for duration, vertical for ending level; tap to toggle infinite release'},
 {id:'apex',className:'env-apex',radius:8,label:'Attack endpoint: horizontal for time, vertical for level'}
];
/** Apply one common vertical translation, never independent endpoint
 * clipping. Exact imported frequency ratios keep their differences.
 * @param {Env} envelope @param {number} delta @param {number} maxLevel
 */
export function shiftEnvelopeLevels(envelope,delta,maxLevel){
 const e=envelopeShape(envelope),levels=[e.startLevel,e.level,e.endLevel];
 const shift=clamp(delta,-Math.min(...levels),maxLevel-Math.max(...levels));
 const shifted=v=>Number((v+shift).toPrecision(14));
 return {...e,startLevel:shifted(e.startLevel),level:shifted(e.level),endLevel:shifted(e.endLevel)};
}
/** @param {Env} envelope @param {GraphOptions} [o] */
export function envelopeGeometry(envelope,o=defaults){
 const e=envelopeShape(envelope),delay=e.delay??0,held=e.release===null;
 const pos=t=>clamp(t/o.maxDuration*o.width,0,o.width);
 const height=l=>o.height*(1-clamp(l/o.maxLevel,0,1));
 const x=pos(delay+e.attack),start=pos(delay),end=pos(delay+e.attack+(e.release??0));
 const startY=height(e.startLevel),y=height(e.level),endY=height(e.endLevel);
 const vertices=[{id:'origin',x:0,y:startY},{id:'delay',x:start,y:startY},{id:'apex',x,y},...(held?[]:[{id:'duration',x:end,y:endY}]),...(held||!o.centerLevel?[{id:'tail',x:o.width,y:held?y:endY}]:[])];
 const base=height(o.centerLevel??0);
 return {x,y,start,end,startY,endY,base,axis:'M0 '+base+'H'+o.width+'M0 '+(base-3)+'V'+(base+3),held,vertices,points:vertices.map(p=>[p.x,p.y])};
}
/** @param {Env} envelope @param {number} x @param {number} y @param {GraphOptions} [o] */
export function envelopeFromPoint(envelope,x,y,o=defaults){
 const e=envelopeShape(envelope),delay=e.delay??0,total=e.release===null?Math.max(0,o.maxDuration-delay):e.attack+e.release;
 const attack=round(clamp(x/o.width*o.maxDuration-delay,0,total));
 return {...e,attack,level:Math.round(clamp(1-y/o.height,0,1)*o.maxLevel*100)/100,release:e.release===null?null:round(Math.max(0,total-attack))};
}
/** @param {Env} envelope @param {number} duration */
export function envelopeWithDuration(envelope,duration){
 const e=envelopeShape(envelope);
 duration=clamp(duration,0,Math.max(0,MAX_ENVELOPE_SECONDS-(e.delay??0)));
 const attack=Math.min(e.attack,Math.max(0,duration));
 const next=limitEnvelopeDuration({...e,attack,release:round(Math.max(0,duration-attack))},MAX_ENVELOPE_SECONDS,['attack','release']);
 if(e.delay===undefined)delete next.delay;return next;
}
export function graphTimeScale(_env){return MAX_ENVELOPE_SECONDS;}
/** Separate coincident handles visually without changing their actual values. */
export function separateEnvelopeHandles(points,width=300,height=92){
 const placed=[];
 for(const p of points){
  const offsets=[[0,0],[18,0],[-18,0],[0,-18],[0,18],[36,0],[-36,0],[18,-18],[-18,-18],[18,18],[-18,18]];
  const point=offsets.map(([dx,dy])=>({x:clamp(p.x+dx,0,width),y:clamp(p.y+dy,0,height)})).find(q=>placed.every(a=>Math.hypot(a.x-q.x,a.y-q.y)>=17))??p;
  placed.push(point);
 }
 return placed;
}
export function registerEnvelopeGraph(){
 if(typeof customElements==='undefined'||customElements.get('synth-envelope'))return;
 customElements.define('synth-envelope',class extends HTMLElement{
  /** @type {Env} */ env={delay:0,attack:0,startLevel:0,level:1,release:1,endLevel:0};
  options={...defaults};timedRelease=1;scope='';disabled=false;noDelay=false;independentTimes=false;editing=false;verticalDrag=true;shiftDrag=null;spinners=[];timeLimit=MAX_ENVELOPE_SECONDS;
  lastTimed=new Map();
  plotWidth=300;
  /** @type {ResizeObserver | undefined} */
  observer;
  observeSize(){
   const svg=this.querySelector('svg');
   if(!svg)return;
   this.observer?.disconnect();
   this.observer=new ResizeObserver(([entry])=>{
    const {width,height}=entry.contentRect;
    if(width<=0||height<=0)return;
    const plotWidth=graphPlotWidth(width,height);
    if(plotWidth===this.plotWidth)return;
    this.plotWidth=plotWidth;this.options.width=plotWidth;
    svg.setAttribute('viewBox','-13 -12 '+(plotWidth+26)+' 116');
    this.paint();
   });
   this.observer.observe(svg);
  }
  disconnectedCallback(){this.observer?.disconnect();this.stop();}
  connectedCallback(){
   if(this.firstChild){this.observeSize();return;}
   this.innerHTML='<svg viewBox="-13 -12 326 116" aria-label="Envelope graph"><path class="env-axis" d="M0 92H300"/><text class="env-center-label" x="300" text-anchor="end" hidden>0%</text><path class="env-guide"/><polyline class="env-line"/><polyline class="env-drag-line"><title>Drag the envelope vertically, preserving its shape</title></polyline>'+envelopeHandles.map(h=>'<circle class="'+h.className+'" data-handle="'+h.id+'" r="'+h.radius+'" tabindex="0" aria-label="'+h.label+'"/>').join('')+'</svg><div class="env-axis-label"><span>0 s</span><span data-scale></span></div>';
   const svg=this.querySelector('svg');
   const start=()=>{this.editing=true;this.dispatchEvent(new CustomEvent('envelopestart',{bubbles:true}));};
   const end=()=>{this.editing=false;this.dispatchEvent(new CustomEvent('envelopeend',{bubbles:true}));this.paint();};
   const screenScale=()=>{const m=svg.getScreenCTM();return m?Math.hypot(m.a,m.b):1;};
   const pixels=()=>Math.max(.001,screenScale()*this.options.width*.1/this.options.maxDuration);
   const levelPixels=()=>Math.max(.001,screenScale()*92*.01/this.options.maxLevel);
   const spin=(name,field,getValue,setValue,onTap)=>bindNumberSpinner(/** @type {SVGElement} */(this.querySelector('[data-handle='+name+']')),{min:0,max:this.timeLimit,step:.1,axis:'x',desktopJog:false,pixelsPerTick:pixels,getValue,setValue,onStart:start,onEnd:end,onTap,isEnabled:()=>!this.disabled,horizontalEnabled:()=>name!=='delay'||!this.noDelay,fling:name!=='apex',coalesce:true,vertical:{min:0,max:()=>this.options.maxLevel,step:.01,pixelsPerTick:levelPixels,getValue:()=>this.env[field],setValue:v=>this.change({...this.env,[field]:v},[field])}});
   this.spinners=[spin('delay','startLevel',()=>this.env.delay??0,v=>this.change({...this.env,delay:v},['delay'])),
    spin('duration','endLevel',()=>this.env.attack+(this.env.release??this.timedRelease),v=>this.independentTimes?this.change({...this.env,release:Math.max(0,v-this.env.attack)},['release']):this.change(envelopeWithDuration(this.env,v),['attack','release']),()=>this.toggleHold()),
    spin('apex','level',()=>this.env.attack,v=>{
     if(this.independentTimes){this.change({...this.env,attack:v},['attack']);return;}
     const total=this.env.attack+(this.env.release??0),attack=clamp(v,0,this.env.release===null?this.timeLimit-(this.env.delay??0):total);
     this.change({...this.env,attack,release:this.env.release===null?null:round(total-attack)},this.env.release===null?['attack']:['attack','release']);
    })];
   // Capture only the wide, invisible stroke. Existing node/handle
   // gestures take precedence, and the slope has no horizontal movement.
   const line=/** @type {SVGPolylineElement} */(this.querySelector('.env-drag-line'));
   this.finishShift=()=>{
    if(!this.shiftDrag)return;
    const id=this.shiftDrag.id;this.shiftDrag=null;
    if(line.hasPointerCapture?.(id))line.releasePointerCapture(id);
    end();
   };
   line.addEventListener('pointerdown',e=>{
    if(e.button!==0||e.isPrimary===false||this.disabled||!this.verticalDrag||this.shiftDrag)return;
    e.preventDefault();this.spinners.forEach(s=>s.stop());
    this.shiftDrag={id:e.pointerId,y:e.clientY,env:{...this.env}};
    line.setPointerCapture?.(e.pointerId);start();
   });
   line.addEventListener('pointermove',e=>{
    const drag=this.shiftDrag;if(!drag||drag.id!==e.pointerId)return;
    e.preventDefault();const m=svg.getScreenCTM(),scale=m?Math.hypot(m.c,m.d):1;
    const delta=Math.round((drag.y-e.clientY)/Math.max(.001,scale)/this.options.height*this.options.maxLevel*100)/100;
    const moved=shiftEnvelopeLevels(drag.env,delta,this.options.maxLevel);
    this.change(moved,['startLevel','level','endLevel'],moved.level-this.env.level);
   });
   for(const event of ['pointerup','pointercancel','lostpointercapture'])line.addEventListener(event,e=>{if(e.pointerId===this.shiftDrag?.id)this.finishShift();});
   this.paint();this.observeSize();
  }
  /** @param {Env} value @param {{maxLevel?:number,centerLevel?:number,scope?:string,disabled?:boolean,mixed?:boolean,bypassed?:boolean,noDelay?:boolean,independentTimes?:boolean,verticalDrag?:boolean}} [options] */
  configure(value,options={}){
   const scope=options.scope??'';
   if(scope!==this.scope){this.stop();this.scope=scope;}
   if(this.editing)return;
   this.env=limitEnvelopeDuration(envelopeShape(value),this.timeLimit);this.options={...defaults,width:this.plotWidth,maxLevel:options.maxLevel??1,centerLevel:options.centerLevel??0,maxDuration:graphTimeScale(value)};
   this.disabled=!!options.disabled;this.verticalDrag=options.verticalDrag!==false;this.toggleAttribute('data-no-vertical-drag',!this.verticalDrag);this.noDelay=!!options.noDelay;this.independentTimes=!!options.independentTimes;this.toggleAttribute('data-no-delay',this.noDelay);this.toggleAttribute('data-mixed',!!options.mixed);this.toggleAttribute('data-disabled',this.disabled);this.toggleAttribute('data-bypassed',!!options.bypassed);
   if(value.release!==null){this.timedRelease=value.release;this.lastTimed.set(scope,value.release);}
   else this.timedRelease=this.lastTimed.get(scope)??1;
   this.paint();
  }
  stop(){this.finishShift?.();this.spinners.forEach(s=>s.stop());}
  toggleHold(){if(this.env.release!==null){this.timedRelease=this.env.release;this.lastTimed.set(this.scope,this.timedRelease);this.change({...this.env,release:null},['release']);}else this.change({...this.env,release:this.timedRelease},['release']);}
  /** @param {Env} envelope @param {string[]} fields */
  change(envelope,fields,levelShift=undefined){
   const raw={...this.env};for(const k of fields)if(k!=='delay'||!this.noDelay)raw[k]=envelope[k];
   const e=limitEnvelopeDuration(raw,this.timeLimit,fields);if(fields.every(k=>e[k]===this.env[k]))return;
   this.env=e;if(e.release!==null){this.timedRelease=e.release;this.lastTimed.set(this.scope,e.release);}
   this.paint();
   this.dispatchEvent(new CustomEvent('envelopechange',{detail:{envelope:{...e},fields,levelShift},bubbles:true}));
  }
  levelLabel(v){const n=Math.round((v-(this.options.centerLevel??0))*100);return (this.options.centerLevel&&n>0?'+':'')+n+'%';}
  paint(){
   const line=this.querySelector('polyline');if(!line)return;
   const g=envelopeGeometry(this.env,this.options);
   const path=g.points.map(p=>p.join(',')).join(' ');
   line.setAttribute('points',path);this.querySelector('.env-drag-line')?.setAttribute('points',path);
   const width=this.options.width;
   const points=[{x:g.start,y:g.startY},{x:g.held?width:g.end,y:g.endY},{x:g.x,y:g.y}],placed=separateEnvelopeHandles(points,width,this.options.height);
   this.querySelector('.env-axis').setAttribute('d',g.axis);
   const label=this.querySelector('.env-center-label');label.toggleAttribute('hidden',!this.options.centerLevel);label.setAttribute('x',String(width));label.setAttribute('y',String(g.base-4));
   let guide='M'+g.x+' '+g.y+'V'+g.base;
   if(g.start>0)guide+='M'+g.start+' '+g.startY+'V'+g.base;
   envelopeHandles.forEach((h,i)=>{
    const el=this.querySelector('[data-handle='+h.id+']'),p=points[i],q=placed[i];
    el.setAttribute('cx',String(q.x));el.setAttribute('cy',String(q.y));
    el.setAttribute('aria-disabled',String(this.disabled));
    if(p.x!==q.x||p.y!==q.y)guide+='M'+p.x+' '+p.y+'L'+q.x+' '+q.y;
   });
   if(g.held)guide+='M'+width+' '+g.y+'V'+g.endY;
   this.querySelector('.env-guide').setAttribute('d',guide);
   this.querySelector('[data-handle=delay]').setAttribute('aria-valuetext',(this.env.delay??0)+' seconds delay; '+this.levelLabel(this.env.startLevel)+' starting level');
   const duration=this.querySelector('[data-handle=duration]');
   duration.classList.toggle('env-held-end',g.held);
   duration.setAttribute('aria-valuetext',(g.held?'Infinite release':(this.env.attack+this.env.release)+' seconds duration')+'; '+this.levelLabel(this.env.endLevel)+' ending level');
   this.querySelector('[data-handle=apex]').setAttribute('aria-valuetext',this.env.attack+' seconds attack; '+this.levelLabel(this.env.level)+' level');
   this.querySelector('[data-scale]').textContent=this.options.maxDuration+' s';
   this.spinners.forEach(s=>s.refresh());
  }
 });
}
