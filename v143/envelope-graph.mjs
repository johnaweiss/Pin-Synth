/** Envelope editor: independent timing stages, amplitude or logarithmic frequency. */
import {bindNumberSpinner,jogSpinnerRate} from './ui-components.mjs';
import {limitFrequencyEnvelope,frequencyEnvelopeLimits} from './frequency-envelope.mjs';
import {clampEnvelopeTimes,envelopeDuration} from './envelope-time.mjs';
const defaults={width:300,height:92,maxLevel:1,log:false,octaveMin:-12,octaveMax:12,scale:4,viewport:0};
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
const oct=(v,o)=>v>0?Math.log2(v):o.octaveMin;
const levelY=(v,o)=>o.log?o.height*(.5-(oct(v,o)-o.viewport)/o.scale):o.height*(1-clamp(v/o.maxLevel,0,1));
export function graphPlotWidth(clientWidth,clientHeight,margin=38){return Math.max(64,Math.round(clientWidth/clientHeight*116-margin));}
export const envelopeHandles=[
 {id:'delay',className:'env-start',radius:6,label:'Delay / start level'},
 {id:'apex',className:'env-apex',radius:7,label:'Attack / max level'},
 {id:'sustain',className:'env-sustain',radius:6,label:'Sustain duration'},
 {id:'duration',className:'env-end',radius:6,label:'Release / end level; tap to toggle infinite release'}
];
export function shiftEnvelopeLevels(envelope,delta,maxLevel){const e=envelope,levels=[e.startLevel,e.level,e.endLevel],shift=clamp(delta,-Math.min(...levels),maxLevel-Math.max(...levels));return {...e,startLevel:e.startLevel+shift,level:e.level+shift,endLevel:e.endLevel+shift};}
export function shiftFrequencyEnvelope(envelope,delta,minOctave=-12,maxOctave=12){
 const levels=['startLevel','level','endLevel'],values=levels.map(k=>oct(envelope[k],{octaveMin:minOctave}));
 const shift=clamp(delta,minOctave-Math.min(...values),maxOctave-Math.max(...values));
 if(!shift)return {...envelope};
 return {...envelope,...Object.fromEntries(levels.map((k,i)=>[k,2**(values[i]+shift)]))};
}
export function envelopeGeometry(envelope,options=defaults){
 const o={...defaults,...options},e=envelope,held=e.release===null;
 const finite=e.delay+e.attack+e.sustain,actual=envelopeDuration(e);
 // Infinite release has a visible continuation; a zero-duration shape still
 // has drawable space. Finite stages always use their true total duration.
 const duration=held?Math.max(1,finite+Math.max(1,finite*.25)):Math.max(1e-9,actual||1);
 const pos=t=>clamp(t/duration*o.width,0,o.width),height=l=>levelY(l,o);
 const start=pos(e.delay),x=pos(e.delay+e.attack),s=pos(finite),end=held?o.width:pos(actual);
 const startY=height(e.startLevel),y=height(e.level),endY=height(e.endLevel),base=o.log?o.height/2:0;
 const vertices=[{id:'origin',x:0,y:startY},{id:'delay',x:start,y:startY},{id:'apex',x,y},{id:'sustain',x:s,y},...(held?[{id:'tail',x:o.width,y}]:[{id:'duration',x:end,y:endY}])];
 return {x,y,start,s,end,startY,endY,base,held,duration,actual,vertices,axis:'M0 '+(o.log?base+(o.dragOffset||0):o.height)+'H'+o.width,points:vertices.map(p=>[p.x,p.y])};
}
/** A leg can only be located when both endpoints and its elapsed time agree.
 * A missing prior duration makes subsequent absolute x positions ambiguous. */
