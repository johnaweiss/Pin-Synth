/** Small pure helpers shared by patch and sequence libraries. */
const canonical=s=>s.toLowerCase();
/** @template T @param {T[]} items @param {(item:T)=>string} getName @param {string} query */
export function literalFilter(items,getName,query){
 const needle=canonical(query),parts=needle.split('*');
 if(parts.length===1)return items.filter(item=>canonical(getName(item)).includes(needle));
 // Earliest available match is sufficient for an unanchored substring.
 // No regexp/backtracking: consecutive wildcards each consume a character.
 return items.filter(item=>{
  const name=canonical(getName(item));let cursor=0;
  for(let i=0;i<parts.length;i++){
   if(i){if(cursor>=name.length)return false;cursor+=name.codePointAt(cursor)>0xffff?2:1;}
   const at=name.indexOf(parts[i],cursor);if(at<0)return false;cursor=at+parts[i].length;
  }
  return true;
 });
}
/** @template T @param {T[]} items @param {(item:T)=>number|undefined} date */
export function newestFirst(items,date){
 return items.map((item,index)=>({item,index,date:date(item)??0})).sort((a,b)=>b.date-a.date||b.index-a.index).map(x=>x.item);
}
/** No imported item overwrites or aliases an existing item. Names are reserved as a batch.
 * @param {{name:string}[]} incoming @param {{name:string}[]} existing */
export function planAppendNames(incoming,existing){
 const used=new Set(existing.map(x=>canonical(x.name))),reserved=new Set(incoming.map(x=>canonical(x.name))),conflicts=[];
 const names=new Map();
 for(const item of incoming){
  let name=item.name;
  if(used.has(canonical(name))){
   for(let n=2;;n++){const suffix=' ('+n+')',candidate=name.slice(0,80-suffix.length)+suffix;
    if(!used.has(canonical(candidate))&&!reserved.has(canonical(candidate))){name=candidate;break;}
   }
   conflicts.push({from:item.name,to:name});
  }
  used.add(canonical(name));names.set(item.name,name);
 }
 return {names,conflicts};
}
/** @param {any} a @param {Set<string>} deleted */
export function sequenceUsesDeleted(a,deleted){
 return a.steps.some(s=>deleted.has(s.patch)||deleted.has(s.fixedPatch)||deleted.has(s.resumePatch)||Object.keys(s.drafts??{}).some(v=>deleted.has(v))||s.randomGroup?.some(v=>deleted.has(v)))
  ||Object.keys(a.voiceDrafts??{}).some(v=>deleted.has(v));
}
/** Drop deleted patches from Random Groups, fixed patches and drafts. A step's own patch and
 * resume patch stay (shown as Missing Patch), and a Random step stays Random. Solo is dropped
 * where it is no longer available: its patch is deleted, or it is Random with no patch left.
 * @param {any} a @param {Set<string>} deleted @param {number} remaining saved patches left */
export function dropDeletedReferences(a,deleted,remaining){
 let changed=false;
 const steps=a.steps.map(s=>{
  const next={...s};
  if(deleted.has(next.fixedPatch))delete next.fixedPatch;
  if(next.drafts){next.drafts=Object.fromEntries(Object.entries(next.drafts).filter(([voice])=>!deleted.has(voice)));if(!Object.keys(next.drafts).length)delete next.drafts;}
  if(next.randomGroup?.some(v=>deleted.has(v))){
   next.randomGroup=next.randomGroup.filter(v=>!deleted.has(v));
   // An emptied group means all saved patches.
   if(!next.randomGroup.length)delete next.randomGroup;
  }
  if(next.playMode==='solo'&&(deleted.has(next.patch)||next.patch==='random'&&!next.randomGroup?.length&&!remaining))delete next.playMode;
  if(JSON.stringify(next)===JSON.stringify(s))return s;
  changed=true;return next;
 });
 const drafts=a.voiceDrafts??{},voiceDrafts=Object.fromEntries(Object.entries(drafts).filter(([v])=>!deleted.has(v)));
 if(Object.keys(drafts).length!==Object.keys(voiceDrafts).length)changed=true;
 return changed?{...a,steps,voiceDrafts}:a;
}
/** Restore reset settings, but preserve edits made since deletion.
 * @param {any} current @param {any} before @param {any} after */
