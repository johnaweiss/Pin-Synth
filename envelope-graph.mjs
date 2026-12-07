/** Envelope editor: independent timing stages, amplitude or logarithmic frequency. */
import {bindNumberSpinner} from './ui-components.mjs';
import {MAX_ENVELOPE_SECONDS,limitEnvelopeDuration} from './envelope-time.mjs?v=117';
import {envelopeShape} from './envelope-shape.mjs';
const defaults={width:300,height:92,maxDuration:MAX_ENVELOPE_SECONDS,maxLevel:1,centerLevel:0,log:false,octaveMin:-12,octaveMax:12,octaveStep:.01,scale:4,viewport:0};
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
const round=v=>Math.round(v*100)/100;
const oct=(v,o)=>v>0?Math.log2(v):o.octaveMin;
const levelY=(v,o)=>o.log?o.height*(1-clamp((oct(v,o)-o.viewport+o.scale/2)/o.scale,0,1)):o.height*(1-clamp(v/o.maxLevel,0,1));
export function graphPlotWidth(clientWidth,clientHeight,margin=38){return Math.max(64,Math.round(clientWidth/clientHeight*116-margin));}
export const envelopeHandles=[
 {id:'delay',className:'env-start',radius:6,label:'Delay / start level'},
 {id:'apex',className:'env-apex',radius:7,label:'Attack / max level'},
 {id:'sustain',className:'env-sustain',radius:6,label:'Sustain duration; tap to toggle infinite sustain'},
 {id:'duration',className:'env-end',radius:6,label:'Release / end level'}
];
export function shiftEnvelopeLevels(envelope,delta,maxLevel){const e=envelopeShape(envelope),levels=[e.startLevel,e.level,e.endLevel],shift=clamp(delta,-Math.min(...levels),maxLevel-Math.max(...levels));return {...e,startLevel:e.startLevel+shift,level:e.level+shift,endLevel:e.endLevel+shift};}
export function envelopeGeometry(envelope,options=defaults){
 const o={...defaults,...options},e=envelopeShape(envelope),delay=e.delay??0,sustain=e.sustain??0,held=e.release===null,holdSustain=e.sustain===null;
 const pos=t=>clamp(t/o.maxDuration*o.width,0,o.width),height=l=>levelY(l,o);
 const start=pos(delay),x=pos(delay+e.attack),s=holdSustain?o.width:pos(delay+e.attack+sustain),end=held||holdSustain?o.width:pos(delay+e.attack+sustain+e.release);
 const startY=height(e.startLevel),y=height(e.level),endY=height(e.endLevel),base=height(o.centerLevel??0);
 const vertices=[{id:'origin',x:0,y:startY},{id:'delay',x:start,y:startY},{id:'apex',x,y},{id:'sustain',x:s,y},...(held||holdSustain?[{id:'tail',x:o.width,y}]:[{id:'duration',x:end,y:endY},{id:'tail',x:o.width,y:endY}])];
 return {x,y,start,s,end,startY,endY,base,held,holdSustain,vertices,axis:'M0 '+base+'H'+o.width,points:vertices.map(p=>[p.x,p.y])};
}
export function envelopeFromPoint(envelope,x,y,options=defaults){const o={...defaults,...options},e=envelopeShape(envelope);return limitEnvelopeDuration({...e,attack:round(clamp(x/o.width*o.maxDuration-(e.delay??0),0,o.maxDuration)),level:o.log?2**clamp(o.viewport+o.scale*(.5-y/o.height),o.octaveMin,o.octaveMax):round(clamp(1-y/o.height,0,1)*o.maxLevel)},o.maxDuration,['attack']);}
export function envelopeWithDuration(envelope,duration){const e=envelopeShape(envelope);return limitEnvelopeDuration({...e,release:Math.max(0,duration-e.attack-(e.sustain??0))},MAX_ENVELOPE_SECONDS,['release']);}
export function graphTimeScale(){return MAX_ENVELOPE_SECONDS;}
export function separateEnvelopeHandles(points,width=300,height=92){const placed=[];for(const p of points){const offsets=[[0,0],[16,0],[-16,0],[0,-16],[0,16],[32,0],[-32,0],[16,-16],[-16,-16],[16,16],[-16,16]];placed.push(offsets.map(([dx,dy])=>({x:clamp(p.x+dx,0,width),y:clamp(p.y+dy,0,height)})).find(q=>placed.every(a=>Math.hypot(a.x-q.x,a.y-q.y)>=15))??p);}return placed;}
export function registerEnvelopeGraph(config){
 if(typeof customElements==='undefined'||customElements.get('synth-envelope'))return;
 const octaves=config.freqEnvelopeOctave,scaleConfig=config.freqEnvelopeScale,times=config.envelopeTime;
 customElements.define('synth-envelope',class extends HTMLElement{
  env={delay:0,attack:0,sustain:0,startLevel:0,level:1,release:1,endLevel:0};options={...defaults,octaveMin:octaves.min,octaveMax:octaves.max,octaveStep:octaves.step,maxDuration:times.max};scope='';spinners=[];plotWidth=300;scale=scaleConfig.default;viewport=0;editing=false;disabled=false;noDelay=false;lastFiniteSustain=0;finishDrag=null;
  clampViewport(v){const lo=octaves.min+this.scale/2,hi=octaves.max-this.scale/2;return lo<=hi?clamp(v,lo,hi):(octaves.min+octaves.max)/2;}
  setScale(v){this.scale=Math.min(v,octaves.max-octaves.min);this.viewport=this.clampViewport(this.viewport);this.options.scale=this.scale;this.options.viewport=this.viewport;this.paint();}
  observeSize(){const svg=this.querySelector('svg');this.observer?.disconnect();this.observer=new ResizeObserver(([e])=>{const {width,height}=e.contentRect;if(width<=0||height<=0)return;const freq=this.id==='freq-graph',left=freq?38:13,margin=left+25;this.plotWidth=graphPlotWidth(width,height,margin);this.options.width=this.plotWidth;svg.setAttribute('viewBox',(-left)+' -12 '+(this.plotWidth+margin)+' 116');this.paint();});this.observer.observe(svg);}
  disconnectedCallback(){this.observer?.disconnect();this.stop();}
  connectedCallback(){
   if(this.firstChild){this.observeSize();return;}
   const isFreq=this.id==='freq-graph';
   if(isFreq){try{this.viewport=this.clampViewport(Number(localStorage.getItem('pin-synth-frequency-viewport-center'))||0);}catch{}}
   this.innerHTML='<svg viewBox="-13 -12 338 116" aria-label="Envelope graph"><path class="env-octave-grid"/><g class="env-octaves"/><path class="env-axis"/><path class="env-viewport-drag" aria-label="Drag frequency center line to move viewport"/><path class="env-guide"/><polyline class="env-line"/><polyline class="env-drag-line"><title>Drag amplitude shape or frequency viewport</title></polyline>'+envelopeHandles.map(h=>'<circle class="'+h.className+'" data-handle="'+h.id+'" r="'+h.radius+'" tabindex="0" aria-label="'+h.label+'"/>').join('')+'<circle class="env-infinite" r="7" tabindex="0" role="button" aria-label="Set release to infinite"><title>Set release to Infinite</title></circle><text class="env-infinite-label" text-anchor="middle">∞</text></svg><div class="env-axis-label"><span>0 s</span><span data-scale></span></div>';
   const svg=this.querySelector('svg'),start=()=>{this.editing=true;this.dispatchEvent(new CustomEvent('envelopestart',{bubbles:true}));},end=()=>{this.editing=false;this.dispatchEvent(new CustomEvent('envelopeend',{bubbles:true}));this.paint();};
   const pixels=()=>Math.max(.001,Math.hypot(svg.getScreenCTM()?.a??1,svg.getScreenCTM()?.b??0)*this.options.width*times.step/this.options.maxDuration);
   const screenY=()=>Math.max(.001,Math.hypot(svg.getScreenCTM()?.c??0,svg.getScreenCTM()?.d??1));
   const make=(id,time,field,tap)=>{const step=isFreq?octaves.step:config.ampLevel.step,vertical=field?{min:isFreq?octaves.min:0,max:()=>isFreq?octaves.max:this.options.maxLevel,step,pixelsPerTick:()=>screenY()*this.options.height*step/(isFreq?this.scale:this.options.maxLevel),getValue:()=>isFreq?oct(this.env[field],this.options):this.env[field],setValue:v=>this.change({[field]:isFreq?2**v:v})}:undefined;
    return bindNumberSpinner(this.querySelector('[data-handle='+id+']'),{min:times.min,max:times.max,step:times.step,axis:'x',desktopJog:false,pixelsPerTick:pixels,getValue:()=>this.env[time]===null?times.max:this.env[time]??0,setValue:v=>this.change({[time]:v}),onStart:start,onEnd:end,onTap:tap,isEnabled:()=>!this.disabled,horizontalEnabled:()=>id!=='delay'||!this.noDelay,vertical,fling:false,coalesce:true});
   };
   this.spinners=[make('delay','delay','startLevel'),make('apex','attack','level'),make('sustain','sustain',null,()=>this.change({sustain:this.env.sustain===null?this.lastFiniteSustain:null})),make('duration','release','endLevel')];
   const inf=this.querySelector('.env-infinite'),setInfinite=()=>{if(this.disabled)return;start();this.change({release:null});end();};
   inf.addEventListener('click',setInfinite);inf.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setInfinite();}});
   for(const el of [this.querySelector('.env-drag-line'),this.querySelector('.env-viewport-drag')]){
    let drag=null;
    const finish=()=>{if(!drag)return;drag=null;this.finishDrag=null;if(isFreq){try{localStorage.setItem('pin-synth-frequency-viewport-center',String(this.viewport));}catch{}}else end();};
    el.addEventListener('pointerdown',e=>{if(e.button!==0||this.disabled||(!isFreq&&!this.verticalDrag)||el.classList.contains('env-viewport-drag')&&!isFreq)return;e.preventDefault();this.stop();drag={id:e.pointerId,y:e.clientY,viewport:this.viewport,env:{...this.env}};this.finishDrag=finish;el.setPointerCapture?.(e.pointerId);if(!isFreq)start();});
    el.addEventListener('pointermove',e=>{if(!drag||e.pointerId!==drag.id)return;e.preventDefault();const fraction=(e.clientY-drag.y)/screenY()/this.options.height;
     if(isFreq){this.viewport=this.clampViewport(drag.viewport+fraction*this.scale);this.options.viewport=this.viewport;this.paint();}
     else {const moved=shiftEnvelopeLevels(drag.env,-fraction*this.options.maxLevel,this.options.maxLevel);this.change({startLevel:moved.startLevel,level:moved.level,endLevel:moved.endLevel},moved.level-this.env.level);}
    });
    for(const event of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(event,e=>{if(drag&&drag.id===e.pointerId)finish();});
   }
   this.paint();this.observeSize();
  }
  configure(value,options={}){
   const scope=options.scope??'';if(scope!==this.scope){this.stop();this.scope=scope;}if(this.editing)return;
   this.env=limitEnvelopeDuration(envelopeShape(value),times.max);this.options={...defaults,...options,maxDuration:times.max,width:this.plotWidth,scale:this.scale,viewport:this.viewport};
   this.disabled=!!options.disabled;this.noDelay=!!options.noDelay;this.verticalDrag=options.verticalDrag!==false;
   this.toggleAttribute('data-disabled',this.disabled);this.toggleAttribute('data-no-delay',this.noDelay);this.toggleAttribute('data-mixed',!!options.mixed);this.toggleAttribute('data-bypassed',!!options.bypassed);this.toggleAttribute('data-no-vertical-drag',!this.verticalDrag);
   if(this.env.sustain!==null)this.lastFiniteSustain=this.env.sustain;this.paint();
  }
  stop(){this.finishDrag?.();this.spinners.forEach(s=>s.stop());}
  change(values,levelShift=undefined){if(this.noDelay)delete values.delay;const fields=Object.keys(values),e=limitEnvelopeDuration({...this.env,...values},times.max,fields);if(fields.every(k=>e[k]===this.env[k]))return;this.env=e;if(e.sustain!==null)this.lastFiniteSustain=e.sustain;this.paint();this.dispatchEvent(new CustomEvent('envelopechange',{detail:{envelope:{...e},fields,levelShift},bubbles:true}));}
  paint(){
   const line=this.querySelector('.env-line');if(!line)return;const o=this.options,g=envelopeGeometry(this.env,o),w=o.width;
   const path=g.points.map(p=>p.join(',')).join(' ');line.setAttribute('points',path);this.querySelector('.env-drag-line').setAttribute('points',path);this.querySelector('.env-axis').setAttribute('d',g.axis);
   this.querySelector('.env-viewport-drag').setAttribute('d',o.log?g.axis+'M0 0V92':'');
   let grid='',labels='';if(o.log){const lo=Math.max(o.octaveMin,Math.ceil(o.viewport-o.scale/2)),hi=Math.min(o.octaveMax,Math.floor(o.viewport+o.scale/2)),step=o.scale>12?2:1;for(let i=Math.ceil(lo/step)*step;i<=hi;i+=step){const y=levelY(2**i,o);grid+='M0 '+y+'H'+w;labels+='<text x="-4" y="'+(y+3)+'" text-anchor="end">'+(i>0?'+':'')+i+'</text>';}}
   this.querySelector('.env-octave-grid').setAttribute('d',grid);this.querySelector('.env-octaves').innerHTML=labels;
   const points=[{x:g.start,y:g.startY},{x:g.x,y:g.y},{x:g.s,y:g.y},{x:g.end,y:g.endY}],placed=separateEnvelopeHandles(points,w,o.height);let guide=g.holdSustain&&!g.held?'M'+w+' '+g.y+'V'+g.endY:'';
   envelopeHandles.forEach((h,i)=>{const el=this.querySelector('[data-handle='+h.id+']'),p=points[i],q=placed[i];el.setAttribute('cx',q.x);el.setAttribute('cy',q.y);el.setAttribute('aria-disabled',String(this.disabled));if(p.x!==q.x||p.y!==q.y)guide+='M'+p.x+' '+p.y+'L'+q.x+' '+q.y;});
   this.querySelector('.env-guide').setAttribute('d',guide);
   this.querySelector('[data-handle=sustain]').classList.toggle('env-held-end',g.holdSustain);this.querySelector('[data-handle=duration]').classList.toggle('env-held-end',g.held);
   const inf=this.querySelector('.env-infinite'),label=this.querySelector('.env-infinite-label');inf.setAttribute('cx',w+12);inf.setAttribute('cy',o.height-9);inf.classList.toggle('active',g.held);label.setAttribute('x',w+12);label.setAttribute('y',o.height-6);
   this.querySelector('[data-scale]').textContent=g.holdSustain?'∞ sustain · release on Stop':o.maxDuration+' s';this.spinners.forEach(s=>s.refresh());
  }
 });
}
