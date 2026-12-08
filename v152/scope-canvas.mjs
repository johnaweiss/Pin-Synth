// Canvas backing resolution is a test condition, not a signal algorithm.
const pixelRatios=new WeakMap();
export function resizeScopeCanvas(canvas,ratio=globalThis.devicePixelRatio||1,resolution=null){
 // Native follows the device. Fixed test resolutions use actual backing pixels
 // without changing the canvas's CSS size or audio sample rate.
 const scale=resolution?1:Math.max(1,ratio),w=resolution?resolution[0]:Math.max(1,Math.round(canvas.clientWidth*scale)),h=resolution?resolution[1]:Math.max(1,Math.round(canvas.clientHeight*scale));
 if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
 if(pixelRatios.get(canvas)!==scale)pixelRatios.set(canvas,scale);
}
export function scopePixelRatio(g){return pixelRatios.get(g.canvas)??1;}
