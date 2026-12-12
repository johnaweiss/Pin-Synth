import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {bindNumberSpinner} from '../src/js/ui-components.mjs';
import {parseIni,validPreset,validEnvelope,validSequenceItem,decodeBundle,generateEnvelope,APPLICATION_VERSION,exportHeader,scaleModulationRoutes,randomPatchRoutes} from '../src/js/model.mjs';
import {limitFrequencyEnvelope,frequencyEnvelopeLimits} from '../src/js/frequency-envelope.mjs';
import {clampEnvelopeTimes,envelopeDuration} from '../src/js/envelope-time.mjs';
import {envelopeGeometry,shiftFrequencyEnvelope,shiftEnvelopeLevels,visibleEnvelopeLegs,mixedEnvelopeIndicators,fitFrequencyViewport} from '../src/js/envelope-graph.mjs';
import {projectRecord,uniqueProjectName,factoryDemoProject,projectExport,decodeProjects} from '../src/js/projects.mjs';
import {modulationDemoBundle,modulationDemoSequenceBundle} from '../src/js/modulation-demos.mjs';
import {createTopology,topologyStamp} from '../src/js/topology-v103.mjs';
import {builtinNames,builtinProfiles,profileBundle,decodeProfileBundle} from '../src/js/envelope-profiles.mjs';
import {DiagnosticSession} from '../src/js/diagnostic-archive.mjs';
import {inflateRawSync} from 'node:zlib';

const config=parseIni(readFileSync(new URL('../src/config.ini',import.meta.url),'utf8'));
const t=createTopology(2,2),env={delay:0,attack:0,sustain:0,startLevel:0,level:1,release:1,endLevel:0,enabled:true};
let checks=0;
function check(condition,label){assert.ok(condition,label);checks++;console.log('PASS',label);}