export function undoUnassignedSteps(current,before,after){
 // A dropped Solo counts as a deletion change; a Solo toggle since then is not an edit that blocks undo.
 const fields=['patch','fixedPatch','randomGroup'];
 const sig=s=>JSON.stringify(fields.map(k=>s[k])),changedSig=s=>JSON.stringify([...fields,'playMode'].map(k=>s[k]));
 const safe=current.steps.length===after.steps.length;
 const steps=safe?current.steps.map((step,i)=>{
  if(changedSig(before.steps[i])===changedSig(after.steps[i])||sig(step)!==sig(after.steps[i]))return step;
  if(JSON.stringify(step)===JSON.stringify(after.steps[i]))return {...before.steps[i]};
  const result={...step};
  for(const k of new Set([...Object.keys(before.steps[i]),...Object.keys(after.steps[i])])){
   if(JSON.stringify(step[k])!==JSON.stringify(after.steps[i][k]))continue;
   if(before.steps[i][k]===undefined)delete result[k];else result[k]=before.steps[i][k];
  }
  return result;
 }):current.steps;
 const voiceDrafts={...current.voiceDrafts};
 for(const [v,p] of Object.entries(before.voiceDrafts??{}))if(!Object.hasOwn(after.voiceDrafts??{},v)&&!Object.hasOwn(voiceDrafts,v))voiceDrafts[v]=p;
 return {...current,steps,voiceDrafts};
}


/** An explicit named-patch overwrite supersedes older sound snapshots of that
 * voice. Keep every step setting, assignment, and other voice's draft intact.
 * @param {any} arrangement @param {string} voice */
export function clearNamedPatchDrafts(arrangement,voice){
 let changed=false;
 const steps=arrangement.steps.map(step=>{
  if(!Object.hasOwn(step.drafts??{},voice))return step;
  const drafts={...step.drafts};delete drafts[voice];const next={...step};
  if(Object.keys(drafts).length)next.drafts=drafts;else delete next.drafts;
  changed=true;return next;
 });
 let voiceDrafts=arrangement.voiceDrafts;
 if(Object.hasOwn(voiceDrafts??{},voice)){voiceDrafts={...voiceDrafts};delete voiceDrafts[voice];changed=true;}
 return changed?{...arrangement,steps,voiceDrafts:voiceDrafts??{}}:arrangement;
}

/** Rename the reference, not its sound or other step settings. */
export function renamePatchReferences(a,oldName,newName){
 const before='saved:'+oldName,after='saved:'+newName;
 const voice=v=>v===before?after:v;
 const draftMap=drafts=>{
  if(!drafts||!Object.hasOwn(drafts,before))return drafts;
  return Object.fromEntries(Object.entries(drafts).map(([key,p])=>[voice(key),p?.name===oldName?{...p,name:newName}:p]));
 };
 let changed=false;
 const steps=a.steps.map(step=>{
  const next={...step};
  for(const k of ['patch','fixedPatch','resumePatch'])if(step[k]===before)next[k]=after;
  if(step.randomGroup?.includes(before))next.randomGroup=step.randomGroup.map(voice);
  if(step.drafts)next.drafts=draftMap(step.drafts);
  if(Object.keys(next).every(k=>next[k]===step[k]))return step;
  changed=true;return next;
 });
 const drafts=draftMap(a.voiceDrafts);
 return changed||drafts!==a.voiceDrafts?{...a,steps,...(a.voiceDrafts?{voiceDrafts:drafts}:{})}:a;
}
