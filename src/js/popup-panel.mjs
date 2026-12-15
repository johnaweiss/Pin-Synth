// Reusable floating panel: drag only its designated grip so sliders,
// scrolling, controls, and ordinary taps remain native.
export function popupOffset(rect,bounds,dx,dy){
 const clamp=(v,min,max)=>Math.max(min,Math.min(Math.max(min,max),v));
 return {
  x:clamp(dx,bounds.left-rect.left,bounds.right-rect.right),
  y:clamp(dy,bounds.top-rect.top,bounds.bottom-rect.bottom)
 };
}
// All panels share the main-menu chrome. Titles and other content are
// optional and remain below the move-only top grip. No panel may supply
// its own close button or put a resize affordance in the move grip.
const popupCloses=new WeakMap();
export function mountPopupClose(panel,{doc=panel.ownerDocument??globalThis.document}={}){
 if(popupCloses.has(panel))return popupCloses.get(panel);
 const container=panel.querySelector(':scope > form')??panel;
 const header=container.querySelector(':scope > .popup-header');
 const handle=doc.createElement('div');handle.className='popup-grip';handle.title='Drag to move panel';handle.append(doc.createElement('span'));
 const button=doc.createElement('button');button.type='button';button.className='popup-close';button.textContent='×';
 const id=header?.getAttribute?.('data-popup-close-id'),label=header?.getAttribute?.('data-popup-close-label')??'Close panel';
 if(id)button.id=id;button.setAttribute('aria-label',label);handle.append(button);
 container.prepend(handle);
 if(header&&!header.children.length&&!header.textContent.trim())header.remove();
 const result={header,button,handle};popupCloses.set(panel,result);return result;
}
// Single shared structural component. Only anchoring, contents and minimum
// achievable height are supplied by console-specific code.
export function mountPopupChrome(panel,{resizable=false,doc=panel.ownerDocument}={}){
 const container=panel.querySelector(':scope > form')??panel;
 const {handle,button:closeButton}=mountPopupClose(panel,{doc});
 let resizeBottom=null;
 if(resizable){
  resizeBottom=doc.createElement('div');resizeBottom.className='popup-resize-bottom';
  resizeBottom.title='Drag vertically to resize panel';resizeBottom.setAttribute('aria-hidden','true');
  resizeBottom.append(doc.createElement('span'));
  const icon=doc.createElement('div');icon.className='popup-resize-icon';icon.textContent='↕';resizeBottom.append(icon);container.append(resizeBottom);
 }
 panel.classList.add('popup-panel');if(resizable)panel.classList.add('popup-resizable');
 return {handle,resizeBottom,closeButton};
}
export function bindPopupPanel(panel,{close,closeButton,triggers=()=>[],modal=false,dialog=modal,dismissOutside=true,resizable=false,resizeContent=null,resizeMinimum=()=>null,minHeight=210,host=globalThis.window,doc=globalThis.document}={}){
 if(!panel)return;
 const {handle,resizeBottom,closeButton:sharedClose}=mountPopupChrome(panel,{resizable,doc});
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
  const p=popupOffset(r,bounds(),dx,dy);
  if(!p.x&&!p.y)return;
  x+=p.x;y+=p.y;
  panel.style.setProperty('--popup-offset',x+'px '+y+'px');
 }
 handle.addEventListener('pointerdown',e=>{
  if(e.button!==0||drag||resize||sharedClose.contains?.(e.target)||!visible())return;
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
 // The bottom grip alone resizes; keep the top edge stable.
 if(resizeBottom){
  const grip=resizeBottom;
  grip.addEventListener('pointerdown',e=>{
   if(e.button!==0||drag||resize||!visible())return;
   e.stopPropagation();e.preventDefault();
   const r=panel.getBoundingClientRect();resize={id:e.pointerId,grabY:e.clientY,height:r.height,top:r.top};
   grip.setPointerCapture?.(e.pointerId);panel.classList.add('popup-resizing');
  });
  grip.addEventListener('pointermove',e=>{
   if(resize?.id!==e.pointerId)return;
   const {min,max}=heightLimits();
   const height=Math.max(min,Math.min(max,resize.height+e.clientY-resize.grabY));
   setHeight(height);
   const r=panel.getBoundingClientRect();move(0,resize.top-r.top);
   e.stopPropagation();e.preventDefault();
  });
  const endResize=e=>{if(resize?.id!==e.pointerId)return;resize=null;panel.classList.remove('popup-resizing');};
  for(const event of ['pointerup','pointercancel','lostpointercapture'])grip.addEventListener(event,endResize);
 }
 const recheck=()=>{
  if(!visible()||!panel.getBoundingClientRect().width)return;
  if(resizeContent&&requestedHeight!==null){const {min,max}=heightLimits();const next=Math.max(min,Math.min(max,requestedHeight));if(next!==requestedHeight)setHeight(next);}
  if(resizeBottom||x||y)move(0,0);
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
