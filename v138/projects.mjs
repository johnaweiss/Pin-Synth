import {clone,exportHeader,decodeBundle} from './model.mjs';
import {modulationDemoSequenceBundle} from './modulation-demos.mjs';

// A project's name is independent of its patch and sequence names.
// Workspace drafts and unsupported legacy data are local-only; exports
// contain the saved libraries, with their original internal references.
export function uniqueProjectName(name,records){
 const base=String(name||'Project').trim().slice(0,80)||'Project';
 const used=new Set(records.map(p=>p.name.toLocaleLowerCase()));
 if(!used.has(base.toLocaleLowerCase()))return base;
 for(let n=2;;n++){const suffix=' '+n,candidate=base.slice(0,80-suffix.length)+suffix;if(!used.has(candidate.toLocaleLowerCase()))return candidate;}
}
export function projectRecord(name,patches=[],sequences=[],createdAt=Date.now()){
 return {name,createdAt,patches:clone(patches),sequences:clone(sequences)};
}
export function factoryDemoProject(){
 const {patches,sequences}=modulationDemoSequenceBundle();
 return projectRecord('Demo',patches,sequences);
}
export function projectExport(records){
 const project=p=>({name:p.name,createdAt:p.createdAt,patches:clone(p.patches),sequences:clone(p.sequences)});
 if(records.length===1)return {...exportHeader('project','current'),...project(records[0])};
 return {...exportHeader('projects','all'),projects:records.map(project)};
}
export function decodeProjects(data){
 const single=data?.kind==='project'&&data.scope==='current',multiple=data?.kind==='projects'&&data.scope==='all';
 if(!single&&!multiple)throw Error('Not a project JSON export.');
 const records=single?[data]:data.projects;
 if(!Array.isArray(records)||!records.length)throw Error('No projects in file.');
 return records.map(p=>{
  if(typeof p?.name!=='string'||!p.name.trim()||p.name.length>80)throw Error('Invalid project name.');
  // Reuse the existing patch/sequence format validation without importing
  // individual members into the currently active library.
  decodeBundle({...data,kind:'sequences',scope:'all',patches:p.patches,sequences:p.sequences},'sequences');
  return projectRecord(p.name.trim(),p.patches,p.sequences,Number.isFinite(p.createdAt)?p.createdAt:Date.now());
 });
}
