/** Canonical three-level envelope. The old polarity is read only at the
 * compatibility boundary; it is never emitted in a current envelope. */
export function envelopeShape(raw){
 const {negative,...e}=raw;
 if(Number.isFinite(e.startLevel)&&Number.isFinite(e.endLevel))return e;
 const level=Number.isFinite(e.level)?e.level:1;
 return {...e,startLevel:negative?level:0,level:negative?0:level,endLevel:negative?level:0};
}
/** Translate legacy exact polarity random templates to matching targets.
 * Unspecified/random polarity becomes independent endpoint randomization. */
/** @param {Record<string,any>} [raw] */
export function migrateEnvelopeTemplate(raw={}){
 const {negative,...fields}=raw;
 if(!negative)return fields;
 if(negative.percent===100){
  const level=fields.level??{value:1,percent:0},zero={value:0,percent:100};
  return negative.value?{...fields,startLevel:{...level},level:zero,endLevel:{...level}}:{...fields,startLevel:zero,endLevel:{...zero}};
 }
 return fields;
}