// Import the actual editor's functions without booting its browser UI. This adapter
// is test-only; production has no test hooks or extra call path.
const appURL=new URL('../src/js/app.mjs',import.meta.url);
const appText=readFileSync(appURL,'utf8');
const appAdapter=appText.replace("const nameAllocator=createNameAllocator();","const nameAllocator={next:async(_names,count)=>Array.from({length:count},()=>['Amber','Reef','Grove','Fern','Moss','Iris','Cedar','Aspen','Birch','Willow','Spruce','Pine'][testNameIndex++]),reserveExisting:async()=>{}};let testNameIndex=0;").replace(/from\s+(['"])(\.\/[^'"]+)\1/g,(_m,q,p)=>'from '+q+new URL(p,appURL).href+q).replace(/\bboot\(\);\s*$/,`
export function testSequenceSpinners(c,tempoEl,pitchEl){
 const old=[globalThis.document,beginSequenceChange,finishSequenceChange,updateSequence,renderNoteStatus],edits=[],updates=[],completed=[];
 config=c;sequence={tempo:120,masterPitch:0};sequenceGesture=null;
 globalThis.document={getElementById:id=>id==='sequence-tempo'?tempoEl:pitchEl};
 beginSequenceChange=id=>{if(sequenceGesture!==id){edits.push({id,value:sequence[id]});sequenceGesture=id;}};
 finishSequenceChange=()=>{completed.push(sequenceGesture);sequenceGesture=null;};
 updateSequence=(defer,kind)=>updates.push({kind,tempo:sequence.tempo,pitch:sequence.masterPitch});
 renderNoteStatus=()=>{};
 setupSequenceNumberControls();
 return {edits,updates,completed,refresh:()=>{sequence.tempo=normalizeSequencePerformance({performanceData:{tempo:98.25}}).tempo;sequence.masterPitch=-7;renderSequenceNumberControls();},snapshot:()=>clone(sequence),cleanup:()=>{stopSequenceNumberControls();sequenceNumberControls.clear();sequence=null;[globalThis.document,beginSequenceChange,finishSequenceChange,updateSequence,renderNoteStatus]=old;}};
}
export async function testSequenceSave(){
 const picker={value:''},old=[globalThis.document,sequenceSnapshot,finishSliderEdit,persistSavedSequences,renderSequenceHistory,renderSavedSequences,savedSequences,sequenceHistory,sequenceGesture,presets,undoSerial];
 globalThis.document={getElementById:id=>picker};
 let tempo=120;sequenceSnapshot=()=>({performanceData:{tempo,mode:'forward'},steps:[{patch:'current',pitch:0}]});
 finishSliderEdit=persistSavedSequences=renderSequenceHistory=renderSavedSequences=()=>{};
 savedSequences=[];sequenceHistory=[];presets=[];sequenceGesture=null;
 try{
  const first=await saveSequence(),initial=clone(savedSequences),firstUndo=sequenceHistory.length;
  tempo=125;const overwritten=await saveSequence(),afterOverwrite=clone(savedSequences),overwriteUndo=clone(sequenceHistory.at(-1));
  const noChange=await saveSequence(),unchangedUndo=sequenceHistory.length;
  const newName=await saveSequence(true),afterSaveAs=clone(savedSequences),asUndo=clone(sequenceHistory.at(-1));
  return {first,initial,firstUndo,overwritten,afterOverwrite,overwriteUndo,noChange,unchangedUndo,newName,afterSaveAs,asUndo,selected:picker.value};
 }finally{[globalThis.document,sequenceSnapshot,finishSliderEdit,persistSavedSequences,renderSequenceHistory,renderSavedSequences,savedSequences,sequenceHistory,sequenceGesture,presets,undoSerial]=old;}
}
export function testReverbCaption(){
 const old=[globalThis.document,reverbUnlocked],elements=new Map();
 const el=id=>{if(!elements.has(id))elements.set(id,{setAttribute(){}});return elements.get(id);};
 globalThis.document={getElementById:el};
 try{
  reverbUnlocked=false;renderReverbMode();const locked=el('reverb-mode-description').hidden&&el('reverb-mode-description').textContent==='';
  reverbUnlocked=true;renderReverbMode();const unlocked=!el('reverb-mode-description').hidden&&el('reverb-mode-description').textContent.startsWith('Independent wet send');
  return {locked,unlocked};
 }finally{[globalThis.document,reverbUnlocked]=old;}
}
export function testMainMenu(){
 const old=[globalThis.document,switchPalette,renderDrawerClipboard,undoLatest,redoLatest,activePalette,paletteScreens];
 const elements=new Map(),actions=[],buttons=[];
 const el=id=>{if(!elements.has(id))elements.set(id,{id,hidden:true,attrs:{},dataset:{},listeners:{},getAttribute(k){return this.attrs[k];},setAttribute(k,v){this.attrs[k]=v;},addEventListener(k,f){this.listeners[k]=f;},click(){this.listeners.click?.();},show(){this.open=true;}});return elements.get(id);};
 const screens=[['projects-palette','Projects'],['matrix-palette','Patch matrix'],['sequencer-panel','Sequencer'],['output-palette','Output'],['future-palette','Future screen']].map(([id,label])=>{const screen=el(id);screen.setAttribute('aria-label',label);return screen;});
 el('instrument').querySelectorAll=()=>screens;el('global-screens-heading').after=(...items)=>buttons.push(...items);
 let n=0;globalThis.document={getElementById:el,documentElement:el('root'),createElement:()=>el('generated-'+n++),addEventListener(){}};
 switchPalette=id=>{actions.push(id);activePalette=id;};renderDrawerClipboard=()=>actions.push('refresh');undoLatest=()=>actions.push('undo');redoLatest=()=>actions.push('redo');
 try{
  setupGlobalMenu();const menu=el('global-menu'),toggle=el('global-menu-toggle');
  const generated=buttons.map(b=>b.dataset.screen).join(',')===screens.map(s=>s.id).join(',')&&buttons.at(-1).textContent==='Future screen';
  toggle.click();buttons[0].click();buttons[3].click();advancePalette(1);el('global-undo').click();el('global-redo').click();el('global-shortcuts').click();
  const persistent=!menu.hidden&&el('shortcut-dialog').open&&actions.includes('projects-palette')&&actions.includes('output-palette')&&actions.includes('future-palette')&&actions.includes('undo')&&actions.includes('redo');
  el('global-menu-close').click();const closed=menu.hidden&&toggle.attrs['aria-expanded']==='false';
  return {persistent,closed,generated};
 }finally{[globalThis.document,switchPalette,renderDrawerClipboard,undoLatest,redoLatest,activePalette,paletteScreens]=old;}
}
export async function testAddPanelRetention(){
 const old=[addQueue,setAddMenu,shutdownForEdit,clearStepSelection,stopEnvelopeGestures,beginPatchChange,resizeWorkingTopology,restorePreset,commitPatchChange,error];
 let closes=0,commits=0,failures=[],sizes=[];
 addQueue=Promise.resolve();setAddMenu=open=>{if(!open)closes++;};shutdownForEdit=async()=>{};clearStepSelection=stopEnvelopeGestures=()=>{};
 beginPatchChange=()=>({editor:{}});resizeWorkingTopology=(a,l)=>sizes.push([a,l]);restorePreset=()=>{};commitPatchChange=()=>commits++;error=message=>failures.push(message);
 try{
  const baseline=[topology.audioCount,topology.lfoCount];
  addInstrument(true);addInstrument(false);await addQueue;
  return closes===0&&commits===2&&failures.length===0&&sizes[0][0]===baseline[0]+1&&sizes[1][1]===baseline[1]+1;
 }finally{[addQueue,setAddMenu,shutdownForEdit,clearStepSelection,stopEnvelopeGestures,beginPatchChange,resizeWorkingTopology,restorePreset,commitPatchChange,error]=old;}
}
export function testPalettePersistence(){
 const elements=new Map();
 const el=id=>{if(!elements.has(id))elements.set(id,{id,hidden:false,query:'search',scrollTop:123,attrs:{},setAttribute(k,v){this.attrs[k]=v;}});return elements.get(id);};
 const old=[globalThis.document,activePalette,paletteScreens,seqMore,seqExplicitEdit,stepPaneIndex,seqSelected,stopEnvelopeGestures,finishSequenceChange,setAddMenu,clearPinDrag,cancelPointerDrag,stopDragScroll,clearStepPreview,syncMatrixControls,renderEnvelopeUI,renderAudioDiagnostics,renderSequenceView,syncSequenceRowSize,scheduleSequenceFollow,renderStepPane,renderSavedPatchList,closeSavedPatchList,closeSequenceMenu,closeStepPane];
 globalThis.document={getElementById:el};el('global-menu').hidden=true;
 paletteScreens=['projects-palette','matrix-palette','sequencer-panel','output-palette'].map(id=>({screen:el(id),button:el('menu-'+id)}));
 activePalette='matrix-palette';seqMore=true;seqExplicitEdit=false;stepPaneIndex=2;seqSelected=2;
 [stopEnvelopeGestures,finishSequenceChange,setAddMenu,clearPinDrag,cancelPointerDrag,stopDragScroll,clearStepPreview,syncMatrixControls,renderEnvelopeUI,renderAudioDiagnostics,renderSequenceView,syncSequenceRowSize,scheduleSequenceFollow,renderStepPane,renderSavedPatchList]=Array(15).fill(()=>{});
 const closeCalls=[];
 closeSavedPatchList=()=>{closeCalls.push('patch');el('saved-patch-pane').hidden=true;};
 closeSequenceMenu=()=>{closeCalls.push('sequence');el('sequence-more').hidden=true;seqMore=false;};
 closeStepPane=()=>{closeCalls.push('step');el('step-pane').hidden=true;stepPaneIndex=-1;};
 try{
  switchPalette('sequencer-panel');switchPalette('output-palette');switchPalette('matrix-palette');
  const preserved=['saved-patch-pane','sequence-more','step-pane'].every(id=>!el(id).hidden&&el(id).query==='search'&&el(id).scrollTop===123);
  const menu=el('menu-matrix-palette').attrs['aria-current']==='page'&&el('menu-output-palette').attrs['aria-current']==='false';
  el('saved-patch-pane').hidden=true;toggleSavedPatchList();
  return {preserved,menu,seqMore,stepPaneIndex,closeCalls};
 }finally{[globalThis.document,activePalette,paletteScreens,seqMore,seqExplicitEdit,stepPaneIndex,seqSelected,stopEnvelopeGestures,finishSequenceChange,setAddMenu,clearPinDrag,cancelPointerDrag,stopDragScroll,clearStepPreview,syncMatrixControls,renderEnvelopeUI,renderAudioDiagnostics,renderSequenceView,syncSequenceRowSize,scheduleSequenceFollow,renderStepPane,renderSavedPatchList,closeSavedPatchList,closeSequenceMenu,closeStepPane]=old;}
}
export function testPinMeterGate(){
 const old=[globalThis.document,activePalette,running,seqRunning,seqStarting,node,pinScopeView,pinMonitorState,soloPinKey],messages=[],attrs={};
 const key=pinKey(0,topology.output);cells.set(key,{setAttribute(k,v){attrs[k]=v;},getAttribute:k=>attrs[k],removeAttribute:k=>delete attrs[k]});pins.set(key,.8);
 globalThis.document={getElementById:()=>({open:false})};activePalette='matrix-palette';running=true;seqRunning=false;seqStarting=false;node={port:{postMessage:m=>messages.push(m)}};pinScopeView={};pinMonitorState=null;soloPinKey=null;
 try{
  syncPinInspection();acceptPinMeter([{key,peak:.8}]);const matrix=attrs['data-pin-level']==='8'&&messages.some(m=>m.type==='pin-meter-active'&&m.enabled);
  seqStarting=true;syncPinInspection();const noStart=!attrs['data-pin-level']&&messages.at(-1).type==='pin-meter-active'&&!messages.at(-1).enabled;
  seqStarting=false;seqRunning=true;acceptPinMeter([{key,peak:.9}]);const noSequence=!attrs['data-pin-level'];
  seqRunning=false;syncPinInspection();acceptPinMeter([{key,peak:.6}]);const resumed=attrs['data-pin-level']==='6'&&messages.at(-1).enabled;
  return {matrix,noStart,noSequence,resumed};
 }finally{clearPinMeter();pins.delete(key);cells.delete(key);[globalThis.document,activePalette,running,seqRunning,seqStarting,node,pinScopeView,pinMonitorState,soloPinKey]=old;}
}
export function testPinContextVisibility(){
 const old=[globalThis.document,globalThis.window,seqRunning,seqSelected,seqPreviewPending,newRandomMode,pinContextKey,pinEnvelopeClipboard,soloPinKey];
 const elements=new Map(),rect={left:20,bottom:50,width:180,height:145};
 const el=id=>{if(!elements.has(id))elements.set(id,{hidden:true,style:{setProperty(k,v){this[k]=v;}},getBoundingClientRect:()=>rect});return elements.get(id);};
 globalThis.document={getElementById:el};globalThis.window={innerWidth:500,innerHeight:350};
 seqRunning=false;seqSelected=-1;seqPreviewPending=false;newRandomMode=false;pinEnvelopeClipboard=null;soloPinKey=null;
 const a=pinKey(0,topology.output),b=pinKey(1,topology.output);pins.set(a,.65);cells.set(a,el('pin'));
 let prevented=0;const event={clientX:499,clientY:349,preventDefault(){prevented++;}};
 try{
  openPinContext(event,a);const menu=el('pin-context-menu');
  const visible=!menu.hidden&&pinContextKey===a&&el('pin-menu-solo').textContent==='Solo'&&el('pin-menu-delete').textContent==='Delete'&&el('pin-menu-paste-env').disabled&&el('pin-context-label').textContent.includes('OUT');
  const fits=menu.style['--pin-menu-x']==='316px'&&menu.style['--pin-menu-y']==='201px';
  closePinContext();openPinContext(event,b);const empty=menu.hidden&&prevented===1;
  newRandomMode=true;openPinContext(event,a);const template=!menu.hidden&&prevented===2;closePinContext();
  soloPinKey=a;openPinContext(event,a);const endSolo=!el('pin-menu-end-solo').hidden&&el('pin-menu-solo').textContent==='Show solo scope';closePinContext();
  newRandomMode=false;seqPreviewPending=true;openPinContext(event,a);const pending=menu.hidden&&prevented===3;
  return {visible,fits,empty,template,pending,endSolo};
 }finally{pins.delete(a);cells.delete(a);[globalThis.document,globalThis.window,seqRunning,seqSelected,seqPreviewPending,newRandomMode,pinContextKey,pinEnvelopeClipboard,soloPinKey]=old;}
}
export function testPinEnvelopeActions(c){
 const before=[config,sourceEnvs,seqSelected,seqRunning,seqPreviewPending,newRandomMode,selectedPin,selectedSource,selectedMaster,matrixAllMode,globalThis.confirm,stopEnvelopeGestures,beginPatchChange,commitPatchChange,updatePins,updateFrequencyUI,sendPatch,pinEnvelopeClipboard];
 config=c;seqSelected=-1;seqRunning=false;seqPreviewPending=false;newRandomMode=false;
 const a=pinKey(0,1),b=pinKey(3,topology.output),e={delay:2,attack:1,sustain:2,release:3,startLevel:.1,level:.5,endLevel:.2,enabled:true},f={...e,startLevel:.5,level:1,endLevel:2};
 sourceEnvs=topology.oscillators.map(()=>({...f,level:.75}));sourceEnvs[0]=normalizeEnvelope(f,'freq');
 cells.set(a,{});cells.set(b,{});pins.clear();pinMemory.clear();envelopeSettings.clear();
 setRouteGain(a,.8);setRouteGain(b,.2);setPinPan(b,.7);setPinEnvelope(a,e);setPinEnvelope(b,{...e,delay:0,level:.9});
 setPinSelection([a,b]);const grouped=pinContextTargets(b),originalGain=pins.get(b),originalPan=pinPan(b),originalFrequency=[...frequency];
 const oldEnvelope=clone(pinEnvelope(b));let transformed;
 globalThis.confirm=()=>false;
 stopEnvelopeGestures=beginPatchChange=commitPatchChange=updatePins=updateFrequencyUI=()=>{};
 sendPatch=(retrigger,transform)=>{const base={pins:pinArray(),sourceEnvs:clone(sourceEnvs),envelopes:[]};transformed=transform(base);};
 try{
  const copied=copyPinEnvelopes(a),rejected=pastePinEnvelopes([b]);
  const unchanged=JSON.stringify(oldEnvelope)===JSON.stringify(pinEnvelope(b));
  globalThis.confirm=()=>true;newRandomMode=true;const pasted=pastePinEnvelopes([b]);
  return {copied,rejected,unchanged,pasted,grouped,amp:pinEnvelope(b),freq:sourceEnvs[1],sourceFreq:sourceEnvs[0],gain:pins.get(b),pan:pinPan(b),originalGain,originalPan,frequency,originalFrequency,transformed};
 }finally{cells.delete(a);cells.delete(b);pins.clear();pinMemory.clear();envelopeSettings.clear();extraSelectedPins.clear();[config,sourceEnvs,seqSelected,seqRunning,seqPreviewPending,newRandomMode,selectedPin,selectedSource,selectedMaster,matrixAllMode,globalThis.confirm,stopEnvelopeGestures,beginPatchChange,commitPatchChange,updatePins,updateFrequencyUI,sendPatch,pinEnvelopeClipboard]=before;}
}
export function setTestState(c,kind,all,capped){
 config=c;matrixAllMode=all;selectedMaster=!all&&kind==='amp';selectedSource=!all&&kind==='freq'?0:null;selectedPin=null;newRandomMode=false;
 clearGlobalEnvelopeFields();pins.clear();envelopeSettings.clear();
 const e={delay:0,attack:0,sustain:0,startLevel:0,level:1,release:1,endLevel:0,enabled:true};
 sourceEnvs=frequencyKeys.map((_,i)=>({...e,release:capped&&i===0?20:1}));
 masterEnv={...e,release:capped?20:1};
 const a=pinKey(0,topology.output),b=pinKey(3,topology.output);
 pins.set(a,.5);pins.set(b,.5);envelopeSettings.set(a,{...e});envelopeSettings.set(b,{...e});
}
export function testNormalize(p,c){config=c;return normalizeNative(p);}
export function testActualModEdit(p,c,v){
 config=c;matrixAllMode=true;selectedMaster=false;selectedPin=null;selectedSource=null;seqSelected=-1;seqRunning=false;sequence=null;
 pins.clear();pinMemory.clear();envelopeSettings.clear();
 for(const q of p.pins){const k=pinKey(q.source,q.row);setRouteGain(k,q.gain,q.modulationRatio);setPinEnvelope(k,q.ampEnv);if(q.row===topology.output)setPinPan(k,q.pan);}
 sourceEnvs=clone(p.sourceEnvs);frequency=clone(p.frequency);masterEnv=clone(p.masterEnv);({volume,wet,decay}=p);
 const oldRead=updatePinReadout,oldSend=sendPatch;updatePinReadout=()=>{};sendPatch=()=>{};
 try{editPinGain(v);rememberConnected();return currentPreset(p.name);}
 finally{updatePinReadout=oldRead;sendPatch=oldSend;}
}
export async function testSequenceEdits(p,c,{scope='selected',assignment='saved:'+p.name,sourceSelected=false,playing=true,voice='saved:'+p.name,pick=false,staleCurrent=false,namedSession=false,exitMode=null}={}){
 config=c;seqSelected=0;seqEditingVoice=voice;seqExplicitEdit=true;seqPreviewPending=false;seqRunning=playing;seqActive=0;seqId=42;stepScope=scope;seqRange=null;seqMulti=null;reverbUnlocked=false;
 const other={...clone(p),name:'Other',pins:p.pins.map(q=>q.row===topology.output?{...q,source:3}:q)};
 presets=[clone(p),other];seqWorkingPatch=clone(p);sequence={steps:[{patch:assignment,pitch:5,volume:.42,softClip:false,randomPitch:true},{patch:'saved:Other',pitch:1},{patch:assignment,pitch:9}],voiceDrafts:{}};stepPaneIndex=0;stepPaneChoice=assignment;seqPaused=false;seqSentLibrary=null;namedStepEdit=null;workingPresetName=p.name;
 if(staleCurrent){sequence.steps[0].drafts={current:clone(other)};sequence.steps[2].drafts={current:clone(other),['saved:'+p.name]:clone(p)};}
 seqRandomVoices.clear();seqLastRandomNames.clear();seqLiveNote={voice,patch:clone(p),frequency:p.frequency};
 matrixAllMode=true;selectedMaster=false;selectedPin=null;selectedSource=sourceSelected?0:null;extraSelectedPins.clear();newRandomMode=false;
 pins.clear();pinMemory.clear();envelopeSettings.clear();
 for(const q of p.pins){const k=pinKey(q.source,q.row);setRouteGain(k,q.gain,q.modulationRatio);setPinEnvelope(k,q.ampEnv);if(q.row===topology.output)setPinPan(k,q.pan);}
 sourceEnvs=clone(p.sourceEnvs);frequency=clone(p.frequency);masterEnv=clone(p.masterEnv);({volume,wet,decay}=p);
 const messages=[],old=[updatePinReadout,renderPinPan,renderPinLabels,renderEnvelopeUI,stopEnvelopeGestures,beginPatchChange,commitPatchChange,deferSequenceSave,renderSequenceHistory,renderSequenceStepAssignment,renderStepPane,updatePins,updateFrequencyUI,renderOutput,updateSaveButton,updateStepSelectionUI,showMatrixContext,renderNoteStatus,updateBack,persistState,persistSequence,persistPresets,persistSavedSequences,renderPresets,showSavedPatchName,node];
 [updatePinReadout,renderPinPan,renderPinLabels,renderEnvelopeUI,stopEnvelopeGestures,deferSequenceSave,renderSequenceHistory,renderSequenceStepAssignment,renderStepPane,updatePins,updateFrequencyUI,renderOutput,updateSaveButton,updateStepSelectionUI,showMatrixContext,renderNoteStatus,updateBack,persistState,persistSequence,persistPresets,persistSavedSequences,renderPresets,showSavedPatchName]=Array(23).fill(()=>{});
 if(!namedSession&&!(pick&&voice!==null)){beginPatchChange=()=>{};commitPatchChange=()=>{};}
 node={port:{postMessage:m=>messages.push(clone(m))}};
 const oldConfirm=globalThis.confirm,alerts=[];
 try{
  const prior=clone(sequence.steps),working=clone(seqWorkingPatch);let selection;
  if(namedSession||pick&&voice!==null)beginNamedStepEdit(0,voice);
  if(pick){selectPreset(other);selection={prior,steps:clone(sequence.steps),working,afterWorking:clone(seqWorkingPatch),voice:seqEditingVoice,explicit:seqExplicitEdit,pane:stepPaneIndex,choice:stepPaneChoice};stepScope='selected';}
  editPinPan(.8);editPinGain(.13);randomEnvelopes();
  const editor=currentPreset(p.name),dirty=namedStepDirty(),preExit=clone(sequence.steps),preSaved=clone(presets),undoCount=namedStepEdit?.undo.length;
  let exit;
  if(exitMode){
   if(exitMode==='save')await savePreset();
   if(exitMode==='saveas')await savePreset(true);
   if(exitMode==='cancel'){globalThis.confirm=message=>{alerts.push(message);return false;};}
   else globalThis.confirm=message=>{alerts.push(message);return true;};
   exit=finishNamedStepEdit();
  }
  return {messages,drafts:clone(sequence.steps.map(s=>s.drafts??{})),shared:clone(seqWorkingPatch),steps:clone(sequence.steps),editor,selection,dirty,preExit,preSaved,undoCount,exit,alerts,presets:clone(presets),sessionActive:!!namedStepEdit,editorAfter:currentPreset(p.name),paneChoice:stepPaneChoice};
 }finally{
  globalThis.confirm=oldConfirm;
  [updatePinReadout,renderPinPan,renderPinLabels,renderEnvelopeUI,stopEnvelopeGestures,beginPatchChange,commitPatchChange,deferSequenceSave,renderSequenceHistory,renderSequenceStepAssignment,renderStepPane,updatePins,updateFrequencyUI,renderOutput,updateSaveButton,updateStepSelectionUI,showMatrixContext,renderNoteStatus,updateBack,persistState,persistSequence,persistPresets,persistSavedSequences,renderPresets,showSavedPatchName,node]=old;
  seqSelected=-1;seqRunning=false;seqExplicitEdit=false;seqEditingVoice=undefined;seqLiveNote=null;seqActive=-1;sequence=null;presets=[];stepPaneIndex=-1;stepPaneChoice=null;stepScope='selected';selectedSource=null;sequenceHistory=[];namedStepEdit=null;workingPresetName=null;
 }
}
export function testStepEditEligibility(p){
 const v='saved:'+p.name;presets=[p];sequence={steps:[{patch:'random',fixedPatch:v,playMode:'solo'},{patch:v},{patch:'current'},{patch:'mute',resumePatch:'random',fixedPatch:v}]};
 const result=[];for(let i=0;i<sequence.steps.length;i++){stepPaneIndex=i;stepPaneChoice=v;result.push(stepPaneEditVoice());}
 sequence=null;presets=[];stepPaneIndex=-1;stepPaneChoice=null;return result;
}
export async function testSaveOverwrite(p,c){
 config=c;const before=clone(p),voice='saved:'+p.name,step={pitch:5,volume:.42,patch:voice,drafts:{[voice]:clone(p)}};
 const old=[stopEnvelopeGestures,matrixSaveSnapshot,renderPresets,persistPresets,persistState,showSavedPatchName,persistSavedSequences,persistSequence,error];
 let notice='',message='';
 stopEnvelopeGestures=()=>{};matrixSaveSnapshot=name=>({...normalizeNative(p),name,centerScalePercent:22});renderPresets=persistPresets=persistState=persistSavedSequences=persistSequence=()=>{};showSavedPatchName=name=>notice=name;error=m=>message=m;
 seqSelected=-1;seqRunning=false;seqPreviewPending=false;reverbUnlocked=false;presets=[before];workingPresetName=p.name;
 sequence={steps:[clone(step)],voiceDrafts:{[voice]:clone(p)}};savedSequences=[{name:'Test sequence',sequence:clone(sequence)}];
 try{
  const success=await savePreset();const edited=clone(presets);const seq=clone(sequence);const saved=clone(savedSequences);
  workingPresetName=null;const noName=await savePreset();const afterNoName=presets.length,newName=workingPresetName;const saveAs=await savePreset(true);
  return {success,edited,seq,saved,notice,message,noName,afterNoName,newName,saveAs,afterNew:presets.length};
 }finally{
  [stopEnvelopeGestures,matrixSaveSnapshot,renderPresets,persistPresets,persistState,showSavedPatchName,persistSavedSequences,persistSequence,error]=old;
  sequence=null;presets=[];savedSequences=[];workingPresetName=null;
 }
}
export function testRandomEnabled(c){
 setTestState(c,'amp',true,false);
 sourceEnvs[0].enabled=false;masterEnv.enabled=false;
 const k=pinKey(0,topology.output);envelopeSettings.get(k).enabled=false;
 const second=pinKey(3,topology.output);
 const old=JSON.stringify([sourceEnvs.map(e=>e.enabled),masterEnv.enabled,pinEnvelope(k).enabled,pinEnvelope(second).enabled]);
 for(let i=0;i<20;i++)randomizeAllEnvelopes();
 const now=JSON.stringify([sourceEnvs.map(e=>e.enabled),masterEnv.enabled,pinEnvelope(k).enabled,pinEnvelope(second).enabled]);return old===now;
}

export function testExactPatchRedo(c){
 setTestState(c,'amp',true,false);seqSelected=-1;seqRunning=false;sequence=null;namedStepEdit=null;seqExplicitEdit=false;seqPreviewPending=false;reverbUnlocked=false;
 volume=c.outputVolume.default;wet=c.reverbMix.default;decay=c.reverbTail.default;frequency=frequencyKeys.map(k=>c[k].default);
 sourceEnvs=sourceEnvs.map(e=>normalizeEnvelope(e,'freq'));masterEnv=normalizeEnvelope(masterEnv,'master');for(const [k,e] of envelopeSettings)setPinEnvelope(k,e);
 pinMemory.clear();rememberConnected();history=[];patchRedo.length=0;sequenceRedo.length=0;
 for(let row=0;row<topology.ports.length;row++)for(let source=0;source<topology.sources.length;source++)if(topology.allowed(source,row))cells.set(pinKey(source,row),{});
 const old=[stopEnvelopeGestures,updatePins,updateFrequencyUI,renderOutput,renderEnvelopeUI,updateBack,updateSaveButton,persistState,sendPatch,node,Math.random];
 [stopEnvelopeGestures,updatePins,updateFrequencyUI,renderOutput,renderEnvelopeUI,updateBack,updateSaveButton,persistState,sendPatch]=Array(9).fill(()=>{});node=null;
 try{
  const signature=()=>JSON.stringify(currentPreset('History'),(k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(key=>[key,v[key]])):v);
  const original=signature();
  randomPatch();const first=signature();
  randomPatch();const second=signature();
  let n=0;Math.random=()=>{n++;throw Error('Redo must not generate randomness');};
  backPatch();const undoFirst=signature();
  backPatch();const undoOriginal=signature();
  redoPatch();const redoFirst=signature();
  redoPatch();const redoSecond=signature();
  backPatch();Math.random=old.at(-1);randomPatch();const branchCleared=!patchRedo.length&&!sequenceRedo.length;
  return {first,second,original,undoFirst,undoOriginal,redoFirst,redoSecond,n,branchCleared};
 }finally{[stopEnvelopeGestures,updatePins,updateFrequencyUI,renderOutput,renderEnvelopeUI,updateBack,updateSaveButton,persistState,sendPatch,node,Math.random]=old;cells.clear();history=[];patchRedo.length=0;sequenceRedo.length=0;}
}
export function testSequenceRedo(c){
 config=c;sequence={tempo:120,masterPitch:0,mode:'forward',playMode:'loop',voiceDrafts:{},steps:[{pitch:2,patch:'current'},{pitch:-3,patch:'mute'}]};seqRunning=false;seqSelected=-1;sequenceHistory=[];patchRedo.length=0;sequenceRedo.length=0;selectedRows.clear();
 const picker={value:''};const old=[globalThis.document,stopSequenceNumberControls,finishSliderEdit,renderSequenceHistory,renderSequenceNumberControls,syncSequenceConfig,renderNoteStatus,deferSequenceSave,persistSequence,renderRowActions,renderSequenceStepAssignment,syncSequenceArrangement,showStepPitch,persistSavedSequences,removeMissingSavedReferences];
 globalThis.document={getElementById:id=>id==='saved-sequences'?picker:null};
 [stopSequenceNumberControls,finishSliderEdit,renderSequenceHistory,renderSequenceNumberControls,syncSequenceConfig,renderNoteStatus,deferSequenceSave,persistSequence,renderRowActions,renderSequenceStepAssignment,syncSequenceArrangement,showStepPitch,persistSavedSequences,removeMissingSavedReferences]=Array(14).fill(()=>{});
 try{
  beginSequenceChange('tempo');sequence.tempo=137;sequenceGesture=null;
  beginSequenceChange('pitch:0');sequence.steps[0].pitch=8;sequenceGesture=null;
  undoSequence();const first=sequence.steps[0].pitch;undoSequence();const second=sequence.tempo;
  redoSequence();const third=sequence.tempo;redoSequence();const fourth=sequence.steps[0].pitch;
  savedSequences=[{name:'Test',sequence:{steps:[{patch:'current',pitch:3}]}}];picker.value='Test';
  pushSequenceUndo({saved:[],selectedSequence:''});undoSequence();const deleted=savedSequences.length===0&&picker.value==='';redoSequence();const restored=savedSequences[0]?.name==='Test'&&picker.value==='Test';
  const inverse=captureSequenceInverse({arrangement:{steps:[{pitch:1},{pitch:2},{pitch:3}]},indexMap:[2,0],checkedRows:[],keepRows:true}).indexMap;
  undoSequence();pushPatchUndo({action:'New edit'});const cleared=!patchRedo.length&&!sequenceRedo.length;
  return {first,second,third,fourth,deleted,restored,inverse,cleared};
 }finally{[globalThis.document,stopSequenceNumberControls,finishSliderEdit,renderSequenceHistory,renderSequenceNumberControls,syncSequenceConfig,renderNoteStatus,deferSequenceSave,persistSequence,renderRowActions,renderSequenceStepAssignment,syncSequenceArrangement,showStepPitch,persistSavedSequences,removeMissingSavedReferences]=old;sequence=null;history=[];sequenceHistory=[];savedSequences=[];patchRedo.length=0;sequenceRedo.length=0;}
}

export async function testProjectSwitch(c,raw){
 config=c;const p={...normalizePreset(raw,topology),centerScalePercent:40},q={...clone(p),name:'Second',centerScalePercent:80,frequency:[...p.frequency]};q.frequency[0]=c.osc1.max;
 sequence={tempo:113,masterPitch:5,mode:'forward',playMode:'loop',steps:[{patch:'saved:'+p.name,pitch:2}],voiceDrafts:{},currentPatch:clone(p)};
 seqWorkingPatch=clone(p);presets=[p];savedSequences=[{name:'First Sequence',sequence:sequenceSnapshot()}];workingPresetName=p.name;unsupportedPresets=[];unsupportedSequences=[];
 seqSelected=-1;seqRunning=false;seqStarting=false;namedStepEdit=null;reverbUnlocked=false;history=[];sequenceHistory=[];
 const picker={value:'First Sequence'},elements=new Map();const el=id=>id==='saved-sequences'?picker:elements.get(id)??elements.set(id,{textContent:'',hidden:false,setAttribute(){},classList:{toggle(){}}}).get(id);
 const old=[globalThis.document,updatePins,updateFrequencyUI,renderOutput,renderEnvelopeUI,updateBack,updateSaveButton,renderPresets,renderSavedSequences,renderSequenceHistory,renderSequenceSettings,renderSequenceTransport,renderProjects,transport,stopEnvelopeGestures,stopSequenceNumberControls,shutdownForEdit,closeSavedPatchList,closeSequenceMenu,closeStepPane,updateSequence,renderRowActions,renderNoteStatus,syncEditedLibrary,persistProjectCatalog];
 persistProjectCatalog=async()=>true;
 globalThis.document={getElementById:el};
 [updatePins,updateFrequencyUI,renderOutput,renderEnvelopeUI,updateBack,updateSaveButton,renderPresets,renderSavedSequences,renderSequenceHistory,renderSequenceSettings,renderSequenceTransport,renderProjects,transport,stopEnvelopeGestures,stopSequenceNumberControls,shutdownForEdit,closeSavedPatchList,closeSequenceMenu,closeStepPane,updateSequence,renderRowActions,renderNoteStatus,syncEditedLibrary]=Array(23).fill(()=>{});
 try{
  restorePreset(p,false,false,false,true);setOutputLevel(.43);restoreProjectOutput({wet:.11,decay:1.75,reverbUnlocked:false});randomDistributionEnabled={amp:false,freq:true};
  editorSelectionPreference={mode:'master',keys:[],source:null};
  const original=clone(currentPreset('Current'));const firstSequence=clone(sequenceSnapshot());
  initializeProjectCatalog();const fresh=projects.length===1&&projects[0].name==='Demo'&&activeProjectName===null&&unnamedProject.patches.length===0;
  // In-memory fixture for the otherwise worker-backed project index.
  unnamedProject=projectRecord(null,presets,savedSequences);
  projects=[projectRecord('First',presets,savedSequences),projectRecord('Second',[q],[{name:'Second Sequence',sequence:{performanceData:{tempo:90,masterPitch:-2,mode:'forward'},steps:[{patch:'saved:Second',pitch:1}],currentPatch:q,voiceDrafts:{}}}])];activeProjectName='First';projectsReady=true;projectSwitchBusy=false;
  projects[1].workspace={state:{projectOutput:{wet:.21,decay:2.1,reverbUnlocked:true},randomDistributionEnabled:{amp:true,freq:false}}};
  frequency[0]=c.osc1.min;sequence.tempo=145;pushPatchUndo({editor:original,action:'unsaved change'});const unsaved=frequency[0];
  const switched=await loadProject('Second');
  const isolated=presets.length===1&&presets[0].name==='Second'&&sequence.steps[0].patch==='saved:Second'&&sequence.tempo===90&&picker.value==='Second Sequence'&&history.length===0;
  const nextOwnership=centerScalePercent===80&&volume===.43&&wet===.21&&Math.abs(decay-2.1)<1e-9&&reverbUnlocked&&randomDistributionEnabled.amp&&!randomDistributionEnabled.freq&&selectedMaster;
  const back=await loadProject('First');
  const priorOwnership=centerScalePercent===40&&volume===.43&&wet===.11&&decay===1.75&&!reverbUnlocked&&!randomDistributionEnabled.amp&&randomDistributionEnabled.freq&&selectedMaster;
  const ownerPatch=currentPreset('Check'),ownerState=storage.read(stateKey,null),ownership=nextOwnership&&priorOwnership&&ownerPatch.centerScalePercent===40&&!['volume','wet','decay','randomDistributionEnabled','randomTemplates'].some(k=>Object.hasOwn(ownerPatch,k))&&ownerState.projectOutput.wet===.11&&!Object.hasOwn(ownerState.projectOutput,'volume')&&!Object.hasOwn(ownerState,'editorSelection');
  const retained=presets.length===1&&presets[0].name===p.name&&sequence.tempo===145&&sequence.masterPitch===5&&frequency[0]===unsaved&&picker.value==='First Sequence'&&history.length===1;
  const originalSaved=projects[0].sequences[0].sequence.performanceData.tempo===firstSequence.performanceData.tempo;
  // Stage membership edits without overwriting saved project JSON. Save
  // As creates a different named record; ordinary Save overwrites it.
  presets.push({...clone(p),name:'Additional'});syncActiveProjectLibraries();
  const staged=projects.find(x=>x.name==='First'),draftOnly=staged.patches.length===1&&staged.draft.patches.length===2;
  const newName=await saveProject(true),copy=projects.find(x=>x.name===newName);
  const independent=newName!=='First'&&copy.patches.length===2&&staged.patches.length===1&&activeProjectName===newName;
  presets.pop();syncActiveProjectLibraries();const overwritten=(await saveProject(false))===newName&&copy.patches.length===1&&!copy.draft;
  const unnamed=await loadProject(null),legacyRetained=unnamed&&presets.length===1&&presets[0].name===p.name&&activeProjectName===null;
  const savedUnnamed=await saveProject(false),named=!!savedUnnamed&&activeProjectName===savedUnnamed&&unnamedProject===null&&projects.find(x=>x.name===savedUnnamed)?.patches.length===1;
  return {switched,isolated,back,retained,originalSaved,fresh,draftOnly,independent,overwritten,legacyRetained,named,ownership};
 }finally{
  [globalThis.document,updatePins,updateFrequencyUI,renderOutput,renderEnvelopeUI,updateBack,updateSaveButton,renderPresets,renderSavedSequences,renderSequenceHistory,renderSequenceSettings,renderSequenceTransport,renderProjects,transport,stopEnvelopeGestures,stopSequenceNumberControls,shutdownForEdit,closeSavedPatchList,closeSequenceMenu,closeStepPane,updateSequence,renderRowActions,renderNoteStatus,syncEditedLibrary,persistProjectCatalog]=old;
  projectsReady=false;projects=[];activeProjectName=null;unnamedProject=null;projectSwitchBusy=false;sequence=null;presets=[];savedSequences=[];history=[];sequenceHistory=[];editorSelectionPreference=null;
 }
}
export function testRead(kind,field){return envelopeControlValue(kind,field,envelopeReadFields(kind,envelopeTargets(kind)));}
export function testApply(kind,field,v){applyEnvelopeValues(kind,envelopeTargets(kind),{[field]:v});}
export function testActual(kind,field){return envelopeTargets(kind).map(k=>getEnvelope(kind,k)[field]);}
`);
const app=await import('data:text/javascript;base64,'+Buffer.from(appAdapter).toString('base64'));

{
 const caption=app.testReverbCaption();
 check(caption.locked&&caption.unlocked&&!appText.includes('Wet send follows output amplitude envelopes and recalled patches.'),'remove locked reverb caption while preserving independent-mode explanation');
 const menu=app.testMainMenu();
 check(menu.persistent&&menu.closed&&menu.generated,'actual main menu wiring preserves navigation, history actions and shortcuts until explicit close');
 check(await app.testAddPanelRetention(),'actual Add actions queue oscillator and LFO without dismissing the panel');
 const result=app.testPalettePersistence();
 check(result.preserved&&result.menu&&result.seqMore&&result.stepPaneIndex===2&&result.closeCalls.length===0,'screen switches and opening another screen picker preserve hidden dialog state');
}
{
 const result=await app.testSequenceSave();
 check(result.first===result.initial[0].name&&result.firstUndo===1&&result.initial.length===1,'unnamed sequence Save creates and selects a name');
 check(result.overwritten===result.first&&result.afterOverwrite.length===1&&result.afterOverwrite[0].sequence.performanceData.tempo===125&&result.afterOverwrite[0].createdAt===result.initial[0].createdAt,'named sequence Save overwrites exact active name instead of creating another');
 check(result.noChange===result.first&&result.unchangedUndo===2&&result.overwriteUndo.saved[0].sequence.performanceData.tempo===120,'identical Save adds no Undo; overwritten snapshot retained in Undo');
 check(result.newName!==result.first&&result.afterSaveAs.length===2&&result.selected===result.newName&&result.asUndo.selectedSequence===result.first&&JSON.stringify(result.afterSaveAs[0].sequence)===JSON.stringify(result.afterSaveAs[1].sequence),'Save As creates independent named entry even for identical sequence, preserves original and selection in Undo');
}
{
 const meter=app.testPinMeterGate();
 check(meter.matrix&&meter.noStart&&meter.noSequence&&meter.resumed,'matrix pin glow clears before sequence, ignores late meter messages, resumes only in matrix playback');
 const visibility=app.testPinContextVisibility();
 check(visibility.visible&&visibility.fits,'connected pin right-click opens actions fully within viewport');
 check(visibility.endSolo,'soloed pin context menu offers End solo and Show solo scope');
 check(visibility.empty&&visibility.template&&visibility.pending,'right-click works in New Random, but not empty sockets or pending previews');
 const result=app.testPinEnvelopeActions(config);
 check(result.copied&&result.rejected===false&&result.unchanged&&result.grouped.length===2,'right-click pin actions preserve multiselection and rejected paste changes nothing');
 check(result.pasted&&result.amp.delay===0&&result.amp.level===.5&&result.freq.level===.75,'amplitude-only pin paste respects OUT delay and preserves the source frequency envelope');
 check(result.gain===result.originalGain&&result.pan===result.originalPan&&JSON.stringify(result.frequency)===JSON.stringify(result.originalFrequency)&&result.transformed.pins.find(p=>p.source===3).gain===result.originalGain,'envelope paste preserves gain, pan, center frequency and transformed sequence patch');
}
// Deterministic pointer events and animation clock; the browser integration is
// exercised separately using real mouse drags.
let clock=0,seq=0,raf=new Map();
const oldPerformance=globalThis.performance,oldRAF=globalThis.requestAnimationFrame,oldCancelRAF=globalThis.cancelAnimationFrame;
globalThis.performance={now:()=>clock};
globalThis.requestAnimationFrame=fn=>{raf.set(++seq,fn);return seq;};
globalThis.cancelAnimationFrame=id=>raf.delete(id);
class Element{
 constructor(tag='div'){this.tagName=tag.toUpperCase();this.listeners=new Map();this.attributes=new Map();this.children=[];this.parentElement=null;this.classes=new Set();this.classList={add:x=>this.classes.add(x),remove:x=>this.classes.delete(x)};this.ownerDocument={createElement:t=>new Element(t),createElementNS:(ns,t)=>new Element(t)};}
 addEventListener(type,fn){(this.listeners.get(type)??this.listeners.set(type,[]).get(type)).push(fn);}
 setAttribute(k,v){this.attributes.set(k,String(v));}
 getAttribute(k){return this.attributes.get(k)??null;}
 setPointerCapture(){}
 append(...nodes){for(const node of nodes){node.remove();node.parentElement=this;this.children.push(node);}}
 before(node){const parent=this.parentElement;if(!parent)throw Error('Missing parent');node.remove();parent.children.splice(parent.children.indexOf(this),0,node);node.parentElement=parent;}
 remove(){if(this.parentElement){this.parentElement.children.splice(this.parentElement.children.indexOf(this),1);this.parentElement=null;}}
 focus(){this.focused=true;}
 select(){this.selected=true;}
 setSelectionRange(a,b){this.selection=[a,b];}
 emit(type,overrides={}){const event={pointerId:1,pointerType:'mouse',button:0,clientX:0,clientY:100,timeStamp:clock,preventDefault(){},stopPropagation(){},...overrides};for(const fn of this.listeners.get(type)??[])fn(event);}
}
{
 const parent=new Element(),tempoEl=new Element(),pitchEl=new Element();parent.append(tempoEl,pitchEl);
 const binding=app.testSequenceSpinners(config,tempoEl,pitchEl);
 const editor=el=>el.parentElement.children.find(e=>e.className==='spinner-entry-input');
 try{
  tempoEl.emit('dblclick');const input=editor(tempoEl);
  check(!!input&&input.tagName==='INPUT'&&input.selected&&tempoEl.classes.has('spinner-entry-display'),'spinner uses focused inline native input over the original readout');
  input.value='123.45';input.emit('keydown',{key:'Enter'});
  pitchEl.emit('keydown',{key:'Enter'});editor(pitchEl).value='-11';editor(pitchEl).emit('keydown',{key:'Enter'});
  check(binding.snapshot().tempo===123&&binding.snapshot().masterPitch===-11&&tempoEl.textContent==='123 BPM'&&pitchEl.textContent==='-11 st'&&tempoEl.parentElement===parent,'actual sequencer controls round fractional BPM and accept semitone values via shared inline spinner');
  check(binding.edits.length===2&&binding.completed.join(',')==='tempo,masterPitch'&&binding.updates[0].kind==='transport'&&binding.updates[1].kind==='master','sequence spinners use field Undo gestures and correct live playback updates');
  pitchEl.emit('pointerdown');pitchEl.emit('pointerup');check(pitchEl.focused,'mouse click focuses spinner for arrow keys');
  pitchEl.emit('keydown',{key:'ArrowUp'});tempoEl.emit('keydown',{key:'ArrowRight'});
  check(binding.snapshot().masterPitch===-10&&binding.snapshot().tempo===124,'focused spinner arrows adjust by exactly one configured step');
  pitchEl.emit('keydown',{key:'ArrowDown'});check(binding.snapshot().masterPitch===-11,'down arrow decrements pitch by one semitone');
  tempoEl.emit('dblclick');editor(tempoEl).value='1001';editor(tempoEl).emit('blur');
  check(binding.snapshot().tempo===1000,'spinner direct entry on blur obeys configured tempo limits');
  tempoEl.emit('keydown',{key:'F2'});editor(tempoEl).value='42';editor(tempoEl).emit('keydown',{key:'Escape'});
  check(binding.snapshot().tempo===1000&&tempoEl.parentElement===parent,'Escape cancels the typed value and restores readout');
  pitchEl.emit('keydown',{key:'-'});check(editor(pitchEl).value==='-'&&editor(pitchEl).selection[0]===1,'typing a minus sign starts signed in-place entry');
  editor(pitchEl).value='-4';editor(pitchEl).emit('keydown',{key:'ArrowUp'});editor(pitchEl).emit('keydown',{key:'Enter'});
  check(binding.snapshot().masterPitch===-3,'up arrow in editor adjusts entered number by one step');
  pitchEl.emit('keydown',{key:'F2'});editor(pitchEl).value='invalid';editor(pitchEl).emit('blur');
  check(binding.snapshot().masterPitch===-3,'invalid typed input leaves value unchanged');
  pitchEl.emit('keydown',{key:'ArrowLeft'});check(binding.snapshot().masterPitch===-4,'left arrow decreases the focused spinner by one step');
  pitchEl.emit('keydown',{key:'ArrowRight',altKey:true});check(binding.snapshot().masterPitch===-4,'modified arrow remains available for screen navigation');
  tempoEl.emit('keydown',{key:'F2'});editor(tempoEl).value='111.23';
  pitchEl.emit('keydown',{key:'F2'});check(binding.snapshot().tempo===111&&!!editor(pitchEl),'opening another spinner commits previous inline entry first');
  editor(pitchEl).emit('keydown',{key:'Escape'});
  binding.refresh();check(tempoEl.textContent==='98 BPM'&&pitchEl.attributes.get('aria-valuenow')==='-7','sequence spinner refresh works after recall or Undo');
 }finally{binding.cleanup();}
}
{
 const svg=new Element('svg'),handle=new Element('circle');svg.append(handle);handle.ownerSVGElement=svg;
 handle.getBBox=()=>({x:10,y:10,width:12,height:12});svg.viewBox={baseVal:{x:-13,y:-12,width:338,height:116}};
 let time=3,level=.5;const binding=bindNumberSpinner(handle,{min:0,max:60,step:.05,getValue:()=>time,setValue:v=>time=v,vertical:{min:0,max:1,step:.1,getValue:()=>level,setValue:v=>level=v,pixelsPerTick:12}});
 handle.emit('dblclick');const slot=svg.children[1],input=slot.children[0];
 check(slot.tagName==='FOREIGNOBJECT'&&input.tagName==='INPUT','SVG graph handle opens the same native input inside the graph');
 input.value='2.55';input.emit('keydown',{key:'Enter'});
 check(time===2.55&&svg.children.length===1,'graph inline time edit commits and removes temporary input');
 handle.emit('keydown',{key:'ArrowRight'});handle.emit('keydown',{key:'ArrowUp'});
 check(time===2.6&&level===.6,'graph arrows preserve time and level single-increment editing');
 binding.stop();
}
function frames(n){for(let i=0;i<n;i++){clock+=16;const queued=[...raf];raf.clear();for(const [,fn]of queued)fn(clock);}}
function drag(el,dy,n=50){el.emit('pointerdown');el.emit('pointermove',{clientY:100+dy});frames(n);el.emit('pointerup',{clientY:100+dy});}
for(const kind of ['amp','freq']){
 app.setTestState(config,kind,true,true);
 const el=new Element();
 const read=()=>app.testRead(kind,'attack')??0;
 const binding=bindNumberSpinner(el,{min:0,max:20,step:.1,getValue:read,setValue:v=>app.testApply(kind,'attack',v),fling:false});
 drag(el,-80);
 const up=read(),actual=app.testActual(kind,'attack');
 binding.refresh();
 check(up>0&&actual.every(v=>v===up)&&Number(el.attributes.get('aria-valuenow'))===up,kind+' Global attack updates all envelopes without shortening other stages');
 drag(el,55,20);const down=read();
 check(down<up&&down>0,kind+' Global attack decreases from displayed value');
 drag(el,-40,20);
 check(read()>down,kind+' Global attack increases from last displayed value instead of jumping to default');
 binding.stop();
}
{
 // Selected envelope's accepted maximum can be lower than configured max.
 let v=0;const el=new Element(),binding=bindNumberSpinner(el,{min:0,max:20,step:.1,getValue:()=>v,setValue:x=>{v=Math.min(1,x);},fling:false});
 el.emit('pointerdown');el.emit('pointermove',{clientY:0});frames(120);
 check(v===1,'selected spinner reaches effective capped maximum');
 el.emit('pointermove',{clientY:160});frames(20);
 check(v<1,'same held gesture reverses immediately from effective cap');
 el.emit('pointerup');binding.stop();
}
for(const range of [config.defaultOscillators,config.defaultLfos,config.freqEnvelopeScale,config.duplicateCount]){
 let v=range.default;const el=new Element(),b=bindNumberSpinner(el,{...range,getValue:()=>v,setValue:x=>v=x,fling:false});
 drag(el,-80);const highest=v;drag(el,80);
 check(highest>range.default&&v<highest,'shared spinner up/down for '+JSON.stringify(range));
 b.stop();
}
globalThis.performance=oldPerformance;globalThis.requestAnimationFrame=oldRAF;globalThis.cancelAnimationFrame=oldCancelRAF;

const demo=modulationDemoBundle(),sequence=modulationDemoSequenceBundle();
check(decodeBundle(demo,'patches').patches.length===7,'current patch bundle');
check(decodeBundle(sequence,'sequences').sequences.length===1,'current sequence bundle');
for(const field of ['delay','sustain','startLevel','endLevel']){
 const old=structuredClone(demo.patches[0]);delete old.pins[0].ampEnv[field];check(!validPreset(old),'reject incomplete legacy envelope: '+field);
}
{
 const routes=[{source:0,row:1,gain:.8,ampEnv:env},{source:3,row:2,gain:.3,ampEnv:env},{source:6,row:4,gain:0,ampEnv:env},{source:0,row:t.output,gain:.7,pan:-1,ampEnv:env}];
 const scaled=scaleModulationRoutes(routes,t.output,.4);
 check(scaled[0].gain===.4&&Math.abs(scaled[1].gain-.15)<1e-12&&scaled[2].gain===0&&scaled[3]===routes[3],'relative volume scales all modulation gains by exactly the same factor, leaving output pin unchanged');
 const muted=scaleModulationRoutes(scaled,t.output,0);
 const restored=scaleModulationRoutes(JSON.parse(JSON.stringify(muted)),t.output,.8);
 check(restored[0].gain===.8&&Math.abs(restored[1].gain-.3)<1e-12&&restored[2].gain===0&&restored[3].gain===.7,'zero to positive preserves modulation ratios after serialization');
 const p={name:'Relative test',topology:topologyStamp(t),frequency:[440,800,1,2],pins:routes,sourceEnvs:t.oscillators.map(()=>({...env})),masterEnv:env,volume:.6,wet:.2,decay:2};
 const edited=app.testActualModEdit(p,config,.13);
 check(edited.pins[0].gain===.13&&Math.abs(edited.pins[1].gain-.04875)<1e-12&&edited.pins[3].gain===.7&&!Object.hasOwn(edited,'volume')&&!Object.hasOwn(edited,'wet')&&!Object.hasOwn(edited,'decay'),'actual matrix global gain edit preserves OUT and excludes output preferences from patch');
 for(const options of [{},{assignment:'random',scope:'same'},{sourceSelected:true},{scope:'all'},{playing:false,voice:null,assignment:'current'}]){
  const result=await app.testSequenceEdits(p,config,options),voice=options.voice===null?'current':'saved:'+p.name;
  const draft=options.voice===null?result.shared:result.drafts[0][voice];
  check(draft&&draft.pins[3].pan===.8&&draft.pins[0].gain===.13&&Math.abs(draft.pins[1].gain-.04875)<1e-12&&draft.pins[3].gain===.7&&JSON.stringify(draft.masterEnv)!==JSON.stringify(p.masterEnv),'sequence editor applies pan, proportional modulation amplitude and random envelopes: '+JSON.stringify(options));
  if(options.scope==='all'){
   const other=result.drafts[1]['saved:Other'];
   check(other.pins[3].pan===.8&&JSON.stringify(other.pins[3].ampEnv)!==JSON.stringify(p.pins[3].ampEnv),'global pan and random envelopes include other selected steps with different routes');
  }
  if(options.playing!==false&&options.voice!==null)check(result.messages.filter(m=>m.type==='sequence-step-patch'&&m.index===0).length===3,'each edit reaches the worklet for its explicit step');

 }
 const eligible=app.testStepEditEligibility(p);
 check(eligible[0]===undefined&&eligible[1]==='saved:'+p.name&&eligible[2]===undefined&&eligible[3]===undefined,'Random Patch disables Edit patch, including solo and muted Random steps; a saved patch is editable; Current is not a step assignment');
 const picked=await app.testSequenceEdits(p,config,{scope:'same',pick:true});
 const sel=picked.selection,voice='saved:'+p.name;
 check(sel.explicit&&sel.voice===voice&&sel.pane===0&&sel.choice===voice,'recall in named edit preserves original name and step pane');
 check(JSON.stringify(sel.steps)===JSON.stringify(sel.prior)&&JSON.stringify(sel.working)===JSON.stringify(sel.afterWorking),'recall leaves all assignments and shared Current unchanged before Save');
 check(picked.editor.pins[3].source===3&&picked.editor.pins[3].pan===.8&&picked.editor.pins[0].gain===.13&&picked.drafts.every(d=>Object.keys(d).length===0)&&picked.dirty&&picked.undoCount>=2&&picked.messages.filter(m=>m.type==='sequence-edit-preview').length===4,'pan, modulation amplitude and envelope changes remain in transient named edit; local Undo records edits');
 const cancelled=await app.testSequenceEdits(p,config,{namedSession:true,exitMode:'cancel'});
 check(cancelled.exit===false&&cancelled.sessionActive&&cancelled.alerts[0].includes('Your changes will be lost unless you save or save as')&&cancelled.editorAfter.pins[3].pan===.8,'canceling leave confirmation retains editor and temporary sound');
 const discarded=await app.testSequenceEdits(p,config,{namedSession:true,exitMode:'discard'});
 check(discarded.exit===true&&!discarded.sessionActive&&discarded.alerts.length===1&&discarded.editorAfter.pins[3].pan===-1&&JSON.stringify(discarded.steps)===JSON.stringify(discarded.preExit)&&JSON.stringify(discarded.presets)===JSON.stringify(discarded.preSaved)&&JSON.stringify(discarded.shared)===JSON.stringify(p)&&discarded.messages.at(-1).patch===null,'confirmed discard leaves sequence, saved library and buffered Current unchanged and clears audio preview');
 const committed=await app.testSequenceEdits(p,config,{namedSession:true,exitMode:'save'});
 check(committed.exit&&committed.alerts.length===0&&committed.presets.find(x=>x.name===p.name).pins[3].pan===.8&&committed.steps[0].patch===voice&&committed.steps[2].patch===voice&&committed.drafts.every(d=>Object.keys(d).length===0)&&JSON.stringify(committed.shared)===JSON.stringify(p),'Save overwrites the original named patch for all references without modifying buffered Current, even when names match');
 const saveAs=await app.testSequenceEdits(p,config,{namedSession:true,scope:'all',exitMode:'saveas'});
 check(saveAs.exit&&saveAs.alerts.length===0&&saveAs.steps[0].patch!==voice&&saveAs.steps[0].patch.startsWith('saved:')&&saveAs.steps[0].pitch===5&&saveAs.steps[0].volume===.42&&JSON.stringify(saveAs.steps.slice(1))===JSON.stringify(saveAs.preExit.slice(1))&&saveAs.presets.find(x=>'saved:'+x.name===saveAs.steps[0].patch).pins[3].pan===.8&&saveAs.presets.find(x=>x.name===p.name).pins[3].pan===-1&&JSON.stringify(saveAs.shared)===JSON.stringify(p),'Save As assigns new named patch to only the edited step, keeps other assignments and Current unchanged');
 const current=await app.testSequenceEdits(p,config,{voice:null,assignment:'current'});
 check(current.steps[0].patch==='current'&&current.steps[2].patch==='current'&&current.drafts.every(d=>Object.keys(d).length===0)&&current.shared.pins[3].pan===.8&&current.shared.pins[0].gain===.13&&current.messages.filter(m=>m.type==='sequence-voice-patch'&&m.voice===null).length===3,'explicit Current edits update one shared voice for all Current steps');
 const stale=await app.testSequenceEdits(p,config,{voice:null,assignment:'current',staleCurrent:true});
 check(!stale.drafts[0].current&&!stale.drafts[2].current&&stale.drafts[2]['saved:'+p.name]&&stale.messages.some(m=>m.type==='sequence-arrangement'),'shared Current edits remove only old Current overrides, preserving any named drafts');
 const currentPick=await app.testSequenceEdits(p,config,{voice:null,assignment:'current',pick:true});
 check(currentPick.selection.explicit&&currentPick.selection.voice===null&&currentPick.selection.choice==='current'&&JSON.stringify(currentPick.selection.steps)===JSON.stringify(currentPick.selection.prior)&&currentPick.selection.afterWorking.pins[3].source===3&&currentPick.shared.pins[3].pan===.8,'saved-patch recall in the Current editor replaces shared Current, without reassigning any step');
 const disabled=structuredClone(p);
 disabled.masterEnv.enabled=false;disabled.sourceEnvs[0].enabled=false;disabled.pins[3].ampEnv.enabled=false;
 const disabledEdit=(await app.testSequenceEdits(disabled,config)).drafts[0]['saved:'+p.name];
 check(disabledEdit.masterEnv.enabled===false&&disabledEdit.sourceEnvs[0].enabled===false&&disabledEdit.pins[3].ampEnv.enabled===false&&JSON.stringify(disabledEdit.masterEnv)!==JSON.stringify(disabled.masterEnv),'random envelopes change stored shapes without enabling bypassed envelopes');
 const roundTrip=app.testNormalize(edited,config);
 check(roundTrip.pins[1].gain===edited.pins[1].gain,'patch reload preserves unsnapped proportional modulation gain');
 const zero=app.testActualModEdit(edited,config,0);
 const raised=app.testActualModEdit(app.testNormalize(JSON.parse(JSON.stringify(zero)),config),config,.8);
 check(Math.abs(raised.pins[1].gain-.3)<1e-12&&raised.pins[2].gain===0&&raised.pins[3].gain===.7,'actual editor restores exact original balance after zero, persistence and recall');
 const result=await app.testSaveOverwrite(p,config);
 check(result.success&&result.edited.length===1&&result.edited[0].name===p.name&&result.edited[0].centerScalePercent===22,'Save overwrites the active named patch without prompting or creating a new name');
 check(result.seq.steps[0].patch==='saved:'+p.name&&result.seq.steps[0].pitch===5&&result.seq.steps[0].volume===.42&&!result.seq.steps[0].drafts&&Object.keys(result.saved[0].sequence.voiceDrafts).length===0,'Save updates current and saved sequence references and preserves performance data');
 check(result.noName&&result.afterNoName===2&&result.newName!==null&&result.newName!==p.name&&result.saveAs&&result.afterNew===3,'Save names unnamed patch; Save As creates another independent patch');
}
const missingTopology=structuredClone(demo.patches[0]);delete missingTopology.topology;check(!validPreset(missingTopology),'reject missing topology');
const oldSeq=structuredClone(sequence.sequences[0]);Object.assign(oldSeq.sequence,oldSeq.sequence.performanceData);delete oldSeq.sequence.performanceData;check(!validSequenceItem(oldSeq),'reject old flat sequence schema');
check(validEnvelope(env),'canonical envelope accepted');
const capped=clampEnvelopeTimes({...env,delay:60,attack:65,sustain:60,release:60},60);
check(capped.attack===60&&capped.delay===60&&capped.sustain===60&&capped.release===60&&envelopeDuration(capped)===240,'four independent 60-second legs reach 240 seconds');
check(!validEnvelope({...env,sustain:null})&&validEnvelope({...env,release:null}),'sustain must be finite, release may be infinite');
check(envelopeGeometry({...env,delay:20,attack:20,sustain:20,release:20}).actual===80,'80 second graph total');
check(envelopeGeometry(capped).actual===240,'240 second graph total');
check(envelopeGeometry({...env,release:null}).actual===Infinity,'infinite release graph total');
const shift=shiftFrequencyEnvelope({...env,startLevel:.5,level:1,endLevel:.25},1);
check(shift.startLevel===1&&shift.level===2&&shift.endLevel===.5&&shift.attack===env.attack,'frequency shift is shape-preserving in octaves');
const ampShift=shiftEnvelopeLevels({...env,startLevel:.1,level:.4,endLevel:.2},.3,1);
check(Math.abs(ampShift.level-.7)<1e-9&&Math.abs(ampShift.endLevel-.5)<1e-9,'amplitude shift preserves shape');
check(config.freqEnvelopeScale.max===10&&config.envelopeTime.max===60,'configured limits');
check(builtinNames.join(',')==='Stab,Pluck,Gated,Swell-Fade,Swell-Cut,Infinite'&&['amp','freq'].every(k=>Object.values(builtinProfiles(k)).every(validEnvelope)),'six valid factory profiles');
const profiles=profileBundle({amp:{Custom:env},freq:{Example:env}});
check(profiles.applicationVersion===APPLICATION_VERSION&&decodeProfileBundle(profiles).length===2&&!Object.hasOwn(profiles,'patches'),'separate versioned envelope profiles');
assert.throws(()=>decodeProfileBundle({...profiles,profiles:[{kind:'amp',name:'Custom',envelope:{...env,sustain:null}}]}));
check(exportHeader('user-prefs').applicationVersion===APPLICATION_VERSION&&demo.applicationVersion===APPLICATION_VERSION&&sequence.applicationVersion===APPLICATION_VERSION,'version metadata in all library export kinds');
const g=envelopeGeometry({...env,attack:2,sustain:3},{width:200,height:100,log:true,viewport:0,scale:4});
const p=envelopeGeometry({...env,attack:2,sustain:3},{width:200,height:100,log:true,viewport:1,scale:4});
check(g.vertices.every((v,i)=>v.x===p.vertices[i].x&&Math.abs(v.y-p.vertices[i].y+25)<1e-8)&&g.axis===p.axis,'viewport translates graph vertices while center line stays centered');
let seed=193;const rng=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/2**32);
for(const kind of ['amp','freq','master'])check(Array.from({length:1000},()=>generateEnvelope(config,kind,rng)).every(e=>validEnvelope(e)&&['delay','attack','sustain','release'].every(k=>e[k]===null?k==='release':e[k]>=0&&e[k]<=60)),'1000 random '+kind+' envelopes within independent time limits');

// Execute the real AudioWorklet class with a device-frame clock and mock port.
globalThis.sampleRate=48000;globalThis.currentFrame=0;
const processors={};
globalThis.AudioWorkletProcessor=class{constructor(){this.messages=[];this.port={postMessage:m=>this.messages.push(m),onmessage:null};}};
globalThis.registerProcessor=(name,cls)=>processors[name]=cls;
await import('../src/js/engine.mjs');
const Engine=processors['patch-matrix'],Probe=processors['patch-output-probe'];
const held={...env,startLevel:1,sustain:0,release:null};
const freq={...env,startLevel:1,level:1,endLevel:1};
function make(factor,pan,diagnosticCapture=false){globalThis.currentFrame=0;const e=new Engine({processorOptions:{diagnosticCapture,oversampling:factor,topology:topologyStamp(t),frequencies:[250,530,.5,1.5],volume:.67,wet:0,decay:1,reverbUnlocked:false,pins:[{source:0,row:t.output,gain:.6,pan,ampEnv:held}],masterEnv:held,sourceEnvs:t.oscillators.map(()=>freq),modulation:config.modulation}});e.port.onmessage({data:{type:'source',on:true,id:1}});return e;}
function render(e,n,frame=0,probe=null){let energy=[0,0];for(let i=0;i<n;i++){globalThis.currentFrame=frame+i*128;const l=new Float32Array(128),r=new Float32Array(128);e.process([],[[l,r]]);if(probe)probe.process([[l,r]],[[new Float32Array(128),new Float32Array(128)]]);for(let j=0;j<128;j++){energy[0]+=l[j]**2;energy[1]+=r[j]**2;}}return energy;}
{
 // Exact, unmodified pre-effects stereo PCM, independent of wet setting.
 // Compare a processor with/without observation output and with wet=0.
 for(const factor of [1,2,4]){
  const wet=make(factor,-.35),dry=make(factor,-.35),unobserved=make(factor,-.35);
  for(const e of [wet,unobserved])e.port.onmessage({data:{type:'wet',value:.8}});
  let identical=true,wetDistinct=false,stereo=false,dryEnergy=0,tailEnergy=0,quietTap=true;
  for(let i=0;i<350;i++){
   globalThis.currentFrame=i*128;
   if(i===225)for(const e of [wet,dry,unobserved])e.port.onmessage({data:{type:'source',on:false,id:1}});
   const pair=()=>[new Float32Array(128),new Float32Array(128)];
   const speakers=pair(),scope=pair(),reference=pair(),unseen=pair();
   wet.process([], [speakers,scope]);dry.process([], [reference]);unobserved.process([], [unseen]);
   for(let c=0;c<2;c++)for(let j=0;j<128;j++){
    identical&&=scope[c][j]===reference[c][j]&&speakers[c][j]===unseen[c][j];
    if(i<225){wetDistinct||=Math.abs(speakers[c][j]-scope[c][j])>1e-5;dryEnergy+=scope[c][j]**2;stereo||=scope[0][j]!==scope[1][j];}
    if(i>245){tailEnergy+=speakers[c][j]**2;quietTap&&=scope[c][j]===0;}
   }
  }
  check(identical&&wetDistinct&&dryEnergy>0&&stereo,factor+'x pre-effects tap matches exact dry stereo PCM; observation leaves speaker PCM bit-identical');
  check(quietTap&&tailEnergy>0,factor+'x pre-effects scope goes silent while audible reverb tail continues');
 }
}
{
 const p={name:'Live step',topology:topologyStamp(t),frequency:[440,800,1,2],pins:[{source:0,row:1,gain:.8,ampEnv:held},{source:3,row:2,gain:.3,ampEnv:held},{source:6,row:4,gain:0,ampEnv:held},{source:0,row:t.output,gain:.7,pan:-1,ampEnv:held}],sourceEnvs:t.oscillators.map(()=>({...freq})),masterEnv:held,volume:.6,wet:0,decay:2};
 const edited=await app.testSequenceEdits(p,config),e=make(1,0),voice='saved:'+p.name;
 const send=m=>e.port.onmessage({data:m});
 send({type:'sequence-config',tempo:120,masterPitch:0,mode:'forward',playMode:'loop',pitchMin:-24,pitchMax:24,pitchStep:1,steps:[{patch:voice,pitch:0},{patch:voice,pitch:0}],patches:[p]});
 send({type:'sequence-start',id:42,currentPatch:p,startIndex:0});render(e,10);
 check(e.sequenceRunning&&e.sequenceSoundingIndex===0&&e.sequenceVoice===voice,'actual worklet playing the targeted fixed step');
 const deadline=e.nextBeatFrame;
 for(const m of edited.messages)send(m);
 const out=e.routePool[t.output][0],draft=edited.drafts[0][voice];
 check(e.sequenceHeldPatch.pins[3].pan===.8&&Math.abs(out.leftTarget-Math.sqrt(.1))<1e-12&&Math.abs(out.rightTarget-Math.sqrt(.9))<1e-12&&out.target===.7&&e.routePool[1][0].target===.13&&Math.abs(e.routePool[2][3].target-.04875)<1e-12,'worklet applies the step pan and proportional modulation edits to the playing DSP routes');
 check(e.sequenceHeldPatch.masterEnv.level===draft.masterEnv.level&&JSON.stringify(e.sequenceHeldPatch.masterEnv)===JSON.stringify(draft.masterEnv)&&e.masterAge===0&&e.sourceAges.every(x=>x===0)&&e.nextBeatFrame===deadline&&e.sequenceRunning&&!e.sequence.steps[1].drafts,'worklet receives randomized envelope shapes and retriggers only the sounding step without resetting the transport deadline');
 const sharedEdit=await app.testSequenceEdits(p,config,{voice:null,assignment:'current',pick:true}),sharedEngine=make(1,0),post=m=>sharedEngine.port.onmessage({data:m});
 post({type:'sequence-config',tempo:120,masterPitch:0,mode:'forward',playMode:'loop',pitchMin:-24,pitchMax:24,pitchStep:1,steps:[{patch:'current',pitch:0},{patch:voice,pitch:0},{patch:'current',pitch:0}],patches:[p]});
 post({type:'sequence-start',id:42,currentPatch:p,startIndex:0});render(sharedEngine,10);
 const sharedDeadline=sharedEngine.nextBeatFrame;
 for(const m of sharedEdit.messages)post(m);
 check(sharedEngine.sequenceVoice===null&&sharedEngine.sequenceHeldPatch.pins[3].source===3&&sharedEngine.sequenceHeldPatch.pins[3].pan===.8&&sharedEngine.stepPatchFor(2,null)===sharedEngine.sequenceCurrentPatch&&sharedEngine.stepPatchFor(1,voice)===p&&sharedEngine.nextBeatFrame===sharedDeadline,'worklet updates the shared Current voice on both Current steps, leaving named patches and timing intact');

 const transient=await app.testSequenceEdits(p,config,{namedSession:true,exitMode:'discard'}),previewEngine=make(1,0),preview=m=>previewEngine.port.onmessage({data:m});
 preview({type:'sequence-config',tempo:120,masterPitch:0,mode:'forward',playMode:'loop',pitchMin:-24,pitchMax:24,pitchStep:1,steps:[{patch:voice,pitch:0},{patch:'current',pitch:0},{patch:voice,pitch:0}],patches:[p]});
 preview({type:'sequence-start',id:42,currentPatch:p,startIndex:0});render(previewEngine,10);
 const previewDeadline=previewEngine.nextBeatFrame,previewMessages=transient.messages.filter(m=>m.type==='sequence-edit-preview');
 for(const m of previewMessages.filter(m=>m.patch))preview(m);
 check(previewEngine.sequenceHeldPatch.pins[3].pan===.8&&previewEngine.stepPatchFor(2,voice)===previewEngine.sequenceEditPreview.patch&&previewEngine.stepPatchFor(1,null)===p&&!previewEngine.sequence.steps[0].drafts&&previewEngine.nextBeatFrame===previewDeadline,'named worklet preview affects matching voices transiently without mutating Current, steps or beat deadline');
 for(const m of previewMessages.filter(m=>!m.patch))preview(m);
 check(previewEngine.sequenceEditPreview===null&&previewEngine.stepPatchFor(0,voice)===p&&previewEngine.sequenceHeldPatch.pins[3].pan===-1&&previewEngine.nextBeatFrame===previewDeadline,'discard clears runtime preview and restores the saved voice without seeking');

}
for(const factor of [1,2,4,8])for(const pan of [-1,0,1]){
 const [l,r]=render(make(factor,pan),50);
 check(Number.isFinite(l+r)&&l+r>0&&(pan===-1?r===0:pan===1?l===0:l===r),'DSP '+factor+'x pan '+pan);
}
globalThis.currentFrame=0;
const stereoScope=new Engine({processorOptions:{oversampling:1,topology:topologyStamp(t),frequencies:[1200,200,.5,1.5],volume:.67,wet:0,decay:1,reverbUnlocked:false,pins:[{source:0,row:t.output,gain:.6,pan:-1,ampEnv:held},{source:3,row:t.output,gain:.6,pan:1,ampEnv:held}],masterEnv:held,sourceEnvs:t.oscillators.map(()=>freq),modulation:config.modulation}});
stereoScope.port.onmessage({data:{type:'source',on:true,id:1}});stereoScope.port.onmessage({data:{type:'scope-active',enabled:true}});render(stereoScope,42);
const telemetry=stereoScope.messages.find(m=>m.type==='scope-frequencies');
check(telemetry?.triggerChannel===1&&Math.abs(Math.min(...telemetry.frequencies)-200)<.01,'scope telemetry selects channel carrying the lowest-frequency oscillator');
{
 const routes=[{source:0,row:t.output,gain:.6,pan:-1,ampEnv:held},{source:3,row:t.output,gain:.3,pan:1,ampEnv:held},{source:3,row:2,gain:.1,ampEnv:held},{source:6,row:4,gain:.4,ampEnv:held}];
 const newMonitor=()=>{globalThis.currentFrame=0;const instance=new Engine({processorOptions:{oversampling:1,topology:topologyStamp(t),frequencies:[250,530,.5,1.5],volume:.67,wet:0,decay:1,reverbUnlocked:false,pins:routes,masterEnv:held,sourceEnvs:t.oscillators.map(()=>freq),modulation:config.modulation}});instance.port.onmessage({data:{type:'source',on:true,id:1}});return instance;};
 const e=newMonitor(),post=m=>e.port.onmessage({data:m});let frame=0;
 const next=n=>{const energy=render(e,n,frame);frame+=n*128;return energy;};
 const normal=next(40);check(normal[0]>0&&normal[1]>0&&!e.pinScopeBuffer,'normal matrix output intact, no pin scope allocated before opening');
 post({type:'pin-meter-active',enabled:true});post({type:'pin-solo',source:0,row:t.output});post({type:'pin-scope-active',enabled:true});next(10);
 const solo=next(80);
 const samples=e.messages.filter(m=>m.type==='pin-scope');
 check(solo[0]>0&&solo[1]===0&&e.pinSoloKey==='0:'+t.output&&samples.length>0&&samples.some(m=>m.samples.some(v=>Math.abs(v)>.1)),'audio OUT solo isolates panned signal in output and captures actual weighted waveform');
 const meters=e.messages.filter(m=>m.type==='pin-meter');
 check(meters.length>=2&&meters.every(m=>m.levels.length===2)&&meters.at(-1).levels.find(p=>p.key==='0:'+t.output).peak>.5,'output pin peaks sampled every 100ms, including non-solo routes');
 post({type:'pin-scope-active',enabled:false});const count=samples.length;const closed=next(40);
 check(closed[0]>0&&closed[1]===0&&e.pinSoloMix===1&&!e.pinScopeBuffer&&e.messages.filter(m=>m.type==='pin-scope').length===count,'closing scope stops samples but preserves audible solo');
 post({type:'pin-solo',source:3,row:2});next(10);const modSolo=next(40);
 check(modSolo[0]>0&&modSolo[0]===modSolo[1]&&e.routePool[2][3].connected,'audio modulation pin solo is centered, leaves modulation route intact');
 post({type:'pin-solo',source:null,row:null});next(10);const restored=next(40);check(restored[0]>0&&restored[1]>0&&e.pinSoloMix===0,'end solo restores full output without mutating routes');
 post({type:'pin-solo',source:6,row:4});post({type:'pin-scope-active',enabled:true});const lfo=next(40);
 check(lfo[0]>0&&lfo[1]>0&&e.pinSoloTarget===0&&e.messages.some(m=>m.type==='pin-scope'&&m.key==='6:4'&&Math.abs(m.frequency-.5)<.001),'LFO solo is scope-only and uses its instantaneous frequency');
 post({type:'patch',pins:routes.filter(p=>p.source!==6),frequency:[250,530,.5,1.5],sourceEnvs:t.oscillators.map(()=>freq),masterEnv:held});next(1);
 check(e.pinSoloKey===null&&e.messages.some(m=>m.type==='pin-solo-ended'),'deleting monitored route ends solo automatically');
}
{
 for(const factor of [1,2,4,8]){
  const e=make(factor,0),post=m=>e.port.onmessage({data:m});let frame=0;
  const p={name:'Pitch independence',topology:topologyStamp(t),frequency:[250,530,.5,1.5],pins:[{source:0,row:t.output,gain:.6,pan:0,ampEnv:held}],sourceEnvs:t.oscillators.map(()=>freq),masterEnv:held,volume:.67,wet:0,decay:1};
  const tick=n=>{render(e,n,frame);frame+=128*n;};post({type:'pin-meter-active',enabled:true});tick(42);
  const meterCount=e.messages.filter(m=>m.type==='pin-meter').length;
  post({type:'sequence-config',tempo:120,masterPitch:0,mode:'forward',playMode:'loop',pitchMin:-24,pitchMax:24,pitchStep:1,steps:[{patch:'current',pitch:0},{patch:'current',pitch:12}],patches:[]});
  post({type:'sequence-start',id:7,currentPatch:p,startIndex:0});tick(40);
  post({type:'pin-meter-active',enabled:true});
  const rates=()=>e.step.map(v=>v*e.dspRate);
  const base=rates();const start=[e.phase[2],e.phase[3]];
  post({type:'sequence-master-pitch',value:12});tick(40);const raised=rates(),end=[e.phase[2],e.phase[3]];
  const lfoPhaseAdvance=end.map((v,i)=>(v-start[i]+1)%1),duration=40*128/48000;
  check(Math.abs(base[0]-250)<1e-7&&Math.abs(raised[0]-500)<1e-7&&Math.abs(base[2]-.5)<1e-7&&Math.abs(raised[2]-.5)<1e-7&&Math.abs(raised[3]-1.5)<1e-7&&lfoPhaseAdvance.every((v,i)=>Math.abs(v-[.5,1.5][i]*duration)<1e-7),'actual '+factor+'x sequencer master pitch doubles OSC frequency but preserves both LFO rates and phase advance');
  tick(120);const next=rates();
  check(e.sequenceSoundingIndex===1&&Math.abs(next[0]-1000)<1e-7&&Math.abs(next[2]-.5)<1e-7&&Math.abs(next[3]-1.5)<1e-7,'actual '+factor+'x step pitch also leaves LFO frequencies unchanged');
  check(!e.pinMeterActive&&e.messages.filter(m=>m.type==='pin-meter').length===meterCount,'actual '+factor+'x worklet emits no output pin meter during sequence');
 }
}
{
 for(const factor of [1,2,4,8]){
  globalThis.currentFrame=0;const doubleFreq={...freq,startLevel:2,level:2,endLevel:2};
  const e=new Engine({processorOptions:{oversampling:factor,topology:topologyStamp(t),frequencies:[250,530,.5,1.5],volume:.67,wet:0,decay:1,pins:[{source:0,row:t.output,gain:.6,pan:0,ampEnv:held}],masterEnv:held,sourceEnvs:t.oscillators.map(()=>doubleFreq),modulation:config.modulation}}),post=m=>e.port.onmessage({data:m});let frame=0;
  const tick=n=>{render(e,n,frame);frame+=128*n;},rates=()=>e.step.map(v=>v*e.dspRate);
  post({type:'source',on:true,id:1});tick(45);const base=rates();
  post({type:'center-scale',value:2});tick(80);const offset=rates();
  // Enable is per source; global bypass messages no longer affect sound.
  post({type:'envelope-enable',kind:'freq',enabled:false});tick(30);const retained=rates();
  const close=(a,b)=>Math.abs(a-b)<1e-4;
  check(close(base[0],500)&&close(offset[0],1000)&&close(base[2],1)&&close(offset[2],1)&&close(offset[3],3),'actual '+factor+'x global Matrix Frequency Offset affects audio OSC only');
  check(close(retained[0],1000)&&close(retained[2],1)&&close(retained[3],3),'actual '+factor+'x removed global bypass cannot override source envelopes');
 }
}
const hold=make(1,0),energy=render(hold,100);globalThis.currentFrame=12800;hold.port.onmessage({data:{type:'source',on:false,id:1}});
const releasing=render(hold,10,12800);render(hold,40,14080);
check(energy[0]>0&&releasing[0]>0&&render(hold,30,19200).every(x=>x===0)&&hold.messages.some(m=>m.type==='source-stopped'),'infinite release is stopped by Stop and dry PCM ends');

function unzipLocal(zip){const data=Buffer.from(zip),out=new Map();let offset=0;while(data.readUInt32LE(offset)===0x04034b50){const m=data.readUInt16LE(offset+8),len=data.readUInt32LE(offset+18),nameLen=data.readUInt16LE(offset+26),extra=data.readUInt16LE(offset+28),name=data.subarray(offset+30,offset+30+nameLen).toString(),start=offset+30+nameLen+extra,bytes=data.subarray(start,start+len);out.set(name,(m===8?inflateRawSync(bytes):bytes).toString());offset=start+len;}return out;}
for(const mode of ['light','heavy']){
 const e=make(1,0,mode),probe=new Probe(),session=new DiagnosticSession({diagnosticMode:mode,engineRevision:148});
 render(e,110,0,probe);session.markStop(110*128/sampleRate);e.port.onmessage({data:{type:'source',on:false,id:1}});
 probe.port.onmessage({data:{type:'diagnostic-postroll',seconds:1}});
 render(e,380,110*128,probe);e.port.onmessage({data:{type:'diagnostic-flush',flushId:'test'}});
 for(const m of [...e.messages,...probe.messages]){if(['diagnostic-stream','diagnostic-checkpoint','diagnostic-chunk'].includes(m.type))session.receive(m);else session.event(m);}
 const zip=await session.archive({postrollStatus:'complete'}),files=unzipLocal(await zip.arrayBuffer()),manifest=JSON.parse(files.get('manifest.json'));
 check(files.has('state-checkpoints.jsonl')&&files.has('output.jsonl')&&manifest.streams.output.retainedFrames>sampleRate&&probe.messages.some(m=>m.type==='diagnostic-postroll-done')&&(mode==='heavy'?files.has('internal.jsonl'):!files.has('internal.jsonl')),mode+' diagnostic archive includes checkpoint, output and one second postroll');
}
check(visibleEnvelopeLegs(['level']).legs.join(',')==='true,false,false,false','mixed level hides all dependent legs');
check(visibleEnvelopeLegs(['release']).legs.join(',')==='true,true,true,false','mixed release hides only release leg');
check(visibleEnvelopeLegs(['delay']).legs.every(v=>!v),'unknown elapsed position hides dependent legs on a time-scaled plot');
check(mixedEnvelopeIndicators(['delay']).legs.join(',')==='false,true,true,true','mixed schematic does not hide agreed later stages when prior time differs');
check(mixedEnvelopeIndicators(['level']).dots.join(',')==='true,false,false,true','only agreed level dots appear in mixed schematic');
check(mixedEnvelopeIndicators(['attack','endLevel']).legs.join(',')==='true,false,true,false','each mixed schematic stage depends only on its own agreed time and levels');
const wide={...env,startLevel:2**-12,level:2**12,endLevel:1},limited=limitFrequencyEnvelope(wide,frequencyEnvelopeLimits(config));
const fit=fitFrequencyViewport(limited,4,-12,12);
const span=e=>Math.log2(Math.max(e.startLevel,e.level,e.endLevel)/Math.min(e.startLevel,e.level,e.endLevel));
check(span(limited)===10&&limited.level===wide.level&&fit.scale===10&&fit.viewport===7,'overrange envelope keeps peak and fits within hard 10-octave limit');
check(fitFrequencyViewport(wide,4,-12,12).scale===10,'auto viewport cannot exceed ten octaves even on invalid raw data');
const edit=limitFrequencyEnvelope({...env,startLevel:2**-12,level:1,endLevel:.5},frequencyEnvelopeLimits(config),'startLevel');
check(edit.startLevel===2**-10&&edit.level===1&&edit.endLevel===.5,'individual point clamped without moving other points');
let routeSeed=911;const routeRng=()=>((routeSeed=(Math.imul(routeSeed,1664525)+1013904223)>>>0)/4294967296);
const many=createTopology(8,2);let good=true,pans=new Set();
for(let i=0;i<400;i++){const routes=randomPatchRoutes(many,2+Math.floor(routeRng()*25),config,routeRng),used=new Set(),inputs=new Set(),outs=[];
 for(const route of routes){const [source,row]=route.key.split(':').map(Number),src=many.sources[source],dst=many.ports[row];if(!many.allowed(source,row))good=false;if(src.audio)used.add(src.osc);if(dst.osc>=0){used.add(dst.osc);inputs.add(dst.osc);}else{outs.push(src.osc);pans.add(route.pan);}}
 good=good&&new Set(routes.map(r=>r.key)).size===routes.length&&[...used].sort((a,b)=>a-b).every((v,j)=>v===j)&&outs.every(o=>inputs.has(o));
}
check(good&&pans.size>10,'400 random patches have contiguous used oscillators, eligible outputs and independent pans');
{
 const r=app.testExactPatchRedo(config);

 check(r.first!==r.second&&r.original!==r.first&&r.undoFirst===r.first&&r.undoOriginal===r.original,'two random patches Undo to their exact prior states');
 check(r.redoFirst===r.first&&r.redoSecond===r.second&&r.n===0,'two Redos recover the exact generated patch/envelopes without calling RNG');
 check(r.branchCleared,'new random edit drops abandoned redo history');
}
{
 const r=app.testSequenceRedo(config);
 check(r.first===2&&r.second===120&&r.third===137&&r.fourth===8,'sequencer Undo/Redo preserves exact pitch and integer tempo');
 check(r.deleted&&r.restored,'sequence library Redo restores exact saved item and picker state');
 check(JSON.stringify(r.inverse)===JSON.stringify([1,-1,0]),'sequence inverse transport map includes deleted and inserted steps');
 check(r.cleared,'new matrix edit discards sequence redo branch');
}
{
 const demoProject=factoryDemoProject(),copy=projectRecord('Test Project',[demoProject.patches[0]],[]);
 check(demoProject.name==='Demo'&&demoProject.patches.length===7&&demoProject.sequences.length===1&&demoProject.sequences[0].sequence.performanceData.tempo===3,'factory Demo is a standalone project with seven patches and integer BPM');
 const single=projectExport([demoProject]),decoded=decodeProjects(single);
 check(single.kind==='project'&&decoded.length===1&&JSON.stringify(decoded[0])===JSON.stringify(demoProject),'single project JSON roundtrips all patch and sequence records together');
 copy.workspace={private:'local unsaved draft'};
 const multiple=projectExport([demoProject,copy]);
 check(decodeProjects(multiple).length===2&&decodeProjects(multiple)[1].workspace.private==='local unsaved draft','multiple-project export and import preserves project boundaries and local workspace');
 check(uniqueProjectName('Demo',[demoProject])==='Demo 2','matching imported project name is safely uniquified');
 const invalid=structuredClone(single);invalid.patches[0].pins[0].gain='not numeric';
 check((()=>{try{decodeProjects(invalid);return false;}catch{return true;}})(),'invalid project rejected before switching libraries');
 const r=await app.testProjectSwitch(config,demoProject.patches[0]);
 check(r.switched&&r.isolated&&r.back&&r.retained&&r.originalSaved,'project switching isolates libraries and restores unsaved patch, sequence, selection and undo history');
 check(r.ownership,'project switching recalls patch center, project reverb/distributions and retains user output and editor selection');
 check(r.fresh&&r.legacyRetained&&r.named,'fresh catalog has only Demo; unnamed workspace can be saved');
 check(r.draftOnly&&r.independent&&r.overwritten,'Project Save commits named snapshot; Save As creates independent project without overwriting original');
}
check(app.testRandomEnabled(config),'actual editor random generation preserves master, source and remembered pin enable flags');
const root=new URL('../',import.meta.url);
const sw=readFileSync(new URL('sw.js',root),'utf8');
check([...sw.matchAll(/"\.\/([^"]*)"/g)].every(m=>!m[1]||existsSync(new URL(m[1],root))),'all service-worker asset paths resolve');
const dir=new URL('src/js/',root);
check(readdirSync(dir).filter(x=>x.endsWith('.mjs')).every(f=>[...readFileSync(new URL(f,dir),'utf8').matchAll(/from\s+['"](\.\/[^'"]+)['"]/g)].every(m=>existsSync(new URL(m[1],dir)))),'all static imports resolve');
console.log(checks+' regression checks passed');

// Always exercise the independent startup-version regression in the normal suite.
execFileSync(process.execPath,[fileURLToPath(new URL('./startup-version.mjs',import.meta.url))],{stdio:'inherit'});