export function visibleEnvelopeLegs(mixedFields=[],held=false){
 const m=new Set(mixedFields),known=(...fields)=>fields.every(f=>!m.has(f));
 const time=[known('delay'),known('delay','attack'),known('delay','attack','sustain'),known('delay','attack','sustain','release')];
 const levels=[known('startLevel'),known('level'),known('level'),held?known('level'):known('endLevel')];
 const vertices=[levels[0],...time.map((t,i)=>t&&levels[i])];
 return {legs:vertices.slice(1).map((v,i)=>v&&vertices[i]),handles:vertices.slice(1)};
}
/** Agreement for independent stage indicators, without an absolute time axis. */
export function mixedEnvelopeIndicators(mixedFields=[],held=false){
 const m=new Set(mixedFields),known=(...fields)=>fields.every(f=>!m.has(f));
 return {legs:[known('delay','startLevel'),known('attack','startLevel','level'),known('sustain','level'),known('release','level',...(held?[]:['endLevel']))],dots:[known('startLevel'),known('level'),known('level'),known('endLevel')],times:['delay','attack','sustain','release'].map(f=>known(f))};
}
export function fitFrequencyViewport(envelope,minimumScale=1,minimum=-12,maximum=12,maxSpan=10){
 const points=['startLevel','level','endLevel'].map(f=>oct(envelope[f],{octaveMin:minimum}));
 if(envelope.release===null)points.pop();
 const lo=Math.min(...points),hi=Math.max(...points);
 const limit=Math.min(maxSpan,maximum-minimum);
 const scale=clamp(Math.ceil(hi-lo+Math.min(1,Math.max(0,limit-(hi-lo)))),Math.min(minimumScale,limit),limit);
 return {scale,viewport:clamp((lo+hi)/2,minimum+scale/2,maximum-scale/2)};
}
export function separateEnvelopeHandles(points,width=300,height=92){const placed=[];for(const p of points){const offsets=[[0,0],[16,0],[-16,0],[0,-16],[0,16],[32,0],[-32,0],[16,-16],[-16,-16],[16,16],[-16,16]];placed.push(offsets.map(([dx,dy])=>({x:clamp(p.x+dx,0,width),y:clamp(p.y+dy,0,height)})).find(q=>placed.every(a=>Math.hypot(a.x-q.x,a.y-q.y)>=15))??p);}return placed;}
export function registerEnvelopeGraph(config){
 if(typeof customElements==='undefined'||customElements.get('synth-envelope'))return;
 const octaves=config.freqEnvelopeOctave,scaleConfig=config.freqEnvelopeScale,times=config.envelopeTime;
 customElements.define('synth-envelope',class extends HTMLElement{
  env={delay:0,attack:0,sustain:0,startLevel:0,level:1,release:1,endLevel:0};options={...defaults,octaveMin:octaves.min,octaveMax:octaves.max};scope='';spinners=[];plotWidth=300;scale=scaleConfig.default;viewport=0;editing=false;disabled=false;noDelay=false;lastFinite=new Map();finishDrag=null;
  finiteTime(field){return this.lastFinite.get(this.scope+':'+field)??config[(this.id==='freq-graph'?'freq':'amp')+field[0].toUpperCase()+field.slice(1)].default;}
  rememberTimes(){for(const f of ['release'])if(Number.isFinite(this.env[f]))this.lastFinite.set(this.scope+':'+f,this.env[f]);}
  clampViewport(v){const lo=octaves.min+this.scale/2,hi=octaves.max-this.scale/2;return lo<=hi?clamp(v,lo,hi):(octaves.min+octaves.max)/2;}
  setScale(v){this.requestedScale=clamp(v,scaleConfig.min,scaleConfig.max);this.fit();this.paint();}
  fit(){if(!this.options.log||this.options.mixed)return;const v=fitFrequencyViewport(this.env,this.requestedScale??scaleConfig.default,octaves.min,octaves.max,scaleConfig.max);this.scale=v.scale;this.viewport=v.viewport;this.options.scale=v.scale;this.options.viewport=v.viewport;}
  followLevel(value,fraction=.5){if(!this.options.log)return;const v=oct(value,this.options);const y=levelY(value,this.options);if(y<0||y>this.options.height)this.viewport=this.clampViewport(v+(fraction-.5)*this.scale);this.options.viewport=this.viewport;}
  observeSize(){const svg=this.querySelector('svg');this.observer?.disconnect();this.observer=new ResizeObserver(([e])=>{const {width,height}=e.contentRect;if(width<=0||height<=0)return;const freq=this.id==='freq-graph',left=freq?39:13,margin=left+13;this.plotWidth=graphPlotWidth(width,height,margin);this.options.width=this.plotWidth;svg.setAttribute('viewBox',(-left)+' -12 '+(this.plotWidth+margin)+' 116');this.paint();});this.observer.observe(svg);}
  disconnectedCallback(){this.observer?.disconnect();this.stop();}
  connectedCallback(){
   if(this.firstChild){this.observeSize();return;}
   const isFreq=this.id==='freq-graph';this.options.log=isFreq;
   if(isFreq){try{this.viewport=this.clampViewport(Number(localStorage.getItem('pin-synth-frequency-viewport-center'))||0);}catch{}}
   const clipId=this.id+'-plot-clip';
   this.innerHTML='<svg viewBox="-13 -12 338 116" aria-label="Envelope graph"><defs><clipPath id="'+clipId+'"><rect data-plot-clip x="0" y="0" width="300" height="92"/></clipPath></defs><g class="env-mixed-schematic"/><path class="env-octave-grid"/><g class="env-octaves"/><rect class="env-viewport-drag" x="0" y="0" height="92" width="300" aria-label="Drag empty space to move frequency viewport"/><path class="env-axis"/><path class="env-guide"/><path class="env-line" clip-path="url(#'+clipId+')"/><path class="env-drag-line" clip-path="url(#'+clipId+')"><title>Drag entire envelope vertically</title></path>'+envelopeHandles.map(h=>'<circle class="'+h.className+'" data-handle="'+h.id+'" r="'+h.radius+'" tabindex="0" aria-label="'+h.label+'"/>').join('')+'</svg><div class="env-axis-label"><span>0 s</span><span data-scale></span></div>';
   const svg=this.querySelector('svg'),start=()=>{this.gestureDuration=envelopeGeometry(this.env,this.options).duration;this.editing=true;this.dispatchEvent(new CustomEvent('envelopestart',{bubbles:true}));},end=()=>{this.gestureDuration=null;this.editing=false;this.dispatchEvent(new CustomEvent('envelopeend',{bubbles:true}));this.paint();};
   const pixels=()=>Math.max(.001,Math.hypot(svg.getScreenCTM()?.a??1,svg.getScreenCTM()?.b??0)*this.options.width*times.step/(this.gestureDuration||envelopeGeometry(this.env,this.options).duration));
   const screenY=()=>Math.max(.001,Math.hypot(svg.getScreenCTM()?.c??0,svg.getScreenCTM()?.d??1));
   const make=(id,time,field,tap)=>{const step=isFreq?1/12:config.ampLevel.step,vertical=field?{min:isFreq?octaves.min:0,max:()=>isFreq?octaves.max:this.options.maxLevel,step,pixelsPerTick:()=>screenY()*this.options.height*step/(isFreq?this.scale:this.options.maxLevel),getValue:()=>isFreq?oct(this.env[field],this.options):this.env[field],setValue:v=>{const value=isFreq?2**v:v;this.change({[field]:value});if(isFreq){this.followLevel(this.env[field]);this.paint();}},jog:isFreq}:undefined;
    return bindNumberSpinner(this.querySelector('[data-handle='+id+']'),{min:times.min,max:times.max,step:times.step,axis:'x',desktopJog:false,pixelsPerTick:pixels,getValue:()=>this.env[time]===null?times.max:this.env[time],setValue:v=>this.change({[time]:v}),onStart:start,onEnd:end,onTap:tap,isEnabled:()=>!this.disabled,horizontalEnabled:()=>id!=='delay'||!this.noDelay,vertical,fling:false,coalesce:true});
   };
   this.spinners=[make('delay','delay','startLevel'),make('apex','attack','level'),make('sustain','sustain',null),make('duration','release','endLevel',()=>this.change({release:this.env.release===null?this.finiteTime('release'):null}))];
   for(const el of [this.querySelector('.env-drag-line'),this.querySelector('.env-viewport-drag')]){
    const viewportDrag=el.classList.contains('env-viewport-drag');let drag=null,frame=null;
    const applyShift=delta=>{const before=this.env,moved=isFreq?shiftFrequencyEnvelope(before,delta,octaves.min,octaves.max):shiftEnvelopeLevels(before,delta,this.options.maxLevel);
     const actual=isFreq?oct(moved.level,this.options)-oct(before.level,this.options):moved.level-before.level;
     if(isFreq&&drag){drag.anchor+=actual;this.followLevel(2**drag.anchor,drag.fraction);}
     this.change({startLevel:moved.startLevel,level:moved.level,endLevel:moved.endLevel},actual);
    };
    const jog=now=>{frame=null;if(!drag)return;const dt=Math.max(0,Math.min(100,now-drag.time));drag.time=now;const rate=jogSpinnerRate(drag.offset);if(rate)applyShift(rate*dt*(isFreq?1/12:config.ampLevel.step));frame=requestAnimationFrame(jog);};
    const finish=()=>{if(!drag)return;drag=null;if(frame!==null)cancelAnimationFrame(frame);frame=null;this.finishDrag=null;if(viewportDrag){this.editing=false;this.options.dragOffset=0;try{localStorage.setItem('pin-synth-frequency-viewport-center',String(this.viewport));}catch{}this.paint();}else end();};
    el.addEventListener('pointerdown',e=>{if(e.button!==0||this.disabled||(viewportDrag?!isFreq:!this.verticalDrag))return;e.preventDefault();this.stop();const rect=svg.getBoundingClientRect(),fraction=clamp((e.clientY-rect.top)/Math.max(1,rect.height),0,1);
     drag={id:e.pointerId,y:e.clientY,viewport:this.viewport,env:{...this.env},mouse:e.pointerType==='mouse',offset:0,time:performance.now(),fraction,anchor:this.viewport+(.5-fraction)*this.scale};this.finishDrag=finish;el.setPointerCapture?.(e.pointerId);if(viewportDrag)this.editing=true;else{start();if(drag.mouse)frame=requestAnimationFrame(jog);}});
    el.addEventListener('pointermove',e=>{if(!drag||e.pointerId!==drag.id)return;e.preventDefault();const fraction=(e.clientY-drag.y)/screenY()/this.options.height;
     if(viewportDrag){this.viewport=this.clampViewport(drag.viewport+fraction*this.scale);this.options.viewport=this.viewport;this.options.dragOffset=(this.viewport-drag.viewport)/this.scale*this.options.height;this.paint();}
     else if(drag.mouse){drag.offset=drag.y-e.clientY;}
     else{const moved=isFreq?shiftFrequencyEnvelope(drag.env,-fraction*this.scale,octaves.min,octaves.max):shiftEnvelopeLevels(drag.env,-fraction*this.options.maxLevel,this.options.maxLevel);
      const delta=isFreq?oct(moved.level,this.options)-oct(this.env.level,this.options):moved.level-this.env.level;
      if(isFreq){drag.anchor+=delta;this.followLevel(2**drag.anchor,drag.fraction);}
      this.change({startLevel:moved.startLevel,level:moved.level,endLevel:moved.endLevel},delta);
     }
    });
    for(const event of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(event,e=>{if(drag&&drag.id===e.pointerId)finish();});
   }
   this.paint();this.observeSize();
  }
  configure(value,options={}){
   const scope=options.scope??'',changedScope=scope!==this.scope;if(changedScope){this.stop();this.scope=scope;}if(this.editing)return;
   const next=options.mixed?{...value}:clampEnvelopeTimes(value,times.max),changed=changedScope||['startLevel','level','endLevel','release'].some(f=>next[f]!==this.env[f]);
   this.env=next;this.options={...defaults,...options,width:this.plotWidth,scale:this.scale,viewport:this.viewport};if(changed&&options.log&&!options.mixed)this.fit();
   this.disabled=!!options.disabled||!!options.mixed;this.noDelay=!!options.noDelay;this.verticalDrag=options.verticalDrag!==false;
   this.toggleAttribute('data-disabled',this.disabled);this.toggleAttribute('data-no-delay',this.noDelay);this.toggleAttribute('data-mixed',!!options.mixed);this.toggleAttribute('data-bypassed',!!options.bypassed);this.toggleAttribute('data-no-vertical-drag',!this.verticalDrag);
   if(!options.mixed)this.rememberTimes();this.paint();
  }
  stop(){this.finishDrag?.();this.spinners.forEach(s=>s.stop());}
  change(values,levelShift=undefined){if(this.noDelay)delete values.delay;let fields=Object.keys(values),e=clampEnvelopeTimes({...this.env,...values},times.max);if(this.options.log&&!this.options.mixed){e=limitFrequencyEnvelope(e,frequencyEnvelopeLimits(config),fields.length===1?fields[0]:null);fields=Object.keys(e).filter(k=>e[k]!==this.env[k]);}if(fields.every(k=>e[k]===this.env[k]))return;this.env=e;this.rememberTimes();this.paint();this.dispatchEvent(new CustomEvent('envelopechange',{detail:{envelope:{...e},fields,levelShift},bubbles:true}));}
  paint(){
   const line=this.querySelector('.env-line');if(!line)return;const o=this.options,w=o.width,schematic=this.querySelector('.env-mixed-schematic');
   const axis=this.querySelector('.env-axis-label');
   axis.firstElementChild.textContent=o.mixed?'':'0 s';
   if(o.mixed){
    const e=this.env,known=mixedEnvelopeIndicators(o.mixedFields,e.release===null),step=w/4,labels=['Delay','Attack','Sustain','Release'];
    const levels=[e.startLevel,e.level,e.level,e.endLevel],start=[e.startLevel,e.startLevel,e.level,e.level],end=[e.startLevel,e.level,e.level,e.release===null?e.level:e.endLevel];
    // Independent stage cards: proportions and positions are schematic, never a guessed curve.
    const y=v=>o.log?clamp(o.height*(.5-oct(v,o)/(o.octaveMax-o.octaveMin)),8,o.height-16):clamp(levelY(v,o),8,o.height-16);
    schematic.innerHTML=labels.map((label,i)=>{
     const x=i*step+3,right=(i+1)*step-3,mid=(x+right)/2;
     const duration=known.times[i]?'':' · ?';
     const image=known.legs[i]?'<path d="M'+(x+5)+' '+y(start[i])+'L'+(right-5)+' '+y(end[i])+'" class="mixed-known-leg"/>':'';
     const dot=known.dots[i]?'<circle cx="'+(right-5)+'" cy="'+y(levels[i])+'" r="4" class="mixed-known-dot"/>':'';
     return '<rect class="mixed-stage" x="'+x+'" y="0" width="'+Math.max(1,step-6)+'" height="'+o.height+'"/>'+image+dot+'<text class="mixed-stage-label" x="'+mid+'" y="'+(o.height-3)+'" text-anchor="middle">'+label+duration+'</text>';
    }).join('');
    for(const sel of ['.env-line','.env-drag-line','.env-axis','.env-guide','.env-octave-grid'])this.querySelector(sel).setAttribute('d','');
    this.querySelector('.env-octaves').innerHTML='';this.querySelector('.env-viewport-drag').style.pointerEvents='none';
    for(const h of envelopeHandles){const el=this.querySelector('[data-handle='+h.id+']');el.style.display='none';el.setAttribute('aria-disabled','true');}
    this.querySelector('[data-scale]').textContent='Mixed values · individual stages (not time scaled)';
    return;
   }
   schematic.innerHTML='';const g=envelopeGeometry(this.env,o);
   this.querySelector('[data-plot-clip]').setAttribute('width',w);
   const visible=visibleEnvelopeLegs(o.mixedFields,g.held);const path=g.points.slice(1).map((p,i)=>visible.legs[i]?'M'+g.points[i].join(',')+'L'+p.join(','):'').join(' ');line.setAttribute('d',path);this.querySelector('.env-drag-line').setAttribute('d',path);this.querySelector('.env-axis').setAttribute('d',g.axis);
   const backdrop=this.querySelector('.env-viewport-drag');backdrop.setAttribute('width',w);backdrop.style.pointerEvents=o.log?'all':'none';
   let grid='',labels='';if(o.log){grid='M0 0V'+o.height;const lo=Math.max(o.octaveMin,Math.ceil(o.viewport-o.scale/2)),hi=Math.min(o.octaveMax,Math.floor(o.viewport+o.scale/2)),step=[1,2,4,6,12].find(n=>n*this.querySelector('svg').getBoundingClientRect().height/o.scale>=15)??12;for(let i=Math.ceil(lo/step)*step;i<=hi;i+=step){const y=levelY(2**i,o);grid+='M-3 '+y+'H'+w;labels+='<text x="-6" y="'+(y+3)+'" text-anchor="end">'+(i>0?'+':'')+i+'</text>';}}
   this.querySelector('.env-octave-grid').setAttribute('d',grid);this.querySelector('.env-octaves').innerHTML=labels;
   const points=[{x:g.start,y:g.startY},{x:g.x,y:g.y},{x:g.s,y:g.y},{x:g.end,y:g.endY}],placed=separateEnvelopeHandles(points.map(p=>({...p,y:clamp(p.y,0,o.height)})),w,o.height);let guide='';
   envelopeHandles.forEach((h,i)=>{const el=this.querySelector('[data-handle='+h.id+']'),p={...points[i],y:clamp(points[i].y,0,o.height)},q=placed[i];el.style.display=visible.handles[i]?'':'none';if(!visible.handles[i])return;el.setAttribute('cx',q.x);el.setAttribute('cy',q.y);el.setAttribute('aria-disabled',String(this.disabled));if(p.x!==q.x||p.y!==q.y)guide+='M'+p.x+' '+p.y+'L'+q.x+' '+q.y;});
   this.querySelector('.env-guide').setAttribute('d',guide);
   this.querySelector('[data-handle=duration]').classList.toggle('env-held-end',g.held);
   if(o.log){const display=document.getElementById('freq-scale');if(display){display.textContent=String(this.requestedScale??scaleConfig.default);const unit=document.getElementById('freq-scale-unit');if(unit)unit.textContent=this.scale>(this.requestedScale??scaleConfig.default)?'Auto '+this.scale+' oct':'oct';display.title='Minimum visible octave span; auto-fit never exceeds 10 octaves';}}
   this.querySelector('[data-scale]').textContent=o.mixed?'Mixed values · omitted legs':g.held?'∞':Number(g.actual.toFixed(3))+' s';this.spinners.forEach(s=>s.refresh());for(const [id,field] of [['sustain','sustain'],['duration','release']])this.querySelector('[data-handle='+id+']').setAttribute('aria-valuetext',this.env[field]===null?'Infinite':this.env[field]+' seconds');
  }
 });
}
