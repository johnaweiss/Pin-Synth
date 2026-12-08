/** Independent finite stage limits; release alone may be infinite (null). */
export const MAX_ENVELOPE_LEG_SECONDS=60;
export function clampEnvelopeTimes(env,max=MAX_ENVELOPE_LEG_SECONDS){
 const e={...env};
 for(const key of ['delay','attack','sustain','release']){
  if(key==='release'&&e[key]===null)continue;
  e[key]=Math.max(0,Math.min(max,Number.isFinite(e[key])?e[key]:0));
 }
 return e;
}
export function envelopeDuration(e){return e.release===null?Infinity:e.delay+e.attack+e.sustain+e.release;}
