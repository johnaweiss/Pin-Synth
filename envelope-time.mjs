/** One budget for delay + attack + finite release. Hold remains infinite. */
export const MAX_ENVELOPE_SECONDS=20;
/** @param {any} env @param {number} [max] @param {string[]|null} [changed] */
export function limitEnvelopeDuration(env,max=MAX_ENVELOPE_SECONDS,changed=null){
 const e={...env,sustain:env.sustain===null?null:Math.max(0,Number.isFinite(env.sustain)?env.sustain:0)};const keys=['delay','attack',...(e.sustain===null?[]:['sustain']),...(e.release===null?[]:['release'])];
 for(const key of keys)e[key]=Math.max(0,Number.isFinite(e[key])?e[key]:0);
 const total=keys.reduce((s,k)=>s+e[k],0);
 if(total<=max+1e-9)return e;
 let adjustable=changed?keys.filter(k=>changed.includes(k)):keys;
 let fixed=keys.filter(k=>!adjustable.includes(k)).reduce((s,k)=>s+e[k],0);
 if(fixed>max||!adjustable.length){adjustable=keys;fixed=0;}
 const budget=Math.max(0,max-fixed),sum=adjustable.reduce((s,k)=>s+e[k],0);
 for(const key of adjustable)e[key]=sum>0?Math.floor(e[key]*budget/sum*100+1e-8)/100:0;
 return e;
}
