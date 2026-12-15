import {exportHeader,decodeBundle} from './model.mjs';
import {modulationDemoSequenceBundle} from './modulation-demos.mjs';
import {newCodename} from './library-data.mjs';

// A project's name is independent of its patch and sequence names.
export function uniqueProjectName(name,records){
 const base=String(name||'Project').trim().slice(0,80)||'Project';
 const used=new Set(records.map(p=>p.name.toLocaleLowerCase()));
 if(!used.has(base.toLocaleLowerCase()))return base;
 for(let n=2;;n++){const suffix=' '+n,candidate=base.slice(0,80-suffix.length)+suffix;if(!used.has(candidate.toLocaleLowerCase()))return candidate;}
}
export function projectRecord(name,patches=[],sequences=[],createdAt=Date.now()){
 return {name,createdAt,patches:structuredClone(patches),sequences:structuredClone(sequences)};
}
export function factoryDemoProject(){
 const {patches,sequences}=modulationDemoSequenceBundle();
 const p=projectRecord('Demo',patches,sequences);p.workspace={state:{projectOutput:{wet:0,decay:.05,reverbUnlocked:true}}};return p;
}
export function projectPayload(p){
 // Keep the workspace, draft project library, history and unsupported data in the payload.
 const {_file,_unloaded,_summary,_libraryDirty,_id,_saved,_order,_objectNames,...payload}=p;return payload;
}
export function projectExport(records,{standaloneSequence=false}={}){
 const payloads=records.map(p=>{
  const included=standaloneSequence?new Set(p.patches.map(patch=>patch._id)):null;
  return mapProjectObjects(projectPayload(p),{label:portableLabels(p),included});
 });
 if(payloads.length===1)return {...exportHeader('project','current'),...payloads[0]};
 return {...exportHeader('projects','all'),projects:payloads};
}

const patchFields=new Set(['patch','fixedPatch','resumePatch']);
const patchLists=new Set(['patches','presets','unsupportedPatches']);
const sequenceLists=new Set(['sequences','savedSequences','unsupportedSequences']);
function objectKind(list,record){
 if(patchLists.has(list)||list==='saved'&&Array.isArray(record.pins))return 'patch';
 if(sequenceLists.has(list)||list==='affected'||list==='saved'&&record.sequence)return 'sequence';
 return null;
}

// Two identities can share a spelling after deletion and name reuse. Keep
// live names intact and qualify older names when the file needs both.
function portableLabels(p){
 const names=projectObjectNames(p),reserved=new Set(Object.values(names));
 const labels={patch:new Map(),sequence:new Map()},used={patch:new Set(),sequence:new Set()};
 function label(id,kind){
  const name=names[id];if(!name||!kind)return name;
  const assigned=labels[kind],taken=used[kind];
  if(assigned.has(id))return assigned.get(id);
  let value=name;
  for(let n=2;taken.has(value);n++){
   const suffix=' ('+n+')';value=name.slice(0,80-suffix.length)+suffix;
   if(reserved.has(value)){value=name;continue;}
  }
  taken.add(value);assigned.set(id,value);return value;
 }
 for(const library of [p.draftProject,p].filter(Boolean)){
  for(const item of library.patches??[])label(item._id,'patch');
  for(const item of library.sequences??[])label(item._id,'sequence');
 }
 return label;
}

// Projects carry the editor and its undo logs. Walk the same record shapes in
// storage and file exchange so selections, settings and undo references agree.
function mapProjectObjects(value,{label,identify,included,local=false}){
 const outgoing=!identify;
 const reference=(key,v)=>{
  if(typeof v!=='string'||!v)return v;
  if(key==='selectedSequence')return outgoing?label(v,'sequence')??'':identify('sequence',v);
  if(key==='workingPresetId'||key==='workingPresetName'||key==='selectedPresetId'||key==='selectedPresetName')
   return outgoing?label(v,'patch')??null:identify('patch',v);
  if(patchFields.has(key)&&v.startsWith('saved:')){
   const key=v.slice(6);
   if(!outgoing)return 'saved:'+identify('patch',key);
   return (included&&!included.has(key)?'missing:':'saved:')+(label(key,'patch')??'Missing Patch');
  }
  return v;
 };
 const names=outgoing?{workingPresetId:'workingPresetName',selectedPresetId:'selectedPresetName'}:{workingPresetName:'workingPresetId',selectedPresetName:'selectedPresetId'};
 const fieldName=key=>Object.hasOwn(names,key)?names[key]:key;
 function visit(record,list){
  if(!record||typeof record!=='object')return record;
  if(Array.isArray(record))return record.map(item=>visit(item,list));
  if(Object.getPrototypeOf(record)!==Object.prototype&&Object.getPrototypeOf(record)!==null)return record;
  const kind=objectKind(list,record);
  const result=Object.fromEntries(Object.entries(record).map(([key,v])=>{
   if(!local){
    if(key==='randomGroup'&&Array.isArray(v))return [key,v.map(voice=>reference('patch',voice))];
    if(key==='patchChanges'&&Array.isArray(v))return [key,v.map(([path,...prior])=>[
     path.map(fieldName),...prior.map(field=>reference(path.at(-1),field))
    ])];
    if(key==='value'&&record.field==='patch')return [key,reference('patch',v)];
   }
   return [local?key:fieldName(key),typeof v==='object'?visit(v,key):local?v:reference(key,v)];
  }));
  if(local){
   if(record._id&&typeof record.name==='string'&&!label)delete result.name;
   if(record._id&&label&&kind&&list!=='affected')result.name=label(record._id);
   return result;
  }
  if(outgoing&&record._id){
   delete result._id;
   result.name=label(record._id,kind)??record.name;
  }else if(!outgoing&&typeof record.name==='string'){
   if(kind)result._id=identify(kind,record.name);
  }
  return result;
 }
 return visit(value);
}

