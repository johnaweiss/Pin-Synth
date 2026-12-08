// Reusable floating panel: drag only its designated grip so sliders,
// scrolling, controls, and ordinary taps remain native.
export function popupOffset(rect,bounds,dx,dy){
 const clamp=(v,min,max)=>Math.max(min,Math.min(Math.max(min,max),v));
 return {
  x:clamp(dx,bounds.left-rect.left,bounds.right-rect.right),
  y:clamp(dy,bounds.top-rect.top,bounds.bottom-rect.bottom)
 };
}
// Every floating panel receives the same close control. The header may
// provide an accessible label and legacy ID, never its own button markup.
const popupCloses=new WeakMap();
export function mountPopupClose(panel,{doc=panel.ownerDocument??globalThis.document}={}){
 if(popupCloses.has(panel))return popupCloses.get(panel);
 const container=panel.querySelector(':scope > form')??panel;
 let header=container.querySelector(':scope > .popup-header');
 if(!header){header=doc.createElement('header');header.className='popup-header';container.prepend(header);}
 const button=doc.createElement('button');button.type='button';button.className='popup-close';button.textContent='×';
 const id=header.getAttribute?.('data-popup-close-id'),label=header.getAttribute?.('data-popup-close-label')??'Close panel';
 if(id)button.id=id;button.setAttribute('aria-label',label);header.append(button);
 const result={header,button};popupCloses.set(panel,result);return result;
}
// Single shared structural component. Only anchoring, contents and minimum
// achievable height are supplied by console-specific code.
export function mountPopupChrome(panel,{resizable=false,resizeFromTop=true,compactClose=false,doc=panel.ownerDocument}={}){
 const container=panel.querySelector(':scope > form')??panel;
 const make=(className,title,content)=>{
  const element=doc.createElement('div');element.className=className;
  element.title=title;element.setAttribute('aria-hidden','true');
  if(content==='bar')element.append(doc.createElement('span'));else element.textContent=content;
  return element;
 };
 const {header,button:closeButton}=mountPopupClose(panel,{doc});
 const handle=make('popup-grip','Drag to move panel','bar');
 if(compactClose){handle.classList.add('popup-grip-with-close');handle.removeAttribute?.('aria-hidden');handle.append(closeButton);header.remove?.();}
 const resizeTop=resizable&&resizeFromTop?make('popup-resize-top','Drag vertically to resize panel','↕'):null;
 const resizeBottom=resizable?make('popup-resize-bottom','Drag vertically to resize panel','bar'):null;
 if(resizeTop)handle.append(resizeTop);
 if(resizeBottom&&!resizeFromTop)resizeBottom.append(make('popup-resize-icon','Drag vertically to resize panel','↕'));
 container.prepend(handle);if(resizeBottom)container.append(resizeBottom);
 panel.classList.add('popup-panel');if(resizable)panel.classList.add('popup-resizable');
 return {handle,resizeTop,resizeBottom,closeButton};
}
export function bindPopupPanel(panel,{close,closeButton,triggers=()=>[],modal=false,dialog=modal,dismissOutside=true,resizable=false,resizeFromTop=true,compactClose=false,resizeContent=null,resizeMinimum=()=>null,minHeight=210,host=globalThis.window,doc=globalThis.document}={}){
 if(!panel)return;
 const {handle,resizeTop,resizeBottom,closeButton:sharedClose}=mountPopupChrome(panel,{resizable,resizeFromTop,compactClose,doc});
 const dismiss=close??(()=>{if(dialog)panel.close?.('cancel');else panel.hidden=true;});
 resizeContent?.classList.add('popup-scroll-content');
 if(closeButton!==false)(closeButton??sharedClose).addEventListener('click',dismiss);
 let x=0,y=0,drag=null,resize=null,requestedHeight=null;
 const visible=()=>dialog?panel.open:!panel.hidden;
 if(dialog&&!modal)panel.classList.add('modeless');
 const margin=Number.parseFloat(host?.getComputedStyle?.(panel)?.getPropertyValue('--popup-viewport-margin'))||4;
 const bounds=()=>{
  const v=host?.visualViewport;
  return {left:(v?.offsetLeft??0)+margin,top:(v?.offsetTop??0)+margin,right:(v?.offsetLeft??0)+(v?.width??host?.innerWidth??0)-margin,bottom:(v?.offsetTop??0)+(v?.height??host?.innerHeight??0)-margin};
 };
 function move(dx,dy){
  const r=panel.getBoundingClientRect();
  const p=popupOffset(r,bounds(),dx,dy);x+=p.x;y+=p.y;
  panel.style.setProperty('--popup-offset',x+'px '+y+'px');
 }
 handle.addEventListener('pointerdown',e=>{
  if(e.button!==0||drag||resize||e.target===resizeTop||sharedClose.contains?.(e.target)||!visible())return;
  drag={id:e.pointerId,x:e.clientX,y:e.clientY};
  handle.setPointerCapture?.(e.pointerId);panel.classList.add('popup-dragging');
  e.preventDefault();
 });
 handle.addEventListener('pointermove',e=>{
  if(drag?.id!==e.pointerId)return;
  move(e.clientX-drag.x,e.clientY-drag.y);
  drag.x=e.clientX;drag.y=e.clientY;e.preventDefault();
 });
 const end=e=>{if(drag?.id!==e.pointerId)return;drag=null;panel.classList.remove('popup-dragging');};
 for(const event of ['pointerup','pointercancel','lostpointercapture'])handle.addEventListener(event,end);
 // Measure the actual item ends, not scrollHeight (which can count empty space).
 function heightLimits(){
  const b=bounds();let max=Math.max(1,b.bottom-b.top),min=minHeight;
  if(resizeContent){
   const r=panel.getBoundingClientRect(),c=resizeContent.getBoundingClientRect(),chrome=r.height-c.height;
   const endOf=item=>item.getBoundingClientRect().bottom-c.top+(resizeContent.scrollTop||0);
   const items=[...resizeContent.children].filter(item=>item.getBoundingClientRect().height>0);
   if(items.length)max=Math.min(max,Math.ceil(chrome+Math.max(...items.map(endOf))));
   const minimum=resizeMinimum();if(minimum&&minimum.getBoundingClientRect().height>0)min=Math.ceil(chrome+endOf(minimum));
  }
  max=Math.max(1,max);return {max,min:Math.max(1,Math.min(min,max))};
 }
 function setHeight(height){
  requestedHeight=height;panel.classList.add('popup-resized');panel.style.setProperty('--popup-height',height+'px');
 }
 // Optional vertical resizing uses the selected edges; keep the opposite edge
 // stable despite the panel's CSS anchor, then constrain to the viewport.
 for(const [grip,edge] of [[resizeTop,-1],[resizeBottom,1]])if(grip){
  grip.addEventListener('pointerdown',e=>{
   if(e.button!==0||drag||resize||!visible())return;
   e.stopPropagation();e.preventDefault();
   const r=panel.getBoundingClientRect();resize={id:e.pointerId,edge,grabY:e.clientY,height:r.height,top:r.top,bottom:r.bottom};
   grip.setPointerCapture?.(e.pointerId);panel.classList.add('popup-resizing');
  });
  grip.addEventListener('pointermove',e=>{
   if(resize?.id!==e.pointerId||resize.edge!==edge)return;
   const {min,max}=heightLimits();
   const height=Math.max(min,Math.min(max,resize.height+edge*(e.clientY-resize.grabY)));
   setHeight(height);
   const r=panel.getBoundingClientRect();move(0,edge===1?resize.top-r.top:resize.bottom-r.bottom);
   e.stopPropagation();e.preventDefault();
  });
  const endResize=e=>{if(resize?.id!==e.pointerId)return;resize=null;panel.classList.remove('popup-resizing');};
  for(const event of ['pointerup','pointercancel','lostpointercapture'])grip.addEventListener(event,endResize);
 }
 const recheck=()=>{
  if(!visible()||!panel.getBoundingClientRect().width)return;
  if(resizeContent&&requestedHeight!==null){const {min,max}=heightLimits();const next=Math.max(min,Math.min(max,requestedHeight));if(next!==requestedHeight)setHeight(next);}
  if(x||y||requestedHeight!==null)move(0,0);
 };
 host?.addEventListener?.('resize',recheck);host?.visualViewport?.addEventListener?.('resize',recheck);
 if(typeof MutationObserver!=='undefined'){
  const observer=new MutationObserver(()=>host?.requestAnimationFrame?.(recheck));
  observer.observe(panel,{attributes:true,attributeFilter:['open','hidden']});
  if(resizeContent)observer.observe(resizeContent,{subtree:true,attributes:true,attributeFilter:['hidden'],childList:true,characterData:true});
 }
 const outside=e=>{
  if(!visible()||drag||resize)return;
  if(modal){
   if(e.target!==panel)return;
   const r=panel.getBoundingClientRect();
   if(e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom)return;
  }else if(panel.contains?.(e.target)||triggers().some(t=>t&&(t===e.target||t.contains?.(e.target))))return;
  dismiss();
 };
 if(dismissOutside){if(modal)panel.addEventListener('pointerdown',outside);
 else doc?.addEventListener?.('pointerdown',outside);}
}
