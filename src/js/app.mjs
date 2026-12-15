import {createUpdateChecker,fetchDeployedVersion} from './update-checker.mjs';
import {installPwaVersion} from './pwa-update.mjs';
import {limitFrequencyEnvelope,frequencyEnvelopeLimits,effectiveAudioCenter} from './frequency-envelope.mjs';
import { bindPopupPanel,mountPopupClose } from './popup-panel.mjs';
import { readPerformanceData, encodeSequenceRecord } from './sequence-performance.mjs';
import {projectRecord,factoryDemoProject,projectExport,readProjectArchive,identifyProject,
 summarizeProject,projectPayload,projectObjectNames,projectLibraryNames,storageLibrary,namedLibrary} from './projects.mjs';
import {createArchiveClient} from './archive-client.mjs';
import { DiagnosticSession } from './diagnostic-archive.mjs';
import { topologyStamp, patchTopology, createTopology, remapPatch, instrumentRemovalMap, matrixSourceOrder } from './topology-v103.mjs';
import { insertSegment, positionAtFrame, renderedNoteAtFrame, renderFrameAt, outputFrameAt, frameAtBeat, ShuffleBag } from './transport.mjs';
import { topology, configureModelTopology, sources, dests, wavePaths, pinKey, allowedPin, frequencyKeys, names, envelopeKinds, envelopeFields, envelopeLevelFields, clone, specialStep, patchAssignment, seqModes, parseIni, validEnvelope, /* randomTick, */ validPreset, validSequenceItem, exportHeader, APPLICATION_VERSION, decodeBundle, configuredValue, scaleModulationRoutes, generateEnvelope, randomCenterFrequency, randomPatchRoutes, zeroDelayPin, outputDelayForbidden } from './model.mjs';
import { registerPowerList, bindPowerList, pickerLabel, setPickerLabel } from './plist.mjs';
import { newestFirst, planAppendNames, sequenceUsesDeleted, dropDeletedReferences, undoUnassignedSteps, newCodename, patchVoice } from './library-data.mjs';
import { clampEnvelopeTimes } from './envelope-time.mjs';
import { registerEnvelopeGraph, shiftEnvelopeLevels, shiftFrequencyEnvelope } from './envelope-graph.mjs';
import {builtinProfiles,builtinNames,isBuiltinProfile,profileBundle,decodeProfileBundle} from './envelope-profiles.mjs';
import { ScopeComparison } from './scope-comparison.mjs';
import { OutputStageOutput, outputClipLookaheadFrames } from './engine-outputs.mjs';
import {PinScope} from './pin-scope.mjs';
import { bindNumberSpinner, octaveSemitoneText, mountEnvelopeEditors, mountConsoleToolbar, mountSaveControl, mountLibraryNameDialog, bindConsoleDropdown, renderRepeatButton, setTransportIcon, followScrollTarget } from './ui-components.mjs';
import { createPersistentStore } from './storage.mjs';
import {createNameAllocator,validateNameMetadata} from './name-allocator.mjs';
const nameAllocator=createNameAllocator();
let nameOperationBusy=false,nameDialog;
function allLibraryNames(extra=[]){
 const names=[...extra,...[...presets,...savedSequences,...unsupportedPresets,...unsupportedSequences].map(p=>p?.name)];
 for(const project of projects){
  if(project._saved)names.push(project.name);
  if(project._unloaded){names.push(...project._summary.listed.map(id=>project._summary.objects[id]));continue;}
  for(const library of [project,project.draftProject].filter(Boolean))for(const key of ['patches','sequences','unsupportedPatches','unsupportedSequences'])for(const item of library[key]??[])names.push(item?.name);
 }
 return names.filter(n=>typeof n==='string');
}
async function generatedNames(count=1,extra=[]){
 if(nameOperationBusy){error('Naming operation already in progress.');return null;}
 const workspace=activeProjectWorkspace();nameOperationBusy=true;
 try{const result=await nameAllocator.next(allLibraryNames(extra),count);if(projectSwitchBusy||activeProjectWorkspace()!==workspace){error('Project changed while naming. Please retry.');return null;}return result;}
 catch(e){error('Cannot allocate a name: '+e.message);return null;}
 finally{nameOperationBusy=false;}
}
function nameValidation(name,previous=null){
 const n=name.trim(),key=n.toLowerCase(),old=previous?.toLowerCase();
 if(!n||n.length>80)return 'Enter a name of 1–80 characters.';
 if(key!==old&&allLibraryNames().some(value=>value.toLowerCase()===key))return 'That name is already in use.';
 return null;
}
async function reserveChosenName(name,previous=null){
 const n=name.trim(),problem=nameValidation(n,previous);if(problem){error(problem);return null;}
 if(nameOperationBusy){error('Naming operation already in progress.');return null;}
 const workspace=activeProjectWorkspace();nameOperationBusy=true;
 try{
  await nameAllocator.reserveExisting([n]);
  if(activeProjectWorkspace()!==workspace){error('Project changed while naming.');return null;}
  const conflict=nameValidation(n,previous);if(conflict){error(conflict);return null;}return n;
 }catch(e){error('Cannot reserve name: '+e.message);return null;}
 finally{nameOperationBusy=false;}
}
async function saveNames(name){if(name==null)return generatedNames();const chosen=await reserveChosenName(name);return chosen?[chosen]:null;}
async function reserveImportedNames(names){await nameAllocator.reserveExisting(allLibraryNames(names));}

const $=id=>document.getElementById(id);
const storage=createPersistentStore({factory:globalThis.indexedDB,journal:(()=>{try{return globalThis.localStorage;}catch{return undefined;}})(),onError:message=>error(message),codec:{encodeRecords:values=>archiveIO.encodeRecords(values),decodeRecords:values=>archiveIO.decodeRecords(values)}});
let reverbUnlocked=false,updateChecker=null;
let matrixAllMode=false,activePalette="matrix-palette";
let lazyRendering=false,matrixDirty=false,sequenceRowsDirty=false;
const visibleConsole=id=>!lazyRendering||activePalette===id;
let hoverQuiet=false,outputScope=null;
let config,masterEnv,sourceEnvs=[],selectedMaster=false,pins=new Map(),selectedPin=null,selectedSource=null,frequency=[],volume,wet,decay,ctx,node,running=false,tailing=false,busy=false,sourceId=0;
let matrixNode,matrixPlaying=false,matrixSourceId=0,sequencePlaybackTopology;
let matrixPlaybackStartedAt=null,sequencePlaybackStartedAt=null;
const tailSources=new Set();
const matrixCommands=new Set(['matrix-start','patch','frequency','apply-preset','trigger-envelopes','pin-solo','pin-meter-active','pin-scope-active','step-preview-volume','feedback-trace-start','feedback-trace-stop']);
const outputCommands=new Set(['wet','decay','reverb-unlock','scope-active']);
let stepPreviewEnabled=false,previewVoiceSent=null,patchEditBaseline=null,patchExitChoice=null,approvedReload=false;
const cells=new Map(),sourceButtons=[],inputButtons=[];
function validPinKey(key){if(typeof key!=='string')return false;const [s,r]=key.split(':').map(Number);return Number.isInteger(s)&&Number.isInteger(r)&&pinKey(s,r)===key&&allowedPin(s,r);}
const extraSelectedPins=new Set();
let pinClipboard=null,pinDrag=null,pinDragSuppressed=false;
let pinEnvelopeClipboard=null,pinContextKey=null,soloPinKey=null,pinScopeView=null,pinMonitorState=null;
const glowingPinKeys=new Set();
function pinSelectionKeys(){return selectedPin===null?[]:[selectedPin,...extraSelectedPins].filter(key=>validPinKey(key));}
function selectedPinSources(){return [...new Set(pinSelectionKeys().map(key=>sources[Number(key.split(':')[0])].osc))];}
function setPinSelection(keys){
 if(selectedSource!==null&&selectedPin===null)rememberEnvelopeSelection();
 const unique=[...new Set(keys)].filter(key=>validPinKey(key));
 extraSelectedPins.clear();selectedPin=unique.pop()??null;
 for(const key of unique)extraSelectedPins.add(key);
 selectedSource=selectedPin===null?null:sources[Number(selectedPin.split(':')[0])].osc;selectedMaster=false;matrixAllMode=false;newRandomMode=false;
}
function connectedSelectedPins(){return pinSelectionKeys().filter(key=>pins.has(key));}

const presetKey='patch-matrix-presets-v1';
const stateKey='patch-matrix-state-v1';
const draftPatchName='Draft patch',draftSequenceName='Draft sequence';
const pinMemory=new Map(),envelopeSettings=new Map();
const envelopeProfileKey='pin-synth-envelope-profiles-v1';let envelopeProfiles={amp:{},freq:{}};
const dspKey='patch-matrix-dsp-factor-v93';
let dspPreference=0,activeDSPFactor=1,tailWatchdog=null,audioTest=null,outputGain=null,outputStage=null,emergencyStopping=false;
let audioGapSummary="No playback measured.";
function dspFactor(){return dspPreference||config?.dsp?.oversampling||1;}
function renderDSPSettings(){
 const factor=dspFactor(),el=$('dsp-factor');if(!$('instrument-settings').open)el.value=String(factor);el.disabled=busy||seqRunning||!!audioTest;
}
// Output controls belong to this installation.
const outputLevelKey='pin-synth-output-level',outputSoftClipKey='pin-synth-output-soft-clip';
let frozenOutputClipActive=false;
let outputSoftClip=true,outputClipActive=false;
let centerScalePercent=100,randomDistributionEnabled={amp:true,freq:true};
function setRandomDistributionEnabled(kind,enabled){randomDistributionEnabled={...randomDistributionEnabled,[kind]:!!enabled};persistState();}
function readPerformancePreferences(){
 centerScalePercent=config.centerFrequencyScale.default;volume=config.outputVolume.default;
 try{
  const value=localStorage.getItem(outputLevelKey);
  if(value!==null&&Number.isFinite(Number(value)))volume=configuredValue(Number(value),config.outputVolume);
  outputSoftClip=localStorage.getItem(outputSoftClipKey)!=='false';
 }catch{}
}
function setOutputLevel(value){
 volume=configuredValue(value,config.outputVolume);
 try{localStorage.setItem(outputLevelKey,String(volume));}catch{}
 if(outputGain&&!emergencyStopping){
  outputGain.gain.setTargetAtTime(volume,ctx.currentTime,.005);
  diagnosticEvent('output-volume',{value:volume});
 }
}
function setCenterScalePercent(value){
 const next=configuredValue(value,config.centerFrequencyScale);
 centerScalePercent=next;sendPatch();
 updateFrequencyUI(false);updateSaveButton();
}
function patchCenterScale(p){return configuredValue(Number.isFinite(p?.centerScalePercent)?p.centerScalePercent:config.centerFrequencyScale.default,config.centerFrequencyScale);}
function projectOutputSnapshot(){return {wet,decay,reverbUnlocked};}
function restoreProjectOutput(out){
 wet=configuredValue(Number.isFinite(out?.wet)?out.wet:config.reverbMix.default,config.reverbMix);
 decay=configuredValue(Number.isFinite(out?.decay)?out.decay:config.reverbTail.default,config.reverbTail);
 reverbUnlocked=out?.reverbUnlocked===true;send('wet',{value:wet});send('decay',{value:decay});send('reverb-unlock',{value:reverbUnlocked});
}
function readProjectSettings(state){
 randomDistributionEnabled={amp:state?.randomDistributionEnabled?.amp!==false,freq:state?.randomDistributionEnabled?.freq!==false};
 restoreProjectOutput(state?.projectOutput);
}
function readDSPPreference(){try{const v=Number(localStorage.getItem(dspKey));if([1,2,4,8].includes(v))dspPreference=v;}catch{}renderDSPSettings();}
function setDSPPreference(v){
 if(busy||seqRunning||audioTest||![1,2,4,8].includes(v)||v===dspFactor())return;
 dspPreference=v;try{localStorage.setItem(dspKey,String(v));}catch{}
 if(node&&v!==activeDSPFactor){
  const restart=running;running=false;closeAudioOutput();transport();
  if(restart)return startPlayback();
 }
 renderDSPSettings();
}
const globalEnvelopeFields={amp:{},freq:{}};
let newRandomMode=false,randomTemplates={amp:{all:{},pins:{}},freq:{all:{},pins:{}}},templateGesture=null;
const distributionSpinners=new Map(),envelopeValueSpinners=new Map();
function envelopeScope(kind){
 if(newRandomMode||matrixAllMode)return null;
 return kind==='amp'?(selectedMaster?'master':selectedPin):selectedMaster?null:selectedSource;
}
function randomTemplate(kind,key){
 const group=randomTemplates[kind==='master'?'amp':kind];
 return {...group.all};
}
function templateFieldKey(kind,field){
 const key=envelopeScope(kind);
 if(kind==='amp'&&field==='delay'&&!newRandomMode&&!matrixAllMode&&extraSelectedPins.size)return pinSelectionKeys().find(k=>!outputDelayForbidden(k))??key;
 return key;
}
function templateValue(kind,key,field){
 if(kind==='amp'&&field==='delay'&&outputDelayForbidden(key))return {value:0,percent:100};
 const type=kind==='amp'&&key==='master'?'master':kind;
 const base=defaultEnvelope(type)[field];
 const rule=randomTemplate(kind,key)[field]??{value:base,percent:0};
 if(envelopeLevelFields.includes(field))return {...rule,value:envelopeFieldValue(kind,key,field,rule.value)};
 if(['delay','attack','sustain','release'].includes(field)&&rule.value!==null)return {...rule,value:Math.max(0,Math.min(config.envelopeTime.max,rule.value))};
 return field==='sustain'&&rule.value===null?{value:base,percent:0}:rule;
}
function setTemplateField(kind,field,value,percent){
 const group=randomTemplates[kind],key=envelopeScope(kind);
 const keys=[null];
 for(const key of keys){
  if(kind==='amp'&&field==='delay'&&outputDelayForbidden(key))continue;
  const target=key===null?group.all:(group.pins[key]??={});
  const previous=templateValue(kind,key,field);
  target[field]={value:value===undefined?previous.value:envelopeFieldValue(kind,key,field,value),percent:percent===undefined?previous.percent:Math.max(0,Math.min(100,Math.round(percent/10)*10))};
 }
}
function beginTemplateGesture(){
 if(templateGesture===null){finishSliderEdit();templateGesture=clone(randomTemplates);}
}
function finishTemplateGesture(){
 if(templateGesture===null)return;
 const before=templateGesture;templateGesture=null;
 if(JSON.stringify(before)!==JSON.stringify(randomTemplates)){pushProjectUndo({randomTemplates:before,templateTopology:topologyStamp(topology),action:'New Random settings'});persistState();updateBack();}
}
function stopEnvelopeGestures(){
 for(const kind of envelopeKinds)$(kind+'-graph').stop?.();
 for(const spinner of distributionSpinners.values())spinner.stop();for(const spinner of envelopeValueSpinners.values())spinner.stop();
 finishTemplateGesture();finishSliderEdit();
}
let lastEnvelopeSelection=null;
function envelopeEditTarget(){return newRandomMode?'random':allEnvelopeScope()?'all':selectedMaster?'master':sourceOnlyScope()?'source':'pin';}
function rememberEnvelopeSelection(){
 const prior=lastEnvelopeSelection??{keys:[],source:null};
 if(selectedPin!==null)prior.keys=pinSelectionKeys();
 if(selectedSource!==null)prior.source=selectedSource;
 lastEnvelopeSelection=prior;
}
function rememberedEnvelopeSelection(){
 const keys=(selectedPin!==null?pinSelectionKeys():lastEnvelopeSelection?.keys??[]).filter(k=>validPinKey(k)&&pins.has(k));
 const source=selectedSource??lastEnvelopeSelection?.source??null;
 return {keys,source:source!==null&&topology.oscillators[source]?source:null};
}
function setEnvelopeEditTarget(mode){
 if(!['pin','source','master','all','random'].includes(mode))return false;
 const prior=rememberedEnvelopeSelection();
 if(mode==='pin'&&!prior.keys.length||mode==='source'&&prior.source===null)return false;
 stopEnvelopeGestures();rememberEnvelopeSelection();
 newRandomMode=mode==='random';matrixAllMode=mode==='all'||newRandomMode;selectedMaster=mode==='master';
 if(mode==='pin')setPinSelection(prior.keys);
 else if(mode==='source'||mode==='master'){extraSelectedPins.clear();selectedPin=null;selectedSource=mode==='source'?prior.source:null;}
 updatePins();updateFrequencyUI();renderEnvelopeUI();saveEditorSelection();return true;
}
function renderEnvelopeTarget(){
 const active=envelopeEditTarget(),prior=rememberedEnvelopeSelection();
 for(const mode of ['pin','source','master','all','random']){
  const b=$('envelope-target-'+mode);b.setAttribute('aria-pressed',String(active===mode));
  b.disabled=mode==='pin'&&!prior.keys.length||mode==='source'&&prior.source===null;
 }
}
function clearGlobalEnvelopeFields(){globalEnvelopeFields.amp={};globalEnvelopeFields.freq={};}
let history=[],sliderEdit=null,storageWarned=false;
let unsupportedPresets=[],unsupportedSequences=[];
let presets=[],workingPresetId=null,selectedPreset=null,presetPlaceholder=null;
let undoSerial=0,seqRange=null,seqMulti=null,seqAnchor=-1,stepClipboard=[],stepDrag=null,stepPastePreview=null;
let projectHistory=[];
const patchRedo=[],sequenceRedo=[],projectRedo=[];let redoSerial=0;
const historyKinds=['patch','sequence','project'];
const undoLogs=()=>({patch:history,sequence:sequenceHistory,project:projectHistory});
const redoLogs={patch:patchRedo,sequence:sequenceRedo,project:projectRedo};
const liveEditStatuses=new Map();
const redoKey='pin-synth-redo';
const editStatusKey=kind=>kind==='project'?activeProjectId:kind;
const editEntryKey=entry=>entry.undoOrder??-entry.redoOrder;
function editStatus(kind,read){
 const key=editStatusKey(kind);
 let status=liveEditStatuses.get(key);
 if(!status){status={dirty:read(),entries:new Map()};liveEditStatuses.set(key,status);}
 return status;
}
function resetEditStatus(kind,dirty){
 liveEditStatuses.delete(editStatusKey(kind));
 if(dirty!==undefined)editStatus(kind,()=>dirty);
}
function persistRedo(){storage.write(redoKey,Object.fromEntries(historyKinds.map(kind=>[kind,[...redoLogs[kind]]])));}
function discardRedoEntries(){
 for(const kind of historyKinds){
  const status=liveEditStatuses.get(editStatusKey(kind));
  for(const entry of redoLogs[kind])status?.entries.delete(editEntryKey(entry));
  redoLogs[kind].length=0;
 }
}
function clearRedo(){
 const dirty=historyKinds.some(kind=>redoLogs[kind].length);
 discardRedoEntries();
 if(dirty)persistRedo();
 updateRedoButtons();
}
function updateRedoButtons(){
 const doc=globalThis.document;
 for(const [id,count] of [['redo',patchRedo.length],['sequence-redo',sequenceRedo.length],['global-redo',patchRedo.length+sequenceRedo.length+projectRedo.length]]){
  const el=doc?.getElementById(id);if(el){el.disabled=!count;el.title='Redo previous change ('+count+')';}
 }
}
function recordUndo(kind,entry,dirty){
 const record={...entry,undoOrder:++undoSerial},status=liveEditStatuses.get(editStatusKey(kind));
 if(dirty!==undefined&&status){status.entries.set(editEntryKey(record),status.dirty);status.dirty=dirty;}
 clearRedo();return undoLogs()[kind].push(record);
}
const pushPatchUndo=(entry,dirty)=>recordUndo('patch',entry,dirty);
function pushSequenceUndo(entry){
 if(entry.saved)return recordUndo('sequence',entry);
 sequenceEditDirty();
 return recordUndo('sequence',entry,true);
}
function pushProjectUndo(entry){
 editStatus('project',()=>false);
 return recordUndo('project',entry,true);
}
// Capture the actual inverse before restoration, never call a randomizer on Redo.
function moveHistoryEntry(kind,from,to,inverse,redo){
 const before=from.pop(),after={...inverse,...(redo?{undoOrder:++undoSerial}:{redoOrder:++redoSerial})};
 const status=liveEditStatuses.get(editStatusKey(kind)),key=editEntryKey(before);
 if(status?.entries.has(key)){
  status.entries.set(editEntryKey(after),status.dirty);status.dirty=status.entries.get(key);status.entries.delete(key);
 }else if(!before.randomTemplates)resetEditStatus(kind);
 to.push(after);
 persistRedo();
 updateRedoButtons();
}
let savedSoundStates=new WeakMap();
const draftSequenceKey='patch-matrix-sequence-v1';
const savedSequencesKey='patch-matrix-saved-sequences-v1';
const selectedSequenceKey='pin-synth-selected-sequence';
let savedSequences=[],sequenceHistory=[],sequenceGesture=null;
const consoleSaves=new Map();
const managedLists=new Map();
function mountPowerList(id,search,actions){
 managedLists.set(id,bindPowerList($(id),$(search),$(id+'-actions'),actions));
}
const projectManifestKey='pin-synth-project-manifest-v2';
const projectManifestVersion=6,projectRecordPrefix='project-catalog:';
let archiveIO=null;
const projectTimings=[];
let projects=[],activeProjectId=null,nextProjectOrder=0,projectsReady=false,projectSwitchBusy=false,projectSaveBusy=false;
const approve=message=>globalThis.confirm?.(message)===true;
let projectUiLocked=false,libraryActionBusy=false;
function syncAppLock(){
 for(const root of document.body.querySelectorAll(':scope > :not([data-library-dialog])'))root.inert=libraryActionBusy;
 for(const id of ['instrument','global-menu','global-menu-toggle'])$(id).inert=projectUiLocked||libraryActionBusy;
}
function lockProjectUI(locked){projectUiLocked=locked;syncAppLock();}
async function runLibraryAction(operation,kind,perform){
 if(projectUiLocked||libraryActionBusy||projectSwitchBusy||projectSaveBusy)return false;
 const focus=document.activeElement;
 libraryActionBusy=true;syncAppLock();
 try{
  stopEnvelopeGestures();stopSequenceNumberControls();finishSliderEdit();sequenceGesture=null;
  if(sequenceSaveTimer||sequenceIdleSave)persistSequence(false);
  return await perform();
 }catch(e){error(operation+' '+kind+' failed: '+e.message);return false;}
 finally{
  libraryActionBusy=false;syncAppLock();
  if(document.activeElement===document.body&&focus?.isConnected)focus.focus();
 }
}

let sequence=null,seqRunning=false,seqPaused=false,seqAwaitingResume=false,seqStarting=false,seqId=0,seqActive=-1,seqLastNote=null;
let seqLayoutRevision=0,seqAssignmentRevision=0,seqAuditionVoice=null,seqVoice=null,sequenceSaveTimer=0,sequenceIdleSave=0;
const seqCards=[],seqPitches=[],seqReadouts=[],seqPickers=[],seqSelectButtons=[];
const selectedRows=new Set(),seqLastRandomVoices=new Map();
let sequenceRowSize=8,renderedRowSize=0,seqRowMode=false,seqRowOperation=null;
const seqCompactLabels=[],seqRowElements=[],seqRowChecks=[];
let seqFollow=false,seqMore=false,seqFollowFrame=null,seqFollowRow=-1,seqResizeObserver=null;
let wakeLock=null,wakePending=false,audioRecovery=null,seqLastClockFrame=-1,seqLastClockAt=0,seqStallReported=false;
const sequenceViewKey='patch-matrix-sequencer-view-v1';
let seqSeekToken=0;
let stepScope='selected';
let stepPaneIndex=-1,stepPaneChoice=null,stepPaneGroupChoice=null,stepPreviewIndex=-1;
let seqSelected=-1;
const seqRandomVoices=new Map();
let preparedSteps=new WeakMap(),randomPatchOptions=new Map();
const randomPatchGroups=new Map(),namedStepCopies=new WeakMap(),wirePatchCopies=new WeakMap();
let fittedSequencePatches=new WeakMap();
// The worklet owns event identity. An independent playback delay measurement
// distinguishes the sample being rendered from the sample reaching the device.
const seqTransportSegments=[],seqNoteMetadata=new Map(),seqRenderedPatches=new Map();
const seqPatchIds=new WeakMap();
let normalizedLibrary=new WeakMap();let seqSentLibrary=null,playbackStatsSample=null,playbackStatsAt=-Infinity,outputTimingSample=null,outputTimingAt=-Infinity;
let seqPatchSerial=0,seqPresentationFrame=null,seqLatestRendered=null,seqDisplayFrame=-1,seqVisualBeat=-1,seqLastPaintTime=0,seqMissingBeat=-1;
// Diagnostic telemetry stays in memory, on the user's device. No audio,
// network requests, storage writes or console logging on the audio thread.
// Local, default-on diagnostic recording. No microphone access, server
// upload, or encoding on the real-time thread. Can be disabled for playing.
const diagnosticSupported=typeof Blob!=='undefined'&&typeof URL!=='undefined'&&typeof URL.createObjectURL==='function';
const diagnosticPreferenceKey='patch-matrix-diagnostic-enabled',diagnosticDetailKey='patch-matrix-diagnostic-detail';
let diagnosticEnabled=diagnosticSupported,diagnosticDetail='light';
let diagnosticSession=null,diagnosticStatus='Ready to record a Light diagnostic ZIP.',lastDiagnosticZip=null,preDiagnosticEvents=[];
function diagnosticPreferenceLocked(){return !diagnosticSupported||!!node||busy||!!audioTest;}
function diagnosticReadyStatus(){return diagnosticEnabled?'Ready to record a '+(diagnosticDetail==='heavy'?'Heavy':'Light')+' diagnostic ZIP.':'Automatic diagnostic recording disabled.';}
function readDiagnosticPreference(){
 try{diagnosticEnabled=diagnosticSupported&&localStorage.getItem(diagnosticPreferenceKey)!=='false';diagnosticDetail=localStorage.getItem(diagnosticDetailKey)==='heavy'?'heavy':'light';}
 catch{diagnosticEnabled=diagnosticSupported;diagnosticDetail='light';}
 diagnosticStatus=diagnosticReadyStatus();
}
function setDiagnosticPreference(enabled,detail=diagnosticDetail){
 if(diagnosticPreferenceLocked())return false;
 const next=!!enabled,nextDetail=detail==='heavy'?'heavy':'light';
 if(next!==diagnosticEnabled||nextDetail!==diagnosticDetail){
  diagnosticEnabled=next;diagnosticDetail=nextDetail;diagnosticStatus=diagnosticReadyStatus();preDiagnosticEvents=[];
  try{localStorage.setItem(diagnosticPreferenceKey,String(next));localStorage.setItem(diagnosticDetailKey,nextDetail);}catch{}
 }
 renderAudioDiagnostics();return true;
}
// Sample cumulative hardware-playback starvation counters directly. These
// bound underruns to intervals, not precise hardware sample indices.
function sampleDiagnosticDevice(session,audio){
 if(!session||!audio||session.closed)return;
 const atMs=performance.now();let stats=null;
 try{const p=audio.playbackStats;if(p)stats={underrunEvents:p.underrunEvents,underrunDuration:p.underrunDuration,totalDuration:p.totalDuration};}catch{}
 session.event({type:'diagnostic-device-sample',atMs,contextSeconds:audio.currentTime,state:audio.state,previousSampleAtMs:session.lastDeviceSampleAt??null,stats});
 session.lastDeviceSampleAt=atMs;
}
function startDiagnosticDevicePoll(session,audio){
 const tick=()=>{if(session.closed||audio.state==='closed')return;sampleDiagnosticDevice(session,audio);session.devicePoll=setTimeout(tick,100);};
 tick();
}
function diagnosticEvent(type,details={}){
 if(!diagnosticEnabled&&!diagnosticSession)return;
 const e={type,atMs:performance.now(),contextSeconds:ctx?.currentTime??null,...details};
 if(diagnosticSession)diagnosticSession.event(e);
 else if(type==='ui'){preDiagnosticEvents.push(e);if(preDiagnosticEvents.length>256)preDiagnosticEvents.shift();}
}
function recordDiagnosticUI(e){
 const el=e.target?.closest?.('button,input,select,[role="button"],[role="checkbox"],[role="option"],[role="slider"],[role="spinbutton"],[role="stepper"],[data-handle]');
 if(!el)return;
 const kind=el.type,control=el.id||el.getAttribute?.('aria-label')||el.getAttribute?.('data-key')||el.textContent?.trim().slice(0,80);
 if(e.type==='keydown'&&!['Enter',' ','Escape','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','Delete','Tab'].includes(e.key))return;
 diagnosticEvent('ui',{action:e.type,control,label:el.getAttribute?.('aria-label')||el.textContent?.trim().slice(0,80),kind,palette:activePalette,running,tailing,busy,pointer:e.type.startsWith('pointer')?[e.clientX,e.clientY]:undefined,key:e.type==='keydown'?e.key:undefined,value:kind==='range'||kind==='number'||el.tagName==='SELECT'?el.value:kind==='checkbox'?el.checked:undefined});
}
function diagnosticPatchSnapshot(patch=currentPreset()){
 const named=activeNamedPatch();
 const name=named?.name??draftPatchName;
 return {patch:{...patch,name},identity:{name,saved:!!named,modified:!!named&&!sameSavedSound(named,patch)}};
}
function diagnosticFilename(info){
 // Keep the full name in the manifest; remove only filename-unsafe
 // characters and bound its length on Android and Windows filesystems.
 const identity=info.patchIdentityAtStart;
 const label=(info.playbackMode==='sequence'?(info.sequenceName||draftSequenceName):identity?.name??draftPatchName)+(identity?.modified&&info.playbackMode!=='sequence'?'-edited':'');
 const safe=label.replace(/[^\p{L}\p{N}._-]+/gu,'-').replace(/^[-.]+|[-.]+$/g,'').slice(0,80)||'Unsaved';
 return 'patch-matrix-diagnostic-'+info.diagnosticMode+'-'+info.dspFactor+'x-'+safe+'-'+info.startedAt.replace(/[:.]/g,'-')+'.zip';
}
function beginDiagnostic(audio,mode='matrix'){
 if(!diagnosticEnabled)return null;
 const snapshot=diagnosticPatchSnapshot();
 const session=new DiagnosticSession({kind:'patch-matrix-synth-diagnostic',version:APPLICATION_VERSION,engineRevision:APPLICATION_VERSION,diagnosticMode:diagnosticDetail,dspFactor:activeDSPFactor,playbackMode:mode,sequenceName:mode==='sequence'?(activeNamedSequence()?.name??draftSequenceName):undefined,sequenceAtStart:mode==='sequence'?sequenceSnapshot():undefined,patchIdentityAtStart:snapshot.identity,nativeTapCapture:diagnosticDetail==='heavy'?'32-device-frames-every-0.125s':'none',centerScalePercent,centerScaleScope:"audio-oscillators",deviceSampleIntervalMs:100,startedAt:new Date().toISOString(),performanceTimeOrigin:performance.timeOrigin??null,deviceRate:audio.sampleRate,dspRate:audio.sampleRate*activeDSPFactor,topology:topologyStamp(topology),patchAtStart:snapshot.patch,outputSettings:{volume,wet,decay,reverbUnlocked,outputSoftClip},userAgent:navigator.userAgent,baseLatency:audio.baseLatency??null,outputLatency:audio.outputLatency??null});
 for(const e of preDiagnosticEvents)session.event(e);preDiagnosticEvents=[];
 session.event({type:'capture-start',atMs:performance.now(),contextSeconds:audio.currentTime});
 diagnosticSession=session;diagnosticStatus='Recording '+(diagnosticDetail==='heavy'?'Heavy replay + native tap windows':'Light output and state')+' · exports automatically after Stop audio.';startDiagnosticDevicePoll(session,audio);renderAudioDiagnostics();
 return session;
}
function acceptDiagnostic(session,m){
 if(!session||!m?.type?.startsWith('diagnostic-'))return false;
 if(m.type==='diagnostic-stream'||m.type==='diagnostic-chunk'||m.type==='diagnostic-checkpoint')session.receive(m);
 else session.event({type:m.type,atMs:performance.now(),...m});
 if(m.type==='diagnostic-postroll-done'&&session.finish)session.finish('complete',m);
 if(m.type==='diagnostic-flushed'&&m.flushId==='postroll-end')session.finalFlush?.(true);
 return true;
}
function downloadDiagnostic(){
 if(!lastDiagnosticZip)return;
 const url=URL.createObjectURL(lastDiagnosticZip.blob),link=document.createElement('a');
 link.href=url;link.download=lastDiagnosticZip.name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function finishDiagnostic(session,audio,worklet,reason){
 // The source graph is disconnected now; keep the downstream probe
 // connected for one second to capture anything that actually arrives.
 const probe=session.probe;sampleDiagnosticDevice(session,audio);session.event({type:'synth-disconnected',reason,atMs:performance.now(),contextSeconds:audio?.currentTime??null,outputTimestamp:audio?.getOutputTimestamp?.()??null,device:audio?deviceClockDiagnostics(audio):null});
 const endSnapshot=diagnosticPatchSnapshot(),patchAtEnd=endSnapshot.patch,stopDiagnostics=audioGapSummary;
 diagnosticStatus='Recording one second after synth disconnection…';renderAudioDiagnostics();
 let timer,done=false;
 session.finish=async(status,postroll=null)=>{
  if(done)return;done=true;clearTimeout(timer);clearTimeout(session.devicePoll);
  // The probe has exactly one second of downstream data. Give the
  // disconnected synth a bounded opportunity to flush its remaining taps.
  let finalFlush=false;
  if(worklet&&audio?.state==='running')finalFlush=await new Promise(resolve=>{
   const t=setTimeout(()=>{session.finalFlush=null;resolve(false);},150);
   session.finalFlush=value=>{clearTimeout(t);session.finalFlush=null;resolve(value);};
   try{worklet.port.postMessage({type:'diagnostic-flush',flushId:'postroll-end'});}catch{session.finalFlush(false);}
  });
  session.event({type:'final-engine-flush',acknowledged:finalFlush,atMs:performance.now()});
  sampleDiagnosticDevice(session,audio);session.event({type:'capture-end',atMs:performance.now(),contextSeconds:audio?.currentTime??null,device:audio?deviceClockDiagnostics(audio):null,status,postroll});
  try{probe?.disconnect();}catch{}
  if(audio?.state!=='closed')audio?.close().catch(()=>{});
  diagnosticStatus='Packaging diagnostic ZIP…';renderAudioDiagnostics();
  try{
   const blob=await session.archive({endedAt:new Date().toISOString(),stopReason:reason,postrollStatus:status,postroll,finalEngineFlushAcknowledged:finalFlush,patchAtEnd,patchIdentityAtEnd:endSnapshot.identity,patchAtStop:session.stopSnapshot?.patch??null,patchIdentityAtStop:session.stopSnapshot?.identity??null,lastRenderedSequenceNote:session.lastRenderedSequenceNote??null,stopDiagnostics});
   lastDiagnosticZip={blob,name:diagnosticFilename(session.info)};
   diagnosticStatus='Diagnostic ZIP ready · '+(blob.size/1048576).toFixed(1)+' MB'+(status==='complete'?' · post-stop captured':' · post-stop incomplete');
   renderAudioDiagnostics();downloadDiagnostic();
  }catch(e){diagnosticStatus='Diagnostic ZIP failed: '+e.message;renderAudioDiagnostics();}
 };
 if(probe&&audio?.state==='running'){
  timer=setTimeout(()=>session.finish('postroll-timeout'),2500);
  try{probe.port.postMessage({type:'diagnostic-postroll',seconds:1});}catch{session.finish('probe-message-failed');}
 }else session.finish('probe-unavailable');
}
function logSync(type,details={}){if(diagnosticSession)diagnosticEvent('telemetry',{event:type,details});}
// Opt-in local, bounded diagnostic capture; never write or send audio to the network.
let feedbackTraceState='idle',feedbackTraceReport=null;
function renderFeedbackTrace(){
 const button=$('feedback-trace'),status=$('feedback-trace-status');
 if(!button||!status)return;
 button.disabled=feedbackTraceState==='waiting'||(feedbackTraceState==='idle'&&(!matrixPlaying||busy));
 button.textContent=feedbackTraceState==='recording'?'Stop trace':feedbackTraceState==='waiting'?'Collecting trace…':feedbackTraceState==='ready'?'Download feedback trace':'Capture feedback trace';
 status.textContent=feedbackTraceState==='recording'?'Capturing oscillator events. Stop trace before stopping the matrix.':feedbackTraceState==='waiting'?'Waiting for the worklet…':feedbackTraceState==='ready'?'Trace ready. Download the file and share it for analysis.':'Start the matrix, capture during clicking, then stop capture to save the trace.';
}
function clickFeedbackTrace(){
 if(feedbackTraceState==='ready'){
  const url=URL.createObjectURL(new Blob([JSON.stringify(feedbackTraceReport)+'\n'],{type:'text/plain'}));
  const link=document.createElement('a');link.href=url;link.download='synth-feedback-trace-v'+APPLICATION_VERSION+'.txt';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  feedbackTraceState='idle';feedbackTraceReport=null;
 }else if(feedbackTraceState==='recording'&&matrixNode){feedbackTraceState='waiting';send('feedback-trace-stop');}
 else if(feedbackTraceState==='idle'&&matrixPlaying&&!busy){feedbackTraceState='recording';feedbackTraceReport={version:APPLICATION_VERSION,engineRevision:APPLICATION_VERSION,patch:currentPreset(),sampleRate:ctx?.sampleRate,dspFactor:activeDSPFactor};send('feedback-trace-start');}
 renderFeedbackTrace();
}
function receiveFeedbackTrace(m){
 if(!feedbackTraceReport)return;
 Object.assign(feedbackTraceReport,m,{audioGaps:audioGapSummary});feedbackTraceReport.patchAtEnd=currentPreset();
 feedbackTraceState='ready';renderFeedbackTrace();
}

function setRange(el,c,v,log=false){
 el.min=log?Math.log2(c.min):c.min;el.max=log?Math.log2(c.max):c.max;el.step=log?'any':c.step;el.value=log?Math.log2(Math.max(c.min,Math.min(c.max,v))):v;el.disabled=false;
}
function fmt(v){return Number(v.toFixed(2)).toString()}
function pct(v){return Math.round(v*100)+'%'}
function waveSvg(name){return '<svg class="source-icon" viewBox="0 0 24 16" aria-hidden="true"><path d="'+wavePaths[name]+'" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'}
function selectInstrument(index){
 stopEnvelopeGestures();rememberEnvelopeSelection();matrixAllMode=false;newRandomMode=false;
 selectedMaster=false;extraSelectedPins.clear();selectedPin=null;selectedSource=index;updatePins();updateFrequencyUI();saveEditorSelection();
}
function updateInstrumentSelection(){
 if(!visibleConsole('matrix-palette'))return;
 const selectedSources=selectedPin===null?(selectedSource===null?[]:[selectedSource]):selectedPinSources();
 for(const [i,b] of sourceButtons.entries()){const on=selectedSources.includes(sources[i].osc);b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));}
 for(const [b,i] of inputButtons){const on=selectedSources.includes(i);b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));}
 renderInstrumentCommands();
}
function renderMatrix(){
 if(!visibleConsole('matrix-palette')){matrixDirty=true;return;}matrixDirty=false;
 const table=$('matrix');table.replaceChildren();cells.clear();sourceButtons.length=0;inputButtons.length=0;
 const thead=document.createElement('thead');
 const groups=topology.oscillators.filter(o=>o.audio).map((o,i)=>'<th class="osc'+(i%2+1)+(i?' divider-col':'')+'" colspan="'+topology.ports.filter(p=>p.osc===o.index).length+'" scope="colgroup"><button type="button" class="instrument-heading" id="instrument-heading-'+o.index+'" aria-label="Select '+o.name+'" aria-pressed="false">'+o.name+' <span class="instrument-frequency" data-center-index="'+o.index+'"></span></button></th>').join('');
 thead.innerHTML='<tr><th class="corner" rowspan="2" scope="col"><strong>Sources</strong>Inputs →</th>'+groups+'<th class="outhead divider-col" rowspan="2" scope="col"><button type="button" id="master-select" class="master-select" aria-label="Select master output amplitude envelope" aria-pressed="false" title="Select master output envelope">OUT<span>ENV</span></button></th></tr><tr>'+topology.ports.filter(p=>p.type!=='out').map((p,i)=>'<th scope="col" title="'+p.name+'" class="'+(i&&topology.ports[i-1].osc!==p.osc?'divider-col':'')+'"><button type="button" class="instrument-heading" id="instrument-port-'+i+'" aria-label="Select '+p.name+' oscillator" aria-pressed="false">'+p.label+'</button></th>').join('')+'</tr>';
 table.style?.setProperty('--matrix-inputs',String(topology.ports.length));

 table.append(thead);
 for(const o of topology.oscillators.filter(o=>o.audio)){const b=$('instrument-heading-'+o.index);b.addEventListener('click',()=>selectInstrument(o.index));inputButtons.push([b,o.index]);}
 for(const [i,p] of topology.ports.entries())if(p.type!=='out'){const b=$('instrument-port-'+i);b.addEventListener('click',()=>selectInstrument(p.osc));inputButtons.push([b,p.osc]);}
 $('master-select').addEventListener('click',()=>{
  setEnvelopeEditTarget(envelopeEditTarget()==='master'?'all':'master');
 });
 const tbody=document.createElement('tbody');
 matrixSourceOrder(topology).forEach((s,i,order)=>{
  const source=sources[s];
  const tr=document.createElement('tr');
  if(i>0&&sources[order[i-1]].osc!==source.osc)tr.className='group-start';
  const th=document.createElement('th');th.className='source-cell';th.scope='row';
  const b=document.createElement('button');b.type='button';b.className='source';b.title='Tune '+source.name;
  b.setAttribute('aria-label',source.name+' '+source.wave+' — select center frequency');
  b.innerHTML=waveSvg(source.wave)+'<span class="source-info"><b>'+source.name+(!topology.oscillators[source.osc].audio&&(i===0||sources[order[i-1]].osc!==source.osc)?' <span class="instrument-frequency" data-center-index="'+source.osc+'"></span>':'')+'</b><small>'+source.wave+'</small></span>';
  b.addEventListener('click',()=>selectInstrument(source.osc));sourceButtons[s]=b;th.append(b);tr.append(th);
  dests.forEach((dest,r)=>{
   const td=document.createElement('td');td.className='matrix-cell'+(r===topology.output?' out-cell':'')+(r>0&&topology.ports[r-1].osc!==topology.ports[r].osc?' divider-col':'');
   if(!allowedPin(s,r)){td.classList.add('unavailable');const reason=topology.ports[r].type==='sync'?'Sync accepts square waves only':source.syncOnly?'LFO square is a sync trigger only':'LFO cannot connect to output';td.setAttribute('aria-label',reason);td.title=reason;tr.append(td);return;}
   const pin=document.createElement('button');pin.type='button';pin.innerHTML='<span class="socket"></span>';
   const key=pinKey(s,r);pin.setAttribute('data-pin-key',key);
   pin.addEventListener('click',e=>{if(pinDragSuppressed&&e?.detail!==0){pinDragSuppressed=false;return;}selectPin(s,r,!!(e?.ctrlKey||e?.metaKey));});
   pin.addEventListener('contextmenu',e=>openPinContext(e,key));
   bindPinDrag(pin,key);cells.set(key,pin);td.append(pin);tr.append(td);
  });tbody.append(tr);
 });table.append(tbody);
}
function send(type,payload={}){
 const target=matrixCommands.has(type)?matrixNode??node:node;
 if(!target)return;
 if(type==='matrix-start')matrixPlaybackStartedAt=ctx?.currentTime??null;
 if(type==='sequence-start')sequencePlaybackStartedAt=ctx?.currentTime??null;
 const session=diagnosticSession;
 if(session){const diagnosticId=session.commandId=(session.commandId??0)+1;
  // Named association is captured at playback and on patch replacements.
  // Live route edits carry the actual data in this same command log.
  const patchIdentity=['matrix-start','apply-preset'].includes(type)&&!seqRunning?diagnosticPatchSnapshot(payload.patch).identity:undefined;
  const patchAssociation=type==='patch'&&!seqRunning?activeNamedPatch()?.name??draftPatchName:undefined;
  diagnosticEvent('command',{command:type,diagnosticId,payload,patchIdentity,patchAssociation});target.port.postMessage({type,...payload,diagnosticId});}
 else target.port.postMessage({type,...payload});
 if(outputCommands.has(type))matrixNode?.port.postMessage({type,...payload});
}
function envConfig(kind,field){return config[kind+field[0].toUpperCase()+field.slice(1)]}
function defaultEnvelope(kind){
 const envelope={delay:0,startLevel:envConfig(kind,'startLevel').default,attack:envConfig(kind,'attack').default,sustain:envConfig(kind,'sustain').default,level:envConfig(kind,'level').default,
  release:envConfig(kind,'release').default,endLevel:envConfig(kind,'endLevel').default,enabled:true};
 return kind==='freq'?limitFrequencyEnvelope(envelope,frequencyEnvelopeLimits(config)):envelope;
}
function normalizeEnvelope(e,kind,noDelay=false){
 if(!validEnvelope(e))return defaultEnvelope(kind);
 const time=v=>Math.max(0,Math.min(config.envelopeTime.max,Number.isFinite(v)?v:0));
 // Preserve exact imported frequency ratios (e.g. 1300/750); the editor's
 // controls still snap user gestures to their configured increments.
 const level=f=>{const c=envConfig(kind,f);return kind==='freq'?Math.max(0,Math.min(2**config.freqEnvelopeOctave.max,e[f])):configuredValue(e[f],c);};
 const normalized={delay:kind==='master'||noDelay?0:time(e.delay),startLevel:level('startLevel'),attack:time(e.attack),sustain:time(e.sustain),level:level('level'),
  release:e.release===null?null:time(e.release),endLevel:level('endLevel'),enabled:e.enabled!==false};
 return clampEnvelopeTimes(kind==='freq'?limitFrequencyEnvelope(normalized,frequencyEnvelopeLimits(config)):normalized,config.envelopeTime.max);
}
function pinEnvelope(key){const e={...(envelopeSettings.get(key)??defaultEnvelope('amp'))};if(outputDelayForbidden(key))e.delay=0;return e}
function setPinEnvelope(key,e){const env=normalizeEnvelope(e,'amp',outputDelayForbidden(key));envelopeSettings.set(key,env)}
function defaultPinPan(key,t=topology){const [s]=key.split(':').map(Number);return t.sources[s]?.osc%2?config.pinPan.defaultEven:config.pinPan.defaultOdd;}
function pinPan(key){return pinMemory.get(key)?.pan??defaultPinPan(key);}
function setPinPan(key,value){pinMemory.set(key,{...pinMemory.get(key),gain:pins.get(key)??config.pinVolume.default,pan:configuredValue(value,config.pinPan)});}
function selectedOutputKeys(){const keys=allEnvelopeScope()?[...pins.keys()]:connectedSelectedPins();return keys.filter(k=>Number(k.split(':')[1])===topology.output);}
function setMixedRange(el,mixed){el.classList.toggle('mixed-values',!!mixed);if(mixed)el.setAttribute('aria-valuetext','Mixed values');else el.removeAttribute('aria-valuetext');}
function renderPinPan(){const keys=selectedOutputKeys(),el=$('pin-pan'),values=keys.map(k=>pinPan(k));el.disabled=!keys.length;el.title=keys.length?(allEnvelopeScope()?'Adjust all connected OUT pins':'Adjust selected OUT pins'):'Select an OUT pin to adjust stereo pan';const same=values.length&&values.every(v=>v===values[0]);setMixedRange(el,values.length>0&&!same);if(sliderEdit?.id!=='pin-pan')el.value=same?values[0]:config.pinPan.default;$('pin-pan-value').textContent=same?(values[0]===0?'Center':Math.round(Math.abs(values[0])*100)+'% '+(values[0]<0?'L':'R')):keys.length?'Mixed':'—';}
function editPinPan(value){const keys=new Set(selectedOutputKeys());if(!keys.size)return;for(const key of keys)setPinPan(key,value);sendPatch();renderPinPan();}
function modulationRatio(key,gain){const ratio=pinMemory.get(key)?.modulationRatio;return gain===0&&Number(key.split(':')[1])!==topology.output&&Number.isFinite(ratio)?{modulationRatio:ratio}:{};}
function setRouteGain(key,gain,ratio){
 pins.set(key,gain);
 const {modulationRatio:old,...memory}=pinMemory.get(key)??{};
 pinMemory.set(key,{...memory,gain,...(gain===0&&Number.isFinite(ratio)?{modulationRatio:ratio}:{})});
}
function pinArray(){return [...pins].map(([k,gain])=>{const [source,row]=k.split(':').map(Number);return {source,row,gain,ampEnv:pinEnvelope(k),...(row===topology.output?{pan:pinPan(k)}:modulationRatio(k,gain))}})}
function sendPatch(retrigger=false){
 send('patch',{frequency:[...frequency],centerScalePercent,pins:pinArray(),sourceEnvs:sourceEnvs.map(e=>({...e})),masterEnv:{...masterEnv},retrigger});
 syncStepPreview(retrigger);
}
function syncStepPreview(retrigger=false){
 if(!seqRunning)return;
 const saved=stepPreviewEnabled&&activeNamedPatch();
 if(saved){
  previewVoiceSent=patchVoice(saved);
  send('sequence-edit-preview',{id:seqId,voice:previewVoiceSent,patch:fitSequencePatch(currentPreset(saved.name)),retrigger});
 }else if(previewVoiceSent){
  send('sequence-edit-preview',{id:seqId,voice:previewVoiceSent,patch:null});
  previewVoiceSent=null;
 }
}
function setStepPreview(enabled){
 stepPreviewEnabled=enabled;
 $('matrix-step-preview')?.setAttribute?.('aria-pressed',String(enabled));
 syncStepPreview();
}
function allEnvelopeScope(){return matrixAllMode||selectedPin===null&&selectedSource===null&&!selectedMaster;}
function sourceOnlyScope(){return !allEnvelopeScope()&&selectedPin===null&&!selectedMaster&&selectedSource!==null;}
function amplitudeTargets(){
 if(allEnvelopeScope())return [...pins.keys()];
 if(selectedMaster)return ['master'];
 if(sourceOnlyScope())return [];
 return connectedSelectedPins();
}
function frequencyTargets(){return allEnvelopeScope()?frequencyKeys.map((_,i)=>i):sourceOnlyScope()?[selectedSource]:[]}
function envelopeTargets(kind){
 if(sliderEdit?.envelopeKind===kind)return sliderEdit.targets;
 return kind==='amp'?amplitudeTargets():frequencyTargets();
}
function getEnvelope(kind,key){return kind==='freq'?sourceEnvs[key]:key==='master'?masterEnv:pinEnvelope(key)}
function fieldConfig(kind,key,field){return envConfig(kind==='amp'&&key==='master'?'master':kind,field)}
function envelopeFieldValue(kind,key,field,value){
 let next=value;
 if(kind==='amp'&&field==='delay'&&outputDelayForbidden(key))return 0;
 if(field==='enabled')return !!value;
 else{
  const c=envelopeLevelFields.includes(field)?fieldConfig(kind,key,field):config.envelopeTime;
  next=field==='release'&&value===null?null:kind==='freq'&&envelopeLevelFields.includes(field)?Math.max(0,Math.min(2**config.freqEnvelopeOctave.max,value)):configuredValue(value,c);
 }
 return next;
}
function changedEnvelope(kind,key,base,values){
 const fields=Object.fromEntries(Object.entries(values).map(([field,value])=>[field,envelopeFieldValue(kind,key,field,value)]));
 const e={...base,...fields},levelEdits=Object.keys(fields).filter(f=>envelopeLevelFields.includes(f));
 return clampEnvelopeTimes(kind==='freq'?limitFrequencyEnvelope(e,frequencyEnvelopeLimits(config),levelEdits.length===1?levelEdits[0]:null):e,config.envelopeTime.max);
}
function changeEnvelopeFields(kind,key,values){
 const old=getEnvelope(kind,key),e=changedEnvelope(kind,key,old,values);
 if(kind==='freq')sourceEnvs[key]=e;
 else if(key==='master')masterEnv=e;
 else envelopeSettings.set(key,e);
 return [...new Set([...Object.keys(values),...envelopeFields.filter(f=>old[f]!==e[f])])].map(field=>({key,field,value:e[field]}));
}
function applyEnvelopeValues(kind,targets,values){
 if(!targets.length)return;
 const single=kind==='amp'&&targets.length===1&&targets[0]==='master'||!allEnvelopeScope()&&(kind==='amp'?(selectedMaster||selectedPin!==null):selectedSource!==null);
 // Never create or overwrite stored envelopes at disconnected intersections.
 const edits=targets.filter(key=>kind!=='amp'||key==='master'||pins.has(key))
  .flatMap(key=>changeEnvelopeFields(kind,key,values));
 for(const [field,value] of Object.entries(values)){
  if(single)delete globalEnvelopeFields[kind][field];
  else if(edits.length){const actual=edits.filter(e=>e.field===field).map(e=>e.value);if(actual.every(v=>v===actual[0]))globalEnvelopeFields[kind][field]=actual[0];else delete globalEnvelopeFields[kind][field];}
 }
 if(edits.length)sendPatch();
}
function applyEnvelopeVerticalShift(kind,targets,delta){
 if(!targets.length||!Number.isFinite(delta)||!delta)return;
 const all=allEnvelopeScope();
 const shift=(key,env)=>kind==='freq'?shiftFrequencyEnvelope(env,delta,config.freqEnvelopeOctave.min,config.freqEnvelopeOctave.max):shiftEnvelopeLevels(env,delta,fieldConfig(kind,key,'level').max);
 for(const key of targets){
  if(kind==='amp'&&key!=='master'&&!pins.has(key))continue;
  const e=shift(key,getEnvelope(kind,key));
  if(kind==='freq')sourceEnvs[key]=e;else if(key==='master')masterEnv=e;else envelopeSettings.set(key,e);
 }
 sendPatch();
 if(all&&envelopeLevelFields.every(f=>Number.isFinite(globalEnvelopeFields[kind][f]))){
  const e=shift(targets[0],globalEnvelopeFields[kind]);for(const f of envelopeLevelFields)globalEnvelopeFields[kind][f]=e[f];
 }else for(const f of envelopeLevelFields)delete globalEnvelopeFields[kind][f];
}
function commonEnvelopeField(envs,field){
 const read=e=>field==='enabled'&&validEnvelope(e)?e.enabled!==false:e?.[field];
 const first=read(envs[0]);
 return envs.every(e=>read(e)===first)?first:undefined;
}
// The same canonical edit/readout source is used by rendering and every numeric gesture.
function envelopeReadFields(kind,targets){
 return targets.map(k=>getEnvelope(kind,k)).filter(Boolean);
}
function envelopeControlValue(kind,field,envs){
 return newRandomMode?templateValue(kind,templateFieldKey(kind,field),field).value:commonEnvelopeField(envs,field);
}
function envelopeReadout(kind,field,value){
 if(value===undefined)return '—';
 if(envelopeLevelFields.includes(field)){if(kind==='freq'){if(value===0)return '−∞ st';const n=Math.log2(value);return (n>0?'+':'')+fmt(n*12)+' st';}return pct(value);}
 if(value===null)return '∞';
 return fmt(value)+' s';
}
function voiceName(voice){return voice?.startsWith('saved:')?patchForVoice(voice)?.name??objectLabel(voice.slice(6))??'Missing Patch':draftPatchName}
function renderScopedEnabled(){
 for(const kind of envelopeKinds){
  const box=$(kind+'-envelope-enabled'),label=$(kind+'-enable-label');
  if(newRandomMode){
   box.disabled=false;box.checked=randomDistributionEnabled[kind];box.indeterminate=false;
   label.textContent='Enabled';box.title='Checked: use configured distributions. Unchecked: fully random.';
  }else{
   const envs=envelopeTargets(kind).map(k=>getEnvelope(kind,k)).filter(Boolean);
   const enabled=envs.filter(e=>e.enabled!==false).length;
   box.disabled=!envs.length;box.checked=envs.length>0&&enabled===envs.length;
   box.indeterminate=enabled>0&&enabled<envs.length;
   label.textContent='Enabled';
   box.title=box.indeterminate?'Mixed envelope states · click to enable all in scope':'Enable envelopes in the selected editing scope';
  }
  box.setAttribute('aria-checked',box.indeterminate?'mixed':String(box.checked));
 }
}
function setScopedEnvelopeEnabled(kind,enabled){
 if(newRandomMode){setRandomDistributionEnabled(kind,enabled);renderEnvelopeUI();return;}
 const targets=envelopeTargets(kind);if(!targets.length)return;
 stopEnvelopeGestures();const before=beginPatchChange('Envelope enable');
 for(const key of targets)if(kind!=='amp'||key==='master'||pins.has(key))changeEnvelopeFields(kind,key,{enabled});
 sendPatch();
 renderEnvelopeUI();commitPatchChange(before);
}
const selectedProfiles={amp:null,freq:null},profileOrigins=new Map();
const profileScope=(kind,targets=envelopeTargets(kind))=>kind+':'+targets.map(String).sort().join(',');
const factoryProfiles=Object.fromEntries(envelopeKinds.map(k=>[k,builtinProfiles(k)]));
let profileKind='amp';
function profileChoices(kind){return {...factoryProfiles[kind],...Object.fromEntries(Object.entries(envelopeProfiles[kind]??{}).filter(([name,e])=>!isBuiltinProfile(name)&&validEnvelope(e)))};}
function renderEnvelopeProfileButtons(kind,targets){
 const disabled=newRandomMode||!targets.length;
 const picker=$(kind+'-profile'),choices=profileChoices(kind),scope=profileScope(kind,targets);
 const shapes=targets.map(k=>getEnvelope(kind,k));
 const matches=e=>shapes.length>0&&shapes.every(shape=>envelopeFields.every(f=>shape?.[f]===e[f]));
 const exact=Object.keys(choices).find(n=>matches(choices[n]));
 const origin=profileOrigins.get(scope),name=exact??(Object.hasOwn(choices,origin)?origin:null);
 selectedProfiles[kind]=name??null;if(exact)profileOrigins.set(scope,exact);
 setPickerLabel(picker,name,!!name&&!matches(choices[name]));picker.disabled=disabled;$(kind+'-profile-save').disabled=disabled;
 $(kind+'-profile-delete').disabled=disabled||!name||isBuiltinProfile(name);
}
function persistProfiles(){storage.write(envelopeProfileKey,clone(envelopeProfiles));}
function refreshEnvelopeProfiles(kind,selected=selectedProfiles[kind]){
 selectedProfiles[kind]=selected&&Object.hasOwn(profileChoices(kind),selected)?selected:null;
 if(selectedProfiles[kind])profileOrigins.set(profileScope(kind),selectedProfiles[kind]);else profileOrigins.delete(profileScope(kind));
 renderEnvelopeProfileButtons(kind,envelopeTargets(kind));
 if($('envelope-profile-dialog').open&&profileKind===kind)renderProfileList();
}
function renderProfileList(){
 const choices=Object.keys(profileChoices(profileKind)).map(name=>[name,name]);
 managedLists.get('envelope-profile-list').render(choices,selectedProfiles[profileKind],name=>{
  const kind=profileKind,shape=profileChoices(kind)[name];
  if(!shape)return;
  const before=beginPatchChange('Apply envelope profile');applyEnvelopeValues(kind,envelopeTargets(kind),shape);
  selectedProfiles[kind]=name;profileOrigins.set(profileScope(kind),name);$('envelope-profile-dialog').close();renderEnvelopeUI();commitPatchChange(before);
 });
}
function deleteProfiles(kind,keys){
 const names=keys.filter(name=>!isBuiltinProfile(name)&&Object.hasOwn(envelopeProfiles[kind],name));
 if(!names.length||!approve('Delete envelope profile(s)?\n'+names.join('\n')))return false;
 for(const name of names)delete envelopeProfiles[kind][name];
 persistProfiles();refreshEnvelopeProfiles(kind);return true;
}
function exportProfiles(keys=null){
 downloadData('pin-synth-v'+APPLICATION_VERSION+(keys?'-selected-profiles.json':'-envelope-profiles.json'),profileBundle(envelopeProfiles,keys?profileKind:null,keys));
}
async function importProfiles(raw){
 const incoming=decodeProfileBundle(raw),staged=clone(envelopeProfiles),conflicts=[];
 for(const item of incoming)if(Object.keys(staged[item.kind]).some(n=>n.toLowerCase()===item.name.toLowerCase()))conflicts.push(item.kind+': '+item.name);
 let overwrite=false;
 if(conflicts.length){const choice=await chooseImportAction('Matching envelope profiles:\n'+conflicts.join('\n'),false);if(choice!=='overwrite'&&choice!=='new')return;overwrite=choice==='overwrite';}
 for(const kind of envelopeKinds){
  const source=incoming.filter(p=>p.kind===kind),existing=Object.keys(staged[kind]).map(name=>({name}));
  const plan=overwrite?importReplacementPlan(source,existing):planAppendNames(source,existing);
  for(const p of source){const name=plan.names.get(p.name);Object.defineProperty(staged[kind],name,{value:clone(p.envelope),enumerable:true,writable:true,configurable:true});}
 }
 await shutdownForEdit();envelopeProfiles=staged;persistProfiles();
 for(const kind of envelopeKinds)refreshEnvelopeProfiles(kind);
}
function setupEnvelopeProfiles(){
 const dialog=$('envelope-profile-dialog'),id='envelope-profile-list';
 for(const kind of envelopeKinds){
  envelopeProfiles[kind]??={};
  $(kind+'-profile').addEventListener('click',()=>{profileKind=kind;$('envelope-profile-heading').textContent=(kind==='amp'?'Amplitude':'Frequency')+' envelope profiles';$('envelope-profile-search').value='';if(!dialog.open)dialog.show();managedLists.get(id)?.clear();renderProfileList();});
  $(kind+'-profile-save').addEventListener('click',()=>{
   const targets=envelopeTargets(kind),envs=targets.map(k=>getEnvelope(kind,k)).filter(Boolean);
   if(!envs.length)return;
   const shape=Object.fromEntries(envelopeFields.map(f=>[f,commonEnvelopeField(envs,f)]));
   if(Object.values(shape).some(v=>v===undefined)){error('Select one envelope or matching envelopes to save a profile.');return;}
   let name=globalThis.prompt('Envelope profile name',selectedProfiles[kind]&&!isBuiltinProfile(selectedProfiles[kind])?selectedProfiles[kind]:'')?.trim();if(!name)return;
   if(name.length>80||isBuiltinProfile(name)){error('Choose a different name; built-in profiles cannot be replaced.');return;}
   const existing=Object.keys(envelopeProfiles[kind]).find(n=>n.toLowerCase()===name.toLowerCase());
   if(existing){if(!approve('Replace profile '+existing+'?'))return;name=existing;}
   Object.defineProperty(envelopeProfiles[kind],name,{value:shape,writable:true,enumerable:true,configurable:true});
   persistProfiles();refreshEnvelopeProfiles(kind,name);
  });
  $(kind+'-profile-delete').addEventListener('click',()=>deleteProfiles(kind,[selectedProfiles[kind]]));
 }
 mountPowerList(id,'envelope-profile-search',{
  availableKeys:()=>Object.entries(envelopeProfiles[profileKind]).filter(([n,e])=>!isBuiltinProfile(n)&&validEnvelope(e)).map(([n])=>n),
  render:renderProfileList,delete:keys=>deleteProfiles(profileKind,keys),
  duplicate:keys=>{const items=keys.filter(n=>!isBuiltinProfile(n)&&Object.hasOwn(envelopeProfiles[profileKind],n)).map(name=>({name}));if(!items.length)return false;const group=envelopeProfiles[profileKind];const {names}=planAppendNames(items,[...Object.keys(group),...builtinNames].map(name=>({name})));for(const item of items)Object.defineProperty(group,names.get(item.name),{value:clone(group[item.name]),writable:true,enumerable:true,configurable:true});persistProfiles();return true;},
  exportSelected:keys=>exportProfiles(keys),exportAll:()=>exportProfiles(),import:()=>$('envelope-profile-file').click(),hasItems:()=>envelopeKinds.some(k=>Object.entries(envelopeProfiles[k]).some(([n,e])=>!isBuiltinProfile(n)&&validEnvelope(e)))
 });
 dialog.addEventListener('close',()=>managedLists.get(id)?.clear());
 $('envelope-profile-file').addEventListener('change',async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;try{if(file.size>50*1024*1024)throw Error('File exceeds 50 MB.');await importProfiles(JSON.parse(await file.text()));}catch(e){error('Profile import failed: '+e.message);}});
}
function renderEnvelopeKind(kind,targets,envs){
 renderEnvelopeProfileButtons(kind,targets);
 const key=envelopeScope(kind),type=kind==='amp'&&key==='master'?'master':kind;
 // A disabled envelope is editable but its shape cannot affect sound.
 const activeEnvs=targets.map(k=>getEnvelope(kind,k));
 const bypassed=!newRandomMode&&activeEnvs.length>0&&activeEnvs.every(e=>e?.enabled===false);
 const status=$(kind+'-envelope-status');
 status.hidden=!bypassed;
 status.textContent=bypassed?'Bypassed · check Enabled':'';
 const enabled=commonEnvelopeField(activeEnvs,'enabled');
 const graph={},dist=newRandomMode;
 const multi=!allEnvelopeScope()&&extraSelectedPins.size>0;
 const noDelay=kind==='amp'&&(multi?pinSelectionKeys().every(k=>outputDelayForbidden(k)):outputDelayForbidden(key)||!dist&&targets.length>0&&targets.every(k=>outputDelayForbidden(k)));
 let mixed=false,mixedLevels=false;const mixedFields=[];
 for(const field of envelopeFields){
  const out=$(kind+'-'+field+'-value'),v=field==='delay'&&noDelay?0:envelopeControlValue(kind,field,envs);
  if(v!==undefined)graph[field]=v;else{mixed=true;mixedFields.push(field);if(envelopeLevelFields.includes(field))mixedLevels=true;}
  out.classList.toggle('mixed-values',v===undefined&&targets.length>0);out.textContent=envelopeReadout(kind,field,v);if(kind==='freq'&&envelopeLevelFields.includes(field)){const readout=$(kind+'-'+field+'-octaves');if(readout)readout.textContent=v===undefined||v===0?'':octaveSemitoneText(Math.log2(v)*12);}
  envelopeValueSpinners.get(kind+'-'+field)?.refresh();
  const spin=$(kind+'-'+field+'-distribution');
  spin.hidden=!dist||field==='delay'&&noDelay;spin.disabled=field==='delay'&&noDelay;
  if(dist){
   const percent=templateValue(kind,templateFieldKey(kind,field),field).percent;
   spin.textContent=percent+'%';spin.setAttribute('aria-valuetext',percent+' percent exact');
   const override=key!==null&&Object.hasOwn(randomTemplates[kind].pins[key]??{},field);
   spin.classList.toggle('override',override);
   distributionSpinners.get(kind+'-'+field)?.refresh();
  }
 }
 graph.enabled=newRandomMode?true:enabled;
 if(activePalette==='matrix-palette')$(kind+'-graph').configure?.(targets.length||dist?graph:defaultEnvelope(type),{maxLevel:kind==='freq'?2**config.freqEnvelopeOctave.max:fieldConfig(kind,key,'level').max,log:kind==='freq',octaveMin:config.freqEnvelopeOctave.min,octaveMax:config.freqEnvelopeOctave.max,scope:(dist?'new:':'current:')+(key??'all'),disabled:!dist&&(!targets.length||mixed),mixed:!dist&&targets.length>1&&(mixed||enabled===undefined),mixedFields:dist?[]:mixedFields,bypassed,noDelay,verticalDrag:allEnvelopeScope()||!mixedLevels});

}
function envelopeDisplay(kind,automatic=false){
 const targets=envelopeTargets(kind);
 if(automatic&&(newRandomMode||allEnvelopeScope()))return;
 renderEnvelopeKind(kind,targets,envelopeReadFields(kind,targets));
}
function renderEnvelopeUI(){
 $('random-envelopes').disabled=false;updateTrigger();
 if(activePalette!=='matrix-palette')return;
 const all=allEnvelopeScope(),master=selectedMaster&&!all,sourceOnly=sourceOnlyScope(),pinOnly=!all&&!master&&!sourceOnly;
 renderEnvelopeTarget();
 const multi=!all&&extraSelectedPins.size>0;
 const syncSelected=!all&&!multi&&selectedPin!==null&&topology.ports[Number(selectedPin.split(':')[1])]?.type==='sync';
 $('amp-heading').textContent=newRandomMode?'Random amplitude envelope':master?'Master output amplitude':syncSelected?'Sync strength envelope':all?'Amplitude envelope · all pins':multi?'Amplitude envelope · selected pins':'Pin amplitude envelope';
 $('freq-heading').textContent=newRandomMode?'Random frequency envelope':master?'Frequency envelope (not available for master)':all?'Frequency envelope · all sources':multi?'Frequency envelope · '+selectedPinSources().map(i=>names[i]).join(', '):'Frequency envelope · '+names[selectedSource];
 $('amp-editor').hidden=sourceOnly;$('freq-editor').hidden=pinOnly;
 $('amp-editor').classList.toggle('target-unavailable',sourceOnly);$('freq-editor').classList.toggle('target-unavailable',master);
 $('envelope-grid').classList.toggle('master-only',sourceOnly||pinOnly);
 $('envelope-caption').textContent=newRandomMode?'Random · configure global distributions for Random Patch and Random Envelopes. Unchecked uses fully random values.':all?'All connected pins and source frequency envelopes · master excluded.':master?'Master output amplitude before reverb. Frequency editor is not available.':sourceOnly?'Frequency envelope shared by all '+names[selectedSource]+' waveforms.':
  $('pin-description').textContent+(syncSelected?' · Sync reset strength.':' · Amplitude envelope only.');
 renderScopedEnabled();envelopeDisplay('amp');envelopeDisplay('freq');
}
// Each envelope draws its stages independently.
function randomEnvelope(kind,key,enabled=getEnvelope(kind,key)?.enabled!==false){const template=randomDistributionEnabled[kind==='master'?'amp':kind]?randomTemplate(kind,null):{};if(kind==='master'||kind==='amp'&&outputDelayForbidden(key))template.delay={value:0,percent:100};return generateEnvelope(config,kind,Math.random,template,enabled);}
function randomizeEnvelope(key){envelopeSettings.set(key,randomEnvelope('amp',key))}
function randomizeSources(){sourceEnvs=frequencyKeys.map((_,i)=>randomEnvelope('freq',i))}
function randomizeAllEnvelopes(){
 for(const key of pins.keys())randomizeEnvelope(key);
 const first=[...pins.keys()].some(k=>outputDelayForbidden(k))?null:zeroDelayPin([...pins.keys()]);
 if(first!==null)envelopeSettings.set(first,{...pinEnvelope(first),delay:0});
 randomizeSources();masterEnv=randomEnvelope('master','master');
}
function updateTrigger(){
 $('trigger').disabled=!matrixPlaying||busy;
}
function triggerEnvelopes(){
 if(matrixPlaying&&!busy)sendPatch(true);
}
function randomEnvelopes(){
 stopEnvelopeGestures();
 const keys=!allEnvelopeScope()&&extraSelectedPins.size?pinSelectionKeys():null;
 if(keys)setPinSelection(keys);
 const before=beginPatchChange();clearGlobalEnvelopeFields();
 if(keys){
  for(const key of connectedSelectedPins())randomizeEnvelope(key);
 }else randomizeAllEnvelopes();
 renderEnvelopeUI();sendPatch(true);commitPatchChange(before);
}
// Derive the bypass from the current patch, not disconnected pin memory
// or a transient UI flag. This works for loaded patches and after undo.
function allActiveEnvelopesDisabled(){
 return masterEnv.enabled===false&&sourceEnvs.every(e=>e.enabled===false)&&[...pins.keys()].every(key=>pinEnvelope(key).enabled===false);
}
function selectPin(source,row,multi=false){
 if(!allowedPin(source,row))return;
 const key=pinKey(source,row);
 const wasPin=envelopeEditTarget()==='pin';stopEnvelopeGestures();newRandomMode=false;
 if(multi){
  const keys=pinSelectionKeys();const next=keys.includes(key)?keys.filter(k=>k!==key):[...keys,key];
  setPinSelection(next);updatePins();updateFrequencyUI();saveEditorSelection();return;
 }
 if(wasPin&&key===selectedPin&&!extraSelectedPins.size&&pins.has(key)){removeSelectedPin();return;}
 if(!pins.has(key)){
  const before=beginPatchChange(),memory=pinMemory.get(key),bypassed=allActiveEnvelopesDisabled();
  setRouteGain(key,memory?Math.max(config.pinVolume.min,Math.min(config.pinVolume.max,memory.gain)):config.pinVolume.default,memory?.modulationRatio);
  if(bypassed)setPinEnvelope(key,{...pinEnvelope(key),enabled:false});
  else if(!envelopeSettings.has(key))setPinEnvelope(key,null);
  sendPatch();commitPatchChange(before);
 }else finishSliderEdit();
 setPinSelection([key]);updatePins();updateFrequencyUI();saveEditorSelection();
}
function removeSelectedPin(){
 if(selectedPin===null)return;
 const keys=pinSelectionKeys();
 const connected=keys.filter(key=>pins.has(key));if(!connected.length)return;
 const before=beginPatchChange('Remove pin'+(connected.length>1?'s':''));
 for(const key of connected)pins.delete(key);
 setPinSelection([]);
 updatePins();updateFrequencyUI();sendPatch();commitPatchChange(before);saveEditorSelection();
}

function pinRouteLabel(key){
 const [s,r]=key.split(':').map(Number),source=sources[s],port=topology.ports[r];
 return source&&port?source.name+' '+source.wave+' → '+(port.type==='out'?'OUT':names[port.osc]+' '+port.label):key;
}
function takePinSettings(key){
 if(!validPinKey(key))return null;
 if(!pins.has(key))return null;
 return {key,label:pinRouteLabel(key),gain:pins.get(key),ampEnv:clone(pinEnvelope(key)),pan:Number(key.split(':')[1])===topology.output?pinPan(key):undefined};
}
function copyPinSettings(){
 const keys=pinSelectionKeys();
 if(keys.length!==1||matrixAllMode)return false;
 const settings=takePinSettings(keys[0]);if(!settings)return false;
 pinClipboard=settings;renderDrawerClipboard();return true;
}
function pastePinSettings(settings=pinClipboard,targets=pinSelectionKeys()){
 if(!settings||seqStarting)return false;
 const keys=[...new Set(targets)].filter(key=>validPinKey(key));
 if(!keys.length)return false;
 const list=keys.map(key=>pinRouteLabel(key)).join('\n');
 const delay=keys.some(k=>outputDelayForbidden(k))&&settings.ampEnv.delay>0;
 if(!approve('Copy pin settings from '+settings.label+' to '+keys.length+' pin'+(keys.length===1?'':'s')+'?\n\n'+list+
  '\n\nGain and amplitude envelope (including Enabled) will replace the destination settings. Empty sockets will be connected. Oscillator frequency and frequency envelope will not change.'+(delay?'\nOutput pins cannot have an envelope delay; their delay will remain zero.':'')))return false;
 stopEnvelopeGestures();
 const before=beginPatchChange('Paste pin settings');
 for(const key of keys){setRouteGain(key,settings.gain);if(Number(key.split(':')[1])===topology.output&&Number.isFinite(settings.pan))setPinPan(key,settings.pan);setPinEnvelope(key,clone(settings.ampEnv));}
 setPinSelection(keys);updatePins();updateFrequencyUI();sendPatch();commitPatchChange(before);renderDrawerClipboard();return true;
}
function pinConnected(key){return pins.has(key);}
function pinContextTargets(key){const selected=pinSelectionKeys();return (selected.includes(key)?selected:[key]).filter(pinConnected);}
function copyPinEnvelopes(key){
 const settings=takePinSettings(key);if(!settings)return false;
 pinEnvelopeClipboard={label:settings.label,ampEnv:clone(settings.ampEnv)};
 return true;
}
function pastePinEnvelopes(keys){
 const settings=pinEnvelopeClipboard;
 keys=[...new Set(keys)].filter(pinConnected);if(!settings||!keys.length)return false;
 if(!approve('Copy amplitude envelope from '+settings.label+' to '+keys.length+' connected pin'+(keys.length===1?'':'s')+'?\n\nGain, pan and source frequency settings will not change.'))return false;
 stopEnvelopeGestures();
 const before=beginPatchChange('Paste envelopes');
 for(const key of keys)if(pins.has(key))setPinEnvelope(key,settings.ampEnv);
 setPinSelection(keys);updatePins();updateFrequencyUI();sendPatch();commitPatchChange(before);return true;
}
function closePinContext(){const menu=$('pin-context-menu');if(menu)menu.hidden=true;pinContextKey=null;}
function openPinContext(e,key){
 if(!pinConnected(key))return;
 e.preventDefault();closePinContext();pinContextKey=key;
 const menu=$('pin-context-menu'),targets=pinContextTargets(key);
 $('pin-context-label').textContent=pinRouteLabel(key);
 $('pin-menu-delete').textContent=targets.length>1?'Delete '+targets.length+' pins':'Delete';
 $('pin-menu-paste-env').disabled=!pinEnvelopeClipboard;
 $('pin-menu-solo').textContent=soloPinKey===key?'Show solo scope':'Solo';
 $('pin-menu-end-solo').hidden=soloPinKey!==key;
 menu.hidden=false;
 const rect=menu.getBoundingClientRect(),pin=cells.get(key)?.getBoundingClientRect();
 const x=e.clientX||pin?.left||0,y=e.clientY||pin?.bottom||0;
 menu.style.setProperty('--pin-menu-x',Math.max(4,Math.min(x,window.innerWidth-rect.width-4))+'px');
 menu.style.setProperty('--pin-menu-y',Math.max(4,Math.min(y,window.innerHeight-rect.height-4))+'px');
}
function clearPinMeter(){
 for(const key of glowingPinKeys)cells.get(key)?.removeAttribute('data-pin-level');glowingPinKeys.clear();
}
function acceptPinMeter(levels){
 if(activePalette!=='matrix-palette'||!running||seqRunning||seqStarting){clearPinMeter();return;}
 const shown=new Set();
 for(const {key,peak} of levels){
  const el=cells.get(key);if(!el||!pins.has(key))continue;
  const level=String(Math.min(10,Math.max(0,Math.round(peak*10))));shown.add(key);
  if(el.getAttribute('data-pin-level')!==level)el.setAttribute('data-pin-level',level);
 }
 for(const key of glowingPinKeys)if(!shown.has(key))cells.get(key)?.removeAttribute('data-pin-level');
 glowingPinKeys.clear();for(const key of shown)glowingPinKeys.add(key);
}
function syncPinInspection(){
 if(!pinScopeView)return;
 const key=running?soloPinKey:null,meter=!!node&&running&&!seqRunning&&!seqStarting&&activePalette==='matrix-palette',scope=!!key&&$('pin-scope-dialog').open&&!document.hidden;
 const old=pinMonitorState;
 if(node){
  if(old?.node!==node||old.key!==key){const [source,row]=key?key.split(':').map(Number):[null,null];send('pin-solo',{source,row});}
  if(old?.node!==node||old.meter!==meter)send('pin-meter-active',{enabled:meter});
  if(old?.node!==node||old.scope!==scope)send('pin-scope-active',{enabled:scope});
 }
 if(!meter&&old?.meter)clearPinMeter();
 pinMonitorState={node,key,meter,scope};
}
function renderPinSolo(){
 if(!pinScopeView)return;
 const active=!!soloPinKey;
 for(const id of ['pin-solo-reopen','pin-solo-stop','global-end-pin-solo'])$(id).hidden=!active;
 for(const [key,el] of cells)el.classList.toggle('pin-solo',key===soloPinKey);
 if(active){
  const source=sources[Number(soloPinKey.split(':')[0])];
  $('pin-solo-reopen').title=pinRouteLabel(soloPinKey)+' · reopen scope';
  $('pin-scope-route').textContent=pinRouteLabel(soloPinKey)+(source?.audio?' · output monitor':' · scope only');
 }
 syncPinInspection();
}
function openSoloScope(key=soloPinKey){
 if(!key||!pinConnected(key))return;
 if(key!==soloPinKey){soloPinKey=key;pinScopeView.reset();}
 const dialog=$('pin-scope-dialog');if(!dialog.open){pinScopeView.reset();dialog.show();pinScopeView.clear();}
 renderPinSolo();
}
function endPinSolo(){
 if(!soloPinKey)return;
 soloPinKey=null;$('pin-scope-dialog').close();pinScopeView.reset();renderPinSolo();
}
function setupPinTools(){
 const dialog=$('pin-scope-dialog');
 pinScopeView=new PinScope($('pin-scope-canvas'),$('pin-scope-trigger'),$('pin-scope-status'),()=>dialog.open&&!document.hidden);
 dialog.addEventListener('close',()=>syncPinInspection());
 for(const id of ['pin-scope-end','pin-solo-stop','global-end-pin-solo'])$(id).addEventListener('click',endPinSolo);
 $('pin-solo-reopen').addEventListener('click',()=>openSoloScope());
 $('pin-menu-solo').addEventListener('click',()=>{const key=pinContextKey;closePinContext();openSoloScope(key);});
 $('pin-menu-end-solo').addEventListener('click',()=>{closePinContext();endPinSolo();});
 $('pin-menu-delete').addEventListener('click',()=>{const key=pinContextKey,targets=pinContextTargets(key);closePinContext();if(targets.length){setPinSelection(targets);removeSelectedPin();}});
 $('pin-menu-copy-env').addEventListener('click',()=>{const key=pinContextKey;closePinContext();if(key)copyPinEnvelopes(key);});
 $('pin-menu-paste-env').addEventListener('click',()=>{const keys=pinContextTargets(pinContextKey);closePinContext();pastePinEnvelopes(keys);});
 document.addEventListener('pointerdown',e=>{if(pinContextKey&&!$('pin-context-menu').contains(e.target))closePinContext();});
 document.addEventListener('keydown',e=>{if(!libraryActionBusy&&e.key==='Escape'&&pinContextKey){closePinContext();e.preventDefault();e.stopImmediatePropagation();}},true);
}
function clearPinDrag(){
 if(!pinDrag)return;
 cells.get(pinDrag.key)?.classList.remove('pin-drag-source');
 cells.get(pinDrag.target)?.classList.remove('pin-drop-target');
 pinDrag=null;
}
function pinDropTarget(e){
 const el=document.elementFromPoint?.(e.clientX,e.clientY)?.closest?.('[data-pin-key]');
 const key=el?.getAttribute('data-pin-key');
 return key&&validPinKey(key)?key:null;
}
function bindPinDrag(pin,key){
 pin.addEventListener('pointerdown',e=>{
  pinDragSuppressed=false;
  if(e.button!==0||e.ctrlKey||e.metaKey||!takePinSettings(key))return;
  clearPinDrag();
  pinDrag={key,id:e.pointerId,x:e.clientX,y:e.clientY,moved:false,target:null};
  pin.setPointerCapture?.(e.pointerId);
 });
 pin.addEventListener('pointermove',e=>{
  const d=pinDrag;if(!d||d.id!==e.pointerId)return;
  if(!d.moved&&Math.hypot(e.clientX-d.x,e.clientY-d.y)<9)return;
  d.moved=true;pin.classList.add('pin-drag-source');
  const target=pinDropTarget(e);
  if(target!==d.target){cells.get(d.target)?.classList.remove('pin-drop-target');d.target=target;if(target&&target!==key)cells.get(target)?.classList.add('pin-drop-target');}
  e.preventDefault();
 });
 pin.addEventListener('pointerup',e=>{
  const d=pinDrag;if(!d||d.id!==e.pointerId)return;
  const moved=d.moved||Math.hypot(e.clientX-d.x,e.clientY-d.y)>=9,target=pinDropTarget(e),settings=moved?takePinSettings(key):null;
  clearPinDrag();if(!moved)return;
  pinDragSuppressed=true;e.preventDefault();if(target&&target!==key&&settings){const selected=pinSelectionKeys();pastePinSettings(settings,selected.includes(target)&&selected.length>1?selected.filter(k=>k!==key):[target]);}
 });
 for(const event of ['pointercancel','lostpointercapture'])pin.addEventListener(event,e=>{
  if(pinDrag?.id===e.pointerId){pinDragSuppressed=pinDrag.moved;clearPinDrag();}
 });
}

function renderPinLabels(){
 if(!visibleConsole('matrix-palette'))return;
 for(const [key,el] of cells){
  const has=pins.has(key),selected=key===selectedPin||selectedPin!==null&&extraSelectedPins.has(key),[s,r]=key.split(':').map(Number);
  el.classList.toggle('connected',has);el.classList.toggle('selected',selected);
  if(pinScopeView){el.classList.toggle('pin-solo',key===soloPinKey);if(!has)el.removeAttribute('data-pin-level');}
  el.setAttribute('aria-pressed',String(selected));
  const label=sources[s].name+' '+sources[s].wave+' to '+dests[r]+(has?', '+pct(pins.get(key))+(selected?(extraSelectedPins.size?', selected':', selected, tap to remove'):''):', empty'+(selected?', selected for paste':''));
  el.setAttribute('aria-label',label);if(!hoverQuiet)el.title=label;else el.removeAttribute('title');
 }
}
function updatePins(){
 if(soloPinKey&&!pinConnected(soloPinKey))endPinSolo();
 if(!visibleConsole('matrix-palette'))return;
 renderPinLabels();
 $('master-select').setAttribute('aria-pressed',String(selectedMaster));
 const count=pins.size;$('pin-count').textContent=count+' connection'+(count===1?'':'s');
 updatePinReadout();renderEnvelopeUI();
}
// Amplitude belongs to a route, never to an oscillator or the master
// envelope header. A selected route has precedence unless All was explicitly
// enabled; no selection is the bulk connected-pins scope.
function pinGainScope(){
 if(!allEnvelopeScope()&&selectedPin===null&&(selectedSource!==null||selectedMaster))return null;
 const connected=[...pins.keys()].some(key=>Number(key.split(':')[1])!==topology.output);
 if(allEnvelopeScope())return connected?'all':null;
 return connectedSelectedPins().length?'pin':null;
}
function selectedPinLabel(){
 if(selectedPin===null)return '';
 if(extraSelectedPins.size)return pinSelectionKeys().length+' pins selected';
 const [s,r]=selectedPin.split(':').map(Number),source=sources[s],port=topology.ports[r];
 return source&&port?source.name+' '+source.wave+' → '+(port.type==='out'?'OUT':names[port.osc]+' '+port.label):'';
}
function updatePinReadout(){
 if(!visibleConsole('matrix-palette'))return;
 updateInstrumentSelection();renderPinPan();
 const scope=pinGainScope(),all=scope==='all',active=scope==='pin';
 const valuesSelected=active?connectedSelectedPins().map(k=>pins.get(k)):[];
 const gain=valuesSelected.length&&valuesSelected.every(v=>v===valuesSelected[0])?valuesSelected[0]:null;
 $('remove').disabled=!active;$('remove').textContent=extraSelectedPins.size?'Remove pins':'Remove pin';$('pin-volume').disabled=!scope;
 syncMatrixControls();
 $('pin-editor').querySelector('h2').textContent=all?'Mod Pins Amplitude':'Pin volume';setMixedRange($('pin-volume'),false);
 if(all){
  $('pin-description').textContent='All modulation pins · strongest pin';
  const values=[...pins].filter(([key])=>Number(key.split(':')[1])!==topology.output).map(([,v])=>v),same=values.length&&values.every(v=>v===values[0]),peak=Math.max(0,...values);
  setMixedRange($('pin-volume'),values.length>0&&!same);
  if(sliderEdit?.id!=='pin-volume')$('pin-volume').value=peak;
  $('pin-volume').setAttribute('aria-valuetext',(same?'':'Mixed values · ')+Math.round(peak*100)+' percent, strongest modulation pin');
  $('pin-value').textContent=Math.round(peak*100);return;
 }
 if(active){
  setMixedRange($('pin-volume'),valuesSelected.length>0&&gain===null);
  $('pin-description').textContent=selectedPinLabel();
  if(sliderEdit?.id!=='pin-volume')$('pin-volume').value=gain??config.pinVolume.default;
  $('pin-value').textContent=gain===null?'—':Math.round(gain*100);
 }else{$('pin-description').textContent='Select a connected pin';$('pin-value').textContent='—';$('pin-volume').value=config.pinVolume.min}
}
function updateCenterFrequencySummary(){
 if(!visibleConsole('matrix-palette'))return;
 for(const el of $('matrix').querySelectorAll('[data-center-index]')){
  const i=Number(el.dataset.centerIndex),value=frequency[i],scale=centerScalePercent;
  const text=Number.isFinite(value)?fmt(i<topology.audioCount?effectiveAudioCenter(value,scale/100):value)+' Hz':'—';
  if(el.textContent!==text)el.textContent=text;
 }
}
function updateFrequencyUI(highlights=true){
 if(!visibleConsole('matrix-palette'))return;
 updateCenterFrequencySummary();
 syncMatrixControls();
 if(highlights){updateInstrumentSelection();renderEnvelopeUI();}
 setMixedRange($('frequency'),false);
 if(allEnvelopeScope()){
  const c=config.centerFrequencyScale,scale=centerScalePercent;
  $('source-label').textContent='Audio oscillators · relative';$('source-label').title='Scales audio oscillator centers equally; LFO frequencies remain unchanged';$('frequency-unit').textContent='%';
  $('frequency').setAttribute('aria-label','Global audio oscillator frequency offset');
  setRange($('frequency'),c,scale,true);
  $('frequency').setAttribute('aria-valuetext',fmt(scale)+'% · octave scale');
  $('frequency-value').textContent=fmt(scale);
  $('frequency-min').textContent=fmt(c.min)+'%';$('frequency-max').textContent=fmt(c.max)+'%';
  return;
 }
 $('frequency-unit').textContent='Hz';$('frequency').setAttribute('aria-label','Selected source frequency offset');
 if(selectedSource===null){
  $('source-label').textContent='Select source';
  $('frequency-value').textContent='—';
  $('frequency').disabled=true;
  $('frequency-min').textContent='';$('frequency-max').textContent='';
  return;
 }
 const indices=frequencyTargets(),c=config[frequencyKeys[selectedSource]],values=indices.map(i=>frequency[i]);
 const same=values.every(v=>v===values[0]);
 $('source-label').textContent=indices.map(i=>names[i]).join(', ')+' · base';
 const value=frequency[selectedSource];
 $('source-label').title=names[selectedSource];
 // While dragging, let the pointer own the thumb even when the next
 // patch is recalled. The numerical readout still follows the sounding voice.
 if(!(seqRunning&&sliderEdit?.id==='frequency'))setRange($('frequency'),c,value,true);
 setMixedRange($('frequency'),!same);
 if(same)$('frequency').setAttribute('aria-valuetext',fmt(value)+' Hz · octave scale');
 $('frequency-value').textContent=same?fmt(value):'—';
 $('frequency-min').textContent=fmt(c.min)+' Hz';$('frequency-max').textContent=fmt(c.max)+' Hz';
}
function updateOutputAvailability(){
 // An unavailable selected step has no editable patch. Independent
 // output controls are global, however, and never depend on a step.
 for(const id of ['output-volume','wet','tail'])$(id).disabled=false;
}
function renderReverbMode(){
 const b=$('reverb-unlock');b.disabled=false;
 b.textContent=reverbUnlocked?'Unlocked':'Unlock';
 b.setAttribute('aria-pressed',String(reverbUnlocked));
 b.setAttribute('aria-label',reverbUnlocked?'Relock reverb':'Unlock reverb');
 b.title=reverbUnlocked?'Reconnect wet send to amplitude envelopes':'Make reverb settings and wet send independent';
 updateOutputAvailability();
 const description=$('reverb-mode-description');
 description.hidden=!reverbUnlocked;
 description.textContent=reverbUnlocked?'Independent wet send · bypasses amplitude envelopes.':'';
}
function commitProjectOutput(before){
 const after=projectOutputSnapshot(),changed=Object.entries(before).filter(([field,value])=>after[field]!==value);
 if(changed.length)pushProjectUndo({projectOutputOnly:Object.fromEntries(changed),action:'Project reverb'});
 persistState();updateBack();
}
function toggleReverb(){
 finishSliderEdit();const before=projectOutputSnapshot();reverbUnlocked=!reverbUnlocked;
 send('reverb-unlock',{value:reverbUnlocked});renderReverbMode();commitProjectOutput(before);
}
function renderClipLight(){
 const lamp=$('output-clip-light');
 const active=outputScope?.frozen?frozenOutputClipActive:outputClipActive;
 lamp.setAttribute('data-active',String(active));
 lamp.setAttribute('aria-label',active?'Output over full scale':'Output within full scale');
}
function freezeOutputDiagnostics(){
 if(outputScope?.frozen)frozenOutputClipActive=outputClipActive;
 renderClipLight();
 return outputClipActive;
}
function renderOutputSoftClip(){
 const button=$('output-soft-clip');
 button.disabled=false;button.textContent=outputSoftClip?'Soft clip: ON':'Soft clip: OFF';
 button.setAttribute('aria-pressed',String(outputSoftClip));renderClipLight();
}
function toggleOutputSoftClip(){
 outputSoftClip=!outputSoftClip;
 try{localStorage.setItem(outputSoftClipKey,String(outputSoftClip));}catch{}
 outputStage?.port.postMessage({type:'output-soft-clip',enabled:outputSoftClip});
 renderOutputSoftClip();
}
function renderOutput(){
 if(!visibleConsole('output-palette'))return;
 renderSequenceTransport();
 renderReverbMode();
 renderOutputSoftClip();
 setRange($('output-volume'),config.outputVolume,volume);setRange($('wet'),config.reverbMix,wet);setRange($('tail'),config.reverbTail,decay);
 $('output-value').textContent=pct(volume);$('wet-value').textContent=pct(wet);$('tail-value').textContent=fmt(decay)+' s';
 updateOutputAvailability();
}
function resetPatch(){
 clearGlobalEnvelopeFields();
 workingPresetId=null;selectedPreset=null;
 pins.clear();pinMemory.clear();envelopeSettings.clear();
 const neutral={delay:0,attack:0,sustain:0,startLevel:1,level:1,release:null,endLevel:1,enabled:false};
 const output={...neutral,enabled:true};
 const key=pinKey(topology.oscillators[0].sourceOffset,topology.output);
 pins.set(key,config.patch.newGain);setPinEnvelope(key,output);setPinPan(key,config.pinPan.default);
 sourceEnvs=frequencyKeys.map(()=>({...neutral}));
 frequency=frequencyKeys.map((k,i)=>i===0?config.patch.newFrequency:config[k].default);
 centerScalePercent=config.centerFrequencyScale.default;masterEnv={...output};newRandomMode=false;matrixAllMode=false;selectedMaster=false;extraSelectedPins.clear();selectedPin=null;selectedSource=null;lastEnvelopeSelection=null;
 if(volume===undefined)volume=config.outputVolume.default;if(wet===undefined)wet=config.reverbMix.default;if(decay===undefined)decay=config.reverbTail.default;
 setRange($('pin-volume'),config.pinVolume,config.pinVolume.default);$('pin-min').textContent=pct(config.pinVolume.min);$('pin-max').textContent=pct(config.pinVolume.max);
 updatePins();updateFrequencyUI();renderOutput();sendPatch(true);
}
async function newPatch(){
 try{
  if(!await finishPatchEdit())return;
  await shutdownForEdit();
  // Topology remains at its configured starting size, and Undo restores the previous matrix.
  const fresh=!sameTopology(topology,startingTopology),before=beginPatchChange('New patch');
  if(fresh){before.instrumentTemplates=clone(randomTemplates);resizeWorkingTopology(startingTopology.audioCount,startingTopology.lfoCount);}
  resetPatch();patchEditBaseline=patchSignature(currentPreset());setStepPreview(false);commitPatchChange(before,false);
 }catch(e){error(e.message);}
}
// Sample configured slider ticks, so displayed and actual values always agree.
function randomPatch(){
 stopEnvelopeGestures();
 // One transaction includes every random pin, frequency and envelope.
 const before=beginPatchChange('Random Patch');clearGlobalEnvelopeFields();
 workingPresetId=null;selectedPreset=null;
 const maxPins=Math.min(sources.reduce((n,_,s)=>n+dests.filter((_,r)=>allowedPin(s,r)).length,0),Math.max(2,config.random.maxPins)),minPins=Math.min(maxPins,Math.max(2,config.random.minPins));
 const count=minPins+Math.floor(Math.random()*(maxPins-minPins+1));
 // Draw only paired input/OUT oscillators within the random pin budget.
 const bypassed=allActiveEnvelopesDisabled();pins.clear();
 for(const {key,gain,pan} of randomPatchRoutes(topology,count,config)){setRouteGain(key,gain);if(pan!==undefined)setPinPan(key,pan);if(bypassed)setPinEnvelope(key,{...pinEnvelope(key),enabled:false});}
 randomizeAllEnvelopes();
 frequency=frequencyKeys.map((_,i)=>randomCenterFrequency(config,i));
 newRandomMode=false;matrixAllMode=false;selectedMaster=false;extraSelectedPins.clear();selectedPin=null;selectedSource=null;lastEnvelopeSelection=null;
 updatePins();updateFrequencyUI();
 sendPatch(true);
 commitPatchChange(before);
}

function currentPreset(name=draftPatchName){
 return {name,topology:topologyStamp(topology),frequency:[...frequency],centerScalePercent,pins:pinArray(),envelopes:[...envelopeSettings.keys()].sort().map(key=>({key,ampEnv:pinEnvelope(key)})),sourceEnvs:sourceEnvs.map(e=>({...e})),masterEnv:{...masterEnv}};
}
function readPresets(objectNames){
 try{
  const data=storage.read(presetKey,[]);
  const records=Array.isArray(data)?namedLibrary(data,objectNames):[];
  presets=records.filter(validPreset).map(normalizeNative);unsupportedPresets=records.filter(p=>!validPreset(p));
  if(unsupportedPresets.length)error(unsupportedPresets.length+' saved patch(es) use an unsupported format and are retained without loading.');
 }catch{presets=[]}
 selectedPreset=activeNamedPatch();workingPresetId=selectedPreset?._id??null;
 resetEditStatus('patch');
 renderPresets();
}
function patchChoices(allowed=null){
 return [...presets].sort((a,b)=>a.name.localeCompare(b.name,'en',{sensitivity:'base'}))
  .filter(p=>!allowed||allowed.includes(patchVoice(p))).map(p=>[patchVoice(p),p.name]);
}
function renderSavedPatchList(){
 if(!visibleConsole('matrix-palette'))return;
 const active=activeNamedPatch();
 managedLists.get('saved-patch-list').render(patchChoices(),active?patchVoice(active):null,value=>{
  const patch=presets.find(p=>patchVoice(p)===value);
  if(patch)void runLibraryAction('Open','patch',async()=>{await loadPatchForEditing(patch);await flushLibraryEditor();renderSavedPatchList();});
 });
}
function closeSavedPatchList(){
 managedLists.get('saved-patch-list')?.clear();
 $('saved-patch-pane').hidden=true;$('saved-patches').setAttribute('aria-expanded','false');
}
function toggleSavedPatchList(){
 const pane=$('saved-patch-pane');
 if(!pane.hidden){closeSavedPatchList();return;}
 pane.hidden=false;$('saved-patches').setAttribute('aria-expanded','true');
 $('saved-patch-search').value='';renderSavedPatchList();
}
function renderPresets(sync=true){
 const button=$('saved-patches');presetPlaceholder=button;
 button.disabled=false;if(!$('saved-patch-pane').hidden)renderSavedPatchList();
 updateSaveButton();
 if(sequence){refreshSequencePickers(sync);if(sync)syncSequencePatches();}
}
function selectPreset(p,play=true){
 if(!fitsTopology(p)&&!canResizeInstrument()){resizeWarning();return;}
 const before=beginPatchChange();
 if(!fitsTopology(p)){before.instrumentTemplates=clone(randomTemplates);if(!ensureCapacityFor(p))return;}
 workingPresetId=p._id;selectedPreset=p;
 // Library recall cannot change a different currently sounding step.
 restorePreset(p,false,true,false);
 patchEditBaseline=patchSignature(currentPreset());
 commitPatchChange(before,false);
 if(play)return startPlayback();
}
// Match the played patch, not its name or the note currently transposing
// it. Dormant pin memories do not make identical sounding patches duplicates.
function patchSoundState(p){
 return [topologyStamp(patchTopology(p)),p.frequency,patchCenterScale(p),p.sourceEnvs,p.masterEnv,[...p.pins].sort((a,b)=>a.source-b.source||a.row-b.row)];
}
function activeNamedPatch(){
 return presets.find(p=>p._id===workingPresetId)??null;
}
function patchEditDirty(){
 return !!sliderEdit?.edited||editStatus('patch',()=>{
  const active=activeNamedPatch();
  if(active)return !sameSavedSound(active,currentPreset());
  return patchEditBaseline!==null&&patchEditBaseline!==patchSignature(currentPreset());
 }).dirty;
}
function finishPatchEdit(){
 finishSliderEdit();
 if(!patchEditDirty())return Promise.resolve(true);
 if(patchExitChoice)return Promise.resolve(false);
 const dialog=$('patch-edit-exit');
 dialog.returnValue='cancel';
 patchExitChoice=new Promise(resolve=>{
  dialog.addEventListener('close',async()=>{
   try{
    const choice=dialog.returnValue;
    resolve(choice==='discard'||choice==='save'&&await (libraryActionBusy?savePreset():runLibraryAction('Save','patch',()=>savePreset())));
   }catch(e){error(e.message);resolve(false);}
   finally{patchExitChoice=null;}
  },{once:true});
  dialog.showModal();
 });
 return patchExitChoice;
}
async function loadPatchForEditing(patch,fromStep=false){
 if(!fitsTopology(patch)&&!canResizeInstrument()){resizeWarning();return;}
 if(!await finishPatchEdit())return;
 if(fromStep&&!switchPalette('matrix-palette'))return;
 setStepPreview(false);
 await selectPreset(presets.find(p=>p._id===patch._id)??patch,!fromStep);
 if(fromStep)setStepPreview(true);
}
function sameSavedSound(saved,current){
 const native=patchTopology(saved),target=patchTopology(current);
 // Fitting a smaller saved patch into existing editor capacity is not
 // an edit. Removing an original instrument is still an edit.
 if(native.audioCount>target.audioCount||native.lfoCount>target.lfoCount)return false;
 let cache=savedSoundStates.get(saved);if(!cache){cache=new Map();savedSoundStates.set(saved,cache);}
 const key=target.audioCount+':'+target.lfoCount;
 if(!cache.has(key)){
  const normalized=normalizePreset(saved,target);
  cache.set(key,patchSoundState(normalized));
 }
 return sameData(cache.get(key),patchSoundState(current));
}
function updateSaveButton(){
 if(!visibleConsole('matrix-palette'))return;
 const active=activeNamedPatch();
 const control=consoleSaves.get('patch');control?.setEnabled(true,true);
 control?.setTitle(active?'Overwrite '+active.name+' in all sequences':'Save and name this patch');
 if(presetPlaceholder)setPickerLabel(presetPlaceholder,active?.name,!!active&&patchEditDirty());
}
let patchSaveNoticeTimer;
function showSavedPatchName(name){
 const notice=$('patch-save-notice');
 clearTimeout(patchSaveNoticeTimer);
 notice.textContent='Saved: '+name;
 notice.classList.add('visible');
 patchSaveNoticeTimer=setTimeout(()=>notice.classList.remove('visible'),2000);
}
async function savePreset(forceNew=false,requestedName=null){
 stopEnvelopeGestures();
 const overwrite=forceNew&&requestedName!=null?presets.find(p=>p.name.toLowerCase()===requestedName.trim().toLowerCase()):null;
 if(overwrite&&!approve('Overwrite '+overwrite.name+'?'))return false;
 const active=overwrite||(!forceNew&&activeNamedPatch());
 const assigned=active?[active.name]:await saveNames(requestedName);if(!assigned)return false;
 const patch={...currentPreset(assigned[0]),_id:active?._id??newCodename()};
 await commitEditorLibrary({patches:active?presets.map(p=>p===active?patch:p):[patch,...presets],
  patchId:patch._id,pickedPatch:patch,baseline:patchSignature(patch),resetRedo:true});
 resetEditStatus('patch',false);updateSaveButton();
 if(seqRunning&&active)send('sequence-arrangement',{assignmentRevision:seqAssignmentRevision,steps:wireSteps(),patches:changedSequenceLibrary(),updatedVoice:patchVoice(active),updatedPatch:wireSequencePatch(patch)});
 syncStepPreview();showSavedPatchName(patch.name);return true;
}
function persistPresets(){
 try{storage.write(presetKey,storageLibrary([...presets,...unsupportedPresets]));storage.syncUndo('patch',history);syncActiveProjectLibraries()}
 catch{error('Could not persist saved patches. Export to keep your current collection.')}
}
function applyLibraryArrangement(next){
 if(!sequence||next===sequence)return;
 const old=sequence.steps;
 sequence.steps=next.steps;
 for(const [i,step] of sequence.steps.entries())if(old[i]!==step){seqRandomVoices.delete(i);seqLastRandomVoices.delete(i);}

 seqAssignmentRevision++;
 renderSequenceAssignments();renderNoteStatus();
 if(seqSelected>=0){renderSelectedStepStatus();}
}
function patchDeletion(items){
 const deleted=new Set(items.map(patchVoice));
 const remaining=presets.length-deleted.size;
 const affectedByDeletion=a=>sequenceUsesDeleted(a,deleted)||(!remaining&&a.steps.some(s=>s.patch==='random'&&!s.randomGroup?.length));
 const used=savedSequences.filter(item=>affectedByDeletion(item.sequence)).map(item=>item.name);
 if(sequence&&affectedByDeletion(sequence))used.unshift(draftSequenceName);
 // Steps assigned a deleted patch keep it and show Missing Patch; Random steps stay Random.
 const plannedSaved=savedSequences.map(item=>dropDeletedReferences(item.sequence,deleted,remaining));
 const next=sequence?dropDeletedReferences(sequence,deleted,remaining):null;
 const missing=a=>a.steps.some(s=>deleted.has(s.patch)||deleted.has(s.resumePatch));
 const willMiss=(sequence&&missing(sequence))||savedSequences.some(item=>missing(item.sequence));
 const detail=(used.length?'\n\n'+(remaining?'Sequences with explicit references to these patches:':'Sequences affected by deleting the last patches:')+'\n'+used.join('\n'):'')+
  (willMiss?'\n\nSequencer steps assigned these patches will show Missing Patch.':'');
 const affected=[];
 const nextSaved=savedSequences.map((item,i)=>{
  const next=plannedSaved[i];
  if(next===item.sequence)return item;
  affected.push({_id:item._id,before:clone(item.sequence),after:clone(next)});
  return {...item,sequence:next};
 });
 const active=next&&next!==sequence?{before:clone({steps:sequence.steps}),after:clone({steps:next.steps})}:null;
 return {detail,remove:()=>commitEditorLibrary({
  patches:presets.filter(p=>!deleted.has(patchVoice(p))),sequences:nextSaved,arrangement:next,resyncArrangement:true,
  pickedPatch:items.includes(selectedPreset)?null:selectedPreset,
  patchId:deleted.has('saved:'+workingPresetId)?null:workingPresetId,
  undo:{kind:'patch',entry:{saved:clone(items),deletedReferences:{active,affected},libraryDelete:true}}
 })};
}
function removeMissingSavedReferences(){
 const available=new Set(presets.map(patchVoice));
 const clean=a=>{
  const missing=new Set();
  // A missing step patch stays assigned and shows as Missing Patch.
  for(const s of a.steps)for(const v of [s.fixedPatch,...(s.randomGroup??[])])if(v?.startsWith('saved:')&&!available.has(v))missing.add(v);
  return missing.size?dropDeletedReferences(a,missing,available.size):a;
 };
 let changed=false;
 savedSequences=savedSequences.map(item=>{
  const next=clean(item.sequence);if(next===item.sequence)return item;
  changed=true;return {...item,sequence:next};
 });
 if(changed)persistSavedSequences();
 if(sequence){const next=clean(sequence);if(next!==sequence)applyLibraryArrangement(next);}
}
function restoreDeletedReferences(refs){
 if(!refs)return;
 savedSequences=savedSequences.map(item=>{
  const change=refs.affected.find(x=>x._id===item._id);
  return change?{...item,sequence:undoUnassignedSteps(item.sequence,change.before,change.after)}:item;
 });
 if(refs.active&&sequence)applyLibraryArrangement(undoUnassignedSteps(sequence,refs.active.before,refs.active.after));
 persistSavedSequences();if(sequence)persistSequence();
}
function restoreDeletedPatches(items){
 const project=activeProjectWorkspace(),catalog=project?._summary;
 const restored=namedLibrary(items.filter(item=>!presets.some(p=>p._id===item._id)),catalog?.objects??{});
 const {names,conflicts}=planAppendNames(restored,presets);
 if(conflicts.length&&catalog){
  const objects={...catalog.objects};
  for(const item of restored)objects[item._id]=names.get(item.name);
  project._summary={...catalog,objects};storage.write(projectRowKey(project),project._summary);
 }
 presets=[...presets,...restored.map(item=>({...item,name:names.get(item.name)}))];
}
function downloadData(filename,data){downloadBlob(filename,new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json'}));}
function downloadBlob(filename,file){
 const url=URL.createObjectURL(file),link=document.createElement('a');
 link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(url),30000);
}
async function downloadArchive(filename,data){
 if(!archiveIO)archiveIO=createArchiveClient();
 downloadBlob(filename,new Blob([await archiveIO.encode(data)],{type:'application/msgpack'}));
}
async function readArchiveFile(file){
 if(!archiveIO)archiveIO=createArchiveClient();
 return archiveIO.decode(file);
}
function patchBundle(all=false,keys=null){
 const name=activeNamedPatch()?.name;
 return {...exportHeader('patches',all?'all':name?'current':'draft-patch'),
  patches:keys?presets.filter(p=>keys.includes(patchVoice(p))).map(portableItem):all?presets.map(portableItem):[currentPreset(name??draftPatchName)]};
}
function portableItem({_id,...item}){return item;}
function sequenceBundle(all=false,keys=null){
 const active=activeNamedSequence(),name=active?.name??draftSequenceName;
 const items=keys?savedSequences.filter(item=>keys.includes(item._id)):all?savedSequences:[{name,createdAt:Date.now(),sequence:sequenceSnapshot()}],required=new Set();
 let unrestricted=false;
 for(const {sequence:a} of items){
  for(const step of a.steps){
   if(step.patch==='random'&&!step.randomGroup?.length)unrestricted=true;
   for(const voice of [step.patch,step.fixedPatch,step.resumePatch,...(step.randomGroup??[])])if(voice?.startsWith('saved:'))required.add(voice);
  }
 }
 const library={patches:unrestricted?presets:presets.filter(p=>required.has(patchVoice(p))),sequences:items.map(item=>({...item,sequence:encodeSequenceRecord(item.sequence)})),_summary:activeProjectWorkspace()?._summary};
 const {patches,sequences}=projectExport([library],{standaloneSequence:true});
 return {...exportHeader('sequences',all?'all':active?'current':'draft-sequence'),patches,sequences};
}
function catalogExport(bundle,plural,keys){
 return {filename:'patch-matrix-'+(keys?'selected-':'')+plural+'.msgpack',data:bundle(true,keys)};
}
function remapImportedSequence(raw,remap,saved){
 const a=clone(raw);
 a.steps=a.steps.map(step=>({...step,patch:remap(step.patch),fixedPatch:remap(step.fixedPatch),randomGroup:step.randomGroup?.map(remap),resumePatch:remap(step.resumePatch)}));
 a.steps=normalizeSequenceSteps(a.steps,saved);
 a.performanceData=normalizeSequencePerformance(a);
 a.performanceData.mode=seqModes.includes(a.performanceData.mode)?a.performanceData.mode:'forward';
 return encodeSequenceRecord(a);
}
// Match case-insensitively for import conflicts. An overwrite keeps the target identity.
function importReplacementPlan(incoming,existing,key=item=>item.name){
 const names=new Map(),replaced=new Map(),targets=new Map(),matched=new Map();
 for(const item of existing)if(!matched.has(item.name.toLowerCase()))matched.set(item.name.toLowerCase(),item);
 for(const item of incoming){
  const target=matched.get(item.name.toLowerCase());
  names.set(key(item),target?.name??item.name);
  if(target){replaced.set(key(item),target.name);targets.set(key(item),target);}
 }
 return {names,replaced,targets};
}
async function resolveLibraryImport(groups,incomingNames,detail=''){
 const conflicts=groups.flatMap(({kind,plan})=>[...plan.replaced.values()].map(name=>kind+': '+name));
 const decision=conflicts.length?await chooseImportAction('Matching saved names:\n\n'+conflicts.join('\n')+detail+
  '\n\nCreate New preserves existing items and assigns unique names to imported copies.'):'new';
 if(decision!=='overwrite'&&decision!=='new')return null;
 const overwrite=decision==='overwrite';
 if(overwrite&&groups.some(({plan})=>new Set(plan.replaced.values()).size!==plan.replaced.size))
  throw Error('Multiple imported items match the same existing name. Import as separate copies instead.');
 if(incomingNames.length)await reserveImportedNames(incomingNames);
 const copies=groups.flatMap(({plan,batchCopies=[]})=>[
  ...batchCopies,...(overwrite?[]:plan.replaced.keys())
 ].map(key=>[plan.names,key]));
 if(copies.length){
  const assigned=await generatedNames(copies.length,incomingNames);if(!assigned)return null;
  copies.forEach(([names,key],i)=>names.set(key,assigned[i]));
 }
 return {overwrite};
}
// A single native modal presents the actual three choices; closing it
// (including Escape or the backdrop) is always cancellation.
function chooseImportAction(message){
 const dialog=$('import-conflict-dialog');
 if(dialog.open)return Promise.resolve('cancel');
 $('import-conflict-description').textContent=message;
 dialog.returnValue='cancel';
 return new Promise(resolve=>{
  dialog.addEventListener('close',()=>resolve(dialog.returnValue),{once:true});
  dialog.showModal();
 });
}
async function importBundle(raw,kind){
 const data=decodeBundle(raw,kind);
 const workspace=activeProjectWorkspace();
 if(data.scope==='draft-patch'){
  const patch=normalizeNative(data.patches[0]);
  if(!await finishPatchEdit())return false;
  await shutdownForEdit();
  if(projectSwitchBusy||projectSaveBusy||activeProjectWorkspace()!==workspace||!ensureCapacityFor(patch))return false;
  applyImportedPatch(patch,null);
  await flushLibraryEditor();
  return true;
 }
 const draftSequence=data.scope==='draft-sequence'?data.sequences[0].sequence:null;
 const incoming=data.patches,arrangements=draftSequence?[]:data.sequences??[];
 const replacePatch=importReplacementPlan(incoming,presets),replaceSequence=importReplacementPlan(arrangements,savedSequences);

 const patchVoices=new Set([...replacePatch.targets.values()].map(patchVoice));
 const affectedByPatch=a=>patchVoices.size&&(sequenceUsesDeleted(a,patchVoices)||a.steps.some(st=>stepBaseAssignment(st)==='random'&&!st.randomGroup?.length));
 const affected=savedSequences.filter(item=>affectedByPatch(item.sequence)).map(item=>item.name);
 if(sequence&&affectedByPatch(sequence))affected.unshift(draftSequenceName);
 const patchPlan=replacePatch,sequencePlan=replaceSequence;
 const detail=affected.length?'\n\nThese sequences will use the replacement sound if you overwrite:\n'+affected.join('\n'):'';
 const resolution=await resolveLibraryImport([{kind:'Patch',plan:patchPlan},{kind:'Sequence',plan:sequencePlan}],
  [...incoming,...arrangements].map(x=>x.name),detail);
 if(!resolution)return false;
 if(kind==='patches'&&data.scope==='current'&&!await finishPatchEdit())return false;
 const {overwrite}=resolution;
 // Fully stage and validate all imported definitions before editing either library.
 const added=incoming.map(p=>({...normalizeNative(p),_id:(overwrite?patchPlan.targets.get(p.name)?._id:null)??newCodename(),name:patchPlan.names.get(p.name)}));
 const patchedIds=new Set(added.map(p=>p._id));
 const resultingPresets=!added.length?presets:[...presets.filter(p=>!patchedIds.has(p._id)),...added];
 const references=new Map(incoming.map((p,i)=>['saved:'+p.name,added[i]._id])),importedNames={};
 const remap=voice=>{
  const missing=voice?.startsWith('missing:');
  if(!missing&&!voice?.startsWith('saved:'))return voice;
  const name=voice.slice(missing?8:6);
  if(!references.has(voice)){
   const existing=!missing&&!draftSequence&&presets.find(p=>p.name===name);
   const id=existing?._id??newCodename();references.set(voice,id);
   if(!existing)importedNames[id]=name;
  }
  return 'saved:'+references.get(voice);
 };
 const available=new Set(resultingPresets.map(patchVoice));
 const now=Date.now();
 const loaded=arrangements.map(item=>({_id:(overwrite?sequencePlan.targets.get(item.name)?._id:null)??newCodename(),name:sequencePlan.names.get(item.name),createdAt:Number.isFinite(item.createdAt)&&item.createdAt>0?item.createdAt:now,sequence:remapImportedSequence(item.sequence,remap,available)}));
 const draftArrangement=draftSequence?remapImportedSequence(draftSequence,remap,available):null;
 const needsCapacity=node||seqRunning||data.scope!=='all';
 await shutdownForEdit();
 if(projectSwitchBusy||projectSaveBusy||activeProjectWorkspace()!==workspace||needsCapacity&&!ensureCapacityFor(added,loaded))return false;
 const replaced=new Set(loaded.map(item=>item._id));
 await commitEditorLibrary({
  patches:resultingPresets,
  sequences:loaded.length?[...savedSequences.filter(item=>!replaced.has(item._id)),...loaded]:savedSequences,
  pickedPatch:overwrite&&selectedPreset?resultingPresets.find(p=>p._id===selectedPreset._id)??null:selectedPreset,
  undo:loaded.length?sequenceLibraryUndo():null,resetRedo:added.length>0,importedNames:Object.keys(importedNames).length?importedNames:null
 });
 if(kind==='patches'){
  if(data.scope==='current'&&added.length){applyImportedPatch(added[0],added[0]);await flushLibraryEditor();}
  return true;
 }
 if(draftArrangement)loadSequenceArrangement(draftArrangement,'');
 else if(data.scope==='current'&&loaded.length)loadSavedSequence(loaded[0]._id);
 if(draftArrangement||data.scope==='current')await flushLibraryEditor();
 return true;
}
function applyImportedPatch(patch,namedPatch){
 const before=beginPatchChange();
 setStepPreview(false);workingPresetId=namedPatch?._id??null;selectedPreset=namedPatch;
 restorePreset(patch,false,true,false);
 patchEditBaseline=patchSignature(currentPreset());
 commitPatchChange(before,false);
}
function wireFileExchange(kind,read){
 $(kind+'-file').addEventListener('change',e=>{
  const file=e.target.files?.[0];e.target.value='';if(!file)return;
  void runLibraryAction('Import',kind,read.bind(null,file));
 });
}
async function flushLibraryEditor(){
 if(!await storage.flush())throw Error('Could not save the editor to browser storage.');
}
function sourceConfig(o){return config[o.id]??config[o.audio?'osc1':'lfo1'];}
function normalizePreset(p,target=topology){
 p=remapPatch(p,target,i=>sourceConfig(target.oscillators[i]).default,()=>defaultEnvelope('freq'));
 const remembered=new Map();
 if(Array.isArray(p.envelopes))for(const e of p.envelopes)if(typeof e?.key==='string'&&target.allowed(...e.key.split(':').map(Number))){const env=normalizeEnvelope(e.ampEnv,'amp',outputDelayForbidden(e.key,target));remembered.set(e.key,env);}
 const routes=[];
 for(const q of p.pins){
  if(!target.allowed(q.source,q.row))continue;
  const key=pinKey(q.source,q.row),ampEnv=normalizeEnvelope(q.ampEnv,'amp',q.row===target.output);
  routes.push({source:q.source,row:q.row,gain:Math.max(config.pinVolume.min,Math.min(config.pinVolume.max,q.gain)),ampEnv,...(q.row===target.output?{pan:configuredValue(Number.isFinite(q.pan)?q.pan:defaultPinPan(key,target),config.pinPan)}:q.gain===0&&Number.isFinite(q.modulationRatio)?{modulationRatio:Math.max(0,Math.min(1,q.modulationRatio))}:{})});
  remembered.set(key,ampEnv);
 }
 return {name:p.name,...(p._id?{_id:p._id}:{}),topology:topologyStamp(target),pins:routes,envelopes:[...remembered].sort(([a],[b])=>a.localeCompare(b)).map(([key,ampEnv])=>({key,ampEnv})),
  sourceEnvs:p.sourceEnvs.map(e=>normalizeEnvelope(e,'freq')),frequency:p.frequency.map((v,i)=>configuredValue(v,sourceConfig(target.oscillators[i]))),
  centerScalePercent:patchCenterScale(p),masterEnv:normalizeEnvelope(p.masterEnv,'master')};
}
function normalizeNative(p){return normalizePreset(p,patchTopology(p));}
function fitsTopology(p){const t=patchTopology(p);return t.audioCount<=topology.audioCount&&t.lfoCount<=topology.lfoCount;}
function sameTopology(a,b){return a.audioCount===b.audioCount&&a.lfoCount===b.lfoCount;}
function fitPatch(p){
 if(!p||sameTopology(patchTopology(p),topology))return p;
 if(!fitsTopology(p))throw Error('Patch needs more oscillators or LFOs.');
 let compiled=normalizedLibrary.get(p);
 if(!compiled){compiled=normalizePreset(p);normalizedLibrary.set(p,compiled);}
 return compiled;
}
const instrumentKey='patch-matrix-instrument-v1';
let startingTopology;
function readStartingTopology(){
 startingTopology={audioCount:config.defaultOscillators.default,lfoCount:config.defaultLfos.default};
 try{const v=JSON.parse(localStorage.getItem(instrumentKey));const t=createTopology(v.audioCount,v.lfoCount);startingTopology={audioCount:t.audioCount,lfoCount:t.lfoCount};}catch{}
}
function canResizeInstrument(){return !node&&!busy&&!running&&!tailing&&!seqRunning&&!seqStarting;}
function resizeWarning(){error('Stop playback and let the reverb tail finish before changing the instrument size.');}
function remapKey(key,from,to,mapping=null){
 if(key==='master')return key;
 const [s,r]=String(key).split(':').map(Number);
 const ns=mapping?mapping.sources[s]:to.sources.findIndex(q=>q.id===from.sources[s]?.id),nr=mapping?mapping.ports[r]:to.ports.findIndex(q=>q.id===from.ports[r]?.id);
 return to.allowed(ns,nr)?pinKey(ns,nr):null;
}
function remapTemplates(value,from,to,mapping=null){
 const result=clone(value);
 for(const kind of envelopeKinds){
  result[kind].pins=Object.fromEntries(Object.entries(result[kind].pins).flatMap(([key,v])=>{
   const next=kind==='amp'?remapKey(key,from,to,mapping):mapping?mapping.oscillators[Number(key)]:to.oscillators.findIndex(o=>o.id===from.oscillators[Number(key)]?.id);
   return next===null||next===undefined||next===-1?[]:[[next,v]];
  }));
 }
 return result;
}
function resizeWorkingTopology(audioCount,lfoCount,mapping=null){
 const from=createTopology(topology.audioCount,topology.lfoCount),to=createTopology(audioCount,lfoCount);
 if(sameTopology(from,to))return;
 if(!canResizeInstrument())throw Error('Cannot resize an active audio engine.');
 const memory=[...pinMemory];pinMemory.clear();
 for(const [key,v] of memory){const next=remapKey(key,from,to,mapping);if(next!==null)pinMemory.set(next,v);}
 randomTemplates=remapTemplates(randomTemplates,from,to,mapping);
 configureModelTopology(audioCount,lfoCount,config);
 normalizedLibrary=new WeakMap();savedSoundStates=new WeakMap();seqSentLibrary=null;seqRenderedPatches.clear();
 extraSelectedPins.clear();selectedPin=null;selectedSource=null;selectedMaster=false;matrixAllMode=false;envelopeSettings.clear();pins.clear();
 renderMatrix();renderInstrumentCommands();
}
function ensureCapacityFor(...values){
 let audio=topology.audioCount,lfo=topology.lfoCount;
 const visit=x=>{
  if(!x||typeof x!=='object')return;
  if(Array.isArray(x.frequency)&&Array.isArray(x.pins)){
   if(validPreset(x)){const t=patchTopology(x);audio=Math.max(audio,t.audioCount);lfo=Math.max(lfo,t.lfoCount);}return;
  }
  for(const v of Object.values(x))visit(v);
 };
 for(const v of values)visit(v);
 if(audio===topology.audioCount&&lfo===topology.lfoCount)return true;
 if(!canResizeInstrument()){resizeWarning();return false;}
 stopEnvelopeGestures();const previous=currentPreset();
 resizeWorkingTopology(audio,lfo);restorePreset(previous,false,false,false,true);persistState();return true;
}
function renderInstrumentCommands(){
 const available=canResizeInstrument()&&seqSelected<0;
 const reason=$('matrix-add-reason');reason.hidden=topology.audioCount<10||topology.lfoCount<10;
 reason.textContent=reason.hidden?'':'Maximum 10 oscillators and 10 LFOs.';
 $('matrix-add-toggle').title='Add oscillator or LFO (automatically stops audio)';
 const o=selectedSource===null||selectedPinSources().length>1?null:topology.oscillators[selectedSource];
 const remove=$('matrix-remove-instrument'),last=o?.audio&&topology.audioCount===1;
 remove.disabled=!o||last||!available;
 remove.title=!o?'Select an oscillator or LFO':last?'Keep at least one audio oscillator':!available?'Stop playback and clear step selection to remove an instrument':'Remove '+o.name;
 remove.setAttribute('aria-label',o?'Remove '+o.name:'Remove selected oscillator or LFO');
 for(const [id,maxed] of [['matrix-add-osc',topology.audioCount>=10],['matrix-add-lfo',topology.lfoCount>=10]]){
  const b=$(id);b.disabled=false;b.title=maxed?'Maximum 10 — cannot add another':'Add with standard center frequency; stops audio automatically';
 }
}
function setAddMenu(open){$('matrix-add-menu').hidden=!open;$('matrix-add-toggle').setAttribute('aria-expanded',String(open));if(open){closeSavedPatchList();renderInstrumentCommands();}}
let addQueue=Promise.resolve();
function addInstrument(audio){
 addQueue=addQueue.then(async()=>{
  await shutdownForEdit();
  const a=topology.audioCount+Number(audio),l=topology.lfoCount+Number(!audio);
  if(a>10||l>10){error('Maximum 10 oscillators and 10 LFOs.');return;}
  stopEnvelopeGestures();const before=beginPatchChange(audio?'Add oscillator':'Add LFO');
  before.instrumentTemplates=clone(randomTemplates);
  resizeWorkingTopology(a,l);restorePreset(before.editor,false,false,false,true);commitPatchChange(before);
 }).catch(e=>error(e.message));
}
function removeInstrument(){
 const index=selectedSource,o=topology.oscillators[index];
 if(!o||selectedPinSources().length>1||o.audio&&topology.audioCount===1)return;
 if(!canResizeInstrument()||seqSelected>=0){resizeWarning();return;}
 if(!approve('Remove '+o.name+' and all its connections?'))return;
 stopEnvelopeGestures();const before=beginPatchChange('Remove '+o.name);
 before.instrumentTemplates=clone(randomTemplates);
 const mapping=instrumentRemovalMap(topology,index),to=mapping.to;
 const next=remapPatch(before.editor,to,undefined,undefined,mapping);
 resizeWorkingTopology(to.audioCount,to.lfoCount,mapping);
 restorePreset(next,false,false,false,true);commitPatchChange(before);
}
async function settingsBundle(){
 await nameAllocator.reserveExisting(allLibraryNames());
 const namingMetadata=await nameAllocator.exportMetadata();
 return {namingMetadata,...exportHeader('user-prefs'),preferences:{
  theme:document.documentElement.dataset.theme??(/* document.body.classList.contains('light')?'light': */'dark'),
  dspFactor:dspFactor(),diagnostics:{enabled:diagnosticEnabled,detail:diagnosticDetail},
  sequenceFollow:seqFollow,scope:scopePreferences(),editorSelection:editorSelectionPreference,
  frequencyViewport:{scale:$('freq-graph').scale,center:$('freq-graph').viewport},
  outputVolume:volume
 },defaults:{startingTopology:{...startingTopology}}};
}
let setFrequencyViewportScale;
const scopePreferenceKey='pin-synth-scope-preferences',editorSelectionKey='pin-synth-editor-selection';
const scopePreferenceIds=['scope-implementation','scope-refresh-rate','scope-resolution','scope-presentation','scope-edge','scope-independent','scope-window','scope-cycles','scope-black-duration','scope-trace-brightness','scope-line-width','scope-range','pin-scope-trigger'];
function scopePreferences(){return Object.fromEntries(scopePreferenceIds.map(id=>{const el=$(id);return [id,el.type==='checkbox'?el.checked:el.value];}));}
function applyScopePreferences(data,notify=false){
 if(!data||typeof data!=='object')return;
 for(const id of scopePreferenceIds){const el=$(id),v=data[id];if(el.type==='checkbox'){if(typeof v!=='boolean')continue;el.checked=v;}else if(el.type==='range'){if(typeof v!=='string'||!Number.isFinite(Number(v))||Number(v)<Number(el.min)||Number(v)>Number(el.max))continue;el.value=v;}else{if(![...el.options].some(option=>option.value===v))continue;el.value=v;}
  if(notify)el.dispatchEvent(new Event('change'));}
}
function readScopePreferences(){try{applyScopePreferences(JSON.parse(localStorage.getItem(scopePreferenceKey)));}catch{}
 for(const id of scopePreferenceIds)$(id).addEventListener('change',()=>{try{localStorage.setItem(scopePreferenceKey,JSON.stringify(scopePreferences()));}catch{}});
}
let editorSelectionPreference=null;
function saveEditorSelection(){
 const prior=rememberedEnvelopeSelection(),key=k=>{const [s,r]=k.split(':').map(Number);return [topology.sources[s]?.id,topology.ports[r]?.id];};
 editorSelectionPreference={mode:envelopeEditTarget(),keys:prior.keys.map(key),source:topology.oscillators[prior.source]?.id??null};
 try{localStorage.setItem(editorSelectionKey,JSON.stringify(editorSelectionPreference));}catch{}
}
function applyEditorSelection(pref=editorSelectionPreference){
 if(!pref)return false;
 const keys=Array.isArray(pref.keys)?pref.keys.flatMap(k=>{if(!Array.isArray(k))return [];const s=topology.sources.findIndex(o=>o.id===k[0]),r=topology.ports.findIndex(o=>o.id===k[1]);const key=pinKey(s,r);return topology.allowed(s,r)&&pins.has(key)?[key]:[];}):[];
 const source=topology.oscillators.findIndex(o=>o.id===pref.source);
 extraSelectedPins.clear();selectedPin=null;selectedSource=null;selectedMaster=false;matrixAllMode=false;newRandomMode=false;
 lastEnvelopeSelection={keys,source:source>=0?source:null};
 if(pref.mode==='pin'&&keys.length)setPinSelection(keys);
 else if(pref.mode==='source'&&source>=0)selectedSource=source;
 else if(pref.mode==='master')selectedMaster=true;
 else if(pref.mode==='random'){newRandomMode=true;matrixAllMode=true;}
 else matrixAllMode=true;
 return true;
}

async function importSettings(raw){
 const header=exportHeader('user-prefs'),p=raw?.preferences,d=raw?.defaults;
 if(raw?.format!==header.format||raw.version!==header.version||raw.kind!==header.kind||!p||!d)throw Error('Not a supported user preferences export.');
 if(!['light','dark'].includes(p.theme)||![1,2,4,8].includes(p.dspFactor)||![p.frequencyViewport?.scale,p.frequencyViewport?.center,p.outputVolume].every(Number.isFinite)||![p.sequenceFollow,p.diagnostics?.enabled].every(x=>typeof x==='boolean')||!['light','heavy'].includes(p.diagnostics?.detail))throw Error('Invalid preferences.');
 const t=createTopology(d.startingTopology?.audioCount,d.startingTopology?.lfoCount);
 if(raw.namingMetadata!==undefined)validateNameMetadata(raw.namingMetadata);
 if(node||busy||seqRunning||seqStarting||audioTest||projectSwitchBusy)throw Error('Stop playback before importing preferences.');
 if(!approve('Import user preferences? Existing naming history will be merged, never replaced. Saved projects, patches and sequences will stay intact.'))return false;
 if(raw.namingMetadata!==undefined)await nameAllocator.importMetadata(raw.namingMetadata);
 if(node||busy||seqRunning||seqStarting||audioTest||projectSwitchBusy)throw Error('Stop playback before applying preferences. Naming history was retained.');
 startingTopology={audioCount:t.audioCount,lfoCount:t.lfoCount};localStorage.setItem(instrumentKey,JSON.stringify(startingTopology));
 if((document.documentElement.dataset.theme??'dark')!==p.theme)$('global-dark-mode').click();
 setDSPPreference(p.dspFactor);setDiagnosticPreference(p.diagnostics.enabled,p.diagnostics.detail);
 seqFollow=p.sequenceFollow;localStorage.setItem(sequenceViewKey,seqFollow?'follow':'manual');renderSequenceView();
 setFrequencyViewportScale?.(configuredValue(p.frequencyViewport.scale,config.freqEnvelopeScale));
 const graph=$('freq-graph');graph.viewport=graph.clampViewport(p.frequencyViewport.center);graph.options.viewport=graph.viewport;graph.paint();localStorage.setItem('pin-synth-frequency-viewport-center',String(graph.viewport));
 setOutputLevel(p.outputVolume);applyScopePreferences(p.scope,true);
 if(p.editorSelection&&['pin','source','master','all','random'].includes(p.editorSelection.mode)){editorSelectionPreference=p.editorSelection;localStorage.setItem(editorSelectionKey,JSON.stringify(editorSelectionPreference));applyEditorSelection();updatePins();updateFrequencyUI();}
 renderOutput();renderEnvelopeUI();persistState();return true;
}
function setupInstrumentSettings(){
 const dialog=$('instrument-settings');
 $('export-settings').addEventListener('click',async()=>{try{downloadData('pin-synth-v'+APPLICATION_VERSION+'-user-prefs.json',await settingsBundle());}catch(e){error('Preferences export failed: '+e.message);}});
 $('import-settings').addEventListener('click',()=>$('settings-file').click());
 $('settings-file').addEventListener('change',async e=>{
  const file=e.target.files?.[0];e.target.value='';if(!file)return;
  try{if(file.size>5*1024*1024)throw Error('File exceeds 5 MB.');if(await importSettings(JSON.parse(await file.text())))dialog.close?.();}
  catch(e){error('Preferences import failed: '+e.message);}
 });
 const counts=[['default-oscillators','audioCount',config.defaultOscillators],['default-lfos','lfoCount',config.defaultLfos]].map(([id,key,range])=>{
  const el=$(id),getValue=()=>Number(el.value);
  const setValue=v=>{el.value=String(v);binding.refresh();};
  const binding=bindNumberSpinner(el,{...range,getValue,setValue,fling:false});
  return {key,setValue,stop:binding.stop};
 });
 dialog.addEventListener('close',()=>counts.forEach(c=>c.stop()));
 $('global-settings').addEventListener('click',()=>{counts.forEach(c=>c.setValue(startingTopology[c.key]));const diagnostic=$('settings-diagnostic-enabled'),heavy=$('settings-diagnostic-heavy');diagnostic.checked=diagnosticEnabled;diagnostic.disabled=diagnosticPreferenceLocked();heavy.checked=diagnosticDetail==='heavy';heavy.disabled=diagnostic.disabled||!diagnostic.checked;const dsp=$('dsp-factor');dsp.value=String(dspFactor());dsp.disabled=busy||seqRunning||!!audioTest;if(!dialog.open)dialog.show();});
 $('settings-diagnostic-enabled').addEventListener('change',()=>{const enabled=$('settings-diagnostic-enabled');$('settings-diagnostic-heavy').disabled=enabled.disabled||!enabled.checked;});
 $('instrument-settings-form').addEventListener('submit',e=>{
  e.preventDefault();if(e.submitter?.value==='cancel'){dialog.close?.();return;}
  try{const t=createTopology(Number($('default-oscillators').value),Number($('default-lfos').value));startingTopology={audioCount:t.audioCount,lfoCount:t.lfoCount};localStorage.setItem(instrumentKey,JSON.stringify(startingTopology));if(!diagnosticPreferenceLocked()&&!$('settings-diagnostic-enabled').disabled)setDiagnosticPreference($('settings-diagnostic-enabled').checked,$('settings-diagnostic-heavy').checked?'heavy':'light');const dsp=$('dsp-factor'),nextDSP=dsp.disabled?null:Number(dsp.value);dialog.close?.();if(nextDSP!==null)setDSPPreference(nextDSP);}
  catch(e){error(e.message);}
 });
 $('matrix-remove-instrument').addEventListener('click',removeInstrument);
 $('matrix-add-toggle').addEventListener('click',()=>{if($('matrix-add-menu').hidden)setAddMenu(true);});
 $('matrix-add-osc').addEventListener('click',()=>addInstrument(true));$('matrix-add-lfo').addEventListener('click',()=>addInstrument(false));
 renderInstrumentCommands();
}
function restorePreset(p,track=true,sendAudio=true,persist=true,restoreReverb=!reverbUnlocked,preserveSelection=false,preserveVolume=false){
 if(!fitsTopology(p)){if(!ensureCapacityFor(p))return false;}
 const before=track?beginPatchChange():null;
 const state=normalizePreset(p);
 clearGlobalEnvelopeFields();
 pins.clear();
 envelopeSettings.clear();
 for(const e of state.envelopes)setPinEnvelope(e.key,e.ampEnv);
 for(const q of state.pins){const key=pinKey(q.source,q.row);setRouteGain(key,q.gain,q.modulationRatio);if(q.row===topology.output)setPinPan(key,q.pan);}
 sourceEnvs=state.sourceEnvs;frequency=state.frequency;
 centerScalePercent=state.centerScalePercent;
 masterEnv=state.masterEnv;
 if(!preserveSelection&&!applyEditorSelection()){selectedMaster=false;extraSelectedPins.clear();selectedPin=null;selectedSource=null;newRandomMode=false;lastEnvelopeSelection=null;}
 else if(selectedPin!==null&&!pins.has(selectedPin)&&!sliderEdit?.envelopeKind&&!extraSelectedPins.size){selectedPin=null;/* Keep its oscillator selected across notes. */}
 updatePins();updateFrequencyUI();renderOutput();
 if(sendAudio)send('apply-preset',{patch:currentPreset(state.name)});
 if(persist)commitPatchChange(before);else {rememberConnected();updateSaveButton();}
}
// Pin memory holds route gain; pitch and its envelope belong only to the source.
function rememberConnected(){for(const [key,gain] of pins)pinMemory.set(key,{gain,...(Number(key.split(':')[1])===topology.output?{pan:pinPan(key)}:modulationRatio(key,gain))})}
function patchSignature(p){
 return JSON.stringify([...patchSoundState(p),p.envelopes]);
}
function patchUndoSnapshot(){
 return {editor:currentPreset('History'),workingPresetId,patchEditBaseline,memory:clone([...pinMemory]),globalFields:clone(globalEnvelopeFields)};
}
// An ordinary patch edit keeps the old values of the fields it changed.
function collectUndoChanges(before,after,path=[],changes=[]){
 if(Object.is(before,after))return changes;
 if(!before||!after||typeof before!=='object'||typeof after!=='object'||Array.isArray(before)!==Array.isArray(after)){
  changes.push([path,before]);return changes;
 }
 for(const key of new Set([...Object.keys(before),...Object.keys(after)])){
  const field=[...path,key];
  if(!Object.hasOwn(before,key))changes.push([field]);
  else if(!Object.hasOwn(after,key))changes.push([field,before[key]]);
  else collectUndoChanges(before[key],after[key],field,changes);
 }
 if(Array.isArray(before)&&before.length!==after.length)changes.push([[...path,'length'],before.length]);
 return changes;
}
function applyUndoChanges(target,changes){
 const edits=changes.map(([path,...prior])=>{
  if(!Array.isArray(path)||!path.length||path.some(key=>typeof key!=='string'))throw Error('Invalid undo field.');
  let parent=target;
  for(const key of path.slice(0,-1)){
   if(!parent||typeof parent!=='object'||!Object.hasOwn(parent,key))throw Error('Missing undo field.');
   parent=parent[key];
  }
  if(!parent||typeof parent!=='object')throw Error('Invalid undo value.');
  const key=path.at(-1);
  const inverse=Object.hasOwn(parent,key)?[path,parent[key]]:[path];
  return {parent,key,prior,inverse};
 });
 for(const {parent,key,prior} of edits){
  if(!prior.length)delete parent[key];
  else if(Array.isArray(parent)&&key==='length')parent.length=prior[0];
  else Object.defineProperty(parent,key,{value:clone(prior[0]),writable:true,enumerable:true,configurable:true});
 }
 return edits.reverse().map(edit=>edit.inverse);
}
function updateBack(){
 const stack=history,b=$('back');b.disabled=stack.length===0&&!sliderEdit;
 const action=stack.at(-1)?.action;
 b.title=(action?'Undo '+action:'Undo previous patch change')+(stack.length?' ('+stack.length+(stack.length===1?' step)':' steps)'):'');updateRedoButtons();refreshOpenDrawer();
}
function editorState(patchId=workingPresetId,baseline=patchEditBaseline){
 return {topology:topologyStamp(topology),randomTemplates,workingPresetId:patchId,patchEditBaseline:baseline,draftPatch:currentPreset(),memory:[...pinMemory],projectOutput:projectOutputSnapshot(),randomDistributionEnabled};
}
function persistState(){
 try{storage.write(stateKey,editorState());storage.syncUndo('patch',history);storage.syncUndo('project',projectHistory);if(sequence&&seqRunning)writeDraftSequence()}
 catch{if(!storageWarned){storageWarned=true;error('Pin memory is available for this session only: browser storage is unavailable.')}}
}
function beginPatchChange(action){
 finishSliderEdit();rememberConnected();patchEditDirty();return {...patchUndoSnapshot(),action};
}
function commitPatchChange(before,dirty){
 rememberConnected();
 if(before){
  const after=patchUndoSnapshot();
  if(before.workingPresetId!==after.workingPresetId||!sameData(before.memory,after.memory)||patchSignature(before.editor)!==patchSignature(after.editor)){
   const sameSize=sameTopology(patchTopology(before.editor),topology);
   const changed=dirty??(patchEditDirty()||(workingPresetId===null
    ?patchSignature(before.editor)!==patchSignature(after.editor)
    :sameSize
     ?!sameData(patchSoundState(before.editor),patchSoundState(after.editor))
     :!sameSavedSound(before.editor,after.editor)));
   const {action,globalFields,...prior}=before;
   const replacement=dirty===false||action==='Random Patch'||before.instrumentTemplates||!sameSize;
   if(replacement)pushPatchUndo(before,changed);
   else{
    const {editor,workingPresetId,patchEditBaseline,memory}=after;
    const patchChanges=collectUndoChanges(prior,{editor,workingPresetId,patchEditBaseline,memory});
    if(patchChanges.length)pushPatchUndo({action,patchChanges,editTopology:before.editor.topology,globalFields},changed);
   }
  }else if(dirty!==undefined)editStatus('patch',()=>dirty).dirty=dirty;
 }
 updateBack();persistState();updateSaveButton();
}
function beginSliderEdit(id){
 if(sliderEdit?.id!==id){
  finishSliderEdit();
  const envelopeKind=envelopeKinds.find(kind=>id.startsWith(kind+'-'));
  const targets=envelopeKind?envelopeTargets(envelopeKind):null;
  if(['wet','tail'].includes(id)){sliderEdit={id,projectOutput:projectOutputSnapshot()};return;}
  if(id==='output-volume'){sliderEdit={id,userPreference:true};return;}
  patchEditDirty();
  const before=patchUndoSnapshot();
  sliderEdit={id,before,envelopeKind,targets};updateBack();
 }
}
function finishSliderEdit(){
 if(!sliderEdit)return;
 const {before,envelopeKind,id,projectOutput,userPreference}=sliderEdit;sliderEdit=null;
 if(userPreference)return;
 if(projectOutput){commitProjectOutput(projectOutput);return;}
 if(envelopeKind&&!seqRunning&&selectedPin!==null&&!pins.has(selectedPin)&&!extraSelectedPins.size){
  selectedPin=null;if(!seqRunning)selectedSource=null;updatePins();updateFrequencyUI();
 }
 if(id==='frequency')updateFrequencyUI();
 commitPatchChange(before);
}
function wireSlider(id,apply){
 const el=$(id);
 el.addEventListener('pointerdown',()=>{if(!el.disabled)beginSliderEdit(id)});
 el.addEventListener('input',e=>{
  if(el.disabled)return;
  beginSliderEdit(id);apply(id==='frequency'?2**Number(e.target.value):Number(e.target.value));if(sliderEdit?.before)sliderEdit.edited=true;rememberConnected();updateSaveButton();
 });
 for(const evt of ['change','blur','pointerup','pointercancel'])el.addEventListener(evt,finishSliderEdit);
}
function capturePatchInverse(entry){
 if(entry.saved||entry.libraryState)return {libraryState:{presets:clone(presets),savedSequences:clone(savedSequences),workingPresetId,selectedPresetId:selectedPreset?._id??null,active:sequence?clone({steps:sequence.steps}):null},action:entry.action};
 if(entry.randomTemplates)return {randomTemplates:clone(randomTemplates),templateTopology:topologyStamp(topology),action:entry.action};
 if(entry.projectOutputOnly||entry.independentOutputOnly){
  const output=projectOutputSnapshot(),fields=Object.keys(entry.projectOutputOnly??output);
  return {projectOutputOnly:Object.fromEntries(fields.map(field=>[field,output[field]])),action:entry.action};
 }
 const inverse={...patchUndoSnapshot(),action:entry.action};
 if(entry.instrumentTemplates)inverse.instrumentTemplates=clone(randomTemplates);
 return inverse;
}
function restorePatchLibrary(state){
 const names=activeProjectWorkspace()?._summary?.objects??{};
 presets=namedLibrary(clone(state.presets),names);savedSequences=namedLibrary(clone(state.savedSequences),names);
 workingPresetId=state.workingPresetId;selectedPreset=presets.find(p=>p._id===state.selectedPresetId)??null;
 if(state.active&&sequence)applyLibraryArrangement({...sequence,...clone(state.active)});
 renderPresets(false);if(sequence){syncSequenceArrangement(true);persistSequence();}
 persistPresets();persistSavedSequences();persistState();updateBack();
}
function redoPatch(){backPatch(true);}
function backPatch(redo=false,kind='patch'){
 stopEnvelopeGestures();
 // Native click listeners call through wrappers; only true denotes Redo.
 redo=redo===true;
 const from=(redo?redoLogs:undoLogs())[kind],to=(redo?undoLogs():redoLogs)[kind];
 if(!from.length)return;
 const pending=from.at(-1);
 let before=pending,inverse;
 if(pending.patchChanges){
  try{
   const current=patchUndoSnapshot(),target=patchTopology({topology:pending.editTopology});
   const sameSize=sameTopology(topology,target);
   before=clone(current);
   if(!sameSize){
    before.editor=remapPatch(before.editor,target,i=>sourceConfig(target.oscillators[i]).default,()=>defaultEnvelope('freq'));
    before.editor.envelopes.sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);
    before.memory=before.memory.flatMap(([key,value])=>{
     const next=remapKey(key,topology,target);return next===null?[]:[[next,value]];
    });
   }
   const patchChanges=applyUndoChanges(before,pending.patchChanges);
   before.globalFields=pending.globalFields;
   inverse=sameSize?{action:pending.action,patchChanges,editTopology:pending.editTopology,globalFields:current.globalFields}:
    {...current,action:pending.action};
  }
  catch(e){error('Could not restore patch edit: '+e.message);return;}
 }else inverse=capturePatchInverse(pending);
 const target=before.editor&&!before.independentOutputOnly&&!before.projectOutputOnly?patchTopology(before.editor):null;
 if(target&&!sameTopology(target,topology)&&!canResizeInstrument()){
  if(!fitsTopology(before.editor)){resizeWarning();return;}
  if(before.instrumentTemplates){resizeWarning();return;}
 }
 if(!ensureCapacityFor(before))return;
 moveHistoryEntry(kind,from,to,inverse,redo);
 if(target&&!sameTopology(target,topology)&&canResizeInstrument()){
  resizeWorkingTopology(target.audioCount,target.lfoCount);
 }
 if(before.instrumentTemplates)randomTemplates=clone(before.instrumentTemplates);
 if(before.randomTemplates){randomTemplates=remapTemplates(before.randomTemplates,patchTopology({topology:before.templateTopology}),topology);renderEnvelopeUI();persistState();updateBack();renderProjects();return;}
 if(before.projectOutputOnly||before.independentOutputOnly){
  if(before.projectOutputOnly)restoreProjectOutput({...projectOutputSnapshot(),...before.projectOutputOnly});
  renderOutput();updateBack();persistState();updateSaveButton();renderProjects();return;
 }
 if(before.libraryState){restorePatchLibrary(before.libraryState);return;}
 if(before.saved){restoreDeletedPatches(before.saved);restoreDeletedReferences(before.deletedReferences);removeMissingSavedReferences();renderPresets(false);if(sequence){syncSequenceArrangement(true);persistSequence();}persistPresets();persistState();updateBack();return;}
 if(Object.hasOwn(before,'workingPresetId')){workingPresetId=presets.some(p=>p._id===before.workingPresetId)?before.workingPresetId:null;selectedPreset=presets.find(p=>p._id===workingPresetId)??null;}
 pinMemory.clear();for(const [key,value] of before.memory??[]){const next=remapKey(key,patchTopology(before.editor),topology);if(next!==null)pinMemory.set(next,value);}
 restorePreset(before.editor,false,true,false,!reverbUnlocked,true);
 if(Object.hasOwn(before,'patchEditBaseline'))patchEditBaseline=before.patchEditBaseline;
 syncStepPreview();
 if(before.globalFields){
  for(const kind of envelopeKinds)globalEnvelopeFields[kind]=clone(before.globalFields[kind]);renderEnvelopeUI();
 }
 renderOutput();updateBack();persistState();updateSaveButton();
}
function readPatchState(){
 try{
  const state=storage.read(stateKey,null);
  if(state?.randomTemplates?.amp?.all&&state?.randomTemplates?.freq?.all)randomTemplates=state.randomTemplates;
  workingPresetId=typeof state?.workingPresetId==='string'?state.workingPresetId:null;
  readProjectSettings(state);
  if(state&&Array.isArray(state.memory)){
   for(const entry of state.memory){
    if(!Array.isArray(entry)||entry.length!==2)continue;
    const [key,m]=entry;
    if(validPinKey(key)&&m&&Number.isFinite(m.gain))pinMemory.set(key,{gain:m.gain,...(Number.isFinite(m.pan)?{pan:m.pan}:{}),...(Number.isFinite(m.modulationRatio)?{modulationRatio:m.modulationRatio}:{})});
   }
  }
  return validPreset(state?.draftPatch)?state.draftPatch:null;
 }catch{return null}
}
function pitchText(v){return (v>0?'+':'')+fmt(v)+' st'}
function draftSequenceRecord(arrangement){
 return {draftSequence:encodeSequenceRecord({...arrangement,performanceData:sequencePerformanceSnapshot()})};
}
function writeDraftSequence(){
 storage.write(draftSequenceKey,draftSequenceRecord(sequence));
}
function persistSequence(render=true){
 if(sequenceSaveTimer){clearTimeout(sequenceSaveTimer);sequenceSaveTimer=0;}
 if(sequenceIdleSave&&typeof cancelIdleCallback==='function'){cancelIdleCallback(sequenceIdleSave);sequenceIdleSave=0;}
 try{writeDraftSequence();storage.syncUndo('sequence',sequenceHistory)}catch{}
 if(render){renderSequenceHistory();renderSavedSequences();}
}
function deferSequenceSave(){
 // Storage is synchronous; never write it repeatedly during slider motion.
 // This timer only saves preferences and never participates in audio timing.
 if(sequenceSaveTimer)clearTimeout(sequenceSaveTimer);
 if(sequenceIdleSave&&typeof cancelIdleCallback==='function'){cancelIdleCallback(sequenceIdleSave);sequenceIdleSave=0;}
 sequenceSaveTimer=setTimeout(()=>{
  sequenceSaveTimer=0;
  if(seqRunning&&typeof requestIdleCallback==='function')sequenceIdleSave=requestIdleCallback(()=>{sequenceIdleSave=0;persistSequence();},{timeout:2000});
  else persistSequence();
 },200);
}
function wireSteps(){
 randomPatchOptions=new Map(presets.map(p=>[patchVoice(p),p]));
 const activeGroups=new Set();
 const prepared=sequence.steps.map(step=>{
  const random=step.patch==='random';
  let voice=step.patch;
  if(random){
   const members=[...new Set(step.randomGroup??[])].filter(key=>randomPatchOptions.has(key)).sort();
   const group=members.length?JSON.stringify(members):'all';
   let slot=randomPatchGroups.get(group);
   if(!slot){slot={group,bag:new ShuffleBag(),voice:undefined};randomPatchGroups.set(group,slot);}
   if(!activeGroups.has(group)){
    slot.bag.setOptions(members.length?members:randomPatchOptions.keys());
    if(!randomPatchOptions.has(slot.voice))slot.voice=slot.bag.next();
   }
   activeGroups.add(group);
   voice=slot.voice;preparedSteps.set(step,slot);
  }
  const patch=randomPatchOptions.get(voice);
  const copy=random?patch:namedStepCopy(step,patch);
  return {...step,prepared:true,preparedGroup:random?preparedSteps.get(step).group:undefined,preparedVoice:patch?voice:null,preparedPatch:wireSequencePatch(copy)};
 });
 for(const group of randomPatchGroups.keys())if(!activeGroups.has(group))randomPatchGroups.delete(group);
 return prepared;
}
function prepareNextRandomNote(note){
 if(note.requested!=='random'||note.muted||note.assignmentRevision!==seqAssignmentRevision)return;
 const step=sequence.steps[note.index],slot=preparedSteps.get(step);
 if(step?.patch!=='random'||!slot||note.voice!==slot.voice)return;
 const voice=slot.voice=slot.bag.next(),patch=randomPatchOptions.get(voice);
 send('sequence-random-next',{id:seqId,index:note.index,assignmentRevision:seqAssignmentRevision,voice:patch?voice:null,patch:wireSequencePatch(patch)});
}
function syncSequenceArrangement(includeLibrary=true){
 if(seqRunning)send('sequence-arrangement',{assignmentRevision:seqAssignmentRevision,steps:wireSteps(),patches:includeLibrary?changedSequenceLibrary():undefined});
}
// Checked rows define a transient set of playable original step IDs.
function sequenceLoopIndices(){
 if(!selectedRows.size)return null;
 const indices=[];
 for(const start of [...selectedRows].sort((a,b)=>a-b))for(let i=start;i<Math.min(start+sequenceRowSize,sequence.steps.length);i++)indices.push(i);
 return indices.length?indices:null;
}
function syncSequenceLoop(){
 if(seqRunning){const indices=sequenceLoopIndices();send('sequence-loop',{id:seqId,indices});logSync('row-loop',{indices});}
}
function syncSequenceConfig(indexMap=null){
 if(!seqRunning||!node)return;
 send('sequence-config',{loopIndices:sequenceLoopIndices(),patches:seqRunning?changedSequenceLibrary():undefined,indexMap,assignmentRevision:seqAssignmentRevision,tempo:sequence.tempo,masterPitch:sequence.masterPitch,mode:sequence.mode,playMode:sequence.playMode,steps:wireSteps(),pitchMin:config.sequencePitch.min,pitchMax:config.sequencePitch.max,pitchStep:config.sequencePitch.step});
}
function wireSequencePatch(patch){
 if(!patch)return patch;patch=fitSequencePatch(patch);
 let id=seqPatchIds.get(patch);
 if(!id||!seqRenderedPatches.has(id)){id=++seqPatchSerial;seqPatchIds.set(patch,id);seqRenderedPatches.set(id,patch);}
 const cached=wirePatchCopies.get(patch);
 if(cached?.sequenceSnapshotId===id)return cached;
 // Inactive pin-envelope memory stays on the UI side. The worklet never
 // needs it. Its snapshot ID resolves to the complete editable patch.
 const {_id,name,pins,sourceEnvs,frequency,masterEnv}=patch;
 const copy={_id,name,pins,sourceEnvs,frequency,centerScalePercent:patchCenterScale(patch),masterEnv,sequenceSnapshotId:id};
 wirePatchCopies.set(patch,copy);return copy;
}
function fitSequencePatch(patch){
 if(!patch)return patch;
 const target=sequencePlaybackTopology??topology;
 if(sameTopology(patchTopology(patch),target))return patch;
 let compiled=fittedSequencePatches.get(patch);
 if(!compiled||!sameTopology(patchTopology(compiled),target)){
  compiled=normalizePreset(patch,target);fittedSequencePatches.set(patch,compiled);
 }
 return compiled;
}
function changedSequenceLibrary(){
 if(!seqRunning)return;
 const patches=sequenceLibrary();
 if(seqSentLibrary&&patches.length===seqSentLibrary.length&&patches.every((p,i)=>p===seqSentLibrary[i]))return;
 seqSentLibrary=patches;
 logSync('library-transfer',{voices:patches.length,activePins:patches.reduce((n,p)=>n+p.pins.length,0)});
 return patches.map(wireSequencePatch);
}
function syncSequencePatches(){
 const patches=changedSequenceLibrary();if(patches)send('sequence-patches',{patches});
}
function sequenceLibrary(){
 const choices=new Set(sequence.steps.map(s=>s.patch));
 return presets.filter(p=>choices.has(patchVoice(p))).map(fitSequencePatch);
}
function syncEditedLibrary(){
 if(seqRunning){
  const patches=seqSentLibrary=sequenceLibrary();
  send('sequence-library-edit',{id:seqId,patches:patches.map(wireSequencePatch)});
 }
}
// A saved patch the library no longer holds: the step keeps it and plays nothing.
function missingPatch(assignment){return !!assignment?.startsWith('saved:')&&!presets.some(p=>patchVoice(p)===assignment);}
function stepPatchLabel(assignment,detailed=false){
 if(missingPatch(assignment))return detailed?'Missing Patch: '+voiceName(assignment):'Missing Patch';
 return assignment==='random'?'Random':assignment==='none'?'No patch':assignment==='mute'?'Mute':assignment==='open'?'Open':voiceName(assignment);
}
function renderSequenceStepAssignment(i){
 if(!visibleConsole('sequencer-panel'))return;
 const step=sequence.steps[i],picker=seqPickers[i];if(!step||!picker)return;
 if(picker.disabled)picker.disabled=false;
 if(picker.value!==step.patch)picker.value=step.patch;
 const special=specialStep(step.patch);if(seqPitches[i].disabled!==special)seqPitches[i].disabled=special;
 const label=step.playMode==='mute'?'Mute · '+stepPatchLabel(step.patch):stepPatchLabel(step.patch);if(picker.textContent!==label)picker.textContent=label;
 picker.title=label+(step.randomPitch?' · Random Pitches':'')+' · '+pct(step.volume??1);
 if(seqCompactLabels[i].textContent!==label)seqCompactLabels[i].textContent=label;
}
function renderSequenceAssignments(){
 if(!visibleConsole('sequencer-panel'))return;
 sequence.steps.forEach((_,i)=>renderSequenceStepAssignment(i));
}
// One shared, scrollable listbox for all steps (no library-sized dropdown on each card).
function validFixedPatch(value,saved=new Set(presets.map(patchVoice))){
 return value==='none'||specialStep(value)||saved.has(value);
}
function cleanStepAssignments(step,saved){
 let changed=false;
 if(!patchAssignment(step.patch)){step.patch='none';changed=true;}
 if(step.fixedPatch!==undefined&&!validFixedPatch(step.fixedPatch,saved)){delete step.fixedPatch;changed=true;}
 if(step.randomGroup){
  const group=[...new Set(step.randomGroup.filter(x=>saved.has(x)))];
  if(group.length!==step.randomGroup.length){if(group.length)step.randomGroup=group;else delete step.randomGroup;changed=true;}
 }
 if(step.playMode==='solo'&&!soloAvailable(step,saved)){delete step.playMode;changed=true;}
 return changed;
}
function refreshSequencePickers(sync=true){
 const saved=new Set(presets.map(patchVoice));let changed=false;
 for(const step of sequence.steps)changed=cleanStepAssignments(step,saved)||changed;
 renderSequenceAssignments();
 if(stepPaneIndex>=0)renderStepPane();
 if(changed&&sync){seqAssignmentRevision++;persistSequence();syncSequenceArrangement();if(seqSelected>=0)renderSelectedStepStatus();}
}
function closeStepPane(){
 if(stepPaneIndex<0)return;
 seqPickers[stepPaneIndex]?.setAttribute('aria-expanded','false');
 stepPaneIndex=-1;stepPaneChoice=null;stepPaneGroupChoice=null;managedLists.get('step-patch-list')?.clear();managedLists.get('step-random-group')?.clear();$('step-pane').hidden=true;
}
function openStepPane(i){
 if(seqRowOperation||!sequence.steps[i])return;
 if(stepPaneIndex===i){closeStepPane();return;}
 closeStepPane();closeSequenceMenu();
 selectSequenceStep(i,false,false,true);stepPaneIndex=i;
 $('step-patch-search').value='';$('step-group-search').value='';
 const step=sequence.steps[i],base=stepBaseAssignment(step),last=stepVoice(i);
 stepPaneChoice=base==='random'?(last??step.fixedPatch)??null:base;
 stepPaneGroupChoice=step.randomGroup?.includes(stepPaneChoice)?stepPaneChoice:null;seqPickers[i]?.setAttribute('aria-expanded','true');
 $('step-pane').hidden=false;renderStepPane();

}
function stepBaseAssignment(step){
 // A Mute or Open step with no earlier patch has no patch.
 const base=specialStep(step.patch)?(step.resumePatch??'none'):step.patch;
 return specialStep(base)?'none':base;
}
function stepScopeVoice(i){
 const step=sequence.steps[i];if(!step)return undefined;
 if(!specialStep(step.patch))return stepVoice(i);
 if(!step.resumePatch)return undefined;
 const base=stepBaseAssignment(step);
 if(base==='none')return undefined;
 if(base==='random')return step.fixedPatch?.startsWith('saved:')?step.fixedPatch:undefined;
 return base;
}
// Solo is only available on a step with an assigned and available patch, or available random
// patches (never Open); it replaces Mute.
function soloAvailable(step,saved=new Set(presets.map(patchVoice))){
 if(step.patch==='open')return false;
 const base=stepBaseAssignment(step);
 return base==='random'?(step.randomGroup?.length?step.randomGroup.some(v=>saved.has(v)):saved.size>0):saved.has(base);
}
// While any step is soloed, every other step is silent.
function soloMutes(i){return sequence.steps[i]?.playMode!=='solo'&&sequence.steps.some(s=>s.playMode==='solo');}
function stepPlaybackMode(step){
 if(step.patch==='mute'||step.playMode==='mute')return 'mute';
 if(step.patch==='open')return 'open';
 return step.playMode==='solo'?'solo':null;
}
function stepPaneEditVoice(){
 const step=sequence.steps[stepPaneIndex];if(!step)return undefined;
 const base=stepBaseAssignment(step);
 // A fixed assignment belongs to the step, not the listbox's highlight.
 if(base?.startsWith('saved:')&&validFixedPatch(base))return base;
 return undefined;
}
function editStepPanePatch(){
 const voice=stepPaneEditVoice(),p=presets.find(x=>patchVoice(x)===voice);
 if(p)return loadPatchForEditing(p,true);
}
function toggleStepPlaybackMode(mode){
 const i=stepPaneIndex;if(!sequence.steps[i])return;
 const ids=editStepIndices(i).filter(j=>mode!=='solo'||soloAvailable(sequence.steps[j]));if(!ids.length)return;
 const off=ids.every(j=>stepPlaybackMode(sequence.steps[j])===mode);
 editStepSettings(i,st=>{
  const base=stepBaseAssignment(st);
  if(off)return {patch:base,resumePatch:undefined,playMode:undefined};
  if(mode==='mute'||mode==='open')return {patch:mode,resumePatch:base,playMode:undefined};
  // Solo never locks a Random step to one patch.
  return {patch:base,resumePatch:undefined,playMode:'solo'};
 },null,ids);
 renderSelectedStepStatus();renderStepPane();renderNoteStatus();
}
function renderStepPane(){
 if(!visibleConsole('sequencer-panel'))return;
 const step=sequence.steps[stepPaneIndex];if(!step){closeStepPane();return;}
 const affected=editStepIndices(stepPaneIndex),selected=affected.map(i=>sequence.steps[i]);
 const random=stepBaseAssignment(step)==='random',anyRandom=selected.some(s=>stepBaseAssignment(s)==='random'),allRandom=selected.every(s=>stepBaseAssignment(s)==='random');
 const group=[...new Set(selected.flatMap(s=>s.randomGroup??[]))];
 const scope=selectionScope(affected).replace(/^./,c=>c.toUpperCase());
 $('step-pane-title').textContent=scope+' · '+stepPatchLabel(step.patch,true);
 $('step-random-patch').disabled=false;
 $('step-random-patch').setAttribute('aria-pressed',anyRandom!==allRandom?'mixed':String(random));
 const mixedPitch=selected.some(s=>!!s.randomPitch!==!!step.randomPitch);
 $('step-random-pitch').setAttribute('aria-pressed',mixedPitch?'mixed':String(!!step.randomPitch));
 const gain=step.volume??config.sequenceStepVolume.default;
 if(Number($('step-volume').value)!==gain)$('step-volume').value=gain;
 $('step-volume-value').textContent=selected.some(s=>(s.volume??1)!==gain)?'Mixed · '+pct(gain):pct(gain);
 $('step-all').setAttribute('aria-pressed',String(stepScope==='all'));
 $('step-same').setAttribute('aria-pressed',String(stepScope==='same'));
 $('step-same').disabled=stepScopeVoice(stepPaneIndex)===undefined;
 for(const key of ['mute','solo','open']){
  const count=selected.filter(s=>stepPlaybackMode(s)===key).length;
  $('step-'+key).setAttribute('aria-pressed',count===selected.length?'true':count?'mixed':'false');
 }
 $('step-solo').disabled=!selected.some(s=>soloAvailable(s));
 $('step-edit-patch').disabled=stepPaneEditVoice()===undefined;
 $('step-edit-patch').title=random?'Turn off Random Patch to edit this step':'Open the selected step patch in Matrix';
 if(!anyRandom&&!$('step-random-group-panel').hidden)managedLists.get('step-random-group')?.clear();
 $('step-random-group-panel').hidden=!anyRandom;
 const choices=patchChoices();
 if(!validFixedPatch(stepPaneChoice))stepPaneChoice=null;
 managedLists.get('step-patch-list').render(choices,stepPaneChoice,value=>{
  stepPaneChoice=value;assignStepPatch(stepPaneIndex,value,true);
  if(stepPaneIndex>=0)renderStepPane();
 });
 if(anyRandom){
  if(!group.includes(stepPaneGroupChoice))stepPaneGroupChoice=null;
  managedLists.get('step-random-group').render(patchChoices(group),stepPaneGroupChoice,value=>{stepPaneGroupChoice=value;renderStepPane();});
  $('step-group-description').textContent=(group.length?group.length+' saved '+(group.length===1?'patch':'patches'):'Empty · all saved patches');
 }
 $('step-group-add').disabled=!anyRandom||!stepPaneChoice?.startsWith('saved:')||!(affected.some(index=>!(sequence.steps[index].randomGroup??[]).includes(stepPaneChoice)));
 $('step-group-remove').disabled=!anyRandom||!stepPaneGroupChoice;
}
function editStepSettings(i,changes,gesture=null,explicitIndices=null){
 const step=sequence.steps[i];if(!step)return false;
 const ids=explicitIndices??editStepIndices(i);
 const fields=typeof changes==='function'?changes(step,i):changes;
 const assignment=Object.keys(fields).some(k=>['patch','fixedPatch','randomGroup','playMode','resumePatch'].includes(k));
 const targets=ids;
 const updates=targets.map(index=>{
  const original=sequence.steps[index],edit=typeof changes==='function'?changes(original,index):changes;
  const next={...original,...cloneDefined(edit)};
  for(const key of Object.keys(edit))if(edit[key]===undefined)delete next[key];
  return {index,original,next};
 });
 const changed=updates.some(({original,next})=>!sameData(original,next));
 if(!changed)return false;
 finishSliderEdit();
 if(gesture===null||sequenceGesture!==gesture){
  if(targets.length>1)beginSequenceChange();
  else {const [{index,original}]=updates;pushSequenceUndo({stepEdit:{i:index,field:'settings',value:clone(original)}});renderSequenceHistory();}
 }
 sequenceGesture=gesture;
 for(const {index,next,original} of updates){
  sequence.steps[index]=next;
  if(original.patch!==next.patch){seqRandomVoices.delete(index);seqLastRandomVoices.delete(index);}
 }
 if(assignment)seqAssignmentRevision++;
 updateSequence(gesture!==null,assignment?'arrangement':'pitch');
 for(const index of targets)renderSequenceStepAssignment(index);
 return true;
}
function cloneDefined(obj){return Object.fromEntries(Object.entries(obj).map(([key,value])=>[key,value===undefined?undefined:clone(value)]));}
function toggleStepRandom(){
 const i=stepPaneIndex,step=sequence.steps[i];if(!step)return;
 const random=editStepIndices(i).every(j=>stepBaseAssignment(sequence.steps[j])==='random');
 let fixed=stepBaseAssignment(step)==='random'?(validFixedPatch(step.fixedPatch)?step.fixedPatch:'none'):stepBaseAssignment(step);
 if(specialStep(fixed))fixed='none';
 editStepSettings(i,other=>{
  const base=stepBaseAssignment(other);let fallback=base==='random'?other.fixedPatch??'none':base;
  if(specialStep(fallback))fallback='none';
  const assignment=random?fallback:'random';
  return { ...(other.patch==='mute'||other.patch==='open'?{resumePatch:assignment}:{patch:assignment}),fixedPatch:random?undefined:fallback };
 });
 stepPaneChoice=fixed;
 if(seqSelected===i){renderSelectedStepStatus();}
 renderNoteStatus();renderStepPane();
}
function editStepGroup(add){
 const i=stepPaneIndex,step=sequence.steps[i];if(!step||!editStepIndices(i).some(j=>stepBaseAssignment(sequence.steps[j])==='random'))return;
 const group=[...new Set(editStepIndices(i).flatMap(j=>sequence.steps[j].randomGroup??[]))],choice=add?stepPaneChoice:stepPaneGroupChoice;
 if(add&&(!choice?.startsWith('saved:')||!validFixedPatch(choice)||!editStepIndices(i).some(index=>!(sequence.steps[index].randomGroup??[]).includes(choice))))return;
 if(!add&&!group.includes(choice))return;
 editStepSettings(i,other=>{
  const group=other.randomGroup??[];
  const next=add?[...new Set([...group,choice])]:group.filter(x=>x!==choice);
  return {randomGroup:next.length?next:undefined};
 });
 stepPaneGroupChoice=add?choice:null;renderStepPane();
}
function setupPopups(){
 const options=[
  ['global-menu',undefined,()=>[$('global-menu-toggle')]],
  ['matrix-add-menu',()=>setAddMenu(false),()=>[$('matrix-add-toggle')]],
  ['saved-patch-pane',closeSavedPatchList,()=>[$('saved-patches')]],
  ['sequence-more',closeSequenceMenu,()=>[$('sequence-more-toggle'),$('import-conflict-dialog')]],
  ['step-pane',closeStepPane,()=>seqPickers],
  ...['instrument-settings','shortcut-dialog','envelope-profile-dialog','duplicate-dialog','import-conflict-dialog','pin-scope-dialog','patch-edit-exit'].map(id=>[id,() => $(id).close?.('cancel'),()=>[],['duplicate-dialog','import-conflict-dialog','patch-edit-exit'].includes(id),true])
 ];
 for(const [id,close,triggers,modal,dialog] of options){
  const resize=['global-menu','step-pane','saved-patch-pane','sequence-more','envelope-profile-dialog'].includes(id);
  const panel=$(id),mainMenu=id==='global-menu';
  bindPopupPanel(panel,{close,triggers,modal,dialog,dismissOutside:modal||!['global-menu','step-pane','saved-patch-pane','sequence-more','instrument-settings','shortcut-dialog','envelope-profile-dialog','pin-scope-dialog'].includes(id),resizable:resize,minHeight:id==='step-pane'?360:210,
   ...(mainMenu?{closeButton:false,resizeContent:panel.querySelector('.global-menu-content'),resizeMinimum:()=>paletteScreens.at(-1)?.button}:{})});
 }
}
function setupStepPane(){
 $('saved-patches').addEventListener('click',toggleSavedPatchList);
 $('step-pane-title').addEventListener('click',closeStepPane);
 $('step-random-patch').addEventListener('click',toggleStepRandom);
 for(const [id,scope] of [['step-all','all'],['step-same','same']])$(id).addEventListener('click',()=>{finishSliderEdit();stepScope=stepScope===scope?'selected':scope;renderStepPane();});
 for(const key of ['mute','solo','open'])$('step-'+key).addEventListener('click',()=>toggleStepPlaybackMode(key));
 $('step-edit-patch').addEventListener('click',editStepPanePatch);
 $('step-random-pitch').addEventListener('click',()=>{
  const i=stepPaneIndex,step=sequence.steps[i];if(step){editStepSettings(i,{randomPitch:editStepIndices(i).every(j=>sequence.steps[j].randomPitch)?undefined:true});renderStepPane();}
 });
 $('step-group-add').addEventListener('click',()=>editStepGroup(true));
 $('step-group-remove').addEventListener('click',()=>editStepGroup(false));
 const slider=$('step-volume');setRange(slider,config.sequenceStepVolume,config.sequenceStepVolume.default);
 slider.addEventListener('input',e=>{
  const i=stepPaneIndex;if(!sequence.steps[i])return;
  const gain=Number(e.target.value);
  editStepSettings(i,{volume:gain===1?undefined:gain},'step-volume:'+i);
  $('step-volume-value').textContent=pct(gain);
  if(editStepIndices(i).includes(stepPreviewIndex)&&(!seqRunning||seqPaused))send('step-preview-volume',{value:gain});
 });
 wireSequenceGesture(slider,'step-volume');
 const workspaceExports={
  'saved-patch-list':()=>({filename:'patch-matrix-current-patch.msgpack',data:patchBundle()}),
  'saved-sequence-list':()=>({filename:'patch-matrix-current-sequence.msgpack',data:sequenceBundle()})
 };
 for(const [id,search,render,kind] of [
  ['step-patch-list','step-patch-search',renderStepPane,'patches'],['step-random-group','step-group-search',renderStepPane,'patches'],
  ['saved-patch-list','saved-patch-search',renderSavedPatchList,'patches'],['saved-sequence-list','saved-sequence-search',renderSavedSequences,'sequences']
 ]){
  mountPowerList(id,search,libraryActions(kind==='patches'?'patch':'sequence',render,workspaceExports[id]));
 }
 document.addEventListener?.('keydown',e=>{if(e.key==='Escape'&&stepPaneIndex>=0&&activePalette==='sequencer-panel'){const button=seqPickers[stepPaneIndex];closeStepPane();button?.focus?.();}});
}
// Step transfers use full cloned records, plus an old-index → new-index
// map. The worklet's existing layout-update path preserves beat deadlines.
function editStepPitch(i,pitch){
 if(!selectedStepIndices().includes(i))selectSequenceStep(i,false);
 const ids=editStepIndices(i);
 const gesture='pitch:'+i;
 if(ids.length>1){if(sequenceGesture!==gesture){beginSequenceChange();sequenceGesture=gesture;}}
 else beginSequenceChange(gesture);
 for(const index of ids){sequence.steps[index].pitch=pitch;showStepPitch(index,pitch);}
 if(seqRunning)logSync('pitch-edit',{steps:ids.map(index=>index+1),pitch,revision:seqAssignmentRevision});
 updateSequence(true,'pitch');renderNoteStatus();
}
function selectTransferredSteps(first,count){
 if(!count||!sequence.steps[first]){clearStepSelection();$('sequence-scroll').focus?.();return;}
 selectSequenceStep(first,false);
 if(count>1){seqAnchor=first;seqMulti=null;seqRange=[first,Math.min(sequence.steps.length-1,first+count-1)];updateStepSelectionUI();showMatrixContext();renderNoteStatus();}
 seqSelectButtons[first]?.focus?.({preventScroll:true});
}
function applyStepTransfer(mode,target,indices=[],clipboard=[],rowTransfer=false){
 if(seqStarting||!sequence)return false;
 const total=sequence.steps.length,original=sequence.steps.map((step,index)=>({step,index}));
 const source=indices.filter(index=>original[index]).sort((a,b)=>a-b);
 const included=source.map(index=>original[index]);
 const clips=clipboard.length?clipboard:included.map(x=>x.step);
 if(mode==='cut'&&!included.length||mode!=='cut'&&!clips.length)return false;
 target=Math.max(0,Math.min(total,target));
 let entries,first,count;
 if(mode==='move'||mode==='cut'){
  const chosen=new Set(source),base=original.filter(x=>!chosen.has(x.index));
  first=base.filter(x=>x.index<target).length;
  if(mode==='move'){entries=[...base.slice(0,first),...included,...base.slice(first)];count=included.length;}
  else{entries=base;first=Math.min(source[0],base.length-1);count=base.length?1:0;}
  if(mode==='move'&&entries.every((entry,i)=>entry.index===i))return false;
 }else{
  const copied=clips.map((step,j)=>({step:copyStep(step),index:mode==='overwrite'&&target+j<total?target+j:null}));
  first=target;count=copied.length;
  entries=[...original.slice(0,target),...copied,...original.slice(mode==='overwrite'?target+count:target)];
 }
 const indexMap=Array(total).fill(-1),inverse=Array(entries.length).fill(-1);
 entries.forEach((entry,i)=>{if(entry.index!==null){indexMap[entry.index]=i;inverse[i]=entry.index;}});
 finishSequenceChange();beginSequenceChange();
 Object.assign(sequenceHistory.at(-1),{indexMap:inverse,keepRows:true});
 if(rowTransfer){
  // The checkboxes control looping. Move those checks with their rows,
  // and undo restores the previous checks as part of the same operation.
  sequenceHistory.at(-1).checkedRows=[...selectedRows];
  const nextRows=new Set();
  for(const start of selectedRows){
   const mapped=indexMap[start];if(mapped>=0)nextRows.add(Math.floor(mapped/sequenceRowSize)*sequenceRowSize);
  }
  selectedRows.clear();for(const row of nextRows)selectedRows.add(row);
 }
 closeStepPane();
 if(mode==='overwrite')for(let i=first;i<first+count;i++){seqRandomVoices.delete(i);seqLastRandomVoices.delete(i);}
 replaceSequenceSteps(entries.map(entry=>entry.step),indexMap,true);
 selectTransferredSteps(first,count);finishSequenceChange();return true;
}
function clearStepPreview(){
 if(!stepPastePreview)return;
 for(const [card,cls] of stepPastePreview)card.classList.remove(cls);
 stepPastePreview=null;
}
function paintStepPreview(mode,target,count,edge,rowEdge){
 clearStepPreview();stepPastePreview=[];
 const mark=(card,cls)=>{if(card){card.classList.add(cls);stepPastePreview.push([card,cls]);}};
 if(mode==='overwrite'){
  for(let i=target;i<Math.min(target+count,seqCards.length);i++)mark(seqCards[i],'step-overwrite-target');
 }else if(rowEdge){
  mark(seqRowElements[rowEdge.row],rowEdge.after?'row-insert-after':'row-insert-before');
 }else if(edge!==undefined){
  const card=seqCards[edge.card];mark(card,edge.after?'step-insert-after':'step-insert-before');
 }else if(seqCards[target])mark(seqCards[target],'step-insert-before');
 else if(seqCards.length)mark(seqCards.at(-1),'step-insert-after');
 else mark($('sequence-steps'),'step-insert-empty');
}
let stepModifiers={ctrl:false,shift:false},stepPointer=null,suppressDragClick=-1;
function refreshStepPreview(){
 if(stepDrag?.target!==undefined){paintStepPreview(stepDrag.mode,stepDrag.target,stepDrag.indices.length,stepDrag.edge,stepDrag.rowEdge);return;}
 const ids=clipboardTargets();
 if(stepClipboard.length&&stepModifiers.ctrl&&(ids.length||!sequence?.steps.length))paintStepPreview(stepModifiers.shift?'insert':'overwrite',ids[0]??0,stepClipboard.length);
 else clearStepPreview();
}
function stepDropMode(e){return e.ctrlKey||e.metaKey?(e.shiftKey?'insert':'overwrite'):'move';}
function wholeRowSelected(start,selected){
 const end=Math.min(start+sequenceRowSize,sequence.steps.length);
 return end>start&&Array.from({length:end-start},(_,j)=>start+j).every(i=>selected.has(i));
}
function dragSelection(i){
 const start=Math.floor(i/sequenceRowSize)*sequenceRowSize;
 const selected=selectedStepIndices(),selection=new Set(selected);
 if(rowIsSelected(i))return {indices:sequenceLoopIndices(),rowTransfer:true};
 const fullRows=selected.length>0&&selected.every(index=>wholeRowSelected(Math.floor(index/sequenceRowSize)*sequenceRowSize,selection));
 if(fullRows&&wholeRowSelected(start,selection))return {indices:selected,rowTransfer:true};
 if(!selection.has(i))selectSequenceStep(i,false);
 return {indices:selectedStepIndices(),rowTransfer:false};
}
function stepDragTarget(e,i,card){
 const mode=stepDropMode(e);
 if(stepDrag.rowTransfer){
  const rowStart=Math.floor(i/sequenceRowSize)*sequenceRowSize;
  const rowEnd=Math.min(sequence.steps.length,rowStart+sequenceRowSize);
  const bounds=seqRowElements[Math.floor(i/sequenceRowSize)]?.getBoundingClientRect?.();
  const after=mode!=='overwrite'&&Number.isFinite(e.clientY)&&bounds?.height>0&&e.clientY>=bounds.top+bounds.height/2;
  const target=after?rowEnd:rowStart;
  return {mode,target,edge:{card:after?rowEnd-1:rowStart,after},rowEdge:{row:Math.floor(i/sequenceRowSize),after}};
 }
 const bounds=card.getBoundingClientRect(),after=mode!=='overwrite'&&e.clientX>=bounds.left+bounds.width/2;
 return {mode,target:i+Number(after),edge:{card:i,after}};
}
// Own the desktop pointer gesture as well as accepting native HTML drops.
// One transfer path serves both, so dragging never seeks or edits a pitch.
function pointerDragTarget(e){
 const hit=document.elementFromPoint?.(e.clientX,e.clientY),card=hit?.closest?.('.seq-step');
 let index=seqCards.indexOf(card);
 if(index<0&&stepDrag?.rowTransfer){
  const row=hit?.closest?.('.sequence-row'),r=seqRowElements.indexOf(row);
  if(r>=0)index=r*sequenceRowSize;
 }
 return index>=0?stepDragTarget(e,index,seqCards[index]):null;
}
// One animation loop only while a drag is near a scroll edge.
let dragScrollFrame=null,dragScrollPoint=null,dragScrollTime=null;
function dragScrollSpeed(y,top,bottom){
 const edge=Math.min(72,(bottom-top)/3);
 if(edge<=0||y<top-edge||y>bottom+edge)return 0;
 const depth=y<top+edge?-(top+edge-y)/edge:y>bottom-edge?(y-bottom+edge)/edge:0;
 return Math.sign(depth)*140*Math.min(1,Math.abs(depth))**2;
}
function stopDragScroll(){
 if(dragScrollFrame!==null)globalThis.cancelAnimationFrame?.(dragScrollFrame);
 dragScrollFrame=null;dragScrollPoint=null;dragScrollTime=null;
}
function dragScrollVelocity(point){
 const v=$('sequence-scroll').getBoundingClientRect?.();
 return v&&point.clientX>=v.left&&point.clientX<=v.right?dragScrollSpeed(point.clientY,v.top,v.bottom):0;
}
function dragScrollTick(time){
 dragScrollFrame=null;
 if(!stepDrag||!dragScrollPoint){stopDragScroll();return;}
 const speed=dragScrollVelocity(dragScrollPoint);
 if(!speed){stopDragScroll();return;}
 const view=$('sequence-scroll'),dt=dragScrollTime===null?0:Math.min(32,time-dragScrollTime);
 dragScrollTime=time;dragScrollCarry+=speed*dt/1000;
 const pixels=Math.trunc(dragScrollCarry);
 if(pixels){view.scrollTop+=pixels;dragScrollCarry-=pixels;updatePointerDrag(dragScrollPoint);}
 dragScrollFrame=requestAnimationFrame(dragScrollTick);
}
let dragScrollCarry=0;
function trackDragScroll(e){
 dragScrollPoint={clientX:e.clientX,clientY:e.clientY,ctrlKey:e.ctrlKey,metaKey:e.metaKey,shiftKey:e.shiftKey};
 if(!dragScrollVelocity(dragScrollPoint)){stopDragScroll();return;}
 if(dragScrollFrame===null&&typeof requestAnimationFrame==='function'){dragScrollCarry=0;dragScrollFrame=requestAnimationFrame(dragScrollTick);}
}
function updatePointerDrag(e){
 const target=pointerDragTarget(e);
 if(target){stepDrag={...stepDrag,...target};refreshStepPreview();}
 else{stepDrag.target=undefined;clearStepPreview();}
}
function cancelPointerDrag(){
 if(!stepPointer)return;
 const {heading,id}=stepPointer;stepPointer=null;stepDrag=null;stopDragScroll();clearStepPreview();
 if(heading.hasPointerCapture?.(id))heading.releasePointerCapture(id);
}
function wireStepDrag(card,heading,i){
 heading.addEventListener('pointerdown',e=>{
  if(e.pointerType!=='mouse'||e.button!==0||seqRowOperation||seqStarting||!heading.setPointerCapture)return;
  cancelPointerDrag();
  stepPointer={heading,id:e.pointerId,index:i,x:e.clientX,y:e.clientY,active:false};
  heading.setPointerCapture(e.pointerId);
  // Keep the pointer stream rather than handing it to native browser DnD.
  e.preventDefault();heading.focus?.({preventScroll:true});
 });
 heading.addEventListener('pointermove',e=>{
  const p=stepPointer;if(!p||p.heading!==heading||e.pointerId!==p.id)return;
  if(!p.active){
   if(Math.hypot(e.clientX-p.x,e.clientY-p.y)<6)return;
   const {indices,rowTransfer}=dragSelection(i);if(!indices.length){cancelPointerDrag();return;}
   p.active=true;stepDrag={indices,rowTransfer,mode:stepDropMode(e)};
  }
  e.preventDefault();
  trackDragScroll(e);
  updatePointerDrag(e);
 });
 heading.addEventListener('pointerup',e=>{
  const p=stepPointer;if(!p||p.heading!==heading||e.pointerId!==p.id)return;
  if(!p.active){cancelPointerDrag();return;}
  const target=pointerDragTarget(e),{indices,rowTransfer}=stepDrag;
  cancelPointerDrag();
  suppressDragClick=i;setTimeout(()=>{if(suppressDragClick===i)suppressDragClick=-1;},0);
  if(target)applyStepTransfer(target.mode,target.target,indices,[],rowTransfer);
 });
 heading.addEventListener('pointercancel',cancelPointerDrag);
 heading.addEventListener('lostpointercapture',cancelPointerDrag);

 heading.addEventListener('dragstart',e=>{
  if(stepPointer||seqRowOperation||seqStarting){e.preventDefault();return;}
  const {indices,rowTransfer}=dragSelection(i);
  if(!indices.length){e.preventDefault();return;}
  stepDrag={indices,rowTransfer,mode:stepDropMode(e)};
  if(e.dataTransfer){e.dataTransfer.effectAllowed='copyMove';e.dataTransfer.setData('text/plain','synth-steps:'+indices.join(','));}
 });
 card.addEventListener('dragover',e=>{
  if(!stepDrag)return;
  e.preventDefault();trackDragScroll(e);
  const target=stepDragTarget(e,i,card);
  stepDrag={...stepDrag,...target};
  const {mode}=target;
  if(e.dataTransfer)e.dataTransfer.dropEffect=mode==='move'?'move':'copy';
  refreshStepPreview();
 });
 card.addEventListener('dragleave',e=>{if(stepDrag&& !card.contains?.(e.relatedTarget)){stepDrag.target=undefined;clearStepPreview();}});
 card.addEventListener('drop',e=>{
  if(!stepDrag)return;
  e.preventDefault();e.stopPropagation();
  const {mode,target}=stepDragTarget(e,i,card);
  const {indices,rowTransfer}=stepDrag;stepDrag=null;stopDragScroll();clearStepPreview();
  applyStepTransfer(mode,target,indices,[],rowTransfer);
 });
 heading.addEventListener('dragend',()=>{stepDrag=null;stopDragScroll();clearStepPreview();});
}
function textEditingTarget(el){
 return !!el&&(el.isContentEditable||el.tagName==='TEXTAREA'||el.tagName==='SELECT'||el.tagName==='INPUT'&&!['range','checkbox','button','radio'].includes(el.type));
}
function moveLatestHistory(redo){
 finishSliderEdit();finishSequenceChange();
 const logs=redo?redoLogs:undoLogs(),order=redo?'redoOrder':'undoOrder';
 let kind,latest=-1;
 for(const candidate of historyKinds){
  const entry=logs[candidate].at(-1),position=entry?.[order]??(entry&&!redo?0:-1);
  if(position>=latest&&position>=0){latest=position;kind=candidate;}
 }
 if(kind==='sequence')undoSequence(redo);
 else if(kind)backPatch(redo,kind);
}
function undoLatest(){moveLatestHistory(false);}
function redoLatest(){moveLatestHistory(true);}
function clipboardTargets(){
 const ids=selectedStepIndices();return ids.length?ids:selectedRows.size?sequenceLoopIndices():[];
}
function copySteps(cut=false){
 const ids=clipboardTargets();if(!ids.length||seqStarting)return false;
 stepClipboard=ids.map(i=>clone(sequence.steps[i]));
 if(cut)applyStepTransfer('cut',ids[0],ids);
 refreshStepPreview();renderDrawerClipboard();return true;
}
function pasteSteps(insert=false){
 const ids=clipboardTargets();
 if(!stepClipboard.length||!sequence||(!ids.length&&sequence.steps.length)||seqStarting)return false;
 const target=ids[0]??0,action=insert?'Insert':'Paste over';
 if(!approve(action+' '+stepClipboard.length+' step(s) at step '+(target+1)+'?'))return false;
 const done=applyStepTransfer(insert?'insert':'overwrite',target,[],stepClipboard);
 refreshStepPreview();renderDrawerClipboard();return done;
}
function setupStepKeyboard(){
 const modifiers=e=>{stepModifiers={ctrl:!!(e.ctrlKey||e.metaKey),shift:!!e.shiftKey};if(!textEditingTarget(e.target))refreshStepPreview();else clearStepPreview();};
 document.addEventListener?.('keydown',e=>{
  if(e.defaultPrevented||$('shortcut-dialog').open)return;
  if(e.key==='Escape'&&pinDrag){pinDragSuppressed=pinDrag.moved;clearPinDrag();e.preventDefault();return;}
  if(e.key==='Escape'&&stepDrag){cancelPointerDrag();stepDrag=null;stopDragScroll();clearStepPreview();e.preventDefault();return;}
  modifiers(e);
  if(textEditingTarget(e.target)||!(e.ctrlKey||e.metaKey)||e.altKey)return;
  const key=e.key.toLowerCase();
  if(key==='z'||key==='y'){e.preventDefault();if(key==='y'||e.shiftKey)redoLatest();else undoLatest();refreshStepPreview();return;}
  if(activePalette==='projects-palette')return;
  const ids=selectedStepIndices();
  const matrix=activePalette==='matrix-palette'&&!seqSelectButtons.includes(e.target);
  if(matrix&&(key==='c'||key==='v')){
   e.preventDefault();if(key==='c')copyPinSettings();else if(!matrixAllMode)pastePinSettings();return;
  }
  if(key==='a'&&ids.length){
   e.preventDefault();seqAnchor=0;seqMulti=null;seqRange=[0,sequence.steps.length-1];updateStepSelectionUI();showMatrixContext();renderNoteStatus();
   if(stepPaneIndex>=0){renderStepPane();}
   return;
  }
  if((key==='c'||key==='x')&&clipboardTargets().length){e.preventDefault();copySteps(key==='x');}
  else if(key==='v'&&stepClipboard.length&&(clipboardTargets().length||!sequence.steps.length)){e.preventDefault();pasteSteps(e.shiftKey);}
 });
 document.addEventListener?.('keyup',modifiers);
 document.addEventListener?.('focusin',e=>{if(textEditingTarget(e.target))clearStepPreview();});
 globalThis.window?.addEventListener?.('blur',()=>{stepModifiers={ctrl:false,shift:false};clearPinDrag();cancelPointerDrag();stopDragScroll();stepDrag=null;clearStepPreview();});
}
function refreshOpenDrawer(){if($('global-menu')?.hidden===false)renderDrawerClipboard();}
function renderDrawerClipboard(){
 updateRedoButtons();
 if(activePalette==='projects-palette'){for(const id of ['global-edit-heading','global-cut','global-copy','global-paste','global-insert','global-clear-clipboard','global-undo','global-redo'])$(id).hidden=true;return;}
 for(const id of ['global-edit-heading','global-undo','global-redo'])$(id).hidden=false;
 const matrix=activePalette==='matrix-palette';
 const heading=$('global-edit-heading');if(heading)heading.textContent=matrix?'Edit pins':'Edit sequence';
 if(matrix){
  const keys=pinSelectionKeys(),canCopy=keys.length===1&&!matrixAllMode&&pinConnected(keys[0]),canPaste=!!pinClipboard&&keys.length>0&&!matrixAllMode;
  $('global-cut').hidden=true;$('global-insert').hidden=true;
  $('global-copy').hidden=false;$('global-copy').disabled=!canCopy;
  $('global-paste').hidden=!pinClipboard;$('global-paste').disabled=!canPaste;
  $('global-clear-clipboard').hidden=!pinClipboard;
  $('global-undo').disabled=!history.length&&!sequenceHistory.length&&!projectHistory.length;return;
 }
 const has=stepClipboard.length>0,ids=clipboardTargets(),target=ids.length>0||!sequence?.steps.length;
 for(const id of ['global-cut','global-copy']){$(id).hidden=has;$(id).disabled=!ids.length;}
 for(const id of ['global-paste','global-insert','global-clear-clipboard'])$(id).hidden=!has;
 $('global-paste').disabled=$('global-insert').disabled=!target;
 $('global-undo').disabled=!history.length&&!sequenceHistory.length&&!projectHistory.length;
}
function setupGlobalMenu(){
 const menu=$('global-menu'),button=$('global-menu-toggle'),dark=$('global-dark-mode'),shortcuts=$('shortcut-dialog');
 const themeKey='patch-matrix-theme-v1';
 const setTheme=light=>{
  document.documentElement?.setAttribute('data-theme',light?'light':'dark');
  dark.setAttribute('aria-pressed',String(!light));dark.textContent='Dark Mode: '+(light?'OFF':'ON');
  try{localStorage.setItem(themeKey,light?'light':'dark');}catch{}
 };
 let light=false;try{light=localStorage.getItem(themeKey)==='light';}catch{}setTheme(light);
 bindConsoleDropdown(button,menu,{dismissOutside:false,closeButton:$('global-menu-close'),onOpen:()=>{renderDrawerClipboard();void updateChecker?.check();}});
 dark.addEventListener('click',()=>{light=!light;setTheme(light);});
 // Discover once at startup from the actual screens, not a separate menu registry.
 paletteScreens=[...$('instrument').querySelectorAll(':scope > .palette[id]')].map(screen=>{
  const button=document.createElement('button');button.type='button';
  button.dataset.screen=screen.id;
  button.textContent=screen.getAttribute('aria-label')||screen.querySelector('.palette-screen-header h2')?.textContent?.trim()||screen.id;
  button.addEventListener('click',()=>switchPalette(screen.id));
  return {screen,button};
 });
 $('global-screens-heading').after(...paletteScreens.map(({button})=>button));
 for(const [id,action] of [['global-cut',()=>copySteps(true)],['global-copy',()=>activePalette==='matrix-palette'?copyPinSettings():copySteps()],['global-paste',()=>activePalette==='matrix-palette'?!matrixAllMode&&pastePinSettings():pasteSteps()],['global-insert',()=>pasteSteps(true)],['global-undo',undoLatest],['global-redo',redoLatest]]){
  $(id).addEventListener('click',()=>{action();renderDrawerClipboard();});
 }
 $('global-clear-clipboard').addEventListener('click',()=>{if(activePalette==='matrix-palette')pinClipboard=null;else stepClipboard=[];refreshStepPreview();renderDrawerClipboard();});
 $('global-shortcuts').addEventListener('click',()=>{if(!shortcuts.open)shortcuts.show();});
}
function selectedStepIndices(){
 if(seqSelected<0||!sequence?.steps[seqSelected])return [];
 if(seqMulti)return seqMulti.filter(i=>sequence.steps[i]);
 if(seqRange&&seqSelected>=seqRange[0]&&seqSelected<=seqRange[1])return Array.from({length:Math.min(sequence.steps.length-1,seqRange[1])-seqRange[0]+1},(_,j)=>seqRange[0]+j);
 return [seqSelected];
}
function setStepIndices(ids){
 seqMulti=null;seqRange=null;
 if(ids.length>1){
  if(ids.at(-1)-ids[0]+1===ids.length)seqRange=[ids[0],ids.at(-1)];
  else seqMulti=ids;
 }
}
function selectionScope(ids){
 return ids.length===1?'step '+(ids[0]+1):ids.at(-1)-ids[0]+1===ids.length?'steps '+(ids[0]+1)+'–'+(ids.at(-1)+1):ids.length+' steps';
}
function editStepIndices(i){
 if(stepScope==='all')return sequence.steps.map((_,j)=>j);
 if(stepScope==='same'){
  const voice=stepScopeVoice(i);
  if(voice!==undefined)return sequence.steps.flatMap((_,j)=>j===i||stepScopeVoice(j)===voice?[j]:[]);
 }
 const selected=selectedStepIndices();return selected.includes(i)?selected:[i];
}
function stepSelectionLabel(){
 return selectionScope(selectedStepIndices());
}
function updateStepSelectionUI(){
 if(!visibleConsole('sequencer-panel'))return;
 const selection=new Set(selectedStepIndices());
 renderDeleteSteps(selection.size);
 for(let i=0;i<seqCards.length;i++){
  const selected=selection.has(i);
  seqCards[i].classList.toggle('selected',selected);
  seqSelectButtons[i].setAttribute('aria-pressed',String(selected));
 }
 for(let r=0;r<seqRowElements.length;r++)seqRowElements[r].classList.toggle('row-range-selected',wholeRowSelected(r*sequenceRowSize,selection));
 refreshStepPreview();if(activePalette!=='matrix-palette')refreshOpenDrawer();
}
function setActiveStep(i){
 if(!visibleConsole('sequencer-panel')){seqActive=i;return;}
 if(seqActive===i)return;
 if(seqActive>=0){seqCards[seqActive]?.classList.toggle('active',false);seqSelectButtons[seqActive]?.removeAttribute('aria-current');}
 seqActive=i;
 if(i>=0){
  seqCards[i]?.classList.toggle('active',true);seqSelectButtons[i]?.setAttribute('aria-current','step');
  // Paint the highlight and its row position together, without a frame lag.
  if(seqFollow&&Math.floor(i/sequenceRowSize)!==seqFollowRow)centerSequenceRow();
 }
}
// Only on the presented row change (or layout resize), not at every beat.
// Center within the existing scroll extent; never insert space around the grid.
function scheduleSequenceFollow(force=false){
 if(!visibleConsole('sequencer-panel'))return;
 if(!seqFollow||!seqRunning||seqPaused||seqActive<0||stepDrag||typeof requestAnimationFrame!=='function')return;
 const row=seqActive<0?seqFollowRow:Math.floor(seqActive/sequenceRowSize);
 if(!force&&(row<0||row===seqFollowRow))return;
 if(seqFollowFrame!==null)return;
 seqFollowFrame=requestAnimationFrame(()=>{
  seqFollowFrame=null;if(!seqFollow)return;
  centerSequenceRow();
 });
}
function centerSequenceRow(){
 if(stepDrag)return;
 const view=$('sequence-scroll'),rows=$('sequence-steps').children;
 if(!view?.style||!rows.length||!view.clientHeight)return;
 const rowIndex=seqActive>=0?Math.floor(seqActive/sequenceRowSize):Math.max(0,seqFollowRow);
 const row=rows[Math.min(rowIndex,rows.length-1)];
 const v=view.getBoundingClientRect(),r=row.getBoundingClientRect();
 const target=followScrollTarget(view.scrollTop,view.scrollHeight,view.clientHeight,(r.top+r.bottom-v.top-v.bottom)/2);
 if(Math.abs(target-view.scrollTop)>.75)view.scrollTop=target;
 seqFollowRow=rowIndex;
}
function renderSequenceView(){
 if(!visibleConsole('sequencer-panel'))return;
 const panel=$('sequencer-panel');panel.classList.toggle('row-edit',seqRowMode);
 $('sequence-row-mode').setAttribute('aria-pressed',String(seqRowMode));
 $('sequence-row-mode').textContent=seqRowMode?'Zoom in':'Zoom out';
 $('sequence-row-mode').title=seqRowMode?'Zoom in on sequencer steps':'Zoom out to see more rows';
 $('sequence-follow').setAttribute('aria-pressed',String(seqFollow));
 renderSequenceMenu();
 const view=$('sequence-scroll');view.classList.toggle('following',seqFollow);
 if(!seqFollow)seqFollowRow=-1;
 renderRowActions();scheduleSequenceFollow(true);
}
function renderSequenceMenu(){
 const wasHidden=$('sequence-more').hidden;
 $('sequence-more-toggle').setAttribute('aria-expanded',String(seqMore));
 $('sequence-more').hidden=!seqMore;
 if(seqMore&&wasHidden){$('saved-sequence-search').value='';renderSavedSequences();}
}
function closeSequenceMenu(){
 if(!seqMore)return;
 seqMore=false;managedLists.get('saved-sequence-list')?.clear();renderSequenceMenu();
}
let paletteScreens=[];
const activePaletteKey='pin-synth-active-palette';
function syncMatrixControls(){
 if(!visibleConsole('matrix-palette'))return;

 const all=allEnvelopeScope();
 // $('matrix-palette').classList.toggle('envelopes-open',visible);
 const hide=(id,value)=>{const el=$(id);if(el.hidden!==value)el.hidden=value;};
 const pinControls=!newRandomMode&&!!pinGainScope(),freqControls=!newRandomMode&&(all||sourceOnlyScope()),panControls=!newRandomMode&&selectedOutputKeys().length>0;
 hide('frequency-editor',!freqControls);hide('pin-editor',!pinControls);hide('pin-pan-control',!panControls);
 $('pin-volume').disabled=!pinControls;
 const controls=pinControls||freqControls||panControls;
 hide('matrix-tuners',!controls);hide('matrix-envelope-drawer',false);hide('matrix-control-frame',false);
 $('matrix-control-frame').classList.toggle('matrix-tuners-single',Number(pinControls)+Number(freqControls)+Number(panControls)===1);
 const pinId=$('selected-pin-id'),label=!all?selectedPinLabel():'';
 if(pinId.textContent!==label)pinId.textContent=label;pinId.title=label;hide('selected-pin-id',!label);
 $('matrix-control-title').textContent=all?'All controls':sourceOnlyScope()?'Source controls':'Pin controls';
 hide('matrix-control-title',!controls);
 if(activePalette==='matrix-palette')refreshOpenDrawer();
}
function closeMatrixControls(){deselectMatrix();}
function deselectMatrix(){
 stopEnvelopeGestures();newRandomMode=false;matrixAllMode=false;lastEnvelopeSelection=null;
 extraSelectedPins.clear();selectedPin=null;selectedSource=null;selectedMaster=false;updatePins();updateFrequencyUI();saveEditorSelection();
}
function switchPalette(id){
 if(!paletteScreens.some(({screen})=>screen.id===id)||(projectSwitchBusy||projectSaveBusy)&&id!==activePalette)return false;
 if(activePalette!==id){
  stopEnvelopeGestures();stopSequenceNumberControls();finishSequenceChange();
  for(const save of consoleSaves.values())save.close();if(pinScopeView)closePinContext();
  clearPinDrag();cancelPointerDrag();stopDragScroll();stepDrag=null;clearStepPreview();
  // The screen's modeless dialogs stay mounted, including their open state,
  // query, selection, scroll position and drag/resize geometry. Only the
  // parent screen's visibility changes.
  activePalette=id;
 }
 // Render the destination only, before exposing its DOM.
 if(lazyRendering){
 if(id==='matrix-palette'){
  if(matrixDirty)renderMatrix();
  updatePins();updateFrequencyUI();updateSaveButton();if(!$('saved-patch-pane').hidden)renderSavedPatchList();
 }
 if(id==='output-palette'){renderOutput();renderAudioDiagnostics();}
 if(id==='projects-palette')renderProjects();
 if(id==='sequencer-panel'&&sequence){
  renderSequenceSettings();renderSavedSequences();renderSequenceHistory();renderSequenceTransport();
  const active=seqActive;for(const card of seqCards)card.classList.remove('active');for(const button of seqSelectButtons)button.removeAttribute('aria-current');seqActive=-1;setActiveStep(active);
  renderNoteStatus();renderSequenceView();
 }
 }else{if(id==='matrix-palette'){syncMatrixControls();renderEnvelopeUI();}if(id==='output-palette')renderAudioDiagnostics();if(id==='projects-palette')renderProjects();renderSequenceView();}
 for(const {screen,button} of paletteScreens){
  const current=screen.id===id;
  screen.hidden=!current;
  button.setAttribute('aria-current',current?'page':'false');
 }
 // $('instrument').setAttribute('data-palette',id);
 try{localStorage.setItem(activePaletteKey,id);}catch{}
 syncPinInspection();
 if(id==='sequencer-panel'){if(stepPaneIndex>=0)renderStepPane();syncSequenceRowSize();scheduleSequenceFollow(true);}
 refreshOpenDrawer();return true;
}
function advancePalette(direction){
 const index=paletteScreens.findIndex(({screen})=>screen.id===activePalette);
 const target=paletteScreens[Math.max(0,Math.min(paletteScreens.length-1,index+direction))];
 if(target)switchPalette(target.screen.id);
}
function setupPaletteScreens(){
 document.addEventListener?.('keydown',e=>{
  if(e.defaultPrevented||$('shortcut-dialog').open)return;
  if(e.key==='Escape'&&pinDrag)return;
  if(e.key==='Escape'){
   if(activePalette==='matrix-palette'&&!$('saved-patch-pane').hidden){closeSavedPatchList();$('saved-patches').focus?.();}
   else if(activePalette==='matrix-palette'&&!$('matrix-control-frame').hidden&&!textEditingTarget(e.target)&&!$('saved-patch-pane').contains?.(e.target)){
    if(matrixAllMode||!(selectedPin!==null||selectedSource!==null||selectedMaster))closeMatrixControls();else setEnvelopeEditTarget('all');
   }
  }
  if(e.altKey&&!e.ctrlKey&&!e.metaKey&&!textEditingTarget(e.target)){
   if(e.key==='ArrowRight'||e.key==='ArrowDown'){e.preventDefault();advancePalette(1);}
   if(e.key==='ArrowLeft'||e.key==='ArrowUp'){e.preventDefault();advancePalette(-1);}
  }
 });
 closeSavedPatchList();mountConsoleToolbar(document);
 let restored=activePalette;try{restored=localStorage.getItem(activePaletteKey)||activePalette;}catch{}
 switchPalette(paletteScreens.some(({screen})=>screen.id===restored)?restored:paletteScreens.find(({screen})=>screen.id===activePalette)?.screen.id??paletteScreens[0]?.screen.id);
}
function setupSequenceView(){
 try{seqFollow=localStorage.getItem(sequenceViewKey)==='follow';}catch{}
 $('sequence-follow').addEventListener('click',()=>{
  seqFollow=!seqFollow;
  try{localStorage.setItem(sequenceViewKey,seqFollow?'follow':'manual')}catch{}
  renderSequenceView();
 });
 setupGlobalMenu();setupStepKeyboard();setupPaletteScreens();setupPopups();setupPinTools();
 $('sequence-more-toggle').addEventListener('click',()=>{if(seqMore){closeSequenceMenu();return;}closeStepPane();seqMore=true;renderSequenceMenu();});
 document.addEventListener?.('keydown',e=>{
  if(e.key==='Escape'&&activePalette==='sequencer-panel'&&seqMore&&!$('import-conflict-dialog').open){closeSequenceMenu();$('sequence-more-toggle').focus?.();}
 });
 $('sequence-more').addEventListener('click',e=>{
  if(['sequence-add-row','sequence-clear','sequence-stop','save-sequence','save-sequence-as'].includes(e.target.id))closeSequenceMenu();
 });

 $('sequence-scroll').addEventListener('dragover',e=>{if(stepDrag){e.preventDefault();trackDragScroll(e);}});
 $('sequence-scroll').addEventListener('scroll',()=>{if(seqFollow&&seqRunning&&!seqPaused)scheduleSequenceFollow(true);});
 $('sequence-row-mode').addEventListener('click',()=>{
  seqRowMode=!seqRowMode;renderSequenceView();
 });
 $('sequence-copy').addEventListener('click',()=>armRowTransfer('copy'));
 $('sequence-move').addEventListener('click',()=>armRowTransfer('move'));
 $('sequence-target-end').addEventListener('click',()=>transferSequenceRows(sequence.steps.length));
 $('sequence-target-cancel').addEventListener('click',()=>{seqRowOperation=null;renderRowActions();});
 for(const id of ['sequence-stop','output-sequence-stop'])$(id).addEventListener('click',stopSequencePlayback);
 if(typeof ResizeObserver==='function'){
  seqResizeObserver?.disconnect();seqResizeObserver=new ResizeObserver(()=>{syncSequenceRowSize();scheduleSequenceFollow(true);});
  seqResizeObserver.observe($('sequence-scroll'));
 }
 renderSequenceView();
}

function showMatrixContext(){
 updateCenterFrequencySummary();syncMatrixControls();
 for(const id of ['random','random-envelopes'])$(id).disabled=false;updateSaveButton();
 updateOutputAvailability();renderInstrumentCommands();
}
function clearStepSelection(){
 if(seqSelected<0){seqMulti=null;seqRange=null;seqAnchor=-1;return;}
 stepScope='selected';seqSelected=-1;seqMulti=null;seqRange=null;seqAnchor=-1;stepPreviewIndex=-1;
 if(!seqRunning){send('step-preview-volume',{value:1});}
 updateStepSelectionUI();renderNoteStatus();
}
function patchForVoice(voice){
 return presets.find(p=>patchVoice(p)===voice);
}
function namedStepCopy(step,patch){
 if(!patch)return null;
 const cached=namedStepCopies.get(step);
 if(cached?.source===patch&&sameTopology(patchTopology(cached.patch),topology))return cached.patch;
 const copy=fitsTopology(patch)?fitPatch(patch):patch;
 namedStepCopies.set(step,{source:patch,patch:copy});return copy;
}
function stepPatchFor(i,voice){
 // A step never plays Current.
 if(voice===null)return null;
 const step=sequence?.steps[i],patch=patchForVoice(voice);
 return step?.patch===voice?namedStepCopy(step,patch):fitPatch(patch);
}
function stepVoice(i){
 const assignment=sequence.steps[i]?.patch;
 if(assignment==='random'){
  const last=seqLastRandomVoices.get(i);
  if(patchForVoice(last))return last;
  return seqRandomVoices.get(i);
 }
 return specialStep(assignment)||assignment==='none'?undefined:assignment;
}
function positionPausedStep(i){
 if(!seqRunning||!seqPaused||!sequence.steps[i])return;
 // Selecting an out-of-loop step intentionally releases the row loop so
 // this step can actually become the next rendered note.
 if(selectedRows.size&&!rowIsSelected(i)){selectedRows.clear();renderRowActions();syncSequenceLoop();}
 const token=++seqSeekToken;
 logSync('paused-position',{step:i+1,token});
 send('sequence-seek',{id:seqId,index:i,preview:false,token});
 setActiveStep(i);renderNoteStatus();
}
function selectSequenceStep(i,toggle=true,extend=false,keepRange=false,positionPaused=false,multi=false){
 if(!sequence?.steps[i])return;
 finishSliderEdit();
 const selected=selectedStepIndices();
 if(multi){
  const next=new Set(selected);
  if(next.has(i)){
   next.delete(i);if(!next.size){clearStepSelection();return;}
   if(i===seqSelected)i=[...next].at(-1);else i=seqSelected;
   positionPaused=false;
  }else next.add(i);
  setStepIndices([...next].sort((a,b)=>a-b));seqAnchor=i;
 }else if(extend&&seqSelected>=0){
  if(seqAnchor<0||!selected.includes(seqAnchor))seqAnchor=seqSelected;
  seqMulti=null;seqRange=[Math.min(seqAnchor,i),Math.max(seqAnchor,i)];
 }else if(!(keepRange&&selected.includes(i))){
  if(seqSelected===i&&toggle&&selected.length===1){if(positionPaused&&seqPaused)positionPausedStep(i);clearStepSelection();return;}
  seqMulti=null;seqRange=null;seqAnchor=i;
 }
 if(seqSelected!==i)stepScope='selected';seqSelected=i;updateStepSelectionUI();renderSelectedStepStatus();
 // Active playback is never disturbed by an editor selection. Paused
 // positioning is explicit and the worklet owns the next beat deadline.
 if(positionPaused&&seqPaused)positionPausedStep(i);
 if(stepPaneIndex>=0&&stepPaneIndex!==i){seqPickers[stepPaneIndex]?.setAttribute('aria-expanded','false');stepPaneIndex=i;const step=sequence.steps[i];stepPaneChoice=stepBaseAssignment(step)==='random'?(step.fixedPatch??null):stepBaseAssignment(step);stepPaneGroupChoice=null;seqPickers[i]?.setAttribute('aria-expanded','true');renderStepPane();}
}
function editPinGain(value){
 const scope=pinGainScope();
 if(!scope)return;
 if(scope==='all'){
  for(const route of scaleModulationRoutes(pinArray(),topology.output,value))if(route.row!==topology.output)setRouteGain(pinKey(route.source,route.row),route.gain,route.modulationRatio);
  sendPatch();renderPinLabels();updatePinReadout();return;
 }
 const keys=new Set(connectedSelectedPins());if(!keys.size)return;
 for(const key of keys)setRouteGain(key,value);
 updatePins();sendPatch();
}
function editOutputField(field,value){
 if(field==='volume'){setOutputLevel(value);$('output-value').textContent=pct(volume);return;}
 if(field==='wet'){wet=value;$('wet-value').textContent=pct(value);}
 else{decay=value;$('tail-value').textContent=fmt(value)+' s';}
 send(field,{value});
}
function showStepPitch(i,pitch){
 if(!visibleConsole('sequencer-panel')||!seqPitches[i])return;
 const text=pitchText(pitch);if(Number(seqPitches[i].value)!==pitch)seqPitches[i].value=pitch;
 if(seqReadouts[i].textContent!==text){seqReadouts[i].textContent=text;seqPitches[i].setAttribute('aria-valuetext',text);}
 const octaves=seqReadouts[i].nextElementSibling;if(octaves?.classList.contains('octave-semitone-readout'))octaves.textContent=octaveSemitoneText(pitch);
}
// Both consoles are views of one sequencer transport, never independent players.
function renderSequenceButtons(playId,stopId){
 const b=$(playId),stop=$(stopId);
 if(!b||!stop)return;
 const playing=seqRunning&&!seqPaused;
 b.disabled=busy||seqStarting||!sequence.steps.length;
 setTransportIcon(b,playing?'pause':'play',playing?'Pause sequence':seqPaused?'Resume sequence':'Play sequence');
 b.classList.toggle('running',playing);
 stop.disabled=!seqRunning||seqStarting;
}
function outputPlaybackLabel(){
 if(seqRunning&&seqLastNote){
  const {index,renderedIndex}=seqLastNote;
  const step=index>=0?'Step '+(index+1)+' of '+sequence.steps.length:'Step '+(renderedIndex+1);
  return step+' · '+playingNoteName(seqLastNote);
 }
 if(!seqRunning&&!audioTest&&running)return seqAuditionVoice?voiceName(seqAuditionVoice):activeNamedPatch()?.name??draftPatchName;
 return '';
}
function renderOutputPlayback(){
 if(!visibleConsole('output-palette')||outputScope?.frozen||outputScope?.lastResult)return;
 const readout=$('output-playback');if(!readout)return;
 const text=outputPlaybackLabel();
 if(readout.textContent!==text)readout.textContent=text;
 readout.hidden=!text;
}
function renderSequenceTransport(){
 if(!sequence)return;
 if(!seqRunning)setActiveStep(-1);
 if(visibleConsole('sequencer-panel')){
  renderSequenceButtons('sequence-play','sequence-stop');
  if(seqPaused)$('sequence-status').textContent='Paused · step '+Math.max(1,seqActive+1);
  if(seqAwaitingResume)$('sequence-status').textContent='Resuming…';
  if(!seqRunning)$('sequence-status').textContent=seqStarting?'Starting…':running&&seqAuditionVoice?'Stopped · Audition: '+voiceName(seqAuditionVoice):'Stopped';
  renderSelectedStepStatus();
 }
 if(visibleConsole('output-palette')){
  renderSequenceButtons('output-sequence-play','output-sequence-stop');
  renderOutputPlayback();
 }
}
function stopSequencePlayback(){
 if(!seqRunning)return;
 if(!matrixPlaying){stopAll();return;}
 stopSequence();
 send('source',{on:false,id:++sourceId});
 transport();
}
function updateSequence(deferSave=false,kind="transport",indexMap=null){
 if(kind==="arrangement"||kind==="pitch")syncSequenceArrangement(kind!=="pitch");
 else if(kind==="master")send('sequence-master-pitch',{value:sequence.masterPitch});
 else syncSequenceConfig(indexMap);
 if(deferSave||seqRunning){renderSequenceSavedStatus();deferSequenceSave();}else persistSequence();
}
function assignStepPatch(i,requested,fromPane=false){
 const step=sequence.steps[i];if(!step)return;
 if(requested!=='random'&&!validFixedPatch(requested))return;
 if(requested!=='random'&&!specialStep(requested)&&!ensureCapacityFor(patchForVoice(requested)))return;
 if(fromPane&&step.patch==='random'&&!specialStep(requested)){
  editStepSettings(i,other=>other.patch==='random'?{fixedPatch:requested}:{patch:requested,fixedPatch:undefined});
 }else{
  editStepSettings(i,{patch:requested,resumePatch:undefined,fixedPatch:requested==='random'?(step.patch==='random'?step.fixedPatch:step.patch):undefined,...(step.patch==='mute'||step.patch==='open'?{playMode:undefined}:{})});
 }
 if(specialStep(requested)){
   if(seqSelected>=0&&i===seqSelected){renderSelectedStepStatus();}
  renderNoteStatus();return;
 }
 if(requested==='random'){selectSequenceStep(i,false,false,true);return;}
 return auditionStepPatch(i,requested);
}
function auditionStepPatch(i,requested){
 // Selecting an already assigned patch must always trigger it, and a
 // selected entry in a random group's full list previews that exact voice.
 const voice=requested;
 if(!ensureCapacityFor(patchForVoice(voice)))return;
 const patch=stepPatchFor(i,voice);if(!patch)return;
 finishSliderEdit();
 if(!selectedStepIndices().includes(i)){seqMulti=null;seqRange=null;seqAnchor=i;}
 seqSelected=i;
 if(sequence.steps[i].patch==='random')for(const j of editStepIndices(i))if(sequence.steps[j].patch==='random')seqRandomVoices.set(j,voice);
 updateStepSelectionUI();renderNoteStatus();
 stepPreviewIndex=i;seqAuditionVoice=voice??null;
 if(seqRunning){
  // A patch choice is never a seek (fixed, random, or paused). It is
  // heard at the next natural occurrence of the step. A paused audition
  // may sound immediately, but cannot alter the held transport cursor.
  if(seqPaused){
   if(ctx?.state!=='running')ctx?.resume().catch(()=>{});
   send('sequence-paused-audition',{id:seqId,index:i,voice,patch:wireSequencePatch(normalizePreset(patch))});
  }
  return;
 }
 // Start/resume inside the list button's real click gesture. An already
 // running source uses the same atomic DSP start command. The step's patch
 // is auditioned without loading it into the Matrix.
 if(!running)return startPlayback('matrix',{patch:normalizePreset(patch),index:i});
 if(ctx?.state!=='running')ctx?.resume().catch(()=>{});
 matrixPlaying=true;
 send('matrix-start',{patch:normalizePreset(patch),id:matrixSourceId=++sourceId,stepVolume:sequence.steps[i].volume??1});
 transport();
}

// Sequence performance contains only transport controls.
function sequencePerformanceSnapshot(){
 return {tempo:sequence.tempo,masterPitch:sequence.masterPitch,mode:sequence.mode,playMode:sequence.playMode};
}
function normalizeSequencePerformance(raw){
 const out=readPerformanceData(raw);
 for(const [k,c] of [['tempo',config.sequenceTempo],['masterPitch',config.sequenceMasterPitch]])if(Number.isFinite(out[k]))out[k]=configuredValue(out[k],c);
 if(out.mode!==undefined&&!seqModes.includes(out.mode))out.mode='forward';
 return out;
}
function sequenceArrangement(){
 return {performanceData:sequencePerformanceSnapshot(),steps:clone(sequence.steps)};
}
function beginSequenceChange(id=null){
 finishSliderEdit();
 if(id!==null&&sequenceGesture===id)return;
 sequenceGesture=id;
 const match=typeof id==='string'&&/^(pitch|assignment):(\d+)$/.exec(id);
 if(match){const i=Number(match[2]),field=match[1]==='pitch'?'pitch':'patch';pushSequenceUndo({stepEdit:{i,field,value:sequence.steps[i][field]}});}
 else if(id==='tempo'||id==='masterPitch')pushSequenceUndo({fieldEdit:{field:id,value:sequence[id]}});
 else pushSequenceUndo({arrangement:sequenceArrangement(),checkedRows:[...selectedRows],keepRows:true});
 renderSequenceHistory();
}
function finishSequenceChange(){sequenceGesture=null;if(seqRunning)deferSequenceSave();else persistSequence();}
function wireSequenceGesture(el,id){

 for(const event of ['change','pointerup','pointercancel','blur'])el.addEventListener(event,finishSequenceChange);
}
function sequenceSnapshot(){
 return sequenceArrangement();
}
function sequenceEditDirty(){
 return editStatus('sequence',()=>{
  const active=savedSequences.find(item=>item._id===$('saved-sequences')?.value);
  return !!active&&!!sequence&&!sameData(encodeSequenceRecord(sequenceSnapshot()),encodeSequenceRecord(active.sequence));
 }).dirty;
}
function activeNamedSequence(){return savedSequences.find(item=>item._id===$('saved-sequences')?.value);}
function renderSequenceSavedStatus(name=activeNamedSequence()?.name){
 if(visibleConsole('sequencer-panel'))setPickerLabel($('sequence-more-toggle'),name,!!name&&sequenceEditDirty());
}
function renderSavedSequences(){
 const picker=$('saved-sequences');
 if(!savedSequences.some(x=>x._id===picker.value))picker.value='';
 const active=savedSequences.find(x=>x._id===picker.value);
 $('save-sequence').title=active?'Overwrite '+active.name:'Save and name this sequence';
 if(!projectSaveBusy&&!projectSwitchBusy)try{localStorage.setItem(selectedSequenceKey,picker.value);}catch{}
 if(!visibleConsole('sequencer-panel'))return;
 renderSequenceSavedStatus(active?.name);
 $('saved-sequence-heading').textContent='Saved sequences ('+savedSequences.length+') · newest first';
 if(!seqMore)return;
 const sorted=newestFirst(savedSequences,item=>item.createdAt);
 const choices=sorted.map(item=>[item._id,item.name]);
 managedLists.get('saved-sequence-list').render(choices,picker.value||null,name=>void runLibraryAction('Open','sequence',async()=>{
  loadSavedSequence(name);await flushLibraryEditor();
 }));
}
function sequenceLibraryUndo(){
 return {kind:'sequence',entry:{saved:clone(savedSequences),selectedSequence:$('saved-sequences').value}};
}
function savedSequenceRecords(items){
 return storageLibrary([...items.map(item=>({...item,sequence:encodeSequenceRecord(item.sequence)})),...unsupportedSequences]);
}
async function commitEditorLibrary({patches=presets,sequences=savedSequences,arrangement=sequence,
 patchId=workingPresetId,pickedPatch=selectedPreset,baseline=patchEditBaseline,sequenceId=$('saved-sequences').value,
 undo=null,resetRedo=!!undo,resyncArrangement=false,importedNames=null}){
 const patchesChanged=patches!==presets,sequencesChanged=sequences!==savedSequences,arrangementChanged=arrangement!==sequence;
 const previousSequenceId=$('saved-sequences').value;
 const writes=[];
 if(patchesChanged)writes.push([presetKey,storageLibrary([...patches,...unsupportedPresets])]);
 if(sequencesChanged)writes.push([savedSequencesKey,savedSequenceRecords(sequences)]);
 if(arrangementChanged)writes.push([draftSequenceKey,draftSequenceRecord(arrangement)]);
 if(patchId!==workingPresetId||baseline!==patchEditBaseline)writes.push([stateKey,editorState(patchId,baseline)]);
 const project=activeProjectWorkspace(),catalog=project?._summary;
 let metadata=catalog;
 if(catalog&&(patchesChanged||sequencesChanged||importedNames)){
  const changedItems=[...(patchesChanged?patches:[]),...(sequencesChanged?sequences:[])];
  const additions=changedItems.filter(item=>!Object.hasOwn(catalog.objects,item._id));
  if(additions.length||importedNames){
   const objects={...catalog.objects,...importedNames};
   for(const item of additions)objects[item._id]=item.name;
   metadata={...catalog,objects};writes.push([projectRowKey(project),metadata]);
  }
 }
 const redoChanged=resetRedo&&historyKinds.some(kind=>redoLogs[kind].length);
 if(redoChanged)writes.push([redoKey,{patch:[],sequence:[],project:[]}]);
 const stack=undo?.kind==='patch'?history:sequenceHistory;
 const entry=undo&&{...undo.entry,undoOrder:undoSerial+1};
 if((writes.length||entry)&&!await storage.commit(writes,[],entry&&{kind:undo.kind,entries:[...stack,entry]}))
  throw Error('Could not commit browser storage.');
 if(project&&metadata!==catalog)project._summary=metadata;
 if(entry){undoSerial++;stack.push(entry);}
 if(redoChanged)discardRedoEntries();
 if(patchId!==workingPresetId||patchesChanged&&(patches.find(p=>p._id===patchId)??null)!==activeNamedPatch())resetEditStatus('patch');
 if(arrangementChanged||sequenceId!==previousSequenceId||sequencesChanged&&
   sequences.find(item=>item._id===sequenceId)!==savedSequences.find(item=>item._id===previousSequenceId))resetEditStatus('sequence');
 presets=patches;savedSequences=sequences;workingPresetId=patchId;selectedPreset=pickedPatch;patchEditBaseline=baseline;
 $('saved-sequences').value=sequenceId;
 if(arrangementChanged)applyLibraryArrangement(arrangement);
 const refreshArrangement=arrangementChanged||resyncArrangement;
 if(patchesChanged)renderPresets(!refreshArrangement);
 if(refreshArrangement)syncSequenceArrangement(true);
 if(patchesChanged||sequencesChanged)syncActiveProjectLibraries();
 renderSavedSequences();renderSequenceHistory();updateBack();
 return true;
}
async function renameLibraryItem(kind,item,adapter){
 const previous=item.name;
 const requested=await nameDialog.open({title:'Rename '+kind,initial:previous,action:'Rename',validate:n=>nameValidation(n,previous)});
 if(requested===null)return false;if(requested===previous)return true;
 const name=await reserveChosenName(requested,previous);
 if(!name)return false;
 const {project,metadata}=adapter.renameCatalog(item,name);
 await commitProjectCatalog([[projectRowKey(project),metadata]]);
 project._summary=metadata;
 item.name=name;
 adapter.refreshName?.(project,item);
 return true;
}
async function copyLibraryItems(items,adapter){
 if(!items.length)return false;
 const names=await generatedNames(items.length);
 if(!names)return false;
 const copies=[];
 for(const [i,item] of items.entries())copies.push(await adapter.copy(item,names[i]));
 return adapter.addCopies(copies);
}
async function exportArchive(getPayload){
 const payload=await getPayload();
 if(!payload)return false;
 await downloadArchive(payload.filename,payload.data);
 return true;
}
function libraryActions(kind,render,workspaceExport){
 const adapter=libraryAdapters[kind],plural=adapter.plural;
 const key=adapter.key,items=()=>adapter.items(),pick=keys=>{const selected=new Set(keys);return items().filter(item=>selected.has(key(item)));};
 const run=(operation,perform)=>runLibraryAction(operation,kind,perform);
 return {
  availableKeys:()=>items().map(key),render,hasItems:()=>items().length>0,
  rename:id=>run('Rename',()=>{const [item]=pick([id]);return item&&renameLibraryItem(kind,item,adapter);}),
  duplicate:keys=>run('Copy',()=>copyLibraryItems(pick(keys),adapter)),
  delete:keys=>run('Delete',async()=>{
   const selected=pick(keys);if(!selected.length)return false;
   const {detail,remove}=adapter.deletion(selected),names=selected.map(p=>p.name);
   return approve('Delete '+names.length+' saved '+(names.length===1?kind:plural)+'?\n\n'+names.join('\n')+detail)&&await remove();
  }),
  exportSelected:keys=>run('Export',()=>exportArchive(()=>adapter.export(keys))),
  exportAll:()=>run('Export',()=>exportArchive(()=>adapter.export(null))),
  exportCurrent:workspaceExport?()=>run('Export',()=>exportArchive(workspaceExport)):undefined,
  import:()=>$(kind+'-file').click()
 };
}
function persistSavedSequences(){
 try{storage.write(savedSequencesKey,savedSequenceRecords(savedSequences));storage.syncUndo('sequence',sequenceHistory);syncActiveProjectLibraries()}catch{error('Could not save sequences to browser storage.')}
 renderSavedSequences();
}
function activeProjectWorkspace(){return projects.find(p=>p._id===activeProjectId);}
function objectLabel(id){return activeProjectWorkspace()?._summary?.objects[id];}
function savedProjects(keys=null){
 const selected=keys&&new Set(keys);
 return projects.filter(p=>p._saved&&(!selected||selected.has(p._id)));
}
function projectEntry(data,saved=true){return {...data,_id:newCodename(),_saved:saved,_order:nextProjectOrder++};}
function projectRowKey(p){return projectRecordPrefix+p._id;}
function placeholder(id,meta){return {name:meta.name,createdAt:meta.createdAt,_id:id,_saved:meta.saved,_order:meta.order,_file:meta.file,_summary:meta,_unloaded:true};}
async function hydrateProject(p){
 if(!p?._unloaded)return p;
 const data=readProjectArchive(await archiveIO.read(p._file),p._summary.objects);
 Object.assign(p,data);delete p._unloaded;return p;
}
function unloadProject(p){
 if(!p?._file||p._unloaded||p._id===activeProjectId)return;
 const light=placeholder(p._id,p._summary);
 for(const key of Object.keys(p))delete p[key];Object.assign(p,light);
}
function readProjectCatalog(data){
 const header=data.get(projectManifestKey),entries=[];
 if(header&&header.version!==projectManifestVersion)throw Error('Stored project index uses an incompatible format.');
 for(const [key,meta] of data){
  if(!key.startsWith(projectRecordPrefix))continue;
  if(!header||!meta||typeof meta.saved!=='boolean'||!Number.isSafeInteger(meta.order)||
     !(typeof meta.name==='string'||!meta.saved&&meta.name===null)||
     typeof meta.file!=='string'||typeof meta.hasDraftProject!=='boolean'||!Array.isArray(meta.listed)||!meta.objects||typeof meta.objects!=='object'||
     !Number.isSafeInteger(meta.patchCount)||!Number.isSafeInteger(meta.sequenceCount))throw Error('Invalid stored project entry.');
  entries.push(placeholder(key.slice(projectRecordPrefix.length),meta));
 }
 if(!header)return null;
 if(!entries.some(p=>p._id===header.active))throw Error('Active project is missing from index.');
 entries.sort((a,b)=>a._order-b._order);
 return {active:header.active,entries};
}
function cleanProjectArchive(file){
 if(file)return archiveIO.remove(file).catch(e=>error('Project archive cleanup failed: '+e.message));
}
async function commitProjectCatalog(writes,removed=[]){
 if(!await storage.commit(writes,removed.map(projectRowKey)))throw Error('Could not commit project catalog.');
 await Promise.all(removed.map(p=>cleanProjectArchive(p._file)));
}
// Store new archives before committing just the changed catalog keys.
async function persistProjectCatalog(changed=[],{verify=false,prepare}={}){
 const fresh=new Map(),writes=new Map(),previous=storage.read(projectManifestKey,null);
 if(previous?.active!==activeProjectId)writes.set(projectManifestKey,{version:projectManifestVersion,active:activeProjectId});
 try{
  for(const p of changed){
   await hydrateProject(p);
   const {file}=await archiveIO.store(projectPayload(p),verify);
   const meta={...summarizeProject(p,file),saved:p._saved,order:p._order};
   fresh.set(p,meta);writes.set(projectRowKey(p),meta);
  }
  prepare?.();
  await commitProjectCatalog(writes);
 }catch(e){
  await Promise.all([...fresh.values()].map(meta=>cleanProjectArchive(meta.file)));
  throw e;
 }
 const obsolete=[];
 for(const [p,meta] of fresh){
  if(p._file)obsolete.push(p._file);
  p._file=meta.file;p._summary=meta;delete p._libraryDirty;delete p._objectNames;
  if(!projectSwitchBusy)unloadProject(p);
 }
 await Promise.all(obsolete.map(cleanProjectArchive));
}
// Saved library items are replaced, not mutated. Snapshot array membership
// without serializing entire patch/sequence records.
function projectLibraries(){return {patches:[...presets],sequences:[...savedSequences],unsupportedPatches:[...unsupportedPresets],unsupportedSequences:[...unsupportedSequences]};}
function sameData(a,b){
 if(Object.is(a,b))return true;
 if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
 const k=Object.keys(a);return k.length===Object.keys(b).length&&k.every(key=>Object.hasOwn(b,key)&&sameData(a[key],b[key]));
}
function savedProjectLibraries(p){return {patches:p.patches,sequences:p.sequences,unsupportedPatches:p.unsupportedPatches??[],unsupportedSequences:p.unsupportedSequences??[]};}
function stageProjectLibraries(p){
 const workingLibraries=projectLibraries();
 if(!p._saved){Object.assign(p,workingLibraries);delete p.draftProject;}
 else if(sameData(workingLibraries,savedProjectLibraries(p)))delete p.draftProject;
 else p.draftProject=workingLibraries;
}
function syncActiveProjectLibraries(){
 if(!projectsReady||projectSwitchBusy||projectSaveBusy)return;
 const p=activeProjectWorkspace();if(!p)return;
 const was=p.draftProject??savedProjectLibraries(p);stageProjectLibraries(p);if(!sameData(was,p.draftProject??savedProjectLibraries(p)))p._libraryDirty=true;if(activePalette==='projects-palette')renderProjects();
}
function renderProjects(){
 if(!projectsReady||!$('project-list')||!visibleConsole('projects-palette'))return;
 const p=activeProjectWorkspace();
 const label=item=>pickerLabel(item.name,!item._saved||(item._unloaded?item._summary.hasDraftProject:!!item.draftProject)||
  liveEditStatuses.get(item._id)?.dirty);
 const choices=projects.map(item=>{
  return [item._id,label(item),item.name??'Unsaved'];
 });
 managedLists.get('project-list').render(choices,activeProjectId,id=>void runLibraryAction('Open','project',()=>loadProject(id)),projectSwitchBusy||projectSaveBusy);
 const data=p?.draftProject??p;
 $('project-status').textContent=projectSaveBusy?'Saving project…':projectSwitchBusy?'Switching project…':p?label(p)+' · '+data.patches.length+' patches · '+data.sequences.length+' sequences':'No active project';
 const control=consoleSaves.get('project');control?.setEnabled(!projectSwitchBusy&&!projectSaveBusy);control?.setTitle(p?._saved?'Overwrite '+p.name:p?.name?'Save '+p.name:'Save and name this project');
}
function projectEditorSnapshot(state=editorState(),draftSequence=draftSequenceRecord(sequence).draftSequence){
 return {state,draftSequence,selectedSequence:$('saved-sequences').value,history,sequenceHistory,projectHistory,patchRedo,sequenceRedo,projectRedo};
}
function captureProjectWorkspace(p,commit=false){
 // Keep the draft project library distinct from the saved library in the archive.
 persistState();persistSequence(false);
 const oldLibrary=p.draftProject??savedProjectLibraries(p),hadDraftProject=!!p.draftProject;
 if(commit){Object.assign(p,projectLibraries());delete p.draftProject;}else stageProjectLibraries(p);
 const libraryChanged=hadDraftProject!==!!p.draftProject||!sameData(oldLibrary,p.draftProject??savedProjectLibraries(p));
 const workspace=projectEditorSnapshot(storage.read(stateKey,null),storage.read(draftSequenceKey,null)?.draftSequence??null);
 const changed=!sameData(p.workspace,workspace);
 if(changed)p.workspace={...workspace,state:structuredClone(workspace.state),draftSequence:structuredClone(workspace.draftSequence),
  history:[...history],sequenceHistory:[...sequenceHistory],projectHistory:[...projectHistory],
  patchRedo:[...patchRedo],sequenceRedo:[...sequenceRedo],projectRedo:[...projectRedo]};
 return libraryChanged||changed||p._libraryDirty||!p._file;
}
async function saveProject(forceNew=false,requestedName=null){
 if(!projectsReady||projectSwitchBusy||projectSaveBusy)return false;
 projectSaveBusy=true;renderProjects();
 const started=performance.now(),timing={operation:'save'},mark=stage=>{timing[stage]=+(performance.now()-started).toFixed(1);};
 const old=activeProjectWorkspace(),oldId=activeProjectId;
 lockProjectUI(true);
 let target=old,created=false,previous=null;
 try{
  await new Promise(resolve=>setTimeout(resolve,0));
  stopEnvelopeGestures();stopSequenceNumberControls();sequenceGesture=null;
  if(forceNew||!old._saved){
   const assigned=await saveNames(requestedName??(forceNew?null:old.name));if(!assigned)return false;
   if(old._saved){target=projectEntry({...projectRecord(assigned[0]),_objectNames:projectObjectNames(old)});created=true;}
   else{previous={...target};target.name=assigned[0];target._saved=true;target._order=nextProjectOrder++;}
  }
  previous??={...target};
  const changed=[];if(created&&captureProjectWorkspace(old))changed.push(old);
  if(captureProjectWorkspace(target,true)||!previous._saved)changed.push(target);mark('capture');
  if(created)projects.push(target);
  activeProjectId=target._id;
  await persistProjectCatalog(changed);mark('commit');
  resetEditStatus('project',false);
  if(!previous._saved){projects=projects.filter(p=>p!==target);projects.push(target);}
  return target.name;
 }catch(e){
  if(created)projects=projects.filter(p=>p!==target);
  else if(previous){for(const key of Object.keys(target))delete target[key];Object.assign(target,previous);}
  activeProjectId=oldId;
  error('Project save failed: '+e.message);return false;
 }
 finally{projectSaveBusy=false;lockProjectUI(false);mark('total');projectTimings.push(timing);if(projectTimings.length>50)projectTimings.shift();console.info('Pin Synth project save',timing);renderProjects();}
}
function restoreProjectWorkspace(p,staged){
 const state=p.workspace?.state,draftSequence=p.workspace?.draftSequence,sequenceItem=staged.sequences[0];
 const arrangement=draftSequence??sequenceItem?.sequence;
 const draftPatch=validPreset(state?.draftPatch)?state.draftPatch:null,patch=draftPatch??staged.patches[0];
 const target=patch?patchTopology(patch):startingTopology;
 clearStepSelection();endPinSolo();closeSavedPatchList();closeSequenceMenu();closeStepPane();
 clearGlobalEnvelopeFields();selectedRows.clear();seqRowOperation=null;seqRandomVoices.clear();seqLastRandomVoices.clear();seqRenderedPatches.clear();seqSentLibrary=null;
 pinClipboard=null;pinEnvelopeClipboard=null;stepClipboard=[];newRandomMode=false;templateGesture=null;lastEnvelopeSelection=null;
 presets=staged.patches;savedSequences=staged.sequences;
 unsupportedPresets=clone((p.draftProject??p).unsupportedPatches??[]);unsupportedSequences=clone((p.draftProject??p).unsupportedSequences??[]);
 if(!sameTopology(target,topology))resizeWorkingTopology(target.audioCount,target.lfoCount);
 randomTemplates=state?.randomTemplates?clone(state.randomTemplates):{amp:{all:{},pins:{}},freq:{all:{},pins:{}}};
 pinMemory.clear();envelopeSettings.clear();
 for(const [k,m] of state?.memory??[])if(validPinKey(k))pinMemory.set(k,clone(m));
 const patchId=state&&Object.hasOwn(state,'workingPresetId')?state.workingPresetId:draftPatch?null:patch?._id??null;
 selectedPreset=presets.find(x=>x._id===patchId)??null;
 workingPresetId=selectedPreset?._id??null;
 readProjectSettings(state);
 sequence={tempo:config.sequenceTempo.default,masterPitch:config.sequenceMasterPitch.default,mode:'forward',playMode:'loop',steps:[]};
 if(patch)restorePreset(patch,false,false,false,true);else{resetPatch();applyEditorSelection();updatePins();updateFrequencyUI();}
 patchEditBaseline=state?.patchEditBaseline??patchSignature(currentPreset());
 if(arrangement){
  restoreSequenceArrangement(arrangement,null,true);
 }else{rebuildSequenceRows();renderSequenceSettings();}
 $('saved-sequences').value=p.workspace?.selectedSequence??(draftSequence?'':sequenceItem?._id??'');
 // History IDs are local to the project. Reset the previous journal's
 // prefix instead of rewriting every history entry with a new ID.
 for(const kind of historyKinds)storage.resetUndo(kind);
 history=(p.workspace?.history??[]).map(e=>({...e}));
 sequenceHistory=(p.workspace?.sequenceHistory??[]).map(e=>({...e}));
 projectHistory=(p.workspace?.projectHistory??[]).map(e=>({...e}));
 const logs=undoLogs();
 for(const kind of historyKinds){
  for(const e of logs[kind])undoSerial=Math.max(undoSerial,e.undoOrder??0);
  redoLogs[kind].length=0;
  for(const e of p.workspace?.[kind+'Redo']??[]){redoLogs[kind].push({...e});redoSerial=Math.max(redoSerial,e.redoOrder??0);}
 }
 resetEditStatus('patch');resetEditStatus('sequence');
 persistRedo();
 renderPresets(false);renderSavedSequences();renderSequenceHistory();updateBack();renderOutput();renderSequenceTransport();transport();
}
function restoreProjectEditor(p){
 const library=p.draftProject??p;
 restoreProjectWorkspace(p,{patches:library.patches.slice(),sequences:library.sequences.slice()});
 persistPresets();persistSavedSequences();persistState();persistSequence(false);
}
async function loadProject(id,incoming=null){
 if(projectSwitchBusy||projectSaveBusy)return false;
 if(id===activeProjectId)return true;
 const next=incoming??projects.find(p=>p._id===id);if(!next)return false;
 projectSwitchBusy=true;renderProjects();lockProjectUI(true);
 const old=activeProjectWorkspace();let switching=false;
 const started=performance.now(),timing={project:next.name},mark=stage=>{timing[stage]=+(performance.now()-started).toFixed(1);};
 try{
  await new Promise(resolve=>setTimeout(resolve,0));
  await hydrateProject(next);mark('stage');
  stopEnvelopeGestures();stopSequenceNumberControls();sequenceGesture=null;
  await shutdownForEdit();const outgoingChanged=old&&captureProjectWorkspace(old);mark('captureOutgoing');
  // Save outgoing data and index while the outgoing editor is still active.
  await persistProjectCatalog(outgoingChanged?[old]:[]);mark('writeOutgoing');
  switching=true;storage.hold();restoreProjectEditor(next);activeProjectId=id;mark('restore');
  await persistProjectCatalog(incoming?[next]:[]);
  if(incoming)projects.push(next);
  if(old)unloadProject(old);mark('commit');return true;
 }catch(e){
  if(switching&&old){try{
   await hydrateProject(old);activeProjectId=old._id;restoreProjectEditor(old);await persistProjectCatalog([old]);
  }catch(rollback){storage.write(projectManifestKey+':recovery',projectPayload(old));error('Project rollback failed; previous project retained in recovery storage: '+rollback.message);}}
  console.error('Pin Synth project switch failed',e);error('Project switch failed: '+e.message);return false;
 }
 finally{storage.release();projectSwitchBusy=false;lockProjectUI(false);mark('total');projectTimings.push(timing);if(projectTimings.length>50)projectTimings.shift();console.info('Pin Synth project load',timing);renderSavedSequences();renderProjects();}
}

async function createProject(){
 return runLibraryAction('Create','project',async()=>{
  const assigned=await generatedNames();if(!assigned)return false;
  const p=projectEntry(projectRecord(assigned[0]));await addProjects([p]);
  return loadProject(p._id);
 });
}
async function copyProject(p,name){
 await hydrateProject(p);
 try{
  if(p===activeProjectWorkspace())captureProjectWorkspace(p);
  return projectEntry({...clone(projectPayload(p)),_objectNames:projectObjectNames(p),name,createdAt:Date.now()});
 }finally{unloadProject(p);}
}
async function addProjects(entries){
 await persistProjectCatalog(entries);
 projects.push(...entries);renderProjects();return true;
}
function projectDeletion(selected){
 const active=activeProjectWorkspace(),keepsOpen=selected.includes(active);
 return {detail:keepsOpen?'\n\n'+active.name+' will stay open as an unsaved project.':'',async remove(){
  const removed=selected.filter(p=>p!==active),draft=keepsOpen?{...active._summary,saved:false}:null;
  if(draft){persistState();persistSequence(false);}
  await commitProjectCatalog(draft?[[projectRowKey(active),draft]]:[],removed);
  if(draft){active._saved=false;active._summary=draft;}
  const deleted=new Set(removed);
  projects=projects.filter(p=>!deleted.has(p));for(const p of removed)liveEditStatuses.delete(p._id);return true;
 }};
}
function projectExportFilename(name){
 return name+'.project.msgpack';
}
function exportProjectWorkspace(){
 const active=activeProjectWorkspace();
 const snapshot={...active,name:active._saved?active.name:null,workspace:projectEditorSnapshot()};
 stageProjectLibraries(snapshot);
 return {filename:projectExportFilename(active.name??'Draft project'),data:projectExport([snapshot])};
}
async function projectExportPayload(keys){
 const entries=savedProjects(keys);
 if(!entries.length)return null;
 try{
  const active=activeProjectWorkspace();
  const filename=entries.length===1?projectExportFilename(entries[0].name):'Pin-Synth-projects.msgpack';
  for(const p of entries)await hydrateProject(p);
  return {filename,data:projectExport(entries.map(p=>{
   if(p!==active)return p;
   const snapshot={...p,workspace:projectEditorSnapshot()};stageProjectLibraries(snapshot);return snapshot;
  }))};
 }finally{for(const p of entries)unloadProject(p);renderProjects();}
}
async function importProjects(file){
 const incoming=await archiveIO.decodeProjects(file);
 if(incoming[0].name===null){
  const draft=projectEntry(identifyProject(incoming[0]),false);
  return loadProject(draft._id,draft);
 }
 const existing=savedProjects(),active=activeProjectWorkspace();
 const plan=importReplacementPlan(incoming,existing,p=>p),seen=new Set(),batchCopies=[];
 for(const p of incoming){
  if(plan.replaced.has(p))continue;
  const name=p.name.toLowerCase();
  if(seen.has(name))batchCopies.push(p);else seen.add(name);
 }
 const detail=active._saved&&[...plan.replaced.values()].includes(active.name)?'\n\nOverwriting the open project replaces its workspace.':'';
 const names=incoming.flatMap(p=>[p.name,...projectLibraryNames(p)]);
 const resolution=await resolveLibraryImport([{kind:'Project',plan,batchCopies}],names,detail);
 if(!resolution)return false;
 const replaced=new Map(),existingByName=new Map(existing.map(p=>[p.name,p])),added=[];
 const entries=incoming.map(p=>{
  const name=plan.names.get(p);
  const target=resolution.overwrite&&plan.replaced.has(p)&&existingByName.get(name);
  const data=identifyProject({...p,name});
  if(!target){const next=projectEntry(data);added.push(next);return next;}
  const next={...data,_id:target._id,_saved:true,_order:target._order,_file:target._file};
  replaced.set(target,next);
  return next;
 });
 const replacement=replaced.get(active);
 let restoring=false;
 if(replacement){await shutdownForEdit();captureProjectWorkspace(active);projectSaveBusy=true;}
 try{
  await persistProjectCatalog(entries,{prepare:replacement?()=>{
   restoring=true;storage.hold();restoreProjectEditor(replacement);
  }:undefined});
  projects=projects.map(p=>replaced.get(p)??p).concat(added);
  for(const target of replaced.keys())liveEditStatuses.delete(target._id);
  return true;
 }catch(e){
  if(restoring)restoreProjectEditor(active);
  throw e;
 }finally{
  if(replacement){storage.release();projectSaveBusy=false;renderSavedSequences();}
  renderProjects();
 }
}

const libraryAdapters={
 patch:{
  plural:'patches',items:()=>presets,key:patchVoice,
  renameCatalog:renameEditorCatalog,refreshName:refreshEditorName,copy:(p,name)=>({...clone(p),_id:newCodename(),name}),
  async addCopies(copies){
   await commitEditorLibrary({patches:[...copies,...presets],resetRedo:true});
   showSavedPatchName(copies.map(p=>p.name).join(', '));return true;
  },
  deletion:patchDeletion,export:keys=>catalogExport(patchBundle,'patches',keys)
 },
 sequence:{
  plural:'sequences',items:()=>savedSequences,key:item=>item._id,
  renameCatalog:renameEditorCatalog,refreshName:refreshEditorName,copy:(item,name)=>({...clone(item),_id:newCodename(),name,createdAt:Date.now()}),
  addCopies:copies=>commitEditorLibrary({sequences:[...savedSequences,...copies],undo:sequenceLibraryUndo()}),
  deletion:items=>({detail:'\n\nThe current editor and playback will not change.',
   remove:()=>commitEditorLibrary({sequences:savedSequences.filter(item=>!items.includes(item)),undo:sequenceLibraryUndo()})}),
  export:keys=>catalogExport(sequenceBundle,'sequences',keys)
 },
 project:{
  plural:'projects',items:savedProjects,key:p=>p._id,renameCatalog:(project,name)=>({project,metadata:{...project._summary,name}}),copy:copyProject,addCopies:addProjects,
  deletion:projectDeletion,export:projectExportPayload
 }
};

function renameEditorCatalog(item,name){
 const project=activeProjectWorkspace();
 const metadata={...project._summary,objects:{...project._summary.objects,[item._id]:name}};
 return {project,metadata};
}
function refreshEditorName(project,item){
 for(const library of [project,project.draftProject].filter(Boolean))for(const entry of [...library.patches,...library.sequences])
  if(entry._id===item._id)entry.name=item.name;
 if(selectedPreset?._id===item._id)selectedPreset.name=item.name;
 if(!$('saved-patch-pane').hidden)renderSavedPatchList();
 updateSaveButton();renderSavedSequences();renderSequenceAssignments();
 if(stepPaneIndex>=0)renderStepPane();
 renderNoteStatus();
}

function initializeProjectCatalog(){
 projects=[projectEntry(projectRecord(null),false),projectEntry(identifyProject(factoryDemoProject()))];activeProjectId=projects[0]._id;
}
async function setupProjects(catalog){
 if(catalog){
  projects=catalog.entries;activeProjectId=catalog.active;
  nextProjectOrder=projects.at(-1)._order+1;
  await hydrateProject(activeProjectWorkspace());
 }else {
  initializeProjectCatalog();
  captureProjectWorkspace(activeProjectWorkspace());
  await persistProjectCatalog(projects,{verify:true});
 }
 projectsReady=true;
 mountPowerList('project-list','project-search',{
  ...libraryActions('project',renderProjects,exportProjectWorkspace),create:createProject,createLabel:'New project',busy:()=>projectSwitchBusy||projectSaveBusy
 });
 wireFileExchange('project',importProjects);
 syncActiveProjectLibraries();renderProjects();
}
function renderSequenceHistory(){
 const btn=$('sequence-undo');btn.disabled=sequenceHistory.length===0;
 btn.title='Undo sequencer change ('+sequenceHistory.length+')';updateRedoButtons();refreshOpenDrawer();
}
async function saveSequence(forceNew=false,requestedName=null){
 stopSequenceNumberControls();finishSliderEdit();sequenceGesture=null;
 const picker=$('saved-sequences'),active=savedSequences.find(item=>item._id===picker.value);
 const snapshot=encodeSequenceRecord(sequenceSnapshot());
 // Save commits to the active name. Save As always creates an independent
 // library entry, even when its content is identical to the original.
 if(!forceNew&&active&&sameData(encodeSequenceRecord(active.sequence),snapshot)){resetEditStatus('sequence',false);renderSavedSequences();return active.name;}
 const assigned=!forceNew&&active?[active.name]:await saveNames(requestedName);if(!assigned)return false;
 const name=assigned[0];
 const entry={_id:!forceNew&&active?active._id:newCodename(),name,createdAt:!forceNew&&active?active.createdAt:Date.now(),sequence:snapshot};
 const sequences=!forceNew&&active?savedSequences.map(item=>item===active?entry:item):[...savedSequences,entry];
 await commitEditorLibrary({sequences,sequenceId:entry._id,undo:sequenceLibraryUndo()});
 resetEditStatus('sequence',false);renderSequenceSavedStatus(name);return name;
}
function normalizeSequenceSteps(steps,saved=new Set(presets.map(patchVoice))){
 const named=new Map(presets.map(p=>[patchVoice(p),p]));
 return steps.map(step=>{
  const next={pitch:Number.isFinite(step?.pitch)?configuredValue(step.pitch,config.sequencePitch):config.sequencePitch.default,patch:patchAssignment(step?.patch)?step.patch:'none'};
  if(validFixedPatch(step?.fixedPatch,saved))next.fixedPatch=step.fixedPatch;
  if(Array.isArray(step?.randomGroup)&&step.randomGroup.length){next.randomGroup=[...new Set(step.randomGroup)];}
  if(step?.randomPitch===true)next.randomPitch=true;
  if(['solo','mute'].includes(step?.playMode))next.playMode=step.playMode;
  if(validFixedPatch(step?.resumePatch,saved)||step?.resumePatch==='random'||step?.resumePatch?.startsWith('saved:'))next.resumePatch=step.resumePatch;
  // Pre-release purge: drop Solo where it is not available (Open, No patch, Current, Mute without a patch).
  if(next.playMode==='solo'&&!soloAvailable(next,saved))delete next.playMode;
  if(Number.isFinite(step?.volume)&&step.volume!==1)next.volume=configuredValue(step.volume,config.sequenceStepVolume);
  cleanStepAssignments(next,saved);
  namedStepCopy(next,named.get(next.patch));return next;
 });
}
function renderDeleteSteps(count=selectedStepIndices().length){
 const b=$('sequence-delete-steps');if(!b)return;
 b.hidden=count===0;b.disabled=!count||seqStarting||!!seqRowOperation;
}
function renderRowActions(){
 if(!visibleConsole('sequencer-panel'))return;
 renderDeleteSteps();
 const count=sequence.steps.length;
 $('sequence-step-count').textContent=count+' '+(count===1?'step':'steps')+(selectedRows.size?' · '+selectedRows.size+' selected':'');
 $('sequence-row-actions').classList.toggle('has-selection',selectedRows.size>0);
 // $('sequencer-panel').classList.toggle('empty-sequence',count===0);
 $('sequencer-panel').classList.toggle('row-targeting',!!seqRowOperation);
 for(let i=0;i<seqRowElements.length;i++){
  const selected=selectedRows.has(i*sequenceRowSize);
  if(seqRowChecks[i].checked!==selected)seqRowChecks[i].checked=selected;
  if(seqRowElements[i].classList.contains?.('row-selected')!==selected)seqRowElements[i].classList.toggle('row-selected',selected);
 }
 for(const id of ['sequence-duplicate','sequence-delete-rows','sequence-clear-rows','sequence-copy','sequence-move']){
  const b=$(id);b.disabled=!selectedRows.size||seqStarting||!!seqRowOperation;b.classList.toggle('ready',!b.disabled);
 }
 $('sequence-clear').disabled=!count||seqStarting||!!seqRowOperation;
 $('sequence-add-row').disabled=seqStarting||!!seqRowOperation;
 $('sequence-target-end').hidden=$('sequence-target-cancel').hidden=!seqRowOperation;
 const hint=$('row-edit-hint');hint.hidden=!seqRowOperation;
 hint.textContent=seqRowOperation?'Tap destination row to '+seqRowOperation+' before it, or End.':'';
 if(activePalette!=='matrix-palette')refreshOpenDrawer();
}
function pickSequenceRow(start,checked){
 if(seqRowOperation){transferSequenceRows(start);return;}
 if(checked)selectedRows.add(start);else selectedRows.delete(start);
 syncSequenceLoop();
 if(!seqRowMode&&checked){seqRowMode=true;renderSequenceView();}
 else renderRowActions();
}
function armRowTransfer(operation){
 if(!selectedRows.size||seqStarting)return;
 seqRowOperation=operation;renderRowActions();
}
function transferSequenceRows(target){
 if(!selectedRows.size||!seqRowOperation||seqStarting)return;
 const operation=seqRowOperation;
 seqRowOperation=null;
 const total=sequence.steps.length;
 const original=sequence.steps.map((step,index)=>({step,index}));
 const included=original.filter(x=>rowIsSelected(x.index));
 const base=operation==='copy'?original:original.filter(x=>!rowIsSelected(x.index));
 const dest=base.filter(x=>x.index<target).length;
 const added=operation==='copy'?included.map(x=>({step:copyStep(x.step),index:null})):included;
 const entries=[...base.slice(0,dest),...added,...base.slice(dest)];
 if(operation==='move'&&entries.every((x,i)=>x.index===i)){renderRowActions();return;}
 const indexMap=Array(total).fill(-1),inverse=Array(entries.length).fill(-1);
 entries.forEach((x,i)=>{if(x.index!==null){indexMap[x.index]=i;inverse[i]=x.index;}});
 beginSequenceChange();sequenceHistory.at(-1).indexMap=inverse;
 replaceSequenceSteps(entries.map(x=>x.step),indexMap);
}
function remapSequenceSelection(indexMap){
 if(seqSelected>=0){
  const mapped=selectedStepIndices().map(i=>indexMap[i]).filter(i=>i>=0).sort((a,b)=>a-b);
  const newIndex=indexMap[seqSelected];
  if(mapped.length){seqSelected=newIndex>=0?newIndex:mapped.at(-1);seqAnchor=seqSelected;setStepIndices(mapped);}
  else clearStepSelection();
 }
 for(const map of [seqRandomVoices,seqLastRandomVoices]){
  const old=[...map];map.clear();
  for(const [index,value] of old)if(indexMap[index]>=0)map.set(indexMap[index],value);
 }
 // Old audio events may still be in the device buffer. Their old row
 // numbers must not highlight a different step after renumbering.
 seqLayoutRevision=seqAssignmentRevision+1;setActiveStep(-1);if(seqLastNote)seqLastNote={...seqLastNote,index:-1};
}
function replaceSequenceSteps(steps,indexMap=null,keepRows=false){
 closeStepPane();stepPreviewIndex=-1;
 // Never give a running transport an empty arrangement. Stop the source
 // through its normal fade path; the reverb continues to render its tail.
 if(!steps.length&&seqRunning)stopSequencePlayback();
 if(indexMap)remapSequenceSelection(indexMap);
 sequence.steps=steps;

 if(seqSelected>=steps.length)clearStepSelection();
 if(!keepRows)selectedRows.clear();else for(const start of selectedRows)if(start>=steps.length)selectedRows.delete(start);seqRowOperation=null;
 seqAssignmentRevision++;
 for(const map of [seqRandomVoices,seqLastRandomVoices])for(const index of map.keys())if(index>=steps.length)map.delete(index);
 reconcileSequenceRows();
 updateSequence(false,'transport',indexMap);
 renderSequenceTransport();
 if(seqSelected>=0){showMatrixContext();renderSelectedStepStatus();}
}
function copyStep(step){return clone(step);}
function duplicateSequenceRows(count=1){
 if(!selectedRows.size)return;
 const originals=[...selectedRows].sort((a,b)=>a-b).flatMap(start=>sequence.steps.slice(start,start+sequenceRowSize));
 if(!originals.length)return;
 const copy=Array.from({length:count},()=>originals.map(copyStep)).flat();
 beginSequenceChange();
 sequenceHistory.at(-1).indexMap=[...sequence.steps.map((_,i)=>i),...copy.map(()=>-1)];
 replaceSequenceSteps([...sequence.steps,...copy]);
}
let duplicateRequest=null;
function showDuplicatePicker(kind){
 const indices=kind==='rows'?sequenceLoopIndices():editStepIndices(stepPaneIndex);
 if(!indices?.length||seqStarting)return;
 duplicateRequest={kind,indices:[...indices],steps:indices.map(i=>clone(sequence.steps[i]))};
 const dialog=$('duplicate-dialog');dialog.returnValue='';
 $('duplicate-title').textContent=kind==='rows'?'Duplicate rows':'Duplicate steps';
 $('duplicate-description').textContent=indices.length+' '+(indices.length===1?'step':'steps')+' · '+(kind==='rows'?'append to sequence':'insert after selection');
 setDuplicateCount(config.duplicateCount.default);
 dialog.showModal();
}
let duplicateSpinner;
function setDuplicateCount(n){
 const range=$('duplicate-count'),v=configuredValue(Number(n),config.duplicateCount);
 range.value=v;$('duplicate-count-value').textContent=String(v);$('duplicate-confirm').textContent='Duplicate ×'+v;duplicateSpinner?.refresh();
}
function confirmDuplicate(){
 const request=duplicateRequest;duplicateRequest=null;
 if(!request||$('duplicate-dialog').returnValue!=='duplicate')return;
 const count=Number($('duplicate-count').value);
 if(request.kind==='rows')duplicateSequenceRows(count);
 else{
  const clips=Array.from({length:count},()=>clone(request.steps)).flat();
  applyStepTransfer('insert',request.indices.at(-1)+1,[],clips);
 }
}
function setupDuplicatePicker(){
 const slider=$('duplicate-count'),number=$('duplicate-count-value');
 setRange(slider,config.duplicateCount,config.duplicateCount.default);
 slider.addEventListener('input',()=>setDuplicateCount(slider.value));
 $('duplicate-minus').addEventListener('click',()=>setDuplicateCount(Number(slider.value)-1));
 $('duplicate-plus').addEventListener('click',()=>setDuplicateCount(Number(slider.value)+1));
 duplicateSpinner=bindNumberSpinner(number,{...config.duplicateCount,getValue:()=>Number(slider.value),setValue:setDuplicateCount});
 duplicateSpinner.refresh();
 $('duplicate-dialog').addEventListener('close',()=>{duplicateSpinner.stop();confirmDuplicate();});
 $('step-duplicate').addEventListener('click',()=>showDuplicatePicker('steps'));
}
function rowIsSelected(index){return selectedRows.has(Math.floor(index/sequenceRowSize)*sequenceRowSize);}
function deleteSelectedSequenceRows(){
 if(!selectedRows.size||seqStarting)return;
 const steps=[],indexMap=sequence.steps.map((step,index)=>{
  if(rowIsSelected(index))return -1;
  steps.push(step);return steps.length-1;
 });
 if(steps.length===sequence.steps.length||!approve('Delete '+(sequence.steps.length-steps.length)+' selected steps?'))return;
 beginSequenceChange();
 // The inverse mapping makes undo preserve the same continuing step.
 sequenceHistory.at(-1).indexMap=indexMap.flatMap((next,old)=>next>=0?[old]:[]);
 logSync('delete-rows',{before:sequence.steps.length,after:steps.length,indexMap});
 replaceSequenceSteps(steps,indexMap);
}
function clearSelectedSequenceRows(){
 if(!selectedRows.size||seqStarting||!approve('Clear all settings of the selected rows? Their steps will have no patch assigned.'))return;
 beginSequenceChange();
 const count=sequence.steps.length;
 const affected=sequence.steps.map((_,i)=>rowIsSelected(i));
 sequence.steps=sequence.steps.map((step,i)=>affected[i]?{pitch:config.sequencePitch.default,patch:'none'}:step);
 seqAssignmentRevision++;
 for(let i=0;i<count;i++)if(affected[i]){seqRandomVoices.delete(i);seqLastRandomVoices.delete(i);}
 selectedRows.clear();syncSequenceLoop();
 logSync('clear-rows',{steps:affected.flatMap((x,i)=>x?[i+1]:[]),revision:seqAssignmentRevision});
 sequence.steps.forEach((step,i)=>{if(affected[i])showStepPitch(i,step.pitch);});renderSequenceAssignments();renderRowActions();updateSequence(false,'arrangement');renderSequenceTransport();
 if(seqSelected>=0&&affected[seqSelected]){renderSelectedStepStatus();}
}
function addSequenceRow(){
 beginSequenceChange();
 // A new step has no patch assigned.
 const patch='none';
 sequenceHistory.at(-1).indexMap=[...sequence.steps.map((_,i)=>i),...Array(sequenceRowSize).fill(-1)];
 replaceSequenceSteps([...sequence.steps,...Array.from({length:sequenceRowSize},()=>({pitch:config.sequencePitch.default,patch}))]);
}
function clearSequence(){
 if(!sequence.steps.length||seqStarting||!approve('Clear the entire current sequence? Saved sequences will not be deleted.'))return;
 beginSequenceChange();
 replaceSequenceSteps([]);
}
function renderSequencePlayMode(){renderRepeatButton($('sequence-play-mode'),sequence.playMode==='once');}
function renderSequencePitchMode(){
 const active=sequence.mode==='random-pitch';
 $('sequence-random-pitch').setAttribute('aria-pressed',String(active));
 $('sequence-mode').value=active?'forward':sequence.mode;
}
function setSequenceMode(value){
 if(sequence.mode===value)return;
 beginSequenceChange();sequence.mode=value;renderSequencePitchMode();
 seqPitches.forEach((_,i)=>showStepPitch(i,sequence.steps[i].pitch));updateSequence();
}
const sequenceNumberControls=new Map();
function renderSequenceNumberControls(){
 if(!visibleConsole('sequencer-panel'))return;
 for(const [field,id,format] of [['tempo','sequence-tempo',v=>fmt(v)+' BPM'],['masterPitch','sequence-master-pitch',pitchText]]){
  const el=$(id),value=format(sequence[field]);
  el.textContent=value;el.setAttribute('aria-valuetext',value);sequenceNumberControls.get(field)?.refresh();
  if(field==='masterPitch'){const readout=$('sequence-master-pitch-octaves');if(readout&&readout!==el)readout.textContent=octaveSemitoneText(sequence[field]);}
 }
}
function stopSequenceNumberControls(){for(const spin of sequenceNumberControls.values())spin.stop();}
function setupSequenceNumberControls(){
 for(const [field,id,range] of [['tempo','sequence-tempo',config.sequenceTempo],['masterPitch','sequence-master-pitch',config.sequenceMasterPitch]]){
  const spinner=bindNumberSpinner($(id),{...range,getValue:()=>sequence[field],setValue:value=>{
   beginSequenceChange(field);sequence[field]=value;renderSequenceNumberControls();
   updateSequence(true,field==='masterPitch'?'master':'transport');
   if(field==='masterPitch')renderNoteStatus();
  },onEnd:()=>{if(sequenceGesture===field)finishSequenceChange();}});
  sequenceNumberControls.set(field,spinner);
 }
 renderSequenceNumberControls();
}
function renderSequenceSettings(){
 if(!visibleConsole('sequencer-panel')){sequenceRowsDirty=true;return;}
 renderSequenceNumberControls();
 renderSequencePitchMode();
 renderSequencePlayMode();
 reconcileSequenceRows();
}
function restoreSequenceArrangement(a,indexMap=null,forceEditor=false,keepRows=false){
 closeStepPane();stepPreviewIndex=-1;
 const oldStep=sequence.steps[seqSelected],oldLength=sequence.steps.length,oldTempo=sequence.tempo,oldMode=sequence.mode,oldPlayMode=sequence.playMode,oldMaster=sequence.masterPitch;
 const p=normalizeSequencePerformance(a);
 sequence.tempo=p.tempo??sequence.tempo;
 sequence.masterPitch=p.masterPitch??sequence.masterPitch;
 sequence.mode=seqModes.includes(p.mode)?p.mode:'forward';sequence.playMode=p.playMode==='once'?'once':'loop';
 if(Array.isArray(a.steps)){
  const steps=normalizeSequenceSteps(a.steps);
  if(!steps.length&&seqRunning)stopSequencePlayback();
  if(indexMap)remapSequenceSelection(indexMap);
  if(seqSelected>=steps.length)clearStepSelection();
  if(indexMap||steps.length!==sequence.steps.length){if(!keepRows)selectedRows.clear();else for(const start of selectedRows)if(start>=steps.length)selectedRows.delete(start);seqRowOperation=null;}
  if(!indexMap)for(const map of [seqLastRandomVoices,seqRandomVoices])for(const index of map.keys())if(steps[index]?.patch!==sequence.steps[index]?.patch)map.delete(index);
  sequence.steps=steps;
 }

 seqAssignmentRevision++;renderSequenceSettings();
 const changedTransport=indexMap||oldLength!==sequence.steps.length||oldTempo!==sequence.tempo||oldMode!==sequence.mode||oldPlayMode!==sequence.playMode||oldMaster!==sequence.masterPitch;
 updateSequence(false,changedTransport?'transport':'arrangement',indexMap);renderSequenceTransport();
 if(seqSelected>=0&&(forceEditor||oldStep?.patch!==sequence.steps[seqSelected]?.patch)){renderSelectedStepStatus();}
 else if(seqSelected>=0){showMatrixContext();renderSelectedStepStatus();}

}
function loadSavedSequence(id){
 const item=savedSequences.find(x=>x._id===id);if(!item||!ensureCapacityFor(item.sequence,presets))return;
 loadSequenceArrangement(item.sequence,id);
}
function loadSequenceArrangement(a,id){
 finishSliderEdit();sequenceGesture=null;
 pushSequenceUndo({arrangement:sequenceArrangement(),checkedRows:[...selectedRows],keepRows:true,selectedSequence:$('saved-sequences').value});
 // A loaded sequence begins with the entire arrangement selected for playback.
 selectedRows.clear();seqRowOperation=null;clearStepSelection();
 seqLastRandomVoices.clear();seqRandomVoices.clear();
 clearGlobalEnvelopeFields();syncEditedLibrary();
 restoreSequenceArrangement(a,null,true);
 renderRowActions();syncSequenceLoop();
 $('saved-sequences').value=id;editStatus('sequence',()=>false).dirty=false;renderSavedSequences();renderSequenceHistory();
}
function captureSequenceInverse(entry){
 const inverse={};
 if(typeof entry.selectedSequence==='string')inverse.selectedSequence=$('saved-sequences').value;
 if(entry.saved){inverse.saved=clone(savedSequences);inverse.selectedSequence=$('saved-sequences').value;}
 if(entry.stepEdit){
  const {i,field}=entry.stepEdit,step=sequence.steps[i];
  if(!step)return null;
  inverse.stepEdit={i,field,value:clone(field==='settings'?step:step[field])};
 }else if(entry.fieldEdit){const {field}=entry.fieldEdit;inverse.fieldEdit={field,value:sequence[field]};}
 else if(entry.arrangement){
  inverse.arrangement=sequenceArrangement();inverse.keepRows=entry.keepRows;
  if(entry.checkedRows)inverse.checkedRows=[...selectedRows];
  if(entry.indexMap){
   inverse.indexMap=Array(entry.arrangement.steps.length).fill(-1);
   entry.indexMap.forEach((target,source)=>{if(target>=0&&target<inverse.indexMap.length)inverse.indexMap[target]=source;});
  }
 }
 return inverse;
}
function redoSequence(){undoSequence(true);}
function undoSequence(redo=false){
 const started=typeof performance!=='undefined'?performance.now():0;
 stopSequenceNumberControls();finishSliderEdit();sequenceGesture=null;const wasTransferring=!!seqRowOperation;seqRowOperation=null;redo=redo===true;const from=redo?sequenceRedo:sequenceHistory,to=redo?sequenceHistory:sequenceRedo;const pending=from.at(-1);if(!pending)return;const inverse=captureSequenceInverse(pending);if(!inverse||!ensureCapacityFor(pending))return;const entry=pending;moveHistoryEntry('sequence',from,to,inverse,redo);
 if(typeof entry.selectedSequence==='string')$('saved-sequences').value=entry.selectedSequence;
 if(entry.saved){savedSequences=namedLibrary(entry.saved,activeProjectWorkspace()?._summary?.objects??{});removeMissingSavedReferences();persistSavedSequences();}
 if(entry.stepEdit){
  const {i,field,value}=entry.stepEdit,step=sequence.steps[i];
  if(step){
   if(field==='settings'){sequence.steps[i]=normalizeSequenceSteps([value])[0];if(stepPreviewIndex===i&&(!seqRunning||seqPaused)){send('step-preview-volume',{value:sequence.steps[i].volume??1});}}
   else step[field]=value;
   if(field==='pitch')showStepPitch(i,value);
   else{
    seqAssignmentRevision++;if(sequence.steps[i].patch!==step.patch||field==='patch'){seqRandomVoices.delete(i);seqLastRandomVoices.delete(i);}renderSequenceStepAssignment(i);
    if(seqSelected===i){renderSelectedStepStatus();}
    if(stepPaneIndex===i){stepPaneChoice=sequence.steps[i].patch==='random'?sequence.steps[i].fixedPatch??null:sequence.steps[i].patch;renderStepPane();}
   }
   syncSequenceArrangement(field!=='pitch');renderNoteStatus();deferSequenceSave();
  }
 }else if(entry.fieldEdit){
  const {field,value}=entry.fieldEdit;sequence[field]=field==='tempo'?configuredValue(value,config.sequenceTempo):value;
  renderSequenceNumberControls();
  if(field==='tempo')syncSequenceConfig();else send('sequence-master-pitch',{value:sequence[field]});
  renderNoteStatus();deferSequenceSave();
 }else if(entry.arrangement){
  if(entry.checkedRows){selectedRows.clear();for(const row of entry.checkedRows)selectedRows.add(row);}
  restoreSequenceArrangement(entry.arrangement,entry.indexMap??null,false,!!entry.keepRows);
 }
 if(typeof entry.selectedSequence==='string'&&!entry.saved)renderSavedSequences();
 renderSequenceHistory();if(wasTransferring)renderRowActions();
 // During playback let the native render loop paint before browser storage.
 if(seqRunning){renderSequenceSavedStatus();deferSequenceSave();}else persistSequence();
 logSync(redo?'sequence-redo':'sequence-undo',{steps:sequence.steps.length,kind:entry.stepEdit?'step':entry.fieldEdit?'field':'arrangement',elapsedMs:typeof performance!=='undefined'?Math.round((performance.now()-started)*100)/100:0});
}
function syncSequenceRowSize(){
 const value=Number.parseInt(globalThis.getComputedStyle?.($('sequence-steps'))?.getPropertyValue('--sequence-columns')??'8',10);
 const size=Number.isInteger(value)&&value>0?value:8;
 if(size===sequenceRowSize)return;
 sequenceRowSize=size;selectedRows.clear();seqRowOperation=null;syncSequenceLoop();rebuildSequenceRows();
}
function supportedSavedSequence(item){
 const rejected=new Set(unsupportedPresets.filter(p=>!presets.some(q=>q._id===p._id)).map(patchVoice));
 return validSequenceItem(item)&&!sequenceUsesDeleted(item.sequence,rejected);
}
function setupSequence(objectNames){
 const tempo=config.sequenceTempo,pitch=config.sequencePitch,masterPitch=config.sequenceMasterPitch;
 sequence={tempo:tempo.default,masterPitch:masterPitch.default,mode:'forward',playMode:'loop',steps:[{pitch:pitch.default,patch:'none'}]};
 try{
  let saved=storage.read(draftSequenceKey,null)?.draftSequence;if(saved&&!supportedSavedSequence({name:draftSequenceName,sequence:saved})){storage.write(draftSequenceKey+':unsupported',saved);error('The previous draft sequence uses an unsupported format and was retained separately.');saved=null;}const p=normalizeSequencePerformance(saved);
  if(Number.isFinite(p.tempo))sequence.tempo=p.tempo;
  if(Number.isFinite(p.masterPitch))sequence.masterPitch=p.masterPitch;
  if(seqModes.includes(p.mode))sequence.mode=p.mode;
  sequence.playMode=p.playMode==='once'?'once':'loop';

  if(Array.isArray(saved?.steps))sequence.steps=normalizeSequenceSteps(saved.steps);

 }catch{}
 setupSequenceNumberControls();
 renderSequencePitchMode();$('sequence-mode').disabled=false;
 renderSequencePlayMode();$('sequence-play-mode').addEventListener('click',()=>{beginSequenceChange();sequence.playMode=sequence.playMode==='once'?'loop':'once';renderSequencePlayMode();updateSequence();});
 $('sequence-mode').addEventListener('change',e=>setSequenceMode(e.target.value));
 $('sequence-random-pitch').addEventListener('click',()=>setSequenceMode(sequence.mode==='random-pitch'?'forward':'random-pitch'));
 sequenceRowSize=Number.parseInt(globalThis.getComputedStyle?.($('sequence-steps'))?.getPropertyValue('--sequence-columns')??'8',10)||8;
 rebuildSequenceRows();setupStepPane();
 $('sequence-duplicate').addEventListener('click',()=>showDuplicatePicker('rows'));setupDuplicatePicker();
 $('sequence-delete-rows').addEventListener('click',deleteSelectedSequenceRows);
 $('sequence-delete-steps').addEventListener('click',()=>{if(!seqStarting&&!seqRowOperation)applyStepTransfer('cut',0,selectedStepIndices());});
 $('sequence-clear-rows').addEventListener('click',clearSelectedSequenceRows);
 $('sequence-add-row').addEventListener('click',addSequenceRow);
 $('sequence-clear').addEventListener('click',clearSequence);
 try{const saved=namedLibrary(storage.read(savedSequencesKey,[]),objectNames);savedSequences=saved.filter(supportedSavedSequence).map(item=>({...item,sequence:encodeSequenceRecord(item.sequence)}));unsupportedSequences=saved.filter(x=>!supportedSavedSequence(x));if(unsupportedSequences.length)error(unsupportedSequences.length+' saved sequence(s) use an unsupported format and are retained without loading.');}catch{}
 try{$('saved-sequences').value=localStorage.getItem(selectedSequenceKey)||'';}catch{}
 renderSavedSequences();renderSequenceHistory();
 consoleSaves.get('sequence')?.setEnabled(true);
 wireFileExchange('sequence',async file=>importBundle(await readArchiveFile(file),'sequences'));
 $('sequence-undo').addEventListener('click',()=>undoSequence());$('sequence-redo').addEventListener('click',redoSequence);
 for(const id of ['sequence-play','output-sequence-play'])$(id).addEventListener('click',toggleSequence);setupSequenceView();renderSequenceTransport();
}
function reconcileSequenceRows(){
 if(!visibleConsole('sequencer-panel')){sequenceRowsDirty=true;return;}
 if(sequenceRowsDirty){rebuildSequenceRows();return;}
 if(renderedRowSize!==sequenceRowSize||seqCards.length!==sequence.steps.length){rebuildSequenceRows(true);return;}
 sequence.steps.forEach((step,i)=>showStepPitch(i,step.pitch));
 renderSequenceAssignments();updateStepSelectionUI();renderRowActions();scheduleSequenceFollow(true);
}
function rebuildSequenceRows(reuse=false){
 closeStepPane();
 if(!reuse){
  const saved=new Set(presets.map(patchVoice));
  for(const step of sequence.steps)cleanStepAssignments(step,saved);
 }
 if(!visibleConsole('sequencer-panel')){sequenceRowsDirty=true;return;}sequenceRowsDirty=false;
 const container=$('sequence-steps');
 const keep=reuse&&renderedRowSize===sequenceRowSize?Math.floor(Math.min(seqCards.length,sequence.steps.length)/sequenceRowSize)*sequenceRowSize:0;
 if(!keep)container.replaceChildren();
 else while(container.children.length>keep/sequenceRowSize)container.removeChild(container.children[container.children.length-1]);
 seqCards.length=seqPitches.length=seqReadouts.length=seqPickers.length=seqSelectButtons.length=seqCompactLabels.length=keep;
 seqRowElements.length=seqRowChecks.length=keep/sequenceRowSize;
 renderedRowSize=sequenceRowSize;
 const pitch=config.sequencePitch;
 let row,rowCheckbox;
 sequence.steps.forEach((step,i)=>{
  if(i<keep){showStepPitch(i,step.pitch);return;}
  if(i%sequenceRowSize===0){
   const start=i,number=Math.floor(i/sequenceRowSize)+1;
   row=document.createElement('div');row.className='sequence-row';
   const label=document.createElement('label');label.className='sequence-row-checkbox';
   const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.checked=selectedRows.has(start);
   checkbox.setAttribute('aria-label','Select sequencer row '+number+' (steps '+(start+1)+'–'+Math.min(start+sequenceRowSize,sequence.steps.length)+')');
   checkbox.addEventListener('change',()=>pickSequenceRow(start,checkbox.checked));
   row.addEventListener('click',e=>{if((seqRowOperation||e.target===row)&&e.target!==checkbox&&e.target!==label&&!label.contains?.(e.target))pickSequenceRow(start,!selectedRows.has(start));});
   row.addEventListener('dragover',e=>{
    if(!stepDrag?.rowTransfer||!seqCards[start])return;
    e.preventDefault();const target=stepDragTarget(e,start,seqCards[start]);stepDrag={...stepDrag,...target};
    if(e.dataTransfer)e.dataTransfer.dropEffect=target.mode==='move'?'move':'copy';refreshStepPreview();
   });
   row.addEventListener('drop',e=>{
    if(!stepDrag?.rowTransfer||!seqCards[start])return;
    e.preventDefault();const {mode,target}=stepDragTarget(e,start,seqCards[start]);const {indices,rowTransfer}=stepDrag;
    stepDrag=null;clearStepPreview();applyStepTransfer(mode,target,indices,[],rowTransfer);
   });
   seqRowElements.push(row);seqRowChecks.push(checkbox);
   label.append(checkbox);rowCheckbox=label;container.append(row);
  }
  const card=document.createElement('div');card.className='seq-step';
  card.addEventListener('click',e=>{if(!seqRowOperation&&e.target===card)selectSequenceStep(i,true,e.shiftKey,false,true,e.ctrlKey||e.metaKey)});
  const heading=document.createElement('button');heading.type='button';heading.className='seq-step-label';heading.textContent=String(i+1).padStart(2,'0');
  heading.setAttribute('aria-label','Select step '+(i+1)+' for editing');heading.setAttribute('aria-pressed','false');
  heading.title='Click to select · Ctrl-click multiple · Shift-click range · Drag to move; Ctrl copies; Ctrl+Shift inserts';heading.draggable=true;
  heading.addEventListener('click',e=>{if(suppressDragClick===i){suppressDragClick=-1;return;}if(!seqRowOperation)selectSequenceStep(i,true,!!e?.shiftKey,false,true,!!(e?.ctrlKey||e?.metaKey));});
  wireStepDrag(card,heading,i);
  const indicator=document.createElement('span');indicator.className='seq-beat-indicator';indicator.setAttribute('aria-hidden','true');heading.append(indicator);
  const value=document.createElement('output');value.className='seq-pitch-value';value.textContent=pitchText(step.pitch);
  const octaves=document.createElement('span');octaves.className='octave-semitone-readout';octaves.textContent=octaveSemitoneText(step.pitch);
  const slider=document.createElement('input');slider.type='range';slider.className='seq-pitch';slider.setAttribute('aria-label','Step '+(i+1)+' pitch offset in semitones');slider.setAttribute('aria-orientation','vertical');slider.setAttribute('aria-valuetext',pitchText(step.pitch));setRange(slider,pitch,step.pitch);
  slider.addEventListener('input',e=>editStepPitch(i,Number(e.target.value)));
  wireSequenceGesture(slider,'pitch:'+i);
  const select=document.createElement('button');select.type='button';select.className='seq-patch';select.setAttribute('aria-label','Step '+(i+1)+' patch');select.setAttribute('aria-expanded','false');select.setAttribute('aria-controls','step-pane');select.addEventListener('click',()=>openStepPane(i));
  const compact=document.createElement('span');compact.className='seq-compact-patch';seqCompactLabels.push(compact);
  card.append(heading,value,octaves,slider,select,compact);
  row.append(card);
  if((i+1)%sequenceRowSize===0||i===sequence.steps.length-1)row.append(rowCheckbox);
  seqCards.push(card);seqPitches.push(slider);seqReadouts.push(value);seqPickers.push(select);seqSelectButtons.push(heading);
 });
 if(!sequence.steps.length){
  const empty=document.createElement('p');empty.className='sequence-empty';empty.textContent='No steps. Use Add row to add blank steps.';container.append(empty);
 }
 renderSequenceAssignments();
 updateStepSelectionUI();
 const active=seqActive;
 seqActive=-1;
 setActiveStep(active);
 renderRowActions();scheduleSequenceFollow(true);
}
async function toggleSequence(){
 if(projectSwitchBusy)return;
 if(seqRunning){
  if(seqPaused){
   seqPaused=false;seqAwaitingResume=true;seqLastClockFrame=-1;seqLastClockAt=0;seqStallReported=false;setSequenceHealth('');logSync('resume',{beat:seqLatestRendered?.beat});
   send('sequence-resume',{id:seqId});acquireScreenWake();recoverAudio();transport();
  }else{
   seqPaused=true;seqAwaitingResume=false;seqStallReported=false;seqLastClockFrame=-1;seqLastClockAt=0;setSequenceHealth('');
   if(seqPresentationFrame!==null)cancelAnimationFrame(seqPresentationFrame);seqPresentationFrame=null;
   logSync('pause',{beat:seqLatestRendered?.beat,displayBeat:seqVisualBeat});
   send('sequence-pause',{id:seqId});releaseScreenWake();transport();
  }
  return;
 }
 if(seqStarting||busy||!sequence.steps.length)return;
 seqStarting=true;syncPinInspection();renderSequenceTransport();renderRowActions();
 if(!running)await startPlayback('sequence');
 seqStarting=false;renderRowActions();
 if(!running||!sequence.steps.length){if(running&&!sequence.steps.length&&!matrixPlaying)stopAll();renderSequenceTransport();return;}
 resetNotePresentation();seqSentLibrary=null;playbackStatsSample=null;playbackStatsAt=-Infinity;outputTimingSample=null;outputTimingAt=-Infinity;finishSliderEdit();clearGlobalEnvelopeFields();seqAuditionVoice=null;
 preparedSteps=new WeakMap();randomPatchGroups.clear();
 persistSequence();
 seqVoice=null;
 seqRunning=true;seqPaused=false;seqAwaitingResume=false;setActiveStep(-1);seqLastNote=null;const id=++seqId;
 acquireScreenWake();setSequenceHealth('');
 logSync('start',{sampleRate:ctx?.sampleRate,tempo:sequence.tempo,baseLatency:ctx?.baseLatency,outputLatency:ctx?.outputLatency,latencyHint:'playback',playbackStatsSupported:!!ctx?.playbackStats,userAgent:navigator.userAgent});
 syncSequencePatches();syncSequenceConfig();send('sequence-start',{id,sourceId:++sourceId,startIndex:seqSelected>=0?seqSelected:undefined});syncStepPreview();
 startNotePresentation();
 showMatrixContext();renderEnvelopeUI();
 transport();if(!renderSelectedStepStatus())$('sequence-status').textContent='Playing';
}
function stopSequence(notify=true){
 if(!seqRunning)return;
 finishSliderEdit();
 // Reconcile the final beat.
 logSync('stop',{lastRenderedBeat:seqLatestRendered?.beat,displayBeat:seqVisualBeat});
 if(seqLatestRendered)sequenceNote(seqLatestRendered);
 resetNotePresentation();
 clearStepSelection();
 seqRunning=false;seqPaused=false;seqAwaitingResume=false;releaseScreenWake();setSequenceHealth('');seqVoice=null;clearGlobalEnvelopeFields();
 previewVoiceSent=null;
 setActiveStep(-1);seqLastNote=null;
 const id=++seqId;if(notify)send('sequence-stop',{id});
 showMatrixContext();updatePinReadout();renderEnvelopeUI();updateFrequencyUI();persistState();persistSequence();renderSequenceTransport();
}
function readPlaybackStats(audio,now){
 // PlaybackStats is available on supported new Chromium versions. Read its
 // native latency interval, not the cumulative difference of two clocks.
 if(now-playbackStatsAt<1000)return playbackStatsSample;
 playbackStatsAt=now;
 try{
  const stats=audio.playbackStats;
  if(!stats)return playbackStatsSample=null;
  playbackStatsSample={playbackLatency:stats.averageLatency,playbackMin:stats.minimumLatency,
   playbackMax:stats.maximumLatency,underrunDuration:stats.underrunDuration,underrunEvents:stats.underrunEvents,totalDuration:stats.totalDuration};
  stats.resetLatency?.();
  return playbackStatsSample;
 }catch{return playbackStatsSample=null;}
}
function deviceClockDiagnostics(audio,now=performance.now()){
 if(!audio)return {};
 const renderTime=audio.currentTime;
 // Output timing properties can acquire Chromium's graph lock. Limit
 // those native reads to 10 Hz; interpolate the timestamp for animation.
 if(!outputTimingSample||now-outputTimingAt>=100||outputTimingSample.audio!==audio){
  let stamp;
  try{stamp=audio.getOutputTimestamp?.();}catch{}
  outputTimingSample={audio,baseLatency:audio.baseLatency||0,outputLatency:audio.outputLatency||0,stamp};
  outputTimingAt=now;
 }
 const {baseLatency,outputLatency,stamp}=outputTimingSample;
 const result={renderTime,baseLatency,outputLatency,...readPlaybackStats(audio,now)};
 if(stamp&&Number.isFinite(stamp.contextTime)&&stamp.contextTime>=0&&stamp.performanceTime>0&&Number.isFinite(stamp.performanceTime)){
  const deviceTime=stamp.contextTime+(audio.state==='running'?(now-stamp.performanceTime)/1000:0);
  const deviceFrame=renderFrameAt(deviceTime,audio.sampleRate);
  Object.assign(result,{deviceTime,deviceFrame,deviceLagMs:(renderTime-deviceTime)*1000,stampContextTime:stamp.contextTime,stampPerformanceTime:stamp.performanceTime,stampAgeMs:now-stamp.performanceTime});
 }
 return result;
}
function resetNotePresentation(){
 if(seqPresentationFrame!==null)cancelAnimationFrame(seqPresentationFrame);
 seqPresentationFrame=null;seqTransportSegments.length=0;seqNoteMetadata.clear();seqRenderedPatches.clear();
 seqLastClockFrame=-1;seqLastClockAt=0;seqStallReported=false;
 seqLatestRendered=null;seqDisplayFrame=-1;seqVisualBeat=-1;seqLastPaintTime=0;seqMissingBeat=-1;
}
function startNotePresentation(){
 if(seqRunning&&!seqPaused&&!seqAwaitingResume&&seqPresentationFrame===null)seqPresentationFrame=requestAnimationFrame(presentSequenceNotes);
}
function acceptTransport(m){
 if(!seqRunning||m.id!==seqId)return;
 const s=m.segment;
 if(!s||!Number.isFinite(s.firstFrame)||!Number.isFinite(s.period)||s.period<=0||!Number.isInteger(s.firstBeat)||s.length<1)return;
 insertSegment(seqTransportSegments,s);if(seqTransportSegments.length>128)seqTransportSegments.shift();logSync('transport',{...s});
 if(seqAwaitingResume&&!seqPaused){seqAwaitingResume=false;seqLastClockAt=0;seqLastClockFrame=-1;seqStallReported=false;setSequenceHealth('');renderNoteStatus();}
 startNotePresentation();
}
function presentSequenceNotes(){
 seqPresentationFrame=null;
 if(!seqRunning){resetNotePresentation();return;}
 if(seqPaused||seqAwaitingResume)return;
 if(ctx&&seqTransportSegments.length){
  const now=performance.now(),diagnostics=deviceClockDiagnostics(ctx,now);
  const processingDelayFrames=(activeDSPFactor>1?24:0)+outputClipLookaheadFrames(ctx.sampleRate);
  const clock=outputFrameAt({...diagnostics,sampleRate:ctx.sampleRate,previousFrame:seqDisplayFrame,processingDelayFrames});
  const frame=clock.frame;
  const renderFrame=renderFrameAt(ctx.currentTime,ctx.sampleRate);
  // Transport segments are re-anchored on resume and tempo changes; an
  // earlier rendered note's deadline is invalid after either operation.
  const segment=seqTransportSegments.at(-1);
  const expectedNext=frameAtBeat(segment,Math.max(segment.firstBeat,(seqLatestRendered?.beat??-1)+1));
  const overdue=renderFrame>expectedNext+ctx.sampleRate*2;
  if(renderFrame!==seqLastClockFrame){
   seqLastClockFrame=renderFrame;seqLastClockAt=now;
   if(seqStallReported&&!overdue){
    seqStallReported=false;setSequenceHealth('');logSync('audio-clock-recovered',{renderFrame,beat:seqLatestRendered?.beat});
   }
  }
  if(!seqStallReported&&((seqLastClockAt&&now-seqLastClockAt>2500)||
     overdue)){
   seqStallReported=true;logSync('audio-stall',{state:ctx.state,renderFrame,lastBeat:seqLatestRendered?.beat,lastBeatFrame:seqLatestRendered?.contextFrame,expectedNext});
   setSequenceHealth('Audio stalled · export the sync log if playback does not resume.');recoverAudio();
  }
  const deviceNote=renderedNoteAtFrame(seqNoteMetadata,diagnostics.deviceFrame);
  if(deviceNote){diagnostics.deviceBeat=deviceNote.beat;diagnostics.deviceStep=deviceNote.index+1;}
  Object.assign(diagnostics,{kind:clock.kind,time:clock.time,estimatedPlaybackLatency:clock.latency,deviceTrusted:clock.deviceTrusted,rawFrame:clock.rawFrame,clockHeld:clock.held});
  if(seqLastPaintTime&&now-seqLastPaintTime>100)logSync('display-gap',{gapMs:Math.round(now-seqLastPaintTime),presentationFrame:frame});
  seqLastPaintTime=now;
  // Resolve the actual rendered event at independently estimated playout
  // position. Never advance an independent visual beat counter.
  seqDisplayFrame=frame;
  const predicted=positionAtFrame(seqTransportSegments,seqDisplayFrame);
  const note=renderedNoteAtFrame(seqNoteMetadata,seqDisplayFrame);
  // If the next beat is due but its rendered record has not arrived, do
  // not present either a guessed next step or a stale previous step.
  if(predicted&&(!note||note.beat<predicted.beat)){
   if(seqMissingBeat!==predicted.beat){
    seqMissingBeat=predicted.beat;
    setActiveStep(-1);seqLastNote=null;
    if(!renderSelectedStepStatus())$('sequence-status').textContent='Waiting for audio step…';
    logSync('display-wait',{expectedBeat:predicted.beat,expectedIndex:predicted.index,latestRenderedBeat:seqLatestRendered?.beat,presentationFrame:seqDisplayFrame,...diagnostics});
   }
  }else if(note){
   const {beat,index}=note;
   const changed=beat>=seqVisualBeat&&(seqVisualBeat!==beat||seqActive!==visibleSequenceIndex(note));
   if(changed){
    const previous=seqVisualBeat;
    // One operation updates both the green card and its sounding voice.
    // Remember even beats skipped by the display; use only rendered events
    // whose output frame has reached the listener, never future predictions.
    for(let b=Math.max(previous+1,beat-128);b<beat;b++){const past=seqNoteMetadata.get(b);if(past)rememberRandomNote(past);}
    seqVisualBeat=beat;seqMissingBeat=-1;
    sequenceNote(note);
    logSync('display',{beat,index,step:index+1,renderedIndex:note.index,renderedBeat:beat,activeIndex:seqActive,
     expectedBeat:predicted?.beat,expectedIndex:predicted?.index,stepError:predicted?index-predicted.index:null,
     requested:note.requested,voice:note.voice,muted:note.muted,revision:note.assignmentRevision,assignedNow:sequence.steps[index]?.patch,
     presentationFrame:seqDisplayFrame,reportedFrame:clock.rawFrame,beatFrame:note.contextFrame,renderFrame:Math.round(ctx.currentTime*ctx.sampleRate),
     lastRenderedBeat:seqLatestRendered?.beat,renderedLeadBeats:(seqLatestRendered?.beat??beat)-beat,
     missedBeats:previous<0?0:Math.max(0,beat-previous-1),...diagnostics});
   }
   // Retain the most recent rendered records for diagnostics.
   // The bounded ledger is independent of editable assignments.
  }
 }
 startNotePresentation();
}
function queueSequenceNote(m){
 if(!seqRunning||m.id!==seqId)return;
 prepareNextRandomNote(m);
 // Metadata has an immutable source-version ID, NOT a mutable voice name.
 // No heavy matrix snapshots are cloned by the worklet at a normal beat.
 const voice=m.voice??null;
 if(m.patch)seqRenderedPatches.set(m.patchId??voice,m.patch);
 const patch=seqRenderedPatches.get(m.patchId??voice)??m.patch??null;
 const event={...m,patch,queued:true};
 if(!Number.isInteger(m.beat)||!Number.isFinite(m.contextFrame))return;
 logSync('audio-beat',{beat:m.beat,index:m.index,frame:m.contextFrame,expectedFrame:m.expectedFrame,
  pitch:m.pitch,masterPitch:m.masterPitch,patchId:m.patchId,frequency:m.frequency,errorFrames:m.clockErrorFrames,receivedRenderFrame:ctx?renderFrameAt(ctx.currentTime,ctx.sampleRate):null,step:m.index+1,nextFrame:m.nextContextFrame,revision:m.assignmentRevision,requested:m.requested,voice:m.voice,muted:m.muted,audition:m.audition??false});
 seqNoteMetadata.set(m.beat,event);
 // Backgrounded tabs may pause painting indefinitely. Keep recent metadata only.
 while(seqNoteMetadata.size>128)seqNoteMetadata.delete(seqNoteMetadata.keys().next().value);
 if(!seqLatestRendered||m.beat>=seqLatestRendered.beat)seqLatestRendered=event;
 startNotePresentation();
}
function visibleSequenceIndex(m){return (m.assignmentRevision===undefined||m.assignmentRevision>=seqLayoutRevision)&&sequence.steps[m.index]?m.index:-1;}
function rememberRandomNote(m){
 // A silent Random step chose nothing.
 if(m.requested!=='random'||m.muted||sequence.steps[m.index]?.patch!=='random'||visibleSequenceIndex(m)<0)return false;
 seqRandomVoices.set(m.index,m.voice??null);seqLastRandomVoices.set(m.index,m.voice??null);return true;
}
function sequenceNote(m){
 if(!seqRunning||m.id!==seqId)return;
 // No matrix restore, aggregate envelope scan, Save comparison, or reverb
 // redraw on ordinary beats. Keep only the small playhead and live note.
 setActiveStep(visibleSequenceIndex(m));
 seqVoice=m.voice??null;
 if(rememberRandomNote(m)&&seqSelected===m.index)renderSelectedStepStatus();
 seqLastNote={index:visibleSequenceIndex(m),renderedIndex:m.index,requested:m.requested,pitch:m.pitch,masterPitch:m.masterPitch??sequence.masterPitch,muted:!!m.muted,voice:seqVoice,patchName:m.patch?.name};
 // Playback only updates lightweight transport/voice metadata. The matrix
 // and its envelope controls stay frozen until a deliberate edit/selection.
 renderNoteStatus();
}
function playingNoteName({requested,muted,renderedIndex,voice,patchName}){
 if(missingPatch(requested))return stepPatchLabel(requested,true);
 if(requested==='none'||requested==='mute')return stepPatchLabel(requested);
 if(requested==='random'&&!presets.length&&!patchName)return 'Random · no saved patches';
 const name=patchForVoice(voice)?.name??patchName??voiceName(voice);
 if(requested==='open')return muted?'Open · silent':'Open · '+name;
 return muted&&soloMutes(renderedIndex)?stepPatchLabel(requested)+' · muted by Solo':name;
}
function editCenterFrequency(v){
 if(selectedMaster&&!allEnvelopeScope())return;
 if(allEnvelopeScope()){setCenterScalePercent(v);return;}
 if(selectedSource===null)return;
 const indices=frequencyTargets();
 if(indices.length>1){
  for(const i of indices)frequency[i]=configuredValue(v,config[frequencyKeys[i]]);
  sendPatch();updateFrequencyUI(false);return;
 }
 const index=selectedSource;v=configuredValue(v,config[frequencyKeys[index]]);
 $('frequency-value').textContent=fmt(v);$('frequency').setAttribute('aria-valuetext',fmt(v)+' Hz · octave scale');
 frequency[index]=v;send('frequency',{index,value:v});syncStepPreview();
 updateCenterFrequencySummary();
}
function renderSelectedStepStatus(){
 if(!visibleConsole('sequencer-panel'))return;
 const step=sequence?.steps[seqSelected];if(!step)return false;
 const last=seqLastRandomVoices.get(seqSelected);
 const name=step.patch==='random'?(last?voiceName(last):'Random saved patch — not played yet'):
  missingPatch(step.patch)?stepPatchLabel(step.patch,true):step.patch==='none'?'No patch':step.patch==='mute'?'Mute':step.patch==='open'?'Open':voiceName(step.patch);
 const readout=$('sequence-status'),text='Selected '+stepSelectionLabel()+' · '+name;
 if(readout.textContent!==text)readout.textContent=text;
 return true;
}
function renderNoteStatus(){
 renderOutputPlayback();
 if(!visibleConsole('sequencer-panel'))return;
 if(renderSelectedStepStatus())return;
 if(seqPaused){$('sequence-status').textContent='Paused · step '+Math.max(1,seqActive+1);return;}
 if(!seqRunning||!seqLastNote){if(!seqRunning)renderSequenceTransport();else $('sequence-status').textContent='Playing';return;}
 const {index,pitch,masterPitch}=seqLastNote;
 if(index<0){$('sequence-status').textContent='Playing · row edit queued';return;}
 $('sequence-status').textContent=('Step '+(index+1))+' · '+(seqLastNote.muted?'':pitchText(pitch+masterPitch)+' · ')+playingNoteName(seqLastNote)+(seqLastNote.requested&&sequence.steps[index]?.patch!==seqLastNote.requested?' · edit queued':'');
}
function transport(){
 syncPinInspection();
 const quiet=running||tailing||busy||seqRunning||!!audioTest;
 if(hoverQuiet!==quiet){
  hoverQuiet=quiet;$('instrument').classList.toggle('audio-active',quiet);
  for(const el of cells.values()){if(quiet)el.removeAttribute('title');else el.title=el.getAttribute?.('aria-label')??'';}
 }
 updateTrigger();renderSequenceTransport();renderDSPSettings();renderInstrumentCommands();renderAudioDiagnostics();renderFeedbackTrace();
 const status=$('status');status.textContent=audioTest?'Audio test':busy?'Starting…':seqPaused?'Sequence paused':running?'Playing':tailing?'Processor / tail active':'Stopped';
 const button=$('play');button.disabled=busy;button.classList.toggle('running',matrixPlaying);setTransportIcon(button,matrixPlaying?'stop':'play',matrixPlaying?'Stop matrix':'Play matrix');
 $('output-stop-audio').disabled=busy||emergencyStopping||!(running||tailing||audioTest);
 $('matrix-signal').hidden=!matrixPlaying;
}
function acceptMatrixSignal(m){
 if(!matrixPlaying||m.id!==matrixSourceId)return;
 const output=$('matrix-signal');
 let connected=0;const outputSuffix=':'+topology.output;
 for(const [key,gain] of pins)if(gain>0&&key.endsWith(outputSuffix))connected++;
 const reason=!connected?'Connect an oscillator to OUT.':volume===0?'Output volume is zero.':'Check output-pin and master envelopes, and source frequency envelopes. Tap Trigger to restart.';
 const level=span=>span>0.00002?Math.round(20*Math.log10(Math.max(span/2,1e-8)))+' dBFS':'silent';
 let message=!connected?'Connect an oscillator to OUT.'+(m.span>0.00002?' · Reverb tail':''):m.span>0.00002?'Output signal · '+(m.channels?'L '+level(m.channels[0].span)+' · R '+level(m.channels[1].span):level(m.span)):'No varying audio · '+reason;
 if(m.engineRevision!==APPLICATION_VERSION)message+=' · Audio engine version mismatch; reload the page.';
 if(m.dspRate)message+=' · DSP '+(m.dspRate/1000).toFixed(1).replace(/\.0$/,'')+' kHz';
 if(Array.isArray(m.limited)&&m.limited.length)message+=' · '+m.limited.map(i=>names[i]).join(', ')+' at internal bandwidth limit';
 if(Number.isFinite(m.masterEnvelope)&&m.masterEnvelope<.9999)message+=' · Master env '+Math.round(m.masterEnvelope*100)+'%';
 if(selectedPin!==null&&Array.isArray(m.outputEnvelopes)){const active=m.outputEnvelopes.find(e=>e.key===selectedPin);if(active)message+=' · OUT env '+Math.round(active.value*100)+'%';}
 if(Array.isArray(m.sync))for(const {osc,hz} of m.sync)message+=' · OSC '+(osc+1)+' sync '+Math.round(hz).toLocaleString()+' resets/s'+(hz===0?' (below threshold or no rising edges)':'');
 if(Array.isArray(m.pwm))for(const {osc,low,high} of m.pwm){
  const a=Math.round(low*100),b=Math.round(high*100);
  message+=' · OSC '+(osc+1)+' PWM '+(a===b?a:a+'–'+b)+'%'+(a===b?' (steady; check modulation envelopes)':'');
 }
 const device=ctx?readPlaybackStats(ctx,performance.now()):null;
 const gaps=m.renderGaps??0,underruns=device?.underrunEvents??0;
 audioGapSummary='Render gaps: '+gaps+' · Device underruns: '+(device?underruns:'unavailable');
 if(Number.isFinite(m.reverbFrames))audioGapSummary+=' · Reverb '+(m.wet===0&&m.wetTarget===0&&!m.reverbActive?'bypassed':m.reverbActive?'active':'idle')+' ('+m.reverbFrames.toLocaleString()+' tank samples)';
 if(activePalette==='output-palette')renderAudioDiagnostics();
 if(gaps>0||underruns>0)message='Audio gaps: render '+gaps+' ('+Math.round(1000*(m.renderGapFrames??0)/(ctx?.sampleRate??48000))+' ms)'+(device?' · device '+underruns:'')+' · '+message;
 if(activePalette==='matrix-palette'&&output.textContent!==message){output.textContent=message;output.title=message;}
 logSync('matrix-signal',{peak:m.peak,span:m.span,channels:m.channels,frequency:m.frequency,renderFrequency:m.renderFrequency,dspRate:m.dspRate,engineRevision:m.engineRevision,sync:m.sync,masterEnvelope:m.masterEnvelope,outputEnvelopes:m.outputEnvelopes,limited:m.limited,frame:m.frame,outputPins:connected,state:ctx?.state,renderGaps:m.renderGaps,renderGapFrames:m.renderGapFrames,underrunEvents:device?.underrunEvents,underrunDuration:device?.underrunDuration});
}
let noticeTimer;
function error(message){const el=$('error');clearTimeout(noticeTimer);el.textContent=message;el.classList.add('visible');noticeTimer=setTimeout(()=>el.classList.remove('visible'),5000);}
function setSequenceHealth(message){
 const el=$('sequence-health');el.textContent=message;el.hidden=!message;
}
function releaseScreenWake(){
 const lock=wakeLock;wakeLock=null;if(lock)lock.release().catch(()=>{});
}
async function acquireScreenWake(){
 if(!seqRunning||seqPaused||wakeLock||wakePending||!navigator.wakeLock||document.visibilityState==='hidden')return;
 wakePending=true;
 try{
  const lock=await navigator.wakeLock.request('screen');
  if(!seqRunning||seqPaused){await lock.release();return;}
  wakeLock=lock;logSync('wake-lock',{held:true});
  lock.addEventListener('release',()=>{if(wakeLock===lock)wakeLock=null;logSync('wake-lock',{held:false});});
 }catch(e){logSync('wake-lock-unavailable',{message:e.message});}
 finally{wakePending=false;}
}
function recoverAudio(){
 const audio=ctx;if(!audio||!seqRunning||seqPaused||document.visibilityState==='hidden'||audio.state==='running'||audio.state==='closed'||audioRecovery)return;
 setSequenceHealth('Audio interrupted · resuming…');
 logSync('audio-resume-attempt',{state:audio.state,beat:seqLatestRendered?.beat});
 const recovery=resumeAudio(audio).then(()=>{
  if(audio.state!=='running')throw Error('Audio device is still interrupted');
  if(ctx===audio&&seqRunning){setSequenceHealth('');logSync('audio-resumed',{state:audio.state,beat:seqLatestRendered?.beat});}
 }).catch(e=>{
  if(ctx===audio&&seqRunning&&!seqPaused){logSync('audio-resume-failed',{state:audio.state,message:e.message});setSequenceHealth('Audio interrupted · tap Pause, then Play to retry.');}
 }).finally(()=>{if(audioRecovery===recovery)audioRecovery=null;});
 audioRecovery=recovery;
}
function failSequenceAudio(detail,kind){
 logSync(kind,{message:detail,state:ctx?.state,beat:seqLatestRendered?.beat,displayBeat:seqVisualBeat,...deviceClockDiagnostics(ctx)});
 resetNotePresentation();seqRunning=false;seqPaused=false;seqAwaitingResume=false;setActiveStep(-1);seqLastNote=null;running=false;tailing=false;releaseScreenWake();
 const message='Audio stopped unexpectedly. Tap Start or Play to restart; export the sync log.';
 error(message);setSequenceHealth(message);closeAudioOutput();transport();
}
function cancelTailWatchdog(){if(tailWatchdog!==null){clearTimeout(tailWatchdog);tailWatchdog=null;}}
function closeAudioOutput(reason='graph-closed'){
 if(feedbackTraceState==='recording'||feedbackTraceState==='waiting'){feedbackTraceState='idle';feedbackTraceReport=null;renderFeedbackTrace();}
 // Disconnect the native graph even if the worklet has stopped responding.
 // Clear references first so delayed messages cannot close a new context.
 cancelTailWatchdog();outputScope?.setGraph(null,null);const audio=ctx,worklet=node,matrix=matrixNode,gain=outputGain,stage=outputStage,session=diagnosticSession;ctx=null;node=null;matrixNode=null;matrixPlaying=false;sequencePlaybackTopology=null;fittedSequencePatches=new WeakMap();outputGain=null;outputStage=null;tailing=false;emergencyStopping=false;diagnosticSession=null;tailSources.clear();
 outputClipActive=false;renderClipLight();
 if(session){try{session.worklet?.port.postMessage({type:'diagnostic-flush',flushId:'disconnect'});}catch{}}
 try{worklet?.disconnect?.();matrix?.disconnect?.();gain?.disconnect?.();stage?.disconnect?.();}catch{}
 if(session)finishDiagnostic(session,audio,session.worklet,reason);
 else if(audio?.state!=='closed'){
  // Let already rendered fade-out samples reach the device before closing
  // a functioning context. Diagnostics keeps it alive for post-roll anyway.
  if((reason==='rendered'||reason==='manual-stop-audio'||reason==='dry-timeout'||reason==='timeout')&&audio?.state==='running'&&typeof audio.getOutputTimestamp==='function'){
   const delay=Math.ceil(1000*Math.max(.025,(audio.baseLatency??0)+(audio.outputLatency??0)));
   setTimeout(()=>audio.close().catch(()=>{}),Math.min(1000,delay));
  }else audio?.close().catch(()=>{});
 }
}
function finishTail(expectedNode,expectedId,reason){
 if(expectedNode!==node||sourceId!==expectedId||running||!tailing)return;
 // Normal completion follows the actual sample-clock fade and FIR/reverb
 // drain, never an arbitrary UI timeout. A watchdog or second Stop uses
 // a native gain ramp so even a tardy worklet cannot be cut mid-wave.
 if(reason==='timeout'||reason==='dry-timeout'||reason==='manual-stop-audio'){
  if(emergencyStopping)return;
  emergencyStopping=true;cancelTailWatchdog();
  const audio=ctx,gain=outputGain?.gain;
  logSync('stop-emergency-fade',{id:expectedId,reason,state:audio?.state});
  audioGapSummary+=' · '+(reason==='manual-stop-audio'?'Stopping audio':'Processor response delayed')+' · safety fade';
  const close=(rendered)=>{
   if(node!==expectedNode||sourceId!==expectedId||running||!tailing)return;
   logSync('stop-emergency-complete',{id:expectedId,reason,fadeRendered:rendered});
   audioGapSummary+=' · '+(rendered?'safety fade rendered':'audio clock stalled; forced close');
   closeAudioOutput(reason);transport();
  };
  if(!gain||audio?.state!=='running'){close(false);return;}
  const start=audio.currentTime,end=start+.008,deadline=performance.now()+1500;
  try{const from=gain.value;gain.cancelScheduledValues?.(start);gain.setValueAtTime(from,start);gain.linearRampToValueAtTime(0,end);diagnosticEvent('safety-gain-ramp',{startContextSeconds:start,endContextSeconds:end,from,to:0,reason});}catch{close(false);return;}
  const poll=()=>{
   if(node!==expectedNode||sourceId!==expectedId||running||!tailing)return;
   if(audio.currentTime>=end+128/audio.sampleRate){close(true);return;}
   if(audio.state!=='running'||performance.now()>=deadline){close(false);return;}
   tailWatchdog=setTimeout(poll,20);
  };
  tailWatchdog=setTimeout(poll,20);renderAudioDiagnostics();return;
 }
 if(emergencyStopping)return;
 audioGapSummary+=' · tail ended';
 closeAudioOutput(reason);transport();
}
function finishSourceTail(worklet,id){
 if(!tailing||id!==sourceId)return;
 tailSources.delete(worklet);
 if(!tailSources.size)finishTail(node,id,'rendered');
}
async function shutdownForEdit(){
 while(busy||seqStarting)await new Promise(resolve=>setTimeout(resolve,20));
 if(audioTest)finishAudioTest(audioTest);
 if(!ctx&&!node&&!running&&!tailing&&!seqRunning)return;
 busy=true;transport();
 try{
  stopSequence(false);running=false;cancelTailWatchdog();
  diagnosticSession?.markStop(ctx?.currentTime);
  const audio=ctx,g=outputGain?.gain;
  if(g&&audio?.state==='running'){
   const now=audio.currentTime;g.cancelScheduledValues(now);g.setValueAtTime(g.value,now);g.linearRampToValueAtTime(0,now+.008);
   await new Promise(resolve=>setTimeout(resolve,Math.ceil(1000*(.025+(audio.baseLatency??0)+(audio.outputLatency??0)))));
  }
  closeAudioOutput('edit-shutdown');
 }finally{busy=false;transport();}
}
function stopAll(){
 if(emergencyStopping)return;
 if(audioTest)finishAudioTest(audioTest);
 if(busy)return;
 const dryStop=!seqRunning&&wet===0;
 diagnosticSession?.markStop(ctx?.currentTime);if(diagnosticSession){diagnosticSession.stopSnapshot=diagnosticPatchSnapshot();sampleDiagnosticDevice(diagnosticSession,ctx);}
 stepPreviewIndex=-1;
 stopSequence(false);seqAuditionVoice=null;running=false;matrixPlaying=false;cancelTailWatchdog();
 if(!node){closeAudioOutput();transport();return;}
 tailing=true;const stoppedNode=node,id=++sourceId;
 audioGapSummary='Stop sent · waiting for audio processor'+(dryStop?' · dry bypass':'');logSync('matrix-stop-sent',{id,wet,dryStop,state:ctx?.state});
 tailSources.clear();tailSources.add(node);
 if(matrixNode){tailSources.add(matrixNode);matrixNode.port.postMessage({type:'source',on:false,id});}
 send('source',{on:false,id});
 // Normal completion is driven by the worklet. If its render clock
 // stalls, never wait forever for the tail-ended message.
 tailWatchdog=setTimeout(()=>finishTail(stoppedNode,id,dryStop?'dry-timeout':'timeout'),dryStop?2000:Math.ceil((1.5*config.reverbTail.max+2)*1000));
 transport();
}
function stopOutputAudio(){
 if(audioTest){finishAudioTest(audioTest);return;}
 if(busy||emergencyStopping)return;
 if(running)stopAll();
 if(tailing)finishTail(node,sourceId,'manual-stop-audio');
}
function startStop(){
 if(busy)return;
 if(matrixPlaying){
  if(!seqRunning)return stopAll();
  matrixPlaying=false;
  matrixNode.port.postMessage({type:'source',on:false,id:matrixSourceId=++sourceId});
  transport();return;
 }
 return startPlayback();
}
// Native pickers can dispatch change after their opening gesture, when
// autoplay permission has expired. Prepare a silent context on the gesture.
function getAudioContext(){
 if(!ctx){
  const Audio=window.AudioContext||window.webkitAudioContext;
  if(!Audio)throw Error('Web Audio is unavailable in this browser.');
  // Android's 4 ms interactive device callback left very little margin for
  // scheduling jitter. Playback mode requests a native continuous-playback
  // buffer instead; the browser reports its actual latency.
  ctx=new Audio({latencyHint:'playback'});playbackStatsAt=-Infinity;playbackStatsSample=null;
  const audio=ctx;$('audio-rate').textContent=audio.sampleRate.toLocaleString()+' Hz';audio.addEventListener('statechange',()=>{
   if(ctx!==audio)return;
   diagnosticEvent('audio-context-state',{state:audio.state});
   if(!seqRunning){if(audio.state==='closed'){closeAudioOutput();running=false;transport();return;}if(running&&audio.state!=='running'){logSync('matrix-audio-state',{state:audio.state});$('matrix-signal').textContent='Audio device '+audio.state+' · tap Stop, then Start.';}return;}
   logSync('audio-state',{state:audio.state,beat:seqLatestRendered?.beat,...deviceClockDiagnostics(audio)});
   if(audio.state==='running'){setSequenceHealth('');return;}
   if(audio.state==='closed'){failSequenceAudio('AudioContext closed unexpectedly','audio-closed');return;}
   if(!seqPaused){setSequenceHealth('Audio interrupted · waiting to resume');recoverAudio();}
  });
 }
 return ctx;
}
function primePickerAudio(){
 if(running||busy||tailing)return;
 try{
  const audio=getAudioContext();
  audio.resume().catch(()=>{});
  // A picker may be opened without selecting a patch. Do not leave an
  // unused context running indefinitely.
  if(!node)setTimeout(()=>{
   if(ctx===audio&&!node&&!running&&!busy){
    ctx=null;audio.close().catch(()=>{});
   }
  },60000);
 }catch{}
}
function wirePickerAudio(el){
 for(const event of ['pointerdown','pointerup','click','keydown'])el.addEventListener(event,primePickerAudio);
 el.addEventListener('pointerdown',()=>{if(seqRunning)logSync('picker-open',{control:el.getAttribute?.('aria-label')??el.id,...deviceClockDiagnostics(ctx)});});
 el.addEventListener('change',()=>{if(seqRunning)logSync('picker-change',{control:el.getAttribute?.('aria-label')??el.id,...deviceClockDiagnostics(ctx)});});
}
async function resumeAudio(audio){
 if(audio.state==='running')return;
 let timer;
 try{
  await Promise.race([
   audio.resume(),
   new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Audio permission is waiting for a tap. Tap Start to audition the selected patch.')),4000);})
  ]);
 }finally{clearTimeout(timer)}
}
// Two sustained, low-level reference tones isolate the browser/device path
// from the AudioWorklet and arbitrary feedback, envelopes and wet routing.
function renderAudioDiagnostics(){
 const locked=diagnosticPreferenceLocked(),settings=$('settings-diagnostic-enabled'),heavy=$('settings-diagnostic-heavy');
 if(settings&&heavy){settings.disabled=locked;if(!$('instrument-settings').open){settings.checked=diagnosticEnabled;heavy.checked=diagnosticDetail==='heavy';}heavy.disabled=locked||!settings.checked;}
 const zip=$('diagnostic-download'),captureStatus=$('diagnostic-status');
 if(zip)zip.disabled=!lastDiagnosticZip;
 if(captureStatus&&captureStatus.textContent!==diagnosticStatus)captureStatus.textContent=diagnosticStatus;
 for(const id of ['audio-gap-summary','settings-audio-gap-summary']){const status=$(id);if(status){const text=id==='audio-gap-summary'&&audioGapSummary.startsWith('Stop acknowledged')?'':audioGapSummary;status.hidden=!text;if(status.textContent!==text)status.textContent=text;}}
 for(const kind of ['native','worklet']){
  const el=$('test-'+kind),disabled=busy||seqRunning;
  if(el.disabled!==disabled)el.disabled=disabled;
  const label=audioTest?.kind===kind?'Stop test':kind==='native'?'Device tone':'Engine tone';
  if(el.textContent!==label)el.textContent=label;
 }
}
function audioTestStatus(test){
 let events='unavailable';try{const n=test.audio.playbackStats?.underrunEvents;if(Number.isFinite(n))events=n;}catch{}
 return (test.kind==='native'?'Device':'Engine')+' tone · '+(test.kind==='native'?'native 440 Hz':test.factor+'× DSP, 440 Hz')+' · Render gaps: '+(test.kind==='native'?'not applicable':test.gaps)+' · Device underruns: '+events;
}
function finishAudioTest(test,failed=false){
 if(audioTest!==test)return;
 audioTest=null;clearTimeout(test.timer);clearTimeout(test.poll);
 try{test.node?.disconnect?.();}catch{}
 try{test.oscillator?.stop?.();}catch{}
 if(!failed)audioGapSummary=audioTestStatus(test)+' · Ended';
 test.audio.close().catch(()=>{});
 transport();
}
async function startAudioTest(kind){
 if(seqRunning||busy)return;
 if(audioTest){const same=audioTest.kind===kind;finishAudioTest(audioTest);if(same)return;}
 running=false;closeAudioOutput();
 let test;
 try{
  const Audio=window.AudioContext||window.webkitAudioContext;
  if(!Audio)throw Error('Web Audio is unavailable.');
  const audio=new Audio({latencyHint:'playback'});
  test={kind,audio,factor:dspFactor(),gaps:0,timer:null,poll:null,node:null,oscillator:null};audioTest=test;
  audioGapSummary='Starting '+kind+' test…';transport();
  await resumeAudio(audio);if(audioTest!==test)return;
  if(kind==='native'){
   const osc=audio.createOscillator(),gain=audio.createGain(),t=audio.currentTime;
   test.oscillator=osc;test.node=gain;osc.type='sine';osc.frequency.value=440;
   gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(.055,t+.015);
   gain.gain.setValueAtTime(.055,t+7.96);gain.gain.linearRampToValueAtTime(0,t+8);
   osc.connect(gain);gain.connect(audio.destination);osc.start(t);osc.stop(t+8.01);
  }else{
   await audio.audioWorklet.addModule(new URL('./engine.mjs',import.meta.url));
   if(audioTest!==test)return;
   const t=createTopology(2,2),env={delay:0,attack:0,sustain:0,startLevel:1,level:1,release:null,endLevel:1,enabled:false};
   const patch={name:'Audio diagnostic',topology:topologyStamp(t),frequency:[440,440,1,1],pins:[{source:0,row:t.output,gain:.5,pan:-1,ampEnv:env},{source:3,row:t.output,gain:.5,pan:1,ampEnv:env}],sourceEnvs:Array(4).fill(env),masterEnv:env,volume:.12,wet:0,decay:.1};
   const n=test.node=new AudioWorkletNode(audio,'patch-matrix',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2],processorOptions:{...patch,frequencies:patch.frequency,oversampling:test.factor,modulation:config.modulation}});
   n.port.onmessage=({data:m})=>{if(audioTest===test&&m.type==='matrix-signal'){test.gaps=m.renderGaps??0;audioGapSummary=audioTestStatus(test);renderAudioDiagnostics();}};
   n.onprocessorerror=()=>{if(audioTest===test){audioGapSummary='Engine tone failed';finishAudioTest(test,true);}};
   n.connect(audio.destination,OutputStageOutput);n.port.postMessage({type:'matrix-start',patch,id:1});
  }
  const poll=()=>{if(audioTest!==test)return;audioGapSummary=audioTestStatus(test);renderAudioDiagnostics();test.poll=setTimeout(poll,1000);};
  poll();test.timer=setTimeout(()=>finishAudioTest(test),8050);
 }catch(e){if(test&&audioTest===test){audioGapSummary='Audio test failed: '+e.message;finishAudioTest(test,true);}else if(!test){audioGapSummary='Audio test failed: '+e.message;transport();}}
}
async function startPlayback(mode='matrix',audition=null){
 if(projectSwitchBusy)return;
 if(audioTest)finishAudioTest(audioTest);
 if(busy||mode==='sequence'&&running||mode==='matrix'&&matrixPlaying&&!audition)return;
 const wasRunning=running;
 busy=true;cancelTailWatchdog();
 if(emergencyStopping&&outputGain&&ctx){const g=outputGain.gain;g.cancelScheduledValues?.(ctx.currentTime);g.setValueAtTime(volume,ctx.currentTime);emergencyStopping=false;}
 transport();$('error').classList.remove('visible');
 try{
  const audio=getAudioContext();
  await resumeAudio(audio);
  if(audio.state!=='running')throw Error('Audio device is not running. Tap Start again.');
  if(!node){
   await ctx.audioWorklet.addModule(new URL('./engine.mjs',import.meta.url));
   activeDSPFactor=dspFactor();
   $('audio-rate').textContent=audio.sampleRate.toLocaleString()+' Hz · DSP '+(audio.sampleRate*activeDSPFactor).toLocaleString()+' Hz';
   const capture=beginDiagnostic(audio,mode);
   let {audioCount,lfoCount}=topology;
   for(const patch of presets){const size=patchTopology(patch);audioCount=Math.max(audioCount,size.audioCount);lfoCount=Math.max(lfoCount,size.lfoCount);}
   sequencePlaybackTopology=createTopology(audioCount,lfoCount);
   const sequencePatch=fitSequencePatch(currentPreset());
   node=new AudioWorkletNode(ctx,'patch-matrix',{numberOfInputs:0,numberOfOutputs:2,outputChannelCount:[2,2],processorOptions:{diagnosticCapture:mode==='sequence'&&capture?capture.info.diagnosticMode:false,centerScale:centerScalePercent/100,oversampling:activeDSPFactor,topology:topologyStamp(sequencePlaybackTopology),frequencies:sequencePatch.frequency,volume:1,wet,decay,reverbUnlocked,pins:sequencePatch.pins,masterEnv:sequencePatch.masterEnv,sourceEnvs:sequencePatch.sourceEnvs,modulation:config.modulation}});
   const worklet=node;let startupReadyResolve;
   if(capture&&mode==='sequence')capture.worklet=worklet;
   node.onprocessorerror=e=>{if(node===worklet)failSequenceAudio(e?.message??'AudioWorklet processor error','processor-error');};
   node.port.onmessage=({data:m})=>{
    if(m.type==='scope-frequencies'){if(node===worklet&&(seqRunning&&!seqPaused||!matrixPlaying))outputScope?.setFrequencies(m.frequencies,m.triggerChannel);return;}
    if(m.type==='pin-scope'){if(node===worklet&&m.key===soloPinKey&&$('pin-scope-dialog').open)pinScopeView?.accept(m.samples,m.rate,m.frequency);return;}
    if(m.type==='pin-meter'){if(node===worklet)acceptPinMeter(m.levels);return;}
    if(m.type==='pin-solo-ended'){if(node===worklet&&soloPinKey){endPinSolo();error('Solo pin is not in the sounding patch.');}return;}
    if(m.type==='startup-ready'){capture?.event({type:m.type,atMs:performance.now(),...m});startupReadyResolve?.(m);return;}
    if(capture&&m.type==='sequence-note')capture.lastRenderedSequenceNote={name:m.voice?.startsWith('saved:')?voiceName(m.voice):m.patch?.name??draftPatchName,voice:m.voice??null,muted:!!m.muted,step:m.index,contextFrame:m.contextFrame,patchId:m.patchId};
    if(acceptDiagnostic(capture,m))return;if(capture&&['source-stopped','tailEnded','render-gap','sequence-note','sequence-complete','sequence-transport','matrix-signal'].includes(m.type))capture.event({type:'worklet-event',atMs:performance.now(),contextSeconds:audio.currentTime,message:m});if(node!==worklet)return;if(m.type==='source-stopped'){if(m.id===sourceId&&tailing){audioGapSummary='Stop acknowledged · wet '+Math.round(m.wet*100)+'% · reverb '+(m.reverbActive?'active':'empty')+' ('+m.reverbFrames.toLocaleString()+' tank samples)';logSync('matrix-stop-ack',m);renderAudioDiagnostics();}return;}if(m.type==='feedback-trace'){receiveFeedbackTrace(m);return;}if(m.type==='matrix-signal'){acceptMatrixSignal(m);return;}if(m.type==='sequence-paused'){if(seqRunning&&m.id===seqId)logSync('paused-confirmed',m);return;}if(m.type==='render-gap'||m.type==='sequence-skipped'){if(seqRunning&&m.id===seqId)logSync(m.type,m);return;}if(m.type==='sequence-transport'){acceptTransport(m);return;}if(m.type==='sequence-complete'){if(seqRunning&&m.id===seqId){logSync('sequence-complete',m);stopSequencePlayback();}return;}if(m.type==='sequence-note'){queueSequenceNote(m);return;}if(m.type==='tailEnded'&&!busy)finishSourceTail(worklet,m.id);};
    const gain=outputGain=audio.createGain();gain.gain.value=volume;node.connect(gain,OutputStageOutput);
    matrixNode=new AudioWorkletNode(audio,'patch-matrix',{numberOfInputs:0,numberOfOutputs:2,outputChannelCount:[2,2],processorOptions:{diagnosticCapture:mode==='matrix'&&capture?capture.info.diagnosticMode:false,centerScale:centerScalePercent/100,oversampling:activeDSPFactor,topology:topologyStamp(topology),frequencies:frequency,volume:1,wet,decay,reverbUnlocked,pins:pinArray(),masterEnv,sourceEnvs,modulation:config.modulation}});
    const matrix=matrixNode;
    if(capture&&mode==='matrix')capture.worklet=matrix;
    matrix.connect(gain,OutputStageOutput);
    matrix.onprocessorerror=e=>{if(matrixNode===matrix)failSequenceAudio(e?.message??'Matrix processor error','processor-error');};
    matrix.port.onmessage=({data:m})=>{
     if(acceptDiagnostic(capture,m)||matrixNode!==matrix)return;
     if(m.type==='matrix-signal')acceptMatrixSignal(m);
     if(m.type==='scope-frequencies'&&(!seqRunning||seqPaused))outputScope?.setFrequencies(m.frequencies,m.triggerChannel);
     if(m.type==='pin-meter')acceptPinMeter(m.levels);
     if(m.type==='pin-scope'&&m.key===soloPinKey&&$('pin-scope-dialog').open)pinScopeView?.accept(m.samples,m.rate,m.frequency);
     if(m.type==='pin-solo-ended'&&soloPinKey)endPinSolo();
     if(m.type==='feedback-trace')receiveFeedbackTrace(m);
     if(m.type==='tailEnded'&&!busy)finishSourceTail(matrix,m.id);
    };
   const stage=outputStage=new AudioWorkletNode(audio,'patch-output-stage',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,channelCountMode:'explicit',channelInterpretation:'discrete',processorOptions:{softClip:outputSoftClip}});
   stage.port.onmessage=({data:m})=>{
    if(outputStage!==stage)return;
    if(m.type==='output-scope-samples'){outputScope?.acceptSamples(m);return;}
    if(acceptDiagnostic(capture,m))return;
    if(m.type==='output-clip-activity'){outputClipActive=m.active;renderClipLight();}
   };
   stage.onprocessorerror=e=>{if(outputStage===stage)failSequenceAudio(e?.message??'Output stage processor error','processor-error');};
   gain.connect(stage);
   if(capture){
    const probe=capture.probe=new AudioWorkletNode(audio,'patch-output-probe',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,channelCountMode:'explicit',channelInterpretation:'discrete'});
    probe.port.onmessage=({data:m})=>acceptDiagnostic(capture,m);
    probe.onprocessorerror=()=>{capture.event({type:'probe-error',atMs:performance.now()});if(capture.finish)capture.finish('probe-error');else if(node===worklet)failSequenceAudio('Output recording processor failed','probe-error');};
    stage.connect(probe);probe.connect(audio.destination);
   }else stage.connect(audio.destination);
   outputScope?.setGraph(audio,stage,0,true);
   // Keep the synth silent until the actual worklet clock has delivered
   // 0.75 s of contiguous render frames. Initial browser/device gaps
   // are logged separately rather than allowed to interrupt the new note.
   let readyTimer;
   const ready=await new Promise(resolve=>{
    startupReadyResolve=resolve;
    readyTimer=setTimeout(()=>resolve(null),4000);
    send('prepare-start');
   });
   clearTimeout(readyTimer);startupReadyResolve=undefined;
   if(node!==worklet||ctx!==audio||audio.state!=='running')throw Error('Audio startup interrupted. Tap Start again.');
   if(!ready){logSync('startup-settle-timeout',{contextSeconds:audio.currentTime});throw Error('Audio render clock did not settle. Tap Start again.');}
   if(ready.engineRevision!==APPLICATION_VERSION)throw Error('Audio engine version mismatch (expected '+APPLICATION_VERSION+', received '+ready.engineRevision+'). Reload the page.');
   if(capture){sampleDiagnosticDevice(capture,audio);capture.event({type:'audible-start-ready',atMs:performance.now(),contextSeconds:audio.currentTime,workletReady:!!ready,frame:ready?.frame??null});}

  }
  running=true;tailing=false;audioGapSummary='';
   if(mode==='matrix'){
    matrixPlaying=true;
   const patch=audition?.patch??currentPreset();stepPreviewIndex=audition?.index??-1;
   logSync('matrix-start',{outputPins:patch.pins.filter(p=>p.row===topology.output).length,volume,wet,frequency:patch.frequency,state:audio.state,sampleRate:audio.sampleRate});
   $('matrix-signal').textContent='Checking output…';
    send('matrix-start',{patch,id:matrixSourceId=++sourceId,stepVolume:sequence?.steps[stepPreviewIndex]?.volume??1});
  }
 }catch(e){error('Cannot start audio: '+e.message);if(!wasRunning){closeAudioOutput();running=false;}}
 finally{busy=false;transport()}
}
function showStorageRecovery(cacheName,purgeRequired){
 const screen=$('storage-recovery'),status=$('storage-recovery-status'),button=$('purge-storage');
 screen.hidden=false;
 button.addEventListener('click',async()=>{
  button.disabled=true;
  status.textContent='Purging storage…';
  try{
   await storage.purge(()=>{status.textContent='Close other Pin Synth tabs and windows to finish.';});
   await archiveIO.purge();
   await (await caches.open(cacheName)).delete(purgeRequired);
   location.reload();
  }catch(e){status.textContent='Purge failed: '+e.message;button.disabled=false;}
 });
}
async function boot(){
 try{
  lockProjectUI(true);
  const cacheName='pin-synth-v'+APPLICATION_VERSION,purgeRequired=new URL('./purge-required',location.href);
  if(await globalThis.caches?.match(purgeRequired,{cacheName})){
   archiveIO=createArchiveClient();showStorageRecovery(cacheName,purgeRequired);return;
  }
 let deployedVersion,installingUpdate=false;
 updateChecker=createUpdateChecker({currentVersion:APPLICATION_VERSION,fetchVersion:fetchDeployedVersion,online:()=>navigator.onLine!==false,onAvailable:(available,version)=>{
  deployedVersion=version;
  $('update-available').hidden=!available;
 }});
  void updateChecker.check();
  for(const panel of document.querySelectorAll('.popup-panel:not(#pwa-update)'))mountPopupClose(panel,{doc:document});
  nameDialog=mountLibraryNameDialog({doc:document});
  for(const dialog of document.querySelectorAll('[data-library-dialog]')){
   for(const event of ['keydown','keyup'])dialog.addEventListener(event,e=>e.stopPropagation());
  }
  const actions={patch:savePreset,sequence:saveSequence,project:saveProject};
  for(const host of document.querySelectorAll('[data-save-kind]')){const kind=host.dataset.saveKind;consoleSaves.set(kind,mountSaveControl(host,kind,(as,name)=>runLibraryAction('Save',kind,()=>actions[kind](as,name)),{chooseName:kind=>nameDialog.open({title:'Save '+kind+' as',initial:'',action:'Save',validate:name=>kind==='patch'&&presets.some(p=>p.name.toLowerCase()===name.toLowerCase())?null:nameValidation(name)})}));}
  const response=await fetch(new URL('../config.ini',import.meta.url));if(!response.ok)throw Error('Cannot load configuration');const ini=await response.text();
  config=parseIni(ini);mountEnvelopeEditors($('envelope-grid'));readStartingTopology();readDSPPreference();readPerformancePreferences();
  readDiagnosticPreference();renderAudioDiagnostics();
  $('diagnostic-download').addEventListener('click',downloadDiagnostic);
  $('project-timings-download').addEventListener('click',()=>downloadData('Pin-Synth-project-timings.json',{applicationVersion:APPLICATION_VERSION,units:'milliseconds from operation start',timings:projectTimings}));
  for(const action of ['click','input','change','keydown','pointerdown','pointerup'])document.addEventListener(action,recordDiagnosticUI,true);
  $('feedback-trace').addEventListener('click',clickFeedbackTrace);$('test-native').addEventListener('click',()=>startAudioTest('native'));$('test-worklet').addEventListener('click',()=>startAudioTest('worklet'));
  registerPowerList();registerEnvelopeGraph(config);
   const scaleButton=$('freq-scale');const sc=config.freqEnvelopeScale;let scale=sc.default;try{const saved=Number(localStorage.getItem('pin-synth-frequency-viewport-scale'));if(saved>=sc.min&&saved<=sc.max)scale=saved;}catch{}const applyScale=v=>{scale=v;scaleButton.textContent=String(v);$('freq-graph').setScale(v);try{localStorage.setItem('pin-synth-frequency-viewport-scale',String(v));}catch{}};const scaleBinding=bindNumberSpinner(scaleButton,{...sc,getValue:()=>scale,setValue:v=>{applyScale(v);scaleBinding.refresh();},isEnabled:()=>!selectedMaster||allEnvelopeScope(),pixelsPerTick:12,fling:false});applyScale(scale);scaleBinding.refresh();setFrequencyViewportScale=v=>{applyScale(v);scaleBinding.refresh();};
  setRange($('scope-black-duration'),config.scopeBlackDuration,config.scopeBlackDuration.default);
  setRange($('scope-trace-brightness'),config.scopeTraceBrightness,config.scopeTraceBrightness.default);
  readScopePreferences();try{editorSelectionPreference=JSON.parse(localStorage.getItem(editorSelectionKey));}catch{}
  if(typeof IntersectionObserver==='function'){try{outputScope=new ScopeComparison({modeSelect:$('scope-implementation'),refreshSelect:$('scope-refresh-rate'),resolutionSelect:$('scope-resolution'),presentationSelect:$('scope-presentation'),cyclesSelect:$('scope-cycles'),blackDuration:$('scope-black-duration'),blackDurationValue:$('scope-black-duration-value'),blackOverlay:$('scope-black-overlay'),brightness:$('scope-trace-brightness'),brightnessValue:$('scope-trace-brightness-value'),lineWidthSelect:$('scope-line-width'),canvas:$('scope-canvas'),freeze:$('scope-freeze'),copyWindow:$('scope-copy-window'),windowSelect:$('scope-window'),rangeSelect:$('scope-range'),edgeSelect:$('scope-edge'),independent:$('scope-independent'),rangeLabel:$('scope-range-label'),status:$('scope-status'),diagnosticTiming:$('scope-diag-timing'),diagnosticChannels:$('scope-diag-channels'),playbackLabel:$('output-playback'),getPlaybackInfo:()=>({version:APPLICATION_VERSION,volume,wet,clipLight:outputClipActive,clock:seqRunning?"sequence elapsed":"patch elapsed",name:outputPlaybackLabel(),startedAt:seqRunning?sequencePlaybackStartedAt:matrixPlaybackStartedAt,delayFrames:(activeDSPFactor>1?24:0)+outputClipLookaheadFrames(ctx.sampleRate)}),onFreeze:freezeOutputDiagnostics,onCopyError:error,onAutoActive:enabled=>send('scope-active',{enabled})});}catch{$('scope-status').textContent='Scope unavailable';}}
  // Load existing browser data before enabling editing or painting the matrix.
  archiveIO=createArchiveClient();
  let projectCatalog;
  const storageMode=await storage.open([presetKey,stateKey,draftSequenceKey,savedSequencesKey,envelopeProfileKey,projectManifestKey,redoKey],data=>{
   projectCatalog=readProjectCatalog(data);
   if(Object.hasOwn(data.get(stateKey)??{},'current'))throw Error('Stored draft patch uses an incompatible format.');
   if(data.has(draftSequenceKey)&&!Object.hasOwn(data.get(draftSequenceKey)??{},'draftSequence'))throw Error('Stored draft sequence uses an incompatible format.');
  });
  if(storageMode!=='indexeddb'){
   const notice=$('error');
   clearTimeout(noticeTimer);
   notice.classList.add('startup-error');
   document.body.append(notice);
   return;
  }
  await archiveIO.open();
  $('update-available').addEventListener('click',async event=>{
   const button=event.currentTarget,version=deployedVersion;
   if(projectSwitchBusy||projectSaveBusy||installingUpdate)return;
   if(!approve('Install update? Your current unsaved settings will be retained. Playback will stop.'))return;
   installingUpdate=true;button.disabled=true;lockProjectUI(true);
   try{
    stopEnvelopeGestures();finishSliderEdit();finishSequenceChange();persistState();if(sequence)persistSequence();storage.checkpoint();
    if(await storage.flush()===false)throw Error('Update cancelled: unable to save current settings.');
    await installPwaVersion(version);
    approvedReload=true;location.reload();
   }catch(e){error(e.message);installingUpdate=false;button.disabled=false;lockProjectUI(false);}
  });
   envelopeProfiles=storage.read(envelopeProfileKey,{amp:{},freq:{}});setupEnvelopeProfiles();
  history=storage.readUndo('patch');sequenceHistory=storage.readUndo('sequence');projectHistory=storage.readUndo('project');
  const logs=undoLogs(),redo=storage.read(redoKey,{});
  for(const kind of historyKinds){
   undoSerial=Math.max(undoSerial,logs[kind].at(-1)?.undoOrder??0);
   for(const e of redo[kind]??[]){redoLogs[kind].push(e);redoSerial=Math.max(redoSerial,e.redoOrder??0);}
  }
  const savedState=storage.read(stateKey,null);
  if(savedState?.draftPatch&&!validPreset(savedState.draftPatch)){storage.write(stateKey+':unsupported',savedState);error('The previous draft patch uses an unsupported format and was retained separately.');}
  let size=startingTopology;
  if(validPreset(savedState?.draftPatch)){try{size=patchTopology({topology:savedState.topology??savedState.draftPatch.topology});}catch{size=patchTopology(savedState.draftPatch);}}
  configureModelTopology(size.audioCount,size.lfoCount,config);
  renderMatrix();
  const draftPatch=readPatchState();
  setRange($('pin-volume'),config.pinVolume,config.pinVolume.default);$('pin-min').textContent=pct(config.pinVolume.min);$('pin-max').textContent=pct(config.pinVolume.max);
  patchEditBaseline=savedState?.patchEditBaseline??null;
  if(draftPatch)restorePreset(draftPatch,false,true,true,true);else{resetPatch();applyEditorSelection();updatePins();updateFrequencyUI();commitPatchChange(null);}
  patchEditBaseline??=patchSignature(currentPreset());
  $('matrix-step-preview').addEventListener('click',()=>setStepPreview(!stepPreviewEnabled));
  window.addEventListener('beforeunload',event=>{if(!approvedReload&&patchEditDirty()){event.preventDefault();event.returnValue='';}});
  $('reverb-unlock').addEventListener('click',toggleReverb);
  $('output-soft-clip').addEventListener('click',toggleOutputSoftClip);
  const centerSlider=$('frequency');
  centerSlider.addEventListener('pointerdown',()=>{if(!centerSlider.disabled)beginSliderEdit('frequency')});
  centerSlider.addEventListener('input',e=>{if(centerSlider.disabled)return;beginSliderEdit('frequency');editCenterFrequency(2**Number(e.target.value));sliderEdit.edited=true;rememberConnected();updateSaveButton();});
  for(const evt of ['change','blur','pointerup','pointercancel'])centerSlider.addEventListener(evt,finishSliderEdit);
  wireSlider('pin-volume',editPinGain);setRange($('pin-pan'),config.pinPan,config.pinPan.default);wireSlider('pin-pan',editPinPan);renderPinPan();
  $('remove').addEventListener('click',removeSelectedPin);
  for(const kind of envelopeKinds){
   const graph=$(kind+'-graph');
   graph.addEventListener('envelopestart',()=>{for(const other of envelopeKinds)if(other!==kind)$(other+'-graph').stop?.();for(const spinner of distributionSpinners.values())spinner.stop();if(newRandomMode)beginTemplateGesture();else beginSliderEdit(kind+'-graph');});
   graph.addEventListener('envelopeend',()=>{if(newRandomMode)finishTemplateGesture();else finishSliderEdit();});
   graph.addEventListener('envelopechange',e=>{
    const {envelope,fields,levelShift}=e.detail,values=Object.fromEntries(fields.map(f=>[f,envelope[f]]));
    if(newRandomMode){for(const [f,v] of Object.entries(values))setTemplateField(kind,f,v);}
    else{if(levelShift!==undefined)applyEnvelopeVerticalShift(kind,envelopeTargets(kind),levelShift);else applyEnvelopeValues(kind,envelopeTargets(kind),values);if(sliderEdit?.before)sliderEdit.edited=true;rememberConnected();updateSaveButton();}
    renderEnvelopeUI();
   });
   for(const field of envelopeFields){
    const valueControl=$(kind+'-'+field+'-value'),level=envelopeLevelFields.includes(field),log=kind==='freq'&&level,range=log?{min:config.freqEnvelopeOctave.min*12,max:config.freqEnvelopeOctave.max*12,default:config.freqEnvelopeOctave.default*12,step:1}:level?envConfig(kind,field):config.envelopeTime;
    const current=()=>envelopeControlValue(kind,field,envelopeReadFields(kind,envelopeTargets(kind)));
    const get=()=>{const v=current();return log?(v>0?Math.log2(v)*12:range.min):v===null?range.max:Number.isFinite(v)?v:range.default;};
    const set=v=>{const next=log?2**(v/12):v;if(newRandomMode)setTemplateField(kind,field,next);else applyEnvelopeValues(kind,envelopeTargets(kind),{[field]:next});renderEnvelopeUI();};
    const enabled=()=>(newRandomMode||envelopeTargets(kind).length>0)&&!(kind==='amp'&&field==='delay'&&(newRandomMode?outputDelayForbidden(templateFieldKey(kind,field)):envelopeTargets(kind).every(k=>outputDelayForbidden(k))));
    const valueBinding=bindNumberSpinner(valueControl,{min:range.min,max:range.max,step:range.step,getValue:get,setValue:set,isMixed:()=>current()===undefined,onStart:()=>{if(newRandomMode)beginTemplateGesture();else beginSliderEdit(kind+'-'+field);},onEnd:()=>{if(newRandomMode)finishTemplateGesture();else finishSliderEdit();},isEnabled:enabled,onTap:field==='release'?()=>{const v=current()===null?$(kind+'-graph').finiteTime(field):null;if(newRandomMode)setTemplateField(kind,field,v);else applyEnvelopeValues(kind,envelopeTargets(kind),{[field]:v});renderEnvelopeUI();}:undefined});
    envelopeValueSpinners.set(kind+'-'+field,valueBinding);
    const spin=$(kind+'-'+field+'-distribution');
    const binding=bindNumberSpinner(spin,{min:0,max:100,step:10,getValue:()=>templateValue(kind,templateFieldKey(kind,field),field).percent,setValue:v=>{setTemplateField(kind,field,undefined,v);renderEnvelopeUI();},onStart:()=>{for(const k of envelopeKinds)$(k+'-graph').stop?.();beginTemplateGesture();},onEnd:finishTemplateGesture,isEnabled:()=>newRandomMode&&!(kind==='amp'&&field==='delay'&&(extraSelectedPins.size&&!matrixAllMode?pinSelectionKeys().every(k=>outputDelayForbidden(k)):outputDelayForbidden(envelopeScope(kind)))),pixelsPerTick:8});
    distributionSpinners.set(kind+'-'+field,binding);
   }
  }
  for(const kind of envelopeKinds)$(kind+'-envelope-enabled').addEventListener('change',e=>setScopedEnvelopeEnabled(kind,e.target.checked));
  for(const mode of ['pin','source','master','all','random'])$('envelope-target-'+mode).addEventListener('click',()=>setEnvelopeEditTarget(mode));
  $('random-envelopes').addEventListener('click',randomEnvelopes);
  $('trigger').addEventListener('click',triggerEnvelopes);
  wireSlider('output-volume',v=>editOutputField('volume',v));
  wireSlider('wet',v=>editOutputField('wet',v));
  wireSlider('tail',v=>editOutputField('decay',v));
  $('play').addEventListener('click',startStop);$('output-stop-audio').addEventListener('click',stopOutputAudio);$('reset').addEventListener('click',newPatch);$('reset').disabled=false;$('random').addEventListener('click',randomPatch);$('random').disabled=false;$('back').addEventListener('click',()=>backPatch());$('redo').addEventListener('click',redoPatch);updateSaveButton();
  wireFileExchange('patch',async file=>{if(await importBundle(await readArchiveFile(file),'patches'))closeSavedPatchList();});
  wirePickerAudio($('saved-patches'));
  document.addEventListener('keydown',e=>{
   if((libraryActionBusy||projectSwitchBusy||projectSaveBusy||installingUpdate)&&!e.target.closest?.('dialog:modal')){
    e.preventDefault();e.stopImmediatePropagation();
   }
  },true);
  const objectNames=projectCatalog?.entries.find(entry=>entry._id===projectCatalog.active)?._summary.objects??{};
  lazyRendering=true;readPresets(objectNames);setupSequence(objectNames);await setupProjects(projectCatalog);setupInstrumentSettings();updateBack();transport();
  lockProjectUI(false);
  void nameAllocator.requestPersistence();
  void nameAllocator.reserveExisting(allLibraryNames()).catch(e=>error('Naming history: '+e.message));
  document.addEventListener('visibilitychange',()=>{syncPinInspection();if(document.visibilityState==='hidden'&&!libraryActionBusy){finishSliderEdit();persistState();if(sequence)persistSequence();void storage.flush()}if(seqRunning){logSync('visibility',{state:document.visibilityState,...deviceClockDiagnostics(ctx)});if(document.visibilityState==='visible'){acquireScreenWake();recoverAudio();}}});
  for(const event of ['focus','blur'])window.addEventListener(event,()=>{if(seqRunning){logSync('window-'+event,deviceClockDiagnostics(ctx));if(event==='focus'){acquireScreenWake();recoverAudio();}}});
  window.addEventListener('pagehide',()=>{if(!libraryActionBusy){finishSliderEdit();persistState();if(sequence)persistSequence();}storage.checkpoint();void storage.flush()});
 }catch(e){error(e.message)}
}
boot();
