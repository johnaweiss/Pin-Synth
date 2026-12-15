import {exportHeader,decodeBundle} from './model.mjs';
import {modulationDemoSequenceBundle} from './modulation-demos.mjs';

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
 const {_file,_unloaded,_summary,_libraryDirty,_id,_saved,_order,...payload}=p;return payload;
}
export function projectExport(records){
 if(records.length===1)return {...exportHeader('project','current'),...projectPayload(records[0])};
 return {...exportHeader('projects','all'),projects:records.map(projectPayload)};
}
export function validateProjectLibrary(p){
 decodeBundle({...exportHeader('sequences','all'),patches:p.patches,sequences:p.sequences},'sequences');
 return p;
}
export function summarizeProject(p,file=p._file){
 const names=new Set();
 for(const library of [p,p.draftProject].filter(Boolean))for(const key of ['patches','sequences','unsupportedPatches','unsupportedSequences'])for(const item of library[key]??[])if(typeof item?.name==='string')names.add(item.name);
 const library=p.draftProject??p;
 return {name:p.name,createdAt:p.createdAt,file,hasDraftProject:!!p.draftProject,patchCount:library.patches.length,sequenceCount:library.sequences.length,names:[...names]};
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
