// Reusable floating panel: drag only its designated grip so sliders,
// scrolling, controls, and ordinary taps remain native.
export function popupOffset(rect,bounds,dx,dy){
 const clamp=(v,min,max)=>Math.max(min,Math.min(Math.max(min,max),v));
 return {
  x:clamp(dx,bounds.left-rect.left,bounds.right-rect.right),
  y:clamp(dy,bounds.top-rect.top,bounds.bottom-rect.bottom)
 };
}
// Single shared structural component. Only anchoring, contents and minimum
// achievable height are supplied by console-specific code.
export function mountPopupChrome(panel,{resizable=false,doc=panel.ownerDocument}={}){
 const container=panel.querySelector(':scope > form')??panel;
 const make=(className,title,content)=>{
  const element=doc.createElement('div');element.className=className;
  element.title=title;element.setAttribute('aria-hidden','true');
  if(content==='bar')element.append(doc.createElement('span'));else element.textContent=content;
  return element;
 };
 const handle=make('popup-grip','Drag to move panel','bar');
 const resizeTop=resizable?make('popup-resize-top','Drag vertically to resize panel','↕'):null;
 const resizeBottom=resizable?make('popup-resize-bottom','Drag vertically to resize panel','bar'):null;
 if(resizeTop)handle.append(resizeTop);
 container.prepend(handle);if(resizeBottom)container.append(resizeBottom);
 panel.classList.add('popup-panel');if(resizable)panel.classList.add('popup-resizable');
 return {handle,resizeTop,resizeBottom};
}
export function bindPopupPanel(panel,{close,triggers=()=>[],modal=false,dialog=modal,dismissOutside=true,resizable=false,minHeight=210,host=globalThis.window,doc=globalThis.document}={}){
 if(!panel)return;
 const {handle,resizeTop,resizeBottom}=mountPopupChrome(panel,{resizable,doc});
 let x=0,y=0,drag=null,resize=null;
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
  if(e.button!==0||drag||resize||e.target===resizeTop||!visible())return;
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
 // Optional vertical resizing uses both edges; keep the opposite edge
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
   const b=bounds(),max=Math.max(1,b.bottom-b.top),min=Math.min(minHeight,max);
   const height=Math.max(min,Math.min(max,resize.height+edge*(e.clientY-resize.grabY)));
   panel.classList.add('popup-resized');panel.style.setProperty('--popup-height',height+'px');
   const r=panel.getBoundingClientRect();move(0,edge===1?resize.top-r.top:resize.bottom-r.bottom);
   e.stopPropagation();e.preventDefault();
  });
  const endResize=e=>{if(resize?.id!==e.pointerId)return;resize=null;panel.classList.remove('popup-resizing');};
  for(const event of ['pointerup','pointercancel','lostpointercapture'])grip.addEventListener(event,endResize);
 }
 const recheck=()=>{if(visible()&&(x||y)&&panel.getBoundingClientRect().width)move(0,0);};
 host?.addEventListener?.('resize',recheck);host?.visualViewport?.addEventListener?.('resize',recheck);
 if(typeof MutationObserver!=='undefined')new MutationObserver(()=>host?.requestAnimationFrame?.(recheck)).observe(panel,{attributes:true,attributeFilter:['open','hidden']});
 const outside=e=>{
  if(!visible()||drag||resize)return;
  if(modal){
   if(e.target!==panel)return;
   const r=panel.getBoundingClientRect();
   if(e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom)return;
  }else if(panel.contains?.(e.target)||triggers().some(t=>t&&(t===e.target||t.contains?.(e.target))))return;
  close?.();
 };
 if(dismissOutside){if(modal)panel.addEventListener('pointerdown',outside);
 else doc?.addEventListener?.('pointerdown',outside);}
}