export function identifyProject(p){
 const identifiers=new Map(),objectNames={};
 const result=mapProjectObjects(p,{identify(kind,name){
  const key=kind+':'+name;
  if(!identifiers.has(key)){const id=newCodename();identifiers.set(key,id);objectNames[id]=name;}
  return identifiers.get(key);
 }});
 return {...result,_objectNames:objectNames};
}

export function projectObjectNames(p){
 const names={...p._summary?.objects,...p._objectNames};
 for(const library of [p,p.draftProject].filter(Boolean))for(const key of [...patchLists,...sequenceLists])
  for(const item of library[key]??[])if(item?._id&&typeof item.name==='string'&&!Object.hasOwn(names,item._id))names[item._id]=item.name;
 return names;
}

export function projectArchive(p){
 const {name,...data}=projectPayload(p);
 return {...exportHeader('project-storage','current'),...mapProjectObjects(data,{local:true})};
}

export function readProjectArchive(data,names){
 if(data?.kind!=='project-storage'||data.version!==1||!Array.isArray(data.patches)||!Array.isArray(data.sequences))throw Error('Invalid stored project archive.');
 const {format,version,applicationVersion,kind,scope,...payload}=data;
 return mapProjectObjects(payload,{local:true,label:id=>names[id]});
}

export function storageLibrary(items){
 return items.map(item=>{
  if(!item?._id)return item;
  const {name,...record}=item;return record;
 });
}

export function namedLibrary(items,names){
 return items.map(item=>item?._id&&Object.hasOwn(names,item._id)?{...item,name:names[item._id]}:item);
}

export function projectLibraryNames(p){
 const names=new Set();
 for(const library of [p,p.draftProject].filter(Boolean))for(const key of [...patchLists,...sequenceLists])
  for(const item of library[key]??[])if(typeof item?.name==='string')names.add(item.name);
 return [...names];
}
export function validateProjectLibrary(p){
 decodeBundle({...exportHeader('sequences','all'),patches:p.patches,sequences:p.sequences},'sequences');
 return p;
}
export function summarizeProject(p,file=p._file){
 const library=p.draftProject??p;
 const listed=new Set();
 for(const library of [p,p.draftProject].filter(Boolean))for(const key of [...patchLists,...sequenceLists])
  for(const item of library[key]??[])if(item?._id)listed.add(item._id);
 return {name:p.name,createdAt:p.createdAt,file,hasDraftProject:!!p.draftProject,patchCount:library.patches.length,sequenceCount:library.sequences.length,listed:[...listed],objects:projectObjectNames(p)};
}
export function decodeProjects(data){
 const single=data?.kind==='project'&&data.scope==='current',multiple=data?.kind==='projects'&&data.scope==='all';
 if(data?.format!=='patch-matrix-synth'||data.version!==1||!Number.isInteger(data.applicationVersion)||(!single&&!multiple))throw Error('Not a supported project export.');
 const records=single?[data]:data.projects;
 if(!Array.isArray(records)||!records.length)throw Error('No projects in file.');
 return records.map(p=>{
  if(!(single&&p?.name===null)&&(typeof p?.name!=='string'||!p.name.trim()||p.name.length>80))throw Error('Invalid project name.');
  if(Object.hasOwn(p,'draft'))throw Error('Project uses an incompatible draft project format.');
  validateProjectLibrary(p);
  if(Object.hasOwn(p,'draftProject'))validateProjectLibrary(p.draftProject);
  if(p.workspace){
   const w=p.workspace;if(typeof w!=='object'||!Array.isArray(w.history??[])||!Array.isArray(w.sequenceHistory??[])||!Array.isArray(w.projectHistory??[]))throw Error('Invalid workspace history.');
   if(Object.hasOwn(w.state??{},'current')||Object.hasOwn(w,'sequence'))throw Error('Project uses an incompatible draft workspace format.');
  }
  // Retain the full portable payload without re-encoding during recall.
  const {format,version,applicationVersion,kind,scope,...payload}=projectPayload(p);
  return {...payload,name:p.name===null?null:p.name.trim(),createdAt:Number.isFinite(p.createdAt)?p.createdAt:Date.now()};
 });
}
