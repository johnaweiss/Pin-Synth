# Step patch editing

Step patch editing: the design the owner rejected, with the reasons, its obsolete PENDING.md items and its v156 code, kept so parts can be reused if the functionality returns.

## Step patch editing session (v131–v156)

- Design: Edit patch in the step pane opened an isolated editing session for the step's patch.
  - Current was buffered while the session lasted (a clone of Current and of pin memory), and restored when the session ended.
  - Unsaved changes were sent to the audio engine as a transient preview, heard in the steps playing that patch.
  - The Synthesizer showed "Editing step N" ("Live editing step N" while the sequence ran) and a Return to step button.
  - A library load during the session changed only the preview sound; Save As with a new name assigned the new patch to the step; Return to step asked before discarding unsaved changes.
  - Steps could be assigned Current. Matrix edits to Current reached every step assigned Current at once, from a copy of Current kept in the sequence and in the engine.
- Reason: Current can no longer be assigned to a step. Editing a step's patch is a normal patch editing session, with no special handling and no step editing session indicator.
- Code: v156, `src/js/app.mjs` (`namedStepEdit`, `beginNamedStepEdit`, `finishNamedStepEdit`, `previewNamedStep`, `selectEditedStepPreset`, `sharedCurrentEdit`, `rememberSharedCurrentPatch`, `returnToEditedStep`, `seqWorkingPatch`, `sequence.currentPatch`), `src/js/engine.mjs` (`sequence-edit-preview`, `sequenceCurrentPatch`), `index.html` (`matrix-step-indicator`, `matrix-return-step`), `src/js/model.mjs`, `src/js/sequence-performance.mjs` and `src/js/modulation-demos.mjs`. The code is copied below, verbatim from git commit a6f65ad (v156), with each line's number in a leading comment. A reference inside a function under 45 lines is copied with its whole function; otherwise only the line is copied.
- Former PENDING.md entry (v131), merged into entry 24: "v131: isolated named-step edit sessions; unsaved edits are transient audio previews only, discard on return with confirmation; Save overwrites the original shared name, Save As assigns only the edited step, buffered Current is preserved."
- PENDING.md entry 24 text removed by this decision:
  - "A Matrix edit affects sequencer steps only in two cases: before saving, it immediately affects every step assigned Current; after saving with a name, it affects every step assigned that named patch. Steps with other patches are unchanged." (the first case)
  - "Clicking Edit patch on a step whose patch is not Current:"
  - "Current stays in the Matrix's existing editing buffer, with no copy operation."
  - "Unsaved changes are transient audio previews, heard only in that step."
- Earlier PENDING.md entry 24 bullet, dropped in a later revision of that entry: "Editing Current in the Matrix applies to every step that uses Current and leaves steps with other patches unchanged. Edit patch on a Current step edits Current itself; loading a saved patch there replaces Current, keeping all Current assignments."
- PENDING.md entry 24 and 46 text dropped later, when the owner ruled that the Matrix is never linked to a step, that a patch being edited is previewed live in every step it's assigned to, and that ending an edit has one definition:
  - "Clicking Edit patch on a step:" (its remaining sub-bullets were folded into entry 24)
  - "Hearing a step's patch only in that step is normal playback behavior, whether or not Edit patch was clicked, so it uses common playback code."
  - "Loading a saved patch from the library assigns it to that step immediately, leaving other steps, transport and the saved library untouched."
  - "A Matrix edit affects sequencer steps only after saving with a name: it then affects every step assigned that named patch. Steps with other patches are unchanged."
- PENDING.md entry 39 text dropped by the same ruling: "and assigns it to this step" (from "Save As onto an existing patch's name overwrites that patch and assigns it to this step; every step it is assigned to gets the change.")
- PENDING.md entry 24 text replaced by the owner's revision (the revision drops "shared Current,"): "Loading a saved patch from the library assigns it to that step immediately, leaving shared Current, other steps, transport and the saved library untouched."
- PENDING.md entry 22 (Patch editing and sequencer steps) bullet dropped by the rulings that editing a step's patch is a normal patch editing session and that any patch loaded from storage can be edited and saved the same way: "Two patches can be edited in the Matrix: the Current patch, or a saved patch assigned to one or more sequencer steps."
- PENDING.md entry 22 (Patch editing and sequencer steps) text dropped by the owner's ruling that steps never sound with the Matrix's settings unless the user is editing a patch used in the active sequence, with no exception for Random steps: "When no saved patches exist, a Random step plays the patch in the Matrix only if this button is enabled; otherwise it plays nothing."
- PENDING.md entry 2 (Patch copies in steps) text replaced by the owner's revision (step copies stay, as hidden copies of saved patches whose editing is disallowed; only the sequence field for copies is removed): "Target: remove the code that stores edited patch copies in steps and sequences, so a step or sequence has no way to hold a copy that deviates from a saved, named patch. No check for deviating copies. Hidden copies of saved patches, for performance, are in entry 31. Currently: steps hold their own edited copies of their patches (step.drafts). Sequences have a field for edited patch copies (sequence.voiceDrafts), which the app loads, saves and sends to the engine, but no code writes edits into it: its only writer (rememberVoicePatch) is unreachable, so only stored data from earlier versions can fill it. The code calls both "drafts"." and, from the moved step selection target, "Matrix edits are never stored in a step, whether a step is selected or the sequence is playing."

### Code

#### `src/js/app.mjs`

```js
/* 104 */ function setCenterScalePercent(value){
/* 105 */  const next=configuredValue(value,config.centerFrequencyScale);
/* 106 */  if(liveInspection()){if(seqActive>=0)rememberStepPatch(seqActive,seqLiveNote.voice,{...seqLiveNote.patch,centerScalePercent:next});}
/* 107 */  else{centerScalePercent=next;sendPatch(false,p=>({...p,centerScalePercent:next}));}
/* 108 */  updateFrequencyUI(false);updateSaveButton();
/* 109 */ }

/* 192 */ function setEnvelopeEditTarget(mode){
/* 193 */  if(seqPreviewPending||!['pin','source','master','all','random'].includes(mode))return false;
/* 194 */  const prior=rememberedEnvelopeSelection();
/* 195 */  if(mode==='pin'&&!prior.keys.length||mode==='source'&&prior.source===null)return false;
/* 196 */  stopEnvelopeGestures();rememberEnvelopeSelection();
/* 197 */  newRandomMode=mode==='random';matrixAllMode=mode==='all'||newRandomMode;selectedMaster=mode==='master';
/* 198 */  if(mode==='pin')setPinSelection(prior.keys);
/* 199 */  else if(mode==='source'||mode==='master'){extraSelectedPins.clear();selectedPin=null;selectedSource=mode==='source'?prior.source:null;}
/* 200 */  updatePins();updateFrequencyUI();renderEnvelopeUI();saveEditorSelection();return true;
/* 201 */ }

/* 202 */ function renderEnvelopeTarget(){
/* 203 */  const active=envelopeEditTarget(),prior=rememberedEnvelopeSelection();
/* 204 */  for(const mode of ['pin','source','master','all','random']){
/* 205 */   const b=$('envelope-target-'+mode);b.setAttribute('aria-pressed',String(active===mode));
/* 206 */   b.disabled=seqPreviewPending||mode==='pin'&&!prior.keys.length||mode==='source'&&prior.source===null;
/* 207 */  }
/* 208 */ }

/* 217 */ function clearRedo(){
/* 218 */  const dirty=patchRedo.length||sequenceRedo.length;patchRedo.length=0;sequenceRedo.length=0;if(dirty)persistRedo();
/* 219 */  if(namedStepEdit)namedStepEdit.redo.length=0;
/* 220 */  updateRedoButtons();
/* 221 */ }

/* 222 */ function updateRedoButtons(){
/* 223 */  const doc=globalThis.document;
/* 224 */  for(const [id,count] of [['redo',(namedStepEdit?.redo??patchRedo).length],['sequence-redo',sequenceRedo.length],['global-redo',namedStepEdit&&activePalette==='matrix-palette'?namedStepEdit.redo.length:patchRedo.length+sequenceRedo.length]]){
/* 225 */   const el=doc?.getElementById(id);if(el){el.disabled=!count;el.title='Redo previous change ('+count+')';}
/* 226 */  }
/* 227 */ }

/* 263 */ let seqSelected=-1,seqEditingVoice=undefined,seqWorkingPatch=null,seqLiveNote=null,seqPreviewPending=false,seqExplicitEdit=false,namedStepEdit=null;

/* 427 */ function selectInstrument(index){
/* 428 */  if(seqPreviewPending)return;
/* 429 */  stopEnvelopeGestures();rememberEnvelopeSelection();matrixAllMode=false;newRandomMode=false;
/* 430 */  selectedMaster=false;extraSelectedPins.clear();selectedPin=null;selectedSource=index;updatePins();updateFrequencyUI();saveEditorSelection();
/* 431 */ }

/* 506 */ function selectedOutputKeys(){if(seqPreviewPending)return [];const keys=allEnvelopeScope()?(liveInspection()?seqLiveNote.patch.pins.map(p=>pinKey(p.source,p.row)):[...pins.keys()]):connectedSelectedPins();return keys.filter(k=>Number(k.split(':')[1])===topology.output);}

/* 509 */ function editPinPan(value){const keys=new Set(selectedOutputKeys());if(!keys.size)return;const all=allEnvelopeScope();const transform=base=>({...base,pins:base.pins.map(p=>(all?p.row===patchTopology(base).output:keys.has(pinKey(p.source,p.row)))?{...p,pan:value}:p)});if(liveInspection()){if(seqActive>=0)rememberStepPatch(seqActive,seqLiveNote.voice,transform(seqLiveNote.patch));}else{for(const key of keys)setPinPan(key,value);sendPatch(false,transform);}renderPinPan();}

/* 517 */ function sendPatch(retrigger=false,rangeTransform=null){
/* 518 */  if(seqSelected>=0){
/* 519 */   if(!seqPreviewPending){
/* 520 */    const patch=currentPreset(voiceName(seqEditingVoice));rememberRangePatch(seqEditingVoice,patch,retrigger,rangeTransform);
/* 521 */    if(!seqRunning)send('patch',{frequency:patch.frequency,centerScalePercent:patch.centerScalePercent,pins:patch.pins,sourceEnvs:patch.sourceEnvs,masterEnv:patch.masterEnv,retrigger});
/* 522 */   }
/* 523 */   return;
/* 524 */  }
/* 525 */  send('patch',{frequency:[...frequency],centerScalePercent,pins:pinArray(),sourceEnvs:sourceEnvs.map(e=>({...e})),masterEnv:{...masterEnv},retrigger});
/* 526 */ }

/* 529 */ function amplitudeTargets(){
/* 530 */  if(allEnvelopeScope())return [...(liveInspection()?seqLiveNote.patch.pins.map(p=>pinKey(p.source,p.row)):pins.keys())];
/* 531 */  if(selectedMaster)return ['master'];
/* 532 */  if(sourceOnlyScope())return [];
/* 533 */  return connectedSelectedPins();
/* 534 */ }

/* 578 */ function applyEnvelopeValues(kind,targets,values){
/* 579 */  if(seqPreviewPending||!targets.length)return;
/* 580 */  const single=kind==='amp'&&targets.length===1&&targets[0]==='master'||!allEnvelopeScope()&&(kind==='amp'?(selectedMaster||selectedPin!==null):selectedSource!==null);
/* 581 */  // The matrix is intentionally frozen during unselected playback. Never
/* 582 */  // create or overwrite stored envelopes at its disconnected intersections.
/* 583 */  const edits=targets.filter(key=>kind!=='amp'||key==='master'||pins.has(key))
/* 584 */   .flatMap(key=>changeEnvelopeFields(kind,key,values));
/* 585 */  for(const [field,value] of Object.entries(values)){
/* 586 */   if(single)delete globalEnvelopeFields[kind][field];
/* 587 */   else if(edits.length){const actual=edits.filter(e=>e.field===field).map(e=>e.value);if(actual.every(v=>v===actual[0]))globalEnvelopeFields[kind][field]=actual[0];else delete globalEnvelopeFields[kind][field];}
/* 588 */  }
/* 589 */  if(seqSelected>=0){
/* 590 */   for(const edit of edits){const old=sequenceEnvelopeEdits[kind].get(edit.key);if(old)delete old[edit.field];}
/* 591 */   // The complete edited voice is persistent, even when the sequencer is
/* 592 */   // stopped or a different note is currently sounding. No retrigger.
/* 593 */   sendPatch(false,base=>{
/* 594 */    const connected=new Set(base.pins.map(p=>pinKey(p.source,p.row)));
/* 595 */    const keys=kind==='amp'?(allEnvelopeScope()?[...connected]:targets.filter(key=>key==='master'||connected.has(key))):targets;
/* 596 */    return patchWithEnvelopeFields(base,kind,keys.flatMap(key=>Object.entries(values).map(([field,value])=>({key,field,value:envelopeFieldValue(kind,key,field,value)}))));
/* 597 */   });
/* 598 */  }else if(seqRunning){
/* 599 */   // For bulk amplitude edits enumerate each voice's own connected routes,
/* 600 */   // not the frozen editor or the entire matrix. Dormant pin memories are
/* 601 */   // never included, and a selected pin only affects existing connections.
/* 602 */   const voices=[seqLiveNote?.voice??null];
/* 603 */   for(const voice of voices){
/* 604 */    const base=stepPatchFor(seqActive,voice);if(!base||seqActive<0)continue;
/* 605 */    const connected=new Set(base.pins.map(p=>pinKey(p.source,p.row)));
/* 606 */    const keys=kind==='amp'?(allEnvelopeScope()?[...connected]:targets.filter(key=>key==='master'||connected.has(key))):targets;
/* 607 */    if(keys.length)rememberStepPatch(seqActive,voice,patchWithEnvelopeFields(base,kind,keys.flatMap(key=>Object.entries(values).map(([field,value])=>({key,field,value:envelopeFieldValue(kind,key,field,value)})))));
/* 608 */   }
/* 609 */  }else if(edits.length)sendPatch();
/* 610 */ }

/* 611 */ function applyEnvelopeVerticalShift(kind,targets,delta){
/* 612 */  if(seqPreviewPending||!targets.length||!Number.isFinite(delta)||!delta)return;
/* 613 */  const all=allEnvelopeScope();
/* 614 */  const shift=(key,env)=>kind==='freq'?shiftFrequencyEnvelope(env,delta,config.freqEnvelopeOctave.min,config.freqEnvelopeOctave.max):shiftEnvelopeLevels(env,delta,fieldConfig(kind,key,'level').max);
/* 615 */  const transform=base=>{
/* 616 */   const patch=normalizePreset(base);
/* 617 */   if(kind==='freq')for(const key of targets){if(patch.sourceEnvs[key])patch.sourceEnvs[key]=shift(key,patch.sourceEnvs[key]);}
/* 618 */   else{
/* 619 */    const selection=new Set(targets),remembered=new Map(patch.envelopes.map(e=>[e.key,e.ampEnv]));
/* 620 */    if(selection.has('master'))patch.masterEnv=shift('master',patch.masterEnv);
/* 621 */    patch.pins=patch.pins.map(pin=>{const key=pinKey(pin.source,pin.row);if(!all&&!selection.has(key))return pin;
/* 622 */     const ampEnv=shift(key,pin.ampEnv);remembered.set(key,ampEnv);return {...pin,ampEnv};});
/* 623 */    patch.envelopes=[...remembered].sort(([a],[b])=>a.localeCompare(b)).map(([key,ampEnv])=>({key,ampEnv}));
/* 624 */   }
/* 625 */   return patch;
/* 626 */  };
/* 627 */  if(seqRunning&&seqSelected<0){
/* 628 */   const voice=seqLiveNote?.voice??null,base=stepPatchFor(seqActive,voice);
/* 629 */   if(base&&seqActive>=0)rememberStepPatch(seqActive,voice,transform(base));
/* 630 */  }else{
/* 631 */   for(const key of targets){
/* 632 */    if(kind==='amp'&&key!=='master'&&!pins.has(key))continue;
/* 633 */    const e=shift(key,getEnvelope(kind,key));
/* 634 */    if(kind==='freq')sourceEnvs[key]=e;else if(key==='master')masterEnv=e;else envelopeSettings.set(key,e);
/* 635 */   }
/* 636 */   sendPatch(false,transform);
/* 637 */  }
/* 638 */  if(all&&envelopeLevelFields.every(f=>Number.isFinite(globalEnvelopeFields[kind][f]))){
/* 639 */   const e=shift(targets[0],globalEnvelopeFields[kind]);for(const f of envelopeLevelFields)globalEnvelopeFields[kind][f]=e[f];
/* 640 */  }else for(const f of envelopeLevelFields)delete globalEnvelopeFields[kind][f];
/* 641 */ }

/* 660 */ function voiceName(voice){return voice?.startsWith('saved:')?voice.slice(6):'Current patch'}

/* 661 */ function liveInspection(){return seqRunning&&seqSelected<0&&!seqLastNote?.muted&&!!seqLiveNote?.patch}

/* 662 */ function livePin(key){return seqLiveNote?.patch?.pins.find(p=>pinKey(p.source,p.row)===key)}

/* 663 */ function liveEnvelope(kind,key){
/* 664 */  const patch=seqLiveNote?.patch;
/* 665 */  const base=kind==='freq'?patch?.sourceEnvs?.[key]:key==='master'?patch?.masterEnv:livePin(key)?.ampEnv??patch?.envelopes?.find(e=>e.key===key)?.ampEnv;
/* 666 */  return base??defaultEnvelope(kind==='amp'&&key==='master'?'master':kind);
/* 667 */ }

/* 668 */ function renderScopedEnabled(){
/* 669 */  for(const kind of envelopeKinds){
/* 670 */   const box=$(kind+'-envelope-enabled'),label=$(kind+'-enable-label');
/* 671 */   if(newRandomMode){
/* 672 */    box.disabled=seqPreviewPending;box.checked=randomDistributionEnabled[kind];box.indeterminate=false;
/* 673 */    label.textContent='Enabled';box.title='Checked: use configured distributions. Unchecked: fully random.';
/* 674 */   }else{
/* 675 */    const envs=envelopeTargets(kind).map(k=>liveInspection()?liveEnvelope(kind,k):getEnvelope(kind,k)).filter(Boolean);
/* 676 */    const enabled=envs.filter(e=>e.enabled!==false).length;
/* 677 */    box.disabled=seqPreviewPending||!envs.length;box.checked=envs.length>0&&enabled===envs.length;
/* 678 */    box.indeterminate=enabled>0&&enabled<envs.length;
/* 679 */    label.textContent='Enabled';
/* 680 */    box.title=box.indeterminate?'Mixed envelope states · click to enable all in scope':'Enable envelopes in the selected editing scope';
/* 681 */   }
/* 682 */   box.setAttribute('aria-checked',box.indeterminate?'mixed':String(box.checked));
/* 683 */  }
/* 684 */ }

/* 685 */ function setScopedEnvelopeEnabled(kind,enabled){
/* 686 */  if(seqPreviewPending)return;
/* 687 */  if(newRandomMode){setRandomDistributionEnabled(kind,enabled);renderEnvelopeUI();return;}
/* 688 */  const targets=envelopeTargets(kind);if(!targets.length)return;
/* 689 */  stopEnvelopeGestures();const all=allEnvelopeScope(),before=beginPatchChange('Envelope enable');
/* 690 */  const transform=base=>{
/* 691 */   const connected=new Set(base.pins.map(p=>pinKey(p.source,p.row)));
/* 692 */   const keys=kind==='amp'?(all?[...connected]:targets.filter(k=>k==='master'||connected.has(k))):targets;
/* 693 */   return patchWithEnvelopeFields(base,kind,keys.map(key=>({key,field:'enabled',value:enabled})));
/* 694 */  };
/* 695 */  if(seqRunning&&seqSelected<0){
/* 696 */   const voice=seqLiveNote?.voice??null,base=stepPatchFor(seqActive,voice);
/* 697 */   if(base&&seqActive>=0)rememberStepPatch(seqActive,voice,transform(base));
/* 698 */  }else{
/* 699 */   for(const key of targets)if(kind!=='amp'||key==='master'||pins.has(key))changeEnvelopeFields(kind,key,{enabled});
/* 700 */   sendPatch(false,transform);
/* 701 */  }
/* 702 */  renderEnvelopeUI();commitPatchChange(before);
/* 703 */ }

/* 709 */ function renderEnvelopeProfileButtons(kind,targets){
/* 710 */  const disabled=newRandomMode||seqPreviewPending||!targets.length;
/* 711 */  const picker=$(kind+'-profile'),choices=profileChoices(kind),scope=profileScope(kind,targets);
/* 712 */  const shapes=targets.map(k=>liveInspection()?liveEnvelope(kind,k):getEnvelope(kind,k));
/* 713 */  const matches=e=>shapes.length>0&&shapes.every(shape=>envelopeFields.every(f=>shape?.[f]===e[f]));
/* 714 */  const exact=Object.keys(choices).find(n=>matches(choices[n]));
/* 715 */  const origin=profileOrigins.get(scope),name=exact??(Object.hasOwn(choices,origin)?origin:null);
/* 716 */  selectedProfiles[kind]=name??null;if(exact)profileOrigins.set(scope,exact);
/* 717 */  setPickerLabel(picker,name,!!name&&!matches(choices[name]));picker.disabled=disabled;$(kind+'-profile-save').disabled=disabled;
/* 718 */  $(kind+'-profile-delete').disabled=disabled||!name||isBuiltinProfile(name);
/* 719 */ }

/* 787 */ function renderEnvelopeKind(kind,targets,envs){
/* 788 */  renderEnvelopeProfileButtons(kind,targets);
/* 789 */  const key=envelopeScope(kind),type=kind==='amp'&&key==='master'?'master':kind;
/* 790 */  // A disabled envelope is editable but its shape cannot affect sound.
/* 791 */  const activeEnvs=targets.map(k=>liveInspection()?liveEnvelope(kind,k):getEnvelope(kind,k));
/* 792 */  const bypassed=!newRandomMode&&activeEnvs.length>0&&activeEnvs.every(e=>e?.enabled===false);
/* 793 */  const status=$(kind+'-envelope-status');
/* 794 */  status.hidden=!bypassed;
/* 795 */  status.textContent=bypassed?'Bypassed · check Enabled':'';
/* 796 */  const enabled=commonEnvelopeField(activeEnvs,'enabled');
/* 797 */  const graph={},dist=newRandomMode;
/* 798 */  const multi=!allEnvelopeScope()&&extraSelectedPins.size>0;
/* 799 */  const noDelay=kind==='amp'&&(multi?pinSelectionKeys().every(k=>outputDelayForbidden(k)):outputDelayForbidden(key)||!dist&&targets.length>0&&targets.every(k=>outputDelayForbidden(k)));
/* 800 */  let mixed=false,mixedLevels=false;const mixedFields=[];
/* 801 */  for(const field of envelopeFields){
/* 802 */   const out=$(kind+'-'+field+'-value'),v=field==='delay'&&noDelay?0:envelopeControlValue(kind,field,envs);
/* 803 */   if(v!==undefined)graph[field]=v;else{mixed=true;mixedFields.push(field);if(envelopeLevelFields.includes(field))mixedLevels=true;}
/* 804 */   out.classList.toggle('mixed-values',v===undefined&&targets.length>0);out.textContent=envelopeReadout(kind,field,v);if(kind==='freq'&&envelopeLevelFields.includes(field)){const readout=$(kind+'-'+field+'-octaves');if(readout)readout.textContent=v===undefined||v===0?'':octaveSemitoneText(Math.log2(v)*12);}
/* 805 */   envelopeValueSpinners.get(kind+'-'+field)?.refresh();
/* 806 */   const spin=$(kind+'-'+field+'-distribution');
/* 807 */   spin.hidden=!dist||field==='delay'&&noDelay;spin.disabled=seqPreviewPending||field==='delay'&&noDelay;
/* 808 */   if(dist){
/* 809 */    const percent=templateValue(kind,templateFieldKey(kind,field),field).percent;
/* 810 */    spin.textContent=percent+'%';spin.setAttribute('aria-valuetext',percent+' percent exact');
/* 811 */    const override=key!==null&&Object.hasOwn(randomTemplates[kind].pins[key]??{},field);
/* 812 */    spin.classList.toggle('override',override);
/* 813 */    distributionSpinners.get(kind+'-'+field)?.refresh();
/* 814 */   }
/* 815 */  }
/* 816 */  graph.enabled=newRandomMode?true:enabled;
/* 817 */  if(activePalette==='matrix-palette')$(kind+'-graph').configure?.(targets.length||dist?graph:defaultEnvelope(type),{maxLevel:kind==='freq'?2**config.freqEnvelopeOctave.max:fieldConfig(kind,key,'level').max,log:kind==='freq',octaveMin:config.freqEnvelopeOctave.min,octaveMax:config.freqEnvelopeOctave.max,scope:(dist?'new:':'current:')+(key??'all'),disabled:seqPreviewPending||!dist&&(!targets.length||mixed),mixed:!dist&&targets.length>1&&(mixed||enabled===undefined),mixedFields:dist?[]:mixedFields,bypassed,noDelay,verticalDrag:allEnvelopeScope()||!mixedLevels});
/* 818 */ 
/* 819 */ }

/* 820 */ function envelopeDisplay(kind,automatic=false){
/* 821 */  const targets=seqPreviewPending?[]:envelopeTargets(kind);
/* 822 */  if(automatic&&(newRandomMode||allEnvelopeScope()))return;
/* 823 */  renderEnvelopeKind(kind,targets,envelopeReadFields(kind,targets));
/* 824 */ }

/* 857 */ function randomEnvelopes(){
/* 858 */  stopEnvelopeGestures();
/* 859 */  const keys=!allEnvelopeScope()&&extraSelectedPins.size?pinSelectionKeys():null;
/* 860 */  if((seqRunning||seqSelected>=0)&&!ensureEditingStep())return;
/* 861 */  if(keys)setPinSelection(keys);
/* 862 */  const before=beginPatchChange();if(!namedStepEdit)clearSequenceEnvelopeEdits();clearGlobalEnvelopeFields();
/* 863 */  if(keys){
/* 864 */   for(const key of connectedSelectedPins())randomizeEnvelope(key);
/* 865 */  }else randomizeAllEnvelopes();
/* 866 */  // Each step has its own routes and envelope flags. Randomize those routes
/* 867 */  // independently instead of copying the edited step's shared coordinates.
/* 868 */  const transform=base=>{
/* 869 */   const selected=keys?new Set(keys):null;
/* 870 */   const chosen=base.pins.filter(p=>!selected||selected.has(pinKey(p.source,p.row)));
/* 871 */   const chosenKeys=new Set(chosen.map(p=>pinKey(p.source,p.row)));
/* 872 */   const changed=new Map(chosen.map(p=>{const k=pinKey(p.source,p.row);return [k,randomEnvelope('amp',k,p.ampEnv.enabled!==false)];}));
/* 873 */   if(!selected&&!chosen.some(p=>outputDelayForbidden(pinKey(p.source,p.row)))){
/* 874 */    const first=zeroDelayPin([...chosenKeys]);if(first!==null)changed.set(first,{...changed.get(first),delay:0});
/* 875 */   }
/* 876 */   const memory=new Map((base.envelopes??[]).map(e=>[e.key,e.ampEnv]));for(const [k,e] of changed)memory.set(k,e);
/* 877 */   return {...base,pins:base.pins.map(p=>{const e=changed.get(pinKey(p.source,p.row));return e?{...p,ampEnv:e}:p;}),
/* 878 */    envelopes:[...memory].sort(([a],[b])=>a.localeCompare(b)).map(([key,ampEnv])=>({key,ampEnv})),
/* 879 */    sourceEnvs:base.sourceEnvs.map((e,i)=>!selected?randomEnvelope('freq',i,e.enabled!==false):e),
/* 880 */    masterEnv:selected?base.masterEnv:randomEnvelope('master','master',base.masterEnv.enabled!==false)};
/* 881 */  };
/* 882 */  renderEnvelopeUI();sendPatch(true,transform);commitPatchChange(before);
/* 883 */ }

/* 889 */ function selectPin(source,row,multi=false){
/* 890 */  if(!allowedPin(source,row))return;
/* 891 */  const key=pinKey(source,row);
/* 892 */  if(seqPreviewPending)return;
/* 893 */  const wasPin=envelopeEditTarget()==='pin';stopEnvelopeGestures();newRandomMode=false;
/* 894 */  if(multi){
/* 895 */   const keys=pinSelectionKeys();const next=keys.includes(key)?keys.filter(k=>k!==key):[...keys,key];
/* 896 */   setPinSelection(next);updatePins();updateFrequencyUI();saveEditorSelection();return;
/* 897 */  }
/* 898 */  if(wasPin&&key===selectedPin&&!extraSelectedPins.size&&pins.has(key)){removeSelectedPin();return;}
/* 899 */  // A structural edit must have a stable displayed patch. If none is
/* 900 */  // selected, an empty socket selects the playing step before connecting.
/* 901 */  if(seqRunning&&seqSelected<0&&!pins.has(key)&&!ensureEditingStep())return;
/* 902 */  if(!pins.has(key)){
/* 903 */   const before=beginPatchChange(),memory=pinMemory.get(key),bypassed=allActiveEnvelopesDisabled();
/* 904 */   setRouteGain(key,memory?Math.max(config.pinVolume.min,Math.min(config.pinVolume.max,memory.gain)):config.pinVolume.default,memory?.modulationRatio);
/* 905 */   if(bypassed)setPinEnvelope(key,{...pinEnvelope(key),enabled:false});
/* 906 */   else if(!envelopeSettings.has(key))setPinEnvelope(key,null);
/* 907 */   sendPatch();commitPatchChange(before);
/* 908 */  }else finishSliderEdit();
/* 909 */  setPinSelection([key]);updatePins();updateFrequencyUI();saveEditorSelection();
/* 910 */ }

/* 911 */ function removeSelectedPin(){
/* 912 */  if(selectedPin===null||seqPreviewPending)return;
/* 913 */  const keys=pinSelectionKeys();
/* 914 */  if(seqRunning&&seqSelected<0&&!ensureEditingStep())return;
/* 915 */  const connected=keys.filter(key=>pins.has(key));if(!connected.length)return;
/* 916 */  const before=beginPatchChange('Remove pin'+(connected.length>1?'s':''));
/* 917 */  for(const key of connected)pins.delete(key);
/* 918 */  setPinSelection([]);
/* 919 */  updatePins();updateFrequencyUI();sendPatch();commitPatchChange(before);saveEditorSelection();
/* 920 */ }

/* 926 */ function takePinSettings(key){
/* 927 */  if(!validPinKey(key)||seqPreviewPending)return null;
/* 928 */  const route=liveInspection()?livePin(key):null;
/* 929 */  if(liveInspection()?!route:!pins.has(key))return null;
/* 930 */  return {key,label:pinRouteLabel(key),gain:route?.gain??pins.get(key),ampEnv:clone(route?.ampEnv??pinEnvelope(key)),pan:Number(key.split(':')[1])===topology.output?route?.pan??pinPan(key):undefined};
/* 931 */ }

/* 938 */ function pastePinSettings(settings=pinClipboard,targets=pinSelectionKeys()){
/* 939 */  if(!settings||seqPreviewPending||seqStarting)return false;
/* 940 */  const keys=[...new Set(targets)].filter(key=>validPinKey(key));
/* 941 */  if(!keys.length)return false;
/* 942 */  const list=keys.map(key=>pinRouteLabel(key)).join('\n');
/* 943 */  const delay=keys.some(k=>outputDelayForbidden(k))&&settings.ampEnv.delay>0;
/* 944 */  if(!approve('Copy pin settings from '+settings.label+' to '+keys.length+' pin'+(keys.length===1?'':'s')+'?\n\n'+list+
/* 945 */   '\n\nGain and amplitude envelope (including Enabled) will replace the destination settings. Empty sockets will be connected. Oscillator frequency and frequency envelope will not change.'+(delay?'\nOutput pins cannot have an envelope delay; their delay will remain zero.':'')))return false;
/* 946 */  stopEnvelopeGestures();
/* 947 */  if(seqRunning&&seqSelected<0&&!ensureEditingStep())return false;
/* 948 */  const before=beginPatchChange('Paste pin settings');
/* 949 */  const transform=base=>{
/* 950 */   const p=base,routes=new Map(p.pins.map(r=>[pinKey(r.source,r.row),r])),memories=new Map((p.envelopes??[]).map(e=>[e.key,e.ampEnv]));
/* 951 */   for(const key of keys){
/* 952 */    const [source,row]=key.split(':').map(Number),ampEnv=normalizeEnvelope(settings.ampEnv,'amp',outputDelayForbidden(key));
/* 953 */    routes.set(key,{source,row,gain:settings.gain,ampEnv,...(row===topology.output?{pan:settings.pan??pinPan(key)}:{})});memories.set(key,ampEnv);
/* 954 */   }
/* 955 */   return {...p,pins:[...routes.values()],envelopes:[...memories].map(([key,ampEnv])=>({key,ampEnv}))};
/* 956 */  };
/* 957 */  for(const key of keys){setRouteGain(key,settings.gain);if(Number(key.split(':')[1])===topology.output&&Number.isFinite(settings.pan))setPinPan(key,settings.pan);setPinEnvelope(key,clone(settings.ampEnv));}
/* 958 */  setPinSelection(keys);updatePins();updateFrequencyUI();sendPatch(false,transform);commitPatchChange(before);renderDrawerClipboard();return true;
/* 959 */ }

/* 967 */ function pastePinEnvelopes(keys){
/* 968 */  const settings=pinEnvelopeClipboard;
/* 969 */  keys=[...new Set(keys)].filter(pinConnected);if(!settings||!keys.length||seqPreviewPending)return false;
/* 970 */  if(!approve('Copy amplitude envelope from '+settings.label+' to '+keys.length+' connected pin'+(keys.length===1?'':'s')+'?\n\nGain, pan and source frequency settings will not change.'))return false;
/* 971 */  stopEnvelopeGestures();if(seqRunning&&seqSelected<0&&!ensureEditingStep())return false;
/* 972 */  const before=beginPatchChange('Paste envelopes'),chosen=new Set(keys);
/* 973 */  const transform=base=>{
/* 974 */   const memory=new Map((base.envelopes??[]).map(e=>[e.key,e.ampEnv]));
/* 975 */   const next=base.pins.map(p=>{const key=pinKey(p.source,p.row);if(!chosen.has(key))return p;const ampEnv=normalizeEnvelope(settings.ampEnv,'amp',outputDelayForbidden(key));memory.set(key,ampEnv);return {...p,ampEnv};});
/* 976 */   return {...base,pins:next,envelopes:[...memory].map(([key,ampEnv])=>({key,ampEnv}))};
/* 977 */  };
/* 978 */  for(const key of keys)if(pins.has(key))setPinEnvelope(key,settings.ampEnv);
/* 979 */  setPinSelection(keys);updatePins();updateFrequencyUI();sendPatch(false,transform);commitPatchChange(before);return true;
/* 980 */ }

/* 982 */ function openPinContext(e,key){
/* 983 */  if(seqPreviewPending||!pinConnected(key))return;
/* 984 */  e.preventDefault();closePinContext();pinContextKey=key;
/* 985 */  const menu=$('pin-context-menu'),targets=pinContextTargets(key);
/* 986 */  $('pin-context-label').textContent=pinRouteLabel(key);
/* 987 */  $('pin-menu-delete').textContent=targets.length>1?'Delete '+targets.length+' pins':'Delete';
/* 988 */  $('pin-menu-paste-env').disabled=!pinEnvelopeClipboard;
/* 989 */  $('pin-menu-solo').textContent=soloPinKey===key?'Show solo scope':'Solo';
/* 990 */  $('pin-menu-end-solo').hidden=soloPinKey!==key;
/* 991 */  menu.hidden=false;
/* 992 */  const rect=menu.getBoundingClientRect(),pin=cells.get(key)?.getBoundingClientRect();
/* 993 */  const x=e.clientX||pin?.left||0,y=e.clientY||pin?.bottom||0;
/* 994 */  menu.style.setProperty('--pin-menu-x',Math.max(4,Math.min(x,window.innerWidth-rect.width-4))+'px');
/* 995 */  menu.style.setProperty('--pin-menu-y',Math.max(4,Math.min(y,window.innerHeight-rect.height-4))+'px');
/* 996 */ }

/* 1070 */ function bindPinDrag(pin,key){
/* 1071 */  pin.addEventListener('pointerdown',e=>{
/* 1072 */   pinDragSuppressed=false;
/* 1073 */   if(e.button!==0||e.ctrlKey||e.metaKey||seqPreviewPending||!takePinSettings(key))return;
/* 1074 */   clearPinDrag();
/* 1075 */   pinDrag={key,id:e.pointerId,x:e.clientX,y:e.clientY,moved:false,target:null};
/* 1076 */   pin.setPointerCapture?.(e.pointerId);
/* 1077 */  });
/* 1078 */  pin.addEventListener('pointermove',e=>{
/* 1079 */   const d=pinDrag;if(!d||d.id!==e.pointerId)return;
/* 1080 */   if(!d.moved&&Math.hypot(e.clientX-d.x,e.clientY-d.y)<9)return;
/* 1081 */   d.moved=true;pin.classList.add('pin-drag-source');
/* 1082 */   const target=pinDropTarget(e);
/* 1083 */   if(target!==d.target){cells.get(d.target)?.classList.remove('pin-drop-target');d.target=target;if(target&&target!==key)cells.get(target)?.classList.add('pin-drop-target');}
/* 1084 */   e.preventDefault();
/* 1085 */  });
/* 1086 */  pin.addEventListener('pointerup',e=>{
/* 1087 */   const d=pinDrag;if(!d||d.id!==e.pointerId)return;
/* 1088 */   const moved=d.moved||Math.hypot(e.clientX-d.x,e.clientY-d.y)>=9,target=pinDropTarget(e),settings=moved?takePinSettings(key):null;
/* 1089 */   clearPinDrag();if(!moved)return;
/* 1090 */   pinDragSuppressed=true;e.preventDefault();if(target&&target!==key&&settings){const selected=pinSelectionKeys();pastePinSettings(settings,selected.includes(target)&&selected.length>1?selected.filter(k=>k!==key):[target]);}
/* 1091 */  });
/* 1092 */  for(const event of ['pointercancel','lostpointercapture'])pin.addEventListener(event,e=>{
/* 1093 */   if(pinDrag?.id===e.pointerId){pinDragSuppressed=pinDrag.moved;clearPinDrag();}
/* 1094 */  });
/* 1095 */ }

/* 1119 */ function pinGainScope(){
/* 1120 */  if(seqPreviewPending||!allEnvelopeScope()&&selectedPin===null&&(selectedSource!==null||selectedMaster))return null;
/* 1121 */  const connected=liveInspection()?seqLiveNote.patch.pins.some(p=>p.row!==topology.output):[...pins.keys()].some(key=>Number(key.split(':')[1])!==topology.output);
/* 1122 */  if(allEnvelopeScope())return connected?'all':null;
/* 1123 */  return connectedSelectedPins().length?'pin':null;
/* 1124 */ }

/* 1131 */ function updatePinReadout(){
/* 1132 */  if(!visibleConsole('matrix-palette'))return;
/* 1133 */  updateInstrumentSelection();renderPinPan();
/* 1134 */  const scope=pinGainScope(),all=scope==='all',active=scope==='pin';
/* 1135 */  const valuesSelected=active?connectedSelectedPins().map(k=>liveInspection()?livePin(k).gain:pins.get(k)):[];
/* 1136 */  const gain=valuesSelected.length&&valuesSelected.every(v=>v===valuesSelected[0])?valuesSelected[0]:null;
/* 1137 */  $('remove').disabled=!active;$('remove').textContent=extraSelectedPins.size?'Remove pins':'Remove pin';$('pin-volume').disabled=!scope;
/* 1138 */  syncMatrixControls();
/* 1139 */  $('pin-editor').querySelector('h2').textContent=all?'Mod Pins Amplitude':'Pin volume';setMixedRange($('pin-volume'),false);
/* 1140 */  if(all){
/* 1141 */   $('pin-description').textContent='All modulation pins · strongest pin';
/* 1142 */   const values=liveInspection()?seqLiveNote.patch.pins.filter(p=>p.row!==topology.output).map(p=>p.gain):[...pins].filter(([key])=>Number(key.split(':')[1])!==topology.output).map(([,v])=>v),same=values.length&&values.every(v=>v===values[0]),peak=Math.max(0,...values);
/* 1143 */   setMixedRange($('pin-volume'),values.length>0&&!same);
/* 1144 */   if(sliderEdit?.id!=='pin-volume')$('pin-volume').value=peak;
/* 1145 */   $('pin-volume').setAttribute('aria-valuetext',(same?'':'Mixed values · ')+Math.round(peak*100)+' percent, strongest modulation pin');
/* 1146 */   $('pin-value').textContent=Math.round(peak*100);return;
/* 1147 */  }
/* 1148 */  if(active){
/* 1149 */   setMixedRange($('pin-volume'),valuesSelected.length>0&&gain===null);
/* 1150 */   $('pin-description').textContent=selectedPinLabel();
/* 1151 */   if(sliderEdit?.id!=='pin-volume')$('pin-volume').value=gain??config.pinVolume.default;
/* 1152 */   $('pin-value').textContent=gain===null?'—':Math.round(gain*100);
/* 1153 */  }else{$('pin-description').textContent='Select a connected pin';$('pin-value').textContent='—';$('pin-volume').value=config.pinVolume.min}
/* 1154 */ }

/* 1155 */ function updateCenterFrequencySummary(){
/* 1156 */  if(!visibleConsole('matrix-palette'))return;
/* 1157 */  for(const el of $('matrix').querySelectorAll('[data-center-index]')){
/* 1158 */   const i=Number(el.dataset.centerIndex),value=liveInspection()?seqLiveNote.frequency[i]:frequency[i],scale=liveInspection()?patchCenterScale(seqLiveNote.patch):centerScalePercent;
/* 1159 */   const text=Number.isFinite(value)?fmt(i<topology.audioCount?effectiveAudioCenter(value,scale/100):value)+' Hz':'—';
/* 1160 */   if(el.textContent!==text)el.textContent=text;
/* 1161 */   el.hidden=seqPreviewPending;
/* 1162 */  }
/* 1163 */ }

/* 1164 */ function updateFrequencyUI(highlights=true){
/* 1165 */  if(!visibleConsole('matrix-palette'))return;
/* 1166 */  updateCenterFrequencySummary();
/* 1167 */  syncMatrixControls();
/* 1168 */  if(highlights){updateInstrumentSelection();renderEnvelopeUI();}
/* 1169 */  setMixedRange($('frequency'),false);
/* 1170 */  if(allEnvelopeScope()&&!seqPreviewPending){
/* 1171 */   const c=config.centerFrequencyScale,scale=liveInspection()?patchCenterScale(seqLiveNote.patch):centerScalePercent;
/* 1172 */   $('source-label').textContent='Audio oscillators · relative';$('source-label').title='Scales audio oscillator centers equally; LFO frequencies remain unchanged';$('frequency-unit').textContent='%';
/* 1173 */   $('frequency').setAttribute('aria-label','Global audio oscillator frequency offset');
/* 1174 */   setRange($('frequency'),c,scale,true);
/* 1175 */   $('frequency').setAttribute('aria-valuetext',fmt(scale)+'% · octave scale');
/* 1176 */   $('frequency-value').textContent=fmt(scale);
/* 1177 */   $('frequency-min').textContent=fmt(c.min)+'%';$('frequency-max').textContent=fmt(c.max)+'%';
/* 1178 */   return;
/* 1179 */  }
/* 1180 */  $('frequency-unit').textContent='Hz';$('frequency').setAttribute('aria-label','Selected source frequency offset');
/* 1181 */  if(selectedSource===null){
/* 1182 */   $('source-label').textContent='Select source';
/* 1183 */   $('frequency-value').textContent='—';
/* 1184 */   $('frequency').disabled=true;
/* 1185 */   $('frequency-min').textContent='';$('frequency-max').textContent='';
/* 1186 */   return;
/* 1187 */  }
/* 1188 */  const indices=frequencyTargets(),c=config[frequencyKeys[selectedSource]],values=indices.map(i=>liveInspection()?seqLiveNote.frequency[i]:frequency[i]);
/* 1189 */  const same=values.every(v=>v===values[0]);
/* 1190 */  $('source-label').textContent=indices.map(i=>names[i]).join(', ')+' · base';
/* 1191 */  const value=liveInspection()?seqLiveNote.frequency[selectedSource]:frequency[selectedSource];
/* 1192 */  $('source-label').title=seqRunning?'Editing '+voiceName(seqSelected>=0?seqEditingVoice:seqVoice):names[selectedSource];
/* 1193 */  // While dragging, let the pointer own the thumb even when the next
/* 1194 */  // patch is recalled. The numerical readout still follows the sounding voice.
/* 1195 */  if(!(seqRunning&&sliderEdit?.id==='frequency'))setRange($('frequency'),c,value,true);
/* 1196 */  setMixedRange($('frequency'),!same);
/* 1197 */  if(same)$('frequency').setAttribute('aria-valuetext',fmt(value)+' Hz · octave scale');
/* 1198 */  $('frequency-value').textContent=same?fmt(value):'—';
/* 1199 */  $('frequency-min').textContent=fmt(c.min)+' Hz';$('frequency-max').textContent=fmt(c.max)+' Hz';
/* 1200 */ }

/* 1233 */ function resetPatch(){
/* 1234 */  if(!namedStepEdit)clearSequenceEnvelopeEdits();clearGlobalEnvelopeFields();
/* 1235 */  if(seqSelected<0){workingPresetName=null;selectedPreset=null;}
/* 1236 */  pins.clear();pinMemory.clear();envelopeSettings.clear();
/* 1237 */  const neutral={delay:0,attack:0,sustain:0,startLevel:1,level:1,release:null,endLevel:1,enabled:false};
/* 1238 */  const output={...neutral,enabled:true};
/* 1239 */  const key=pinKey(topology.oscillators[0].sourceOffset,topology.output);
/* 1240 */  pins.set(key,config.patch.newGain);setPinEnvelope(key,output);setPinPan(key,config.pinPan.default);
/* 1241 */  sourceEnvs=frequencyKeys.map(()=>({...neutral}));
/* 1242 */  frequency=frequencyKeys.map((k,i)=>i===0?config.patch.newFrequency:config[k].default);
/* 1243 */  centerScalePercent=config.centerFrequencyScale.default;masterEnv={...output};newRandomMode=false;matrixAllMode=false;selectedMaster=false;extraSelectedPins.clear();selectedPin=null;selectedSource=null;lastEnvelopeSelection=null;
/* 1244 */  if(volume===undefined)volume=config.outputVolume.default;if(wet===undefined)wet=config.reverbMix.default;if(decay===undefined)decay=config.reverbTail.default;
/* 1245 */  setRange($('pin-volume'),config.pinVolume,config.pinVolume.default);$('pin-min').textContent=pct(config.pinVolume.min);$('pin-max').textContent=pct(config.pinVolume.max);
/* 1246 */  updatePins();updateFrequencyUI();renderOutput();sendPatch(true);
/* 1247 */ }

/* 1248 */ async function newPatch(){
/* 1249 */  try{
/* 1250 */   if(namedStepEdit){const before=beginPatchChange('New patch');resetPatch();commitPatchChange(before);return;}
/* 1251 */   await shutdownForEdit();clearStepSelection(true);
/* 1252 */   // Topology remains at its configured starting size, and Undo restores the previous matrix.
/* 1253 */   const fresh=!sameTopology(topology,startingTopology),before=beginPatchChange('New patch');
/* 1254 */   if(fresh){before.instrumentTemplates=clone(randomTemplates);resizeWorkingTopology(startingTopology.audioCount,startingTopology.lfoCount);}
/* 1255 */   resetPatch();commitPatchChange(before);
/* 1256 */  }catch(e){error(e.message);}
/* 1257 */ }

/* 1259 */ function randomPatch(){
/* 1260 */  if(seqPreviewPending)return;
/* 1261 */  stopEnvelopeGestures();
/* 1262 */  // One transaction includes every random pin, frequency and envelope.
/* 1263 */  const before=beginPatchChange('Random Patch');if(!namedStepEdit)clearSequenceEnvelopeEdits();clearGlobalEnvelopeFields();
/* 1264 */  if(seqSelected<0){workingPresetName=null;selectedPreset=null;}
/* 1265 */  const maxPins=Math.min(sources.reduce((n,_,s)=>n+dests.filter((_,r)=>allowedPin(s,r)).length,0),Math.max(2,config.random.maxPins)),minPins=Math.min(maxPins,Math.max(2,config.random.minPins));
/* 1266 */  const count=minPins+Math.floor(Math.random()*(maxPins-minPins+1));
/* 1267 */  // Draw only paired input/OUT oscillators within the random pin budget.
/* 1268 */  const bypassed=allActiveEnvelopesDisabled();pins.clear();
/* 1269 */  for(const {key,gain,pan} of randomPatchRoutes(topology,count,config)){setRouteGain(key,gain);if(pan!==undefined)setPinPan(key,pan);if(bypassed)setPinEnvelope(key,{...pinEnvelope(key),enabled:false});}
/* 1270 */  randomizeAllEnvelopes();
/* 1271 */  frequency=frequencyKeys.map((_,i)=>randomCenterFrequency(config,i));
/* 1272 */  newRandomMode=false;matrixAllMode=false;selectedMaster=false;extraSelectedPins.clear();selectedPin=null;selectedSource=null;lastEnvelopeSelection=null;
/* 1273 */  updatePins();updateFrequencyUI();
/* 1274 */  if(seqSelected>=0){sendPatch(true,base=>currentPreset(base.name));if(!seqRunning)send('apply-preset',{patch:currentPreset(voiceName(seqEditingVoice))});}
/* 1275 */  else if(seqRunning){replaceWorkingPatch();}
/* 1276 */  else{sendPatch(true);}
/* 1277 */  commitPatchChange(before);
/* 1278 */ }

/* 1322 */ function selectPreset(p){
/* 1323 */  if(seqExplicitEdit&&seqSelected>=0&&!seqPreviewPending)return selectEditedStepPreset(p);
/* 1324 */  if(!fitsTopology(p)&&!canResizeInstrument()){resizeWarning();return;}
/* 1325 */  clearStepSelection(false);
/* 1326 */  const before=beginPatchChange();
/* 1327 */  if(!fitsTopology(p)){before.instrumentTemplates=clone(randomTemplates);if(!ensureCapacityFor(p))return;}
/* 1328 */  workingPresetName=p.name;selectedPreset=p;
/* 1329 */  // Library recall cannot change a different currently sounding step.
/* 1330 */  restorePreset(p,false,!seqRunning,false);
/* 1331 */  if(seqRunning)replaceWorkingPatch();
/* 1332 */  commitPatchChange(before);
/* 1333 */  return startPlayback();
/* 1334 */ }

/* 1337 */ function sharedCurrentEdit(){return seqExplicitEdit&&seqSelected>=0&&seqEditingVoice===null&&sequence?.steps[seqSelected]&&stepBaseAssignment(sequence.steps[seqSelected])==='current';}

/* 1338 */ function beginNamedStepEdit(index,voice){
/* 1339 */  const old=namedStepEdit;
/* 1340 */  namedStepEdit={index,voice,baseline:clone(currentPreset(voiceName(voice))),currentBuffer:old?.currentBuffer??clone(seqWorkingPatch??sequence.currentPatch??currentPreset('Current patch')),currentName:old?old.currentName:workingPresetName,currentMemory:old?.currentMemory??clone([...pinMemory]),undo:[],redo:[]};
/* 1341 */  updateBack();
/* 1342 */ }

/* 1343 */ function namedStepDirty(){return !!namedStepEdit&&patchSignature(namedStepEdit.baseline)!==patchSignature(currentPreset(voiceName(namedStepEdit.voice)));}

/* 1344 */ function previewNamedStep(patch,retrigger=false){
/* 1345 */  if(!namedStepEdit)return;
/* 1346 */  if(seqRunning)send('sequence-edit-preview',{id:seqId,voice:namedStepEdit.voice,patch:wireSequencePatch(patch),retrigger});
/* 1347 */ }

/* 1348 */ function clearNamedStepPreview(){
/* 1349 */  if(namedStepEdit&&seqRunning)send('sequence-edit-preview',{id:seqId,voice:namedStepEdit.voice,patch:null});
/* 1350 */ }

/* 1351 */ function resetNamedEditBaseline(){
/* 1352 */  if(!namedStepEdit)return;
/* 1353 */  namedStepEdit.baseline=clone(currentPreset(voiceName(namedStepEdit.voice)));namedStepEdit.undo=[];namedStepEdit.redo=[];updateBack();
/* 1354 */ }

/* 1355 */ function finishNamedStepEdit(warn=true){
/* 1356 */  if(!namedStepEdit)return true;
/* 1357 */  stopEnvelopeGestures();
/* 1358 */  if(warn&&namedStepDirty()&&!approve('Your changes will be lost unless you save or save as.\n\nDiscard changes and return to Sequencer?'))return false;
/* 1359 */  const session=namedStepEdit;clearNamedStepPreview();
/* 1360 */  // Restore the buffered Current voice and its pin memory. Neither the
/* 1361 */  // original named library nor step assignments were modified by preview.
/* 1362 */  seqWorkingPatch=session.currentBuffer;sequence.currentPatch=session.currentBuffer;workingPresetName=session.currentName;
/* 1363 */  pinMemory.clear();for(const [key,value] of session.currentMemory)pinMemory.set(key,value);
/* 1364 */  const saved=stepPatchFor(session.index,session.voice)??session.baseline;
/* 1365 */  restorePreset(saved,false,!seqRunning&&running,false,!reverbUnlocked,true);
/* 1366 */  if(seqLiveNote?.voice===session.voice&&seqActive>=0){const patch=stepPatchFor(seqActive,session.voice);if(patch)seqLiveNote={...seqLiveNote,patch,frequency:patch.frequency};}
/* 1367 */  // The hidden matrix renders the selected step on the next Edit patch;
/* 1368 */  // the underlying standalone/Current patch remains its buffered definition.
/* 1369 */  persistState();namedStepEdit=null;updateBack();return true;
/* 1370 */ }

/* 1371 */ function selectEditedStepPreset(p){
/* 1372 */  const i=seqSelected,step=sequence.steps[i];if(!step||!ensureCapacityFor(p,step.drafts))return;
/* 1373 */  stopEnvelopeGestures();
/* 1374 */  const shared=sharedCurrentEdit(),patch=fitPatch(p);
/* 1375 */  const before=beginPatchChange(shared?'Replace Current patch':'Recall patch into named editor');
/* 1376 */  if(shared){
/* 1377 */   workingPresetName=p.name;rememberSharedCurrentPatch({...patch,name:'Current patch'},true);
/* 1378 */  }else if(!namedStepEdit)return;
/* 1379 */  // A library recall within a named edit changes the temporary sound,
/* 1380 */  // not the original name or any sequencer assignment before Save/Save As.
/* 1381 */  selectedPreset=p;restorePreset(patch,false,false,false,!reverbUnlocked,false);
/* 1382 */  if(!shared)previewNamedStep(currentPreset(voiceName(seqEditingVoice)),true);
/* 1383 */  commitPatchChange(before);
/* 1384 */  updateStepSelectionUI();showMatrixContext();renderNoteStatus();stepPreviewIndex=i;
/* 1385 */  if(seqRunning){
/* 1386 */   if(seqPaused)send('sequence-paused-audition',{id:seqId,index:i,voice:seqEditingVoice,patch:wireSequencePatch(patch)});
/* 1387 */   return;
/* 1388 */  }
/* 1389 */  if(!running)return startPlayback('matrix',sequence.steps[i].volume??1);
/* 1390 */  send('matrix-start',{patch:currentPreset(p.name),id:++sourceId,stepVolume:sequence.steps[i].volume??1,stepSoftClip:sequence.steps[i].softClip!==false});transport();
/* 1391 */ }

/* 1401 */ function matrixSaveSnapshot(name){
/* 1402 */  // During transport the unselected matrix is a frozen view. Save its
/* 1403 */  // working patch, not whichever note happened to sound most recently.
/* 1404 */  if(seqRunning&&seqSelected<0&&seqWorkingPatch)return {...seqWorkingPatch,name};
/* 1405 */  return currentPreset(name);
/* 1406 */ }

/* 1426 */ function updateSaveButton(){
/* 1427 */  if(!visibleConsole('matrix-palette'))return;
/* 1428 */  const active=activeNamedPatch(),saved=matchingSavedPatch();
/* 1429 */  const control=consoleSaves.get('patch');control?.setEnabled(true,!seqPreviewPending);
/* 1430 */  control?.setTitle(active?'Overwrite '+active.name+' in all sequences':'Save and name this patch');
/* 1431 */  if(presetPlaceholder)setPickerLabel(presetPlaceholder,active?.name??saved?.name,!!active&&!saved);
/* 1432 */ }

/* 1443 */  if(seqPreviewPending)return false;

/* 1448 */   const assigned=await saveNames(requestedName);if(!assigned||seqPreviewPending||seqSelected!==stepAtSave||seqEditingVoice!==voiceAtSave||workingPresetName!==workingAtSave)return false;

/* 1452 */   if(forceNew&&seqExplicitEdit&&seqSelected>=0&&!seqPreviewPending){

/* 1456 */    clearNamedStepPreview();seqEditingVoice=voice;seqExplicitEdit=true;

/* 1457 */    beginNamedStepEdit(i,voice);if(stepPaneIndex===i){stepPaneChoice=voice;renderStepPane();}

/* 1458 */    showMatrixContext();renderNoteStatus();

/* 1479 */   if(!namedStepEdit&&workingPresetName===active.name){

/* 1480 */    seqWorkingPatch=sequence.currentPatch={...clone(patch),name:'Current patch'};

/* 1484 */   if(seqRunning)send('sequence-arrangement',{assignmentRevision:seqAssignmentRevision,steps:wireSteps(),patches:changedSequenceLibrary(),updatedVoice:voice,currentPatch:!namedStepEdit&&workingPresetName===active.name?wireSequencePatch(seqWorkingPatch):undefined});

/* 1486 */  if(namedStepEdit){clearNamedStepPreview();resetNamedEditBaseline();}

/* 1577 */ function patchBundle(all=false,keys=null){
/* 1578 */  const saved=activeNamedPatch()??matchingSavedPatch();
/* 1579 */  return {...exportHeader('patches',all?'all':'current'),
/* 1580 */   patches:keys?presets.filter(p=>keys.includes('saved:'+p.name)):all?presets:[matrixSaveSnapshot(saved?.name??'Current patch')]};
/* 1581 */ }

/* 1712 */    if(seqRunning)replaceWorkingPatch();commitPatchChange(before);

/* 1963 */ function localDraftSnapshot(){
/* 1964 */  if(seqSelected<0&&(!seqRunning||seqActive<0))return {};
/* 1965 */  const ids=sharedCurrentEdit()?sequence.steps.flatMap((step,i)=>stepBaseAssignment(step)==='current'?[i]:[]):seqSelected>=0?editStepIndices(seqSelected):[seqActive];
/* 1966 */  return Object.fromEntries(ids.map(i=>[stepDraftId(sequence.steps[i]),clone(sequence.steps[i].drafts??{})]));
/* 1967 */ }

/* 1968 */ function patchUndoSnapshot(){
/* 1969 */  if(namedStepEdit)return {editor:currentPreset('History'),memory:clone([...pinMemory]),globalFields:clone(globalEnvelopeFields)};
/* 1970 */  const sequenceContext=!!sequence&&(seqRunning||seqSelected>=0);
/* 1971 */  const voice=seqSelected>=0?seqEditingVoice:seqRunning?seqLiveNote?.voice??null:undefined;
/* 1972 */  return {editor:currentPreset('History'),workingPresetName,sequenceContext,voice,stepSelected:seqSelected,memory:clone([...pinMemory]),globalFields:clone(globalEnvelopeFields),
/* 1973 */   drafts:sequenceContext?clone(sequence.voiceDrafts):null,stepDrafts:sequenceContext?localDraftSnapshot():null,
/* 1974 */   working:sequenceContext&&seqWorkingPatch?clone(seqWorkingPatch):null};
/* 1975 */ }

/* 1976 */ function updateBack(){
/* 1977 */  const stack=namedStepEdit?.undo??history,b=$('back');b.disabled=stack.length===0&&!sliderEdit;
/* 1978 */  const action=stack.at(-1)?.action;
/* 1979 */  b.title=(action?'Undo '+action:'Undo previous patch change')+(stack.length?' ('+stack.length+(stack.length===1?' step)':' steps)'):'');updateRedoButtons();refreshOpenDrawer();
/* 1980 */ }

/* 1981 */ function persistState(){
/* 1982 */  try{storage.write(stateKey,{topology:topologyStamp(topology),randomTemplates,workingPresetName,current:seqSelected>=0&&seqWorkingPatch?seqWorkingPatch:currentPreset('Current'),memory:namedStepEdit?.currentMemory??[...pinMemory],projectOutput:projectOutputSnapshot(),randomDistributionEnabled});storage.syncUndo('patch',history);if(sequence&&seqRunning)storage.write(sequenceKey,encodeSequenceRecord({...sequence,performanceData:sequencePerformanceSnapshot()}))}
/* 1983 */  catch{if(!storageWarned){storageWarned=true;error('Pin memory is available for this session only: browser storage is unavailable.')}}
/* 1984 */ }

/* 1988 */ function commitPatchChange(before){
/* 1989 */  rememberConnected();
/* 1990 */  if(namedStepEdit&&!before?.independentOutputOnly){
/* 1991 */   if(before&&(patchSignature(before.editor)!==patchSignature(currentPreset('History'))||!sameData(before.memory,[...pinMemory]))){clearRedo();namedStepEdit.undo.push(before);}
/* 1992 */   updateBack();updateSaveButton();return;
/* 1993 */  }
/* 1994 */  if(before&&!before.independentOutputOnly&&sequence&&!seqRunning&&seqSelected<0){seqWorkingPatch=sequence.currentPatch=currentPreset('Current patch');}
/* 1995 */  if(before){
/* 1996 */   const after=patchUndoSnapshot();
/* 1997 */   const changed=!sameData(before.memory,after.memory)||(before.sequenceContext?!sameData([before.drafts,before.working,before.stepDrafts],[after.drafts,after.working,after.stepDrafts]):patchSignature(before.editor)!==patchSignature(after.editor));
/* 1998 */   if(changed)pushPatchUndo(before);
/* 1999 */  }
/* 2000 */  updateBack();persistState();if(sequence){if(seqRunning)deferSequenceSave();else persistSequence();}updateSaveButton();
/* 2001 */ }

/* 2053 */  if(namedStepEdit){

/* 2054 */   const from=redo?namedStepEdit.redo:namedStepEdit.undo,to=redo?namedStepEdit.undo:namedStepEdit.redo;

/* 2061 */   previewNamedStep(currentPreset(voiceName(namedStepEdit.voice)),false);

/* 2062 */   if(!seqRunning&&running)send('apply-preset',{patch:currentPreset(voiceName(namedStepEdit.voice))});

/* 2098 */   seqWorkingPatch=before.working??before.editor;sequence.currentPatch=seqWorkingPatch;

/* 2104 */    const patch=stepPatchFor(seqActive,seqLiveNote?.voice??null);

/* 2105 */    if(patch)seqLiveNote={...seqLiveNote,patch,frequency:patch.frequency};

/* 2109 */   if(seqRunning){seqWorkingPatch=before.editor;sequence.currentPatch=seqWorkingPatch;syncEditedLibrary();if(seqSelected>=0)showSelectedStep();else restorePreset(before.editor,false,false,false,!reverbUnlocked,true);}

/* 2110 */   else {restorePreset(before.editor,false,true,false,!reverbUnlocked,true);if(sequence)seqWorkingPatch=sequence.currentPatch=currentPreset('Current patch');}

/* 2191 */ function sequenceLibrary(){
/* 2192 */  const choices=new Set(sequence.steps.map(s=>s.patch));
/* 2193 */  if(seqLiveNote?.voice)choices.add(seqLiveNote.voice);
/* 2194 */  // A named sequence only loads its named voices. Random saved patch still
/* 2195 */  // has access to the entire saved library. Never normalize the whole
/* 2196 */  // collection on each slider edit.
/* 2197 */  return presets.filter(p=>choices.has('random')||choices.has('saved:'+p.name)).map(p=>{
/* 2198 */   const raw=sequence.voiceDrafts?.['saved:'+p.name]??p;
/* 2199 */   let compiled=normalizedLibrary.get(raw);
/* 2200 */   if(!compiled){compiled=normalizePreset(raw);normalizedLibrary.set(raw,compiled);}
/* 2201 */   return compiled;
/* 2202 */  });
/* 2203 */ }

/* 2204 */ function syncEditedLibrary(){
/* 2205 */  if(seqRunning){
/* 2206 */   const patches=seqSentLibrary=sequenceLibrary();
/* 2207 */   send('sequence-library-edit',{id:seqId,patches:patches.map(wireSequencePatch),currentPatch:wireSequencePatch(seqWorkingPatch??currentPreset('Current patch'))});
/* 2208 */  }
/* 2209 */ }

/* 2210 */ function stepPatchLabel(assignment){
/* 2211 */  return assignment==='current'?'Current':assignment==='random'?'Random':assignment==='mute'?'Mute':assignment==='open'?'Open':assignment.slice(6);
/* 2212 */ }

/* 2228 */ function validFixedPatch(value,saved=new Set(presets.map(p=>'saved:'+p.name))){
/* 2229 */  return value==='current'||specialStep(value)||saved.has(value);
/* 2230 */ }

/* 2232 */ function cleanStepAssignments(step,saved){
/* 2233 */  let changed=false;
/* 2234 */  if(!patchAssignment(step.patch)){step.patch='current';changed=true;}
/* 2235 */  if(step.patch.startsWith('saved:')&&!saved.has(step.patch)||step.resumePatch?.startsWith('saved:')&&!saved.has(step.resumePatch)){resetMutedStep(step);return true;}
/* 2236 */  if(step.fixedPatch!==undefined&&!validFixedPatch(step.fixedPatch,saved)){delete step.fixedPatch;changed=true;}
/* 2237 */  if(step.randomGroup){
/* 2238 */   const group=[...new Set(step.randomGroup.filter(x=>saved.has(x)))];
/* 2239 */   if(group.length!==step.randomGroup.length){if(group.length)step.randomGroup=group;else {delete step.randomGroup;if(step.patch==='random')resetMutedStep(step);}changed=true;}
/* 2240 */  }
/* 2241 */  return changed;
/* 2242 */ }

/* 2255 */ function openStepPane(i){
/* 2256 */  if(seqRowOperation||!sequence.steps[i])return;
/* 2257 */  if(stepPaneIndex===i){closeStepPane();return;}
/* 2258 */  closeStepPane();closeSequenceMenu();
/* 2259 */  selectSequenceStep(i,false,false,true);stepPaneIndex=i;
/* 2260 */  $('step-patch-search').value='';$('step-group-search').value='';
/* 2261 */  const step=sequence.steps[i],base=stepBaseAssignment(step),last=stepVoice(i);
/* 2262 */  stepPaneChoice=base==='random'?(step.playMode==='solo'?step.fixedPatch:last===null?'current':last??step.fixedPatch)??null:base;
/* 2263 */  stepPaneGroupChoice=step.randomGroup?.includes(stepPaneChoice)?stepPaneChoice:null;seqPickers[i]?.setAttribute('aria-expanded','true');
/* 2264 */  $('step-pane').hidden=false;renderStepPane();
/* 2265 */ 
/* 2266 */ }

/* 2270 */ function stepBaseAssignment(step){
/* 2271 */  const base=specialStep(step.patch)&&step.patch!=='random'?(step.resumePatch??'current'):step.patch;
/* 2272 */  return specialStep(base)&&base!=='random'?'current':base;
/* 2273 */ }

/* 2274 */ function stepScopeVoice(i){
/* 2275 */  const step=sequence.steps[i];if(!step)return undefined;
/* 2276 */  if(!specialStep(step.patch))return stepVoice(i);
/* 2277 */  if(!step.resumePatch)return undefined;
/* 2278 */  const base=stepBaseAssignment(step);
/* 2279 */  if(base==='current')return null;
/* 2280 */  if(base==='random')return step.fixedPatch==='current'?null:step.fixedPatch?.startsWith('saved:')?step.fixedPatch:undefined;
/* 2281 */  return base;
/* 2282 */ }

/* 2288 */ function stepPaneEditVoice(){
/* 2289 */  const step=sequence.steps[stepPaneIndex];if(!step)return undefined;
/* 2290 */  const base=stepBaseAssignment(step);
/* 2291 */  // A fixed assignment belongs to the step, not the listbox's highlight.
/* 2292 */  if(base==='current')return null;
/* 2293 */  if(base?.startsWith('saved:')&&validFixedPatch(base))return base;
/* 2294 */  return undefined;
/* 2295 */ }

/* 2296 */ function editStepPanePatch(){
/* 2297 */  const i=stepPaneIndex,voice=stepPaneEditVoice();if(i<0||voice===undefined)return;
/* 2298 */  if(!ensureCapacityFor(patchForVoice(voice),sequence.steps[i]?.drafts))return;
/* 2299 */  const patch=voice===null?fitPatch(patchForVoice(null)):stepPatchFor(i,voice);if(!patch)return;
/* 2300 */  // Leave the step pane mounted in the hidden Sequencer. Its search, scroll
/* 2301 */  // and settings are preserved when returning to the step.
/* 2302 */  stopEnvelopeGestures();
/* 2303 */  seqSelected=i;seqEditingVoice=voice;seqPreviewPending=false;seqExplicitEdit=true;
/* 2304 */  switchPalette('matrix-palette');
/* 2305 */  stepPreviewIndex=i;matrixAllMode=false;newRandomMode=false;
/* 2306 */  selectedPreset=presets.find(p=>'saved:'+p.name===voice)??null;
/* 2307 */  restorePreset(patch,false,false,false,!reverbUnlocked,false);
/* 2308 */  if(voice!==null)beginNamedStepEdit(i,voice);
/* 2309 */  updateStepSelectionUI();showMatrixContext();renderNoteStatus();
/* 2310 */  // Loading the editor is independent of sequencer playback. If the
/* 2311 */  // standalone matrix is already sounding, audition this exact definition.
/* 2312 */  if(!seqRunning&&running){
/* 2313 */   send('matrix-start',{patch:currentPreset(patch.name),id:++sourceId,stepVolume:sequence.steps[i].volume??1,stepSoftClip:sequence.steps[i].softClip!==false});
/* 2314 */   transport();
/* 2315 */  }
/* 2316 */ }

/* 2317 */ function toggleStepPlaybackMode(mode){
/* 2318 */  const i=stepPaneIndex;if(!sequence.steps[i])return;
/* 2319 */  const off=editStepIndices(i).every(j=>stepPlaybackMode(sequence.steps[j])===mode);
/* 2320 */  editStepSettings(i,(st,j)=>{
/* 2321 */   const base=stepBaseAssignment(st);
/* 2322 */   if(off)return {patch:base,resumePatch:undefined,playMode:undefined};
/* 2323 */   if(mode==='mute'||mode==='open')return {patch:mode,resumePatch:base,playMode:undefined};
/* 2324 */   const fixed=st.fixedPatch??(j===i?stepPaneChoice:null)??(seqLastRandomNames.has(j)?'saved:'+seqLastRandomNames.get(j):'current');
/* 2325 */   return {patch:base,resumePatch:undefined,playMode:'solo',...(base==='random'?{fixedPatch:fixed==='current'||fixed?.startsWith('saved:')&&validFixedPatch(fixed)?fixed:'current'}:{})};
/* 2326 */  });
/* 2327 */  seqEditingVoice=undefined;showSelectedStep();renderStepPane();renderNoteStatus();
/* 2328 */ }

/* 2329 */ function renderStepPane(){
/* 2330 */  if(!visibleConsole('sequencer-panel'))return;
/* 2331 */  const step=sequence.steps[stepPaneIndex];if(!step){closeStepPane();return;}
/* 2332 */  const affected=editStepIndices(stepPaneIndex),selected=affected.map(i=>sequence.steps[i]);
/* 2333 */  const random=stepBaseAssignment(step)==='random',anyRandom=selected.some(s=>stepBaseAssignment(s)==='random'),allRandom=selected.every(s=>stepBaseAssignment(s)==='random');
/* 2334 */  const group=[...new Set(selected.flatMap(s=>s.randomGroup??[]))];
/* 2335 */  const scope=selectionScope(affected).replace(/^./,c=>c.toUpperCase());
/* 2336 */  $('step-pane-title').textContent=scope+' · '+stepPatchLabel(step.patch);
/* 2337 */  $('step-random-patch').disabled=false;
/* 2338 */  $('step-random-patch').setAttribute('aria-pressed',anyRandom!==allRandom?'mixed':String(random));
/* 2339 */  const mixedPitch=selected.some(s=>!!s.randomPitch!==!!step.randomPitch);
/* 2340 */  $('step-random-pitch').setAttribute('aria-pressed',mixedPitch?'mixed':String(!!step.randomPitch));
/* 2341 */  const gain=step.volume??config.sequenceStepVolume.default;
/* 2342 */  if(Number($('step-volume').value)!==gain)$('step-volume').value=gain;
/* 2343 */  $('step-volume-value').textContent=selected.some(s=>(s.volume??1)!==gain)?'Mixed · '+pct(gain):pct(gain);
/* 2344 */  const mixedClip=selected.some(s=>(s.softClip!==false)!==(step.softClip!==false));
/* 2345 */  $('step-soft-clip').textContent=mixedClip?'Clip: MIXED':step.softClip!==false?'Clip: ON':'Clip: OFF';
/* 2346 */  $('step-soft-clip').setAttribute('aria-pressed',mixedClip?'mixed':String(step.softClip!==false));
/* 2347 */  $('step-all').setAttribute('aria-pressed',String(stepScope==='all'));
/* 2348 */  $('step-same').setAttribute('aria-pressed',String(stepScope==='same'));
/* 2349 */  $('step-same').disabled=stepScopeVoice(stepPaneIndex)===undefined;
/* 2350 */  for(const key of ['mute','solo','open']){
/* 2351 */   const count=selected.filter(s=>stepPlaybackMode(s)===key).length;
/* 2352 */   $('step-'+key).setAttribute('aria-pressed',count===selected.length?'true':count?'mixed':'false');
/* 2353 */  }
/* 2354 */  $('step-edit-patch').disabled=stepPaneEditVoice()===undefined;
/* 2355 */  $('step-edit-patch').title=random?'Turn off Random Patch to edit this step':'Open the selected step patch in Matrix';
/* 2356 */  if(!anyRandom&&!$('step-random-group-panel').hidden)managedLists.get('step-random-group')?.clear();
/* 2357 */  $('step-random-group-panel').hidden=!anyRandom;
/* 2358 */  const choices=patchChoices('step-patch-search',null,[['current','Current patch']]);
/* 2359 */  if(!validFixedPatch(stepPaneChoice))stepPaneChoice=null;
/* 2360 */  stepListbox('step-patch-list',choices,stepPaneChoice,value=>{
/* 2361 */   stepPaneChoice=value;assignStepPatch(stepPaneIndex,value,true);
/* 2362 */   if(stepPaneIndex>=0)renderStepPane();
/* 2363 */  });
/* 2364 */  if(anyRandom){
/* 2365 */   if(!group.includes(stepPaneGroupChoice))stepPaneGroupChoice=null;
/* 2366 */   stepListbox('step-random-group',patchChoices('step-group-search',group),stepPaneGroupChoice,value=>{stepPaneGroupChoice=value;renderStepPane();});
/* 2367 */   $('step-group-description').textContent=(group.length?group.length+' saved '+(group.length===1?'patch':'patches'):'Empty · all saved patches');
/* 2368 */  }
/* 2369 */  $('step-group-add').disabled=!anyRandom||!stepPaneChoice?.startsWith('saved:')||!(affected.some(index=>!(sequence.steps[index].randomGroup??[]).includes(stepPaneChoice)));
/* 2370 */  $('step-group-remove').disabled=!anyRandom||!stepPaneGroupChoice;
/* 2371 */ }

/* 2402 */ function toggleStepRandom(){
/* 2403 */  const i=stepPaneIndex,step=sequence.steps[i];if(!step)return;
/* 2404 */  const random=editStepIndices(i).every(j=>stepBaseAssignment(sequence.steps[j])==='random');
/* 2405 */  let fixed=stepBaseAssignment(step)==='random'?(validFixedPatch(step.fixedPatch)?step.fixedPatch:'current'):stepBaseAssignment(step);
/* 2406 */  if(specialStep(fixed))fixed='current';
/* 2407 */  editStepSettings(i,other=>{
/* 2408 */   const base=stepBaseAssignment(other);let fallback=base==='random'?other.fixedPatch??'current':base;
/* 2409 */   if(specialStep(fallback))fallback='current';
/* 2410 */   const assignment=random?fallback:'random';
/* 2411 */   return { ...(other.patch==='mute'||other.patch==='open'?{resumePatch:assignment}:{patch:assignment}),fixedPatch:random?undefined:fallback };
/* 2412 */  });
/* 2413 */  stepPaneChoice=fixed;
/* 2414 */  if(seqSelected===i){seqEditingVoice=undefined;showSelectedStep();}
/* 2415 */  renderNoteStatus();renderStepPane();
/* 2416 */ }

/* 2445 */ function setupStepPane(){
/* 2446 */  $('saved-patches').addEventListener('click',toggleSavedPatchList);
/* 2447 */  $('step-pane-title').addEventListener('click',closeStepPane);
/* 2448 */  $('step-random-patch').addEventListener('click',toggleStepRandom);
/* 2449 */  for(const [id,scope] of [['step-all','all'],['step-same','same']])$(id).addEventListener('click',()=>{finishSliderEdit();stepScope=stepScope===scope?'selected':scope;renderStepPane();});
/* 2450 */  for(const key of ['mute','solo','open'])$('step-'+key).addEventListener('click',()=>toggleStepPlaybackMode(key));
/* 2451 */  $('step-edit-patch').addEventListener('click',editStepPanePatch);
/* 2452 */  $('step-random-pitch').addEventListener('click',()=>{
/* 2453 */   const i=stepPaneIndex,step=sequence.steps[i];if(step){editStepSettings(i,{randomPitch:editStepIndices(i).every(j=>sequence.steps[j].randomPitch)?undefined:true});renderStepPane();}
/* 2454 */  });
/* 2455 */  $('step-soft-clip').addEventListener('click',()=>{
/* 2456 */   const i=stepPaneIndex;if(!sequence.steps[i])return;
/* 2457 */   const enabled=!editStepIndices(i).every(j=>sequence.steps[j].softClip!==false);
/* 2458 */   editStepSettings(i,{softClip:enabled?undefined:false});renderStepPane();
/* 2459 */   if(editStepIndices(i).includes(stepPreviewIndex)&&(!seqRunning||seqPaused))send('step-preview-clip',{enabled});
/* 2460 */  });
/* 2461 */  $('step-group-add').addEventListener('click',()=>editStepGroup(true));
/* 2462 */  $('step-group-remove').addEventListener('click',()=>editStepGroup(false));
/* 2463 */  const slider=$('step-volume');setRange(slider,config.sequenceStepVolume,config.sequenceStepVolume.default);
/* 2464 */  slider.addEventListener('input',e=>{
/* 2465 */   const i=stepPaneIndex;if(!sequence.steps[i])return;
/* 2466 */   const gain=Number(e.target.value);
/* 2467 */   editStepSettings(i,{volume:gain===1?undefined:gain},'step-volume:'+i);
/* 2468 */   $('step-volume-value').textContent=pct(gain);
/* 2469 */   if(editStepIndices(i).includes(stepPreviewIndex)&&(!seqRunning||seqPaused))send('step-preview-volume',{value:gain});
/* 2470 */  });
/* 2471 */  wireSequenceGesture(slider,'step-volume');
/* 2472 */  for(const [id,search,render,kind] of [
/* 2473 */   ['step-patch-list','step-patch-search',renderStepPane,'patches'],['step-random-group','step-group-search',renderStepPane,'patches'],
/* 2474 */   ['saved-patch-list','saved-patch-search',renderSavedPatchList,'patches'],['saved-sequence-list','saved-sequence-search',renderSavedSequences,'sequences']
/* 2475 */  ]){
/* 2476 */   const isPatch=kind==='patches';
/* 2477 */   managedLists.set(id,bindPowerList($(id),$(search),$(id+'-actions'),{
/* 2478 */    availableKeys:()=>isPatch?presets.map(p=>'saved:'+p.name):savedSequences.map(x=>x.name),
/* 2479 */    render,delete:keys=>isPatch?deletePresets(keys):deleteSavedSequences(keys),
/* 2480 */    duplicate:keys=>duplicateLibraryItems(keys,isPatch),rename:key=>renameLibraryItem(key,isPatch),
/* 2481 */    exportSelected:keys=>isPatch?exportPresets(true,keys):exportSequences(true,keys),
/* 2482 */    exportAll:()=>isPatch?exportPresets(true):exportSequences(true),
/* 2483 */    exportCurrent:id==='saved-patch-list'?()=>exportPresets(false):id==='saved-sequence-list'?()=>exportSequences(false):undefined,
/* 2484 */    import:()=>$(isPatch?'patch-file':'sequence-file').click(),
/* 2485 */    hasItems:()=>isPatch?presets.length>0:savedSequences.length>0
/* 2486 */   }));
/* 2487 */  }
/* 2488 */  document.addEventListener?.('keydown',e=>{if(e.key==='Escape'&&stepPaneIndex>=0&&activePalette==='sequencer-panel'){const button=seqPickers[stepPaneIndex];closeStepPane();button?.focus?.();}});
/* 2489 */ }

/* 2502 */ function selectTransferredSteps(first,count){
/* 2503 */  if(!count||!sequence.steps[first]){clearStepSelection();$('sequence-scroll').focus?.();return;}
/* 2504 */  selectSequenceStep(first,false);
/* 2505 */  if(count>1){seqAnchor=first;seqMulti=null;seqRange=[first,Math.min(sequence.steps.length-1,first+count-1)];updateStepSelectionUI();showMatrixContext();renderNoteStatus();}
/* 2506 */  seqSelectButtons[first]?.focus?.({preventScroll:true});
/* 2507 */ }

/* 2713 */ function undoLatest(){
/* 2714 */  if(namedStepEdit&&activePalette==='matrix-palette'){backPatch();return;}
/* 2715 */  finishSliderEdit();finishSequenceChange();
/* 2716 */  const patchOrder=history.at(-1)?.undoOrder??(history.length?0:-1),seqOrder=sequenceHistory.at(-1)?.undoOrder??(sequenceHistory.length?0:-1);
/* 2717 */  if(patchOrder>seqOrder||seqOrder<0&&history.length)backPatch();
/* 2718 */  else if(sequenceHistory.length)undoSequence();
/* 2719 */ }

/* 2720 */ function redoLatest(){
/* 2721 */  if(namedStepEdit&&activePalette==='matrix-palette'){redoPatch();return;}
/* 2722 */  finishSliderEdit();finishSequenceChange();
/* 2723 */  const p=patchRedo.at(-1)?.redoOrder??-1,q=sequenceRedo.at(-1)?.redoOrder??-1;
/* 2724 */  if(p>q)redoPatch();else if(q>=0)redoSequence();
/* 2725 */ }

/* 2743 */ function setupStepKeyboard(){
/* 2744 */  const modifiers=e=>{stepModifiers={ctrl:!!(e.ctrlKey||e.metaKey),shift:!!e.shiftKey};if(!textEditingTarget(e.target))refreshStepPreview();else clearStepPreview();};
/* 2745 */  document.addEventListener?.('keydown',e=>{
/* 2746 */   if(e.defaultPrevented||$('shortcut-dialog').open||activePalette==='projects-palette')return;
/* 2747 */   if(e.key==='Escape'&&pinDrag){pinDragSuppressed=pinDrag.moved;clearPinDrag();e.preventDefault();return;}
/* 2748 */   if(e.key==='Escape'&&stepDrag){cancelPointerDrag();stepDrag=null;stopDragScroll();clearStepPreview();e.preventDefault();return;}
/* 2749 */   modifiers(e);
/* 2750 */   if(textEditingTarget(e.target)||!(e.ctrlKey||e.metaKey)||e.altKey)return;
/* 2751 */   const key=e.key.toLowerCase(),ids=selectedStepIndices();
/* 2752 */   const matrix=activePalette==='matrix-palette'&&!seqSelectButtons.includes(e.target);
/* 2753 */   if(matrix&&(key==='c'||key==='v')){
/* 2754 */    e.preventDefault();if(key==='c')copyPinSettings();else if(!matrixAllMode)pastePinSettings();return;
/* 2755 */   }
/* 2756 */   if(key==='a'&&ids.length){
/* 2757 */    e.preventDefault();seqAnchor=0;seqMulti=null;seqRange=[0,sequence.steps.length-1];updateStepSelectionUI();showMatrixContext();renderNoteStatus();
/* 2758 */    if(stepPaneIndex>=0){renderStepPane();}
/* 2759 */    return;
/* 2760 */   }
/* 2761 */   if(key==='z'||key==='y'){e.preventDefault();if(key==='y'||e.shiftKey)redoLatest();else undoLatest();refreshStepPreview();return;}
/* 2762 */   if((key==='c'||key==='x')&&clipboardTargets().length){e.preventDefault();copySteps(key==='x');}
/* 2763 */   else if(key==='v'&&stepClipboard.length&&(clipboardTargets().length||!sequence.steps.length)){e.preventDefault();pasteSteps(e.shiftKey);}
/* 2764 */  });
/* 2765 */  document.addEventListener?.('keyup',modifiers);
/* 2766 */  document.addEventListener?.('focusin',e=>{if(textEditingTarget(e.target))clearStepPreview();});
/* 2767 */  globalThis.window?.addEventListener?.('blur',()=>{stepModifiers={ctrl:false,shift:false};clearPinDrag();cancelPointerDrag();stopDragScroll();stepDrag=null;clearStepPreview();});
/* 2768 */ }

/* 2770 */ function renderDrawerClipboard(){
/* 2771 */  updateRedoButtons();
/* 2772 */  if(activePalette==='projects-palette'){for(const id of ['global-edit-heading','global-cut','global-copy','global-paste','global-insert','global-clear-clipboard','global-undo','global-redo'])$(id).hidden=true;return;}
/* 2773 */  for(const id of ['global-edit-heading','global-undo','global-redo'])$(id).hidden=false;
/* 2774 */  const matrix=activePalette==='matrix-palette';
/* 2775 */  const heading=$('global-edit-heading');if(heading)heading.textContent=matrix?'Edit pins':'Edit sequence';
/* 2776 */  if(matrix){
/* 2777 */   const keys=pinSelectionKeys(),canCopy=keys.length===1&&!matrixAllMode&&!seqPreviewPending&&pinConnected(keys[0]),canPaste=!!pinClipboard&&keys.length>0&&!matrixAllMode&&!seqPreviewPending;
/* 2778 */   $('global-cut').hidden=true;$('global-insert').hidden=true;
/* 2779 */   $('global-copy').hidden=false;$('global-copy').disabled=!canCopy;
/* 2780 */   $('global-paste').hidden=!pinClipboard;$('global-paste').disabled=!canPaste;
/* 2781 */   $('global-clear-clipboard').hidden=!pinClipboard;
/* 2782 */   $('global-undo').disabled=namedStepEdit?!namedStepEdit.undo.length:!history.length&&!sequenceHistory.length;return;
/* 2783 */  }
/* 2784 */  const has=stepClipboard.length>0,ids=clipboardTargets(),target=ids.length>0||!sequence?.steps.length;
/* 2785 */  for(const id of ['global-cut','global-copy']){$(id).hidden=has;$(id).disabled=!ids.length;}
/* 2786 */  for(const id of ['global-paste','global-insert','global-clear-clipboard'])$(id).hidden=!has;
/* 2787 */  $('global-paste').disabled=$('global-insert').disabled=!target;
/* 2788 */  $('global-undo').disabled=!history.length&&!sequenceHistory.length;
/* 2789 */ }

/* 2914 */ function syncMatrixControls(){
/* 2915 */  if(!visibleConsole('matrix-palette'))return;
/* 2916 */ 
/* 2917 */  const all=allEnvelopeScope(),visible=!seqPreviewPending;
/* 2918 */  // $('matrix-palette').classList.toggle('envelopes-open',visible);
/* 2919 */  const hide=(id,value)=>{const el=$(id);if(el.hidden!==value)el.hidden=value;};
/* 2920 */  const pinControls=!newRandomMode&&!!pinGainScope(),freqControls=!newRandomMode&&(all||sourceOnlyScope()),panControls=!newRandomMode&&selectedOutputKeys().length>0;
/* 2921 */  hide('frequency-editor',!freqControls);hide('pin-editor',!pinControls);hide('pin-pan-control',!panControls);
/* 2922 */  $('pin-volume').disabled=!pinControls;
/* 2923 */  const controls=pinControls||freqControls||panControls;
/* 2924 */  hide('matrix-tuners',!visible||!controls);hide('matrix-envelope-drawer',!visible);hide('matrix-control-frame',!visible);
/* 2925 */  $('matrix-control-frame').classList.toggle('matrix-tuners-single',Number(pinControls)+Number(freqControls)+Number(panControls)===1);
/* 2926 */  const pinId=$('selected-pin-id'),label=!all?selectedPinLabel():'';
/* 2927 */  if(pinId.textContent!==label)pinId.textContent=label;pinId.title=label;hide('selected-pin-id',!label);
/* 2928 */  $('matrix-control-title').textContent=all?'All controls':sourceOnlyScope()?'Source controls':'Pin controls';
/* 2929 */  hide('matrix-control-title',!controls);
/* 2930 */  if(activePalette==='matrix-palette')refreshOpenDrawer();
/* 2931 */ }

/* 2937 */ function switchPalette(id){
/* 2938 */  if(!paletteScreens.some(({screen})=>screen.id===id)||(projectSwitchBusy||projectSaveBusy)&&id!==activePalette)return false;
/* 2939 */  const returningNamed=id==='sequencer-panel'&&activePalette!==id&&!!namedStepEdit;
/* 2940 */  if(returningNamed&&!finishNamedStepEdit())return false;
/* 2941 */  if(activePalette!==id){
/* 2942 */   stopEnvelopeGestures();stopSequenceNumberControls();finishSequenceChange();
/* 2943 */   for(const save of consoleSaves.values())save.close();if(pinScopeView)closePinContext();
/* 2944 */   clearPinDrag();cancelPointerDrag();stopDragScroll();stepDrag=null;clearStepPreview();
/* 2945 */   // The screen's modeless dialogs stay mounted, including their open state,
/* 2946 */   // query, selection, scroll position and drag/resize geometry. Only the
/* 2947 */   // parent screen's visibility changes.
/* 2948 */   activePalette=id;
/* 2949 */  }
/* 2950 */  // Render the destination only, before exposing its DOM.
/* 2951 */  if(lazyRendering){
/* 2952 */  if(id==='matrix-palette'){
/* 2953 */   if(matrixDirty)renderMatrix();
/* 2954 */   updatePins();updateFrequencyUI();updateSaveButton();if(!$('saved-patch-pane').hidden)renderSavedPatchList();
/* 2955 */  }
/* 2956 */  if(id==='output-palette'){renderOutput();renderAudioDiagnostics();}
/* 2957 */  if(id==='projects-palette')renderProjects();
/* 2958 */  if(id==='sequencer-panel'&&sequence){
/* 2959 */   renderSequenceSettings();renderSavedSequences();renderSequenceHistory();renderSequenceTransport();
/* 2960 */   const active=seqActive;for(const card of seqCards)card.classList.remove('active');for(const button of seqSelectButtons)button.removeAttribute('aria-current');seqActive=-1;setActiveStep(active);
/* 2961 */   renderNoteStatus();renderSequenceView();
/* 2962 */  }
/* 2963 */  }else{if(id==='matrix-palette'){syncMatrixControls();renderEnvelopeUI();}if(id==='output-palette')renderAudioDiagnostics();if(id==='projects-palette')renderProjects();renderSequenceView();}
/* 2964 */  for(const {screen,button} of paletteScreens){
/* 2965 */   const current=screen.id===id;
/* 2966 */   screen.hidden=!current;
/* 2967 */   button.setAttribute('aria-current',current?'page':'false');
/* 2968 */  }
/* 2969 */  // $('instrument').setAttribute('data-palette',id);
/* 2970 */  try{localStorage.setItem(activePaletteKey,id);}catch{}
/* 2971 */  syncPinInspection();
/* 2972 */  if(id==='sequencer-panel'){if(seqExplicitEdit&&stepPaneIndex===seqSelected&&stepPaneIndex>=0)renderStepPane();if(returningNamed){seqExplicitEdit=false;showMatrixContext();}syncSequenceRowSize();scheduleSequenceFollow(true);}
/* 2973 */  refreshOpenDrawer();return true;
/* 2974 */ }

/* 2980 */ function setupPaletteScreens(){
/* 2981 */  $('matrix-return-step').addEventListener('click',returnToEditedStep);
/* 2982 */  document.addEventListener?.('keydown',e=>{
/* 2983 */   if(e.defaultPrevented||$('shortcut-dialog').open)return;
/* 2984 */   if(e.key==='Escape'&&pinDrag)return;
/* 2985 */   if(e.key==='Escape'){
/* 2986 */    if(activePalette==='matrix-palette'&&!$('saved-patch-pane').hidden){closeSavedPatchList();$('saved-patches').focus?.();}
/* 2987 */    else if(activePalette==='matrix-palette'&&!$('matrix-control-frame').hidden&&!textEditingTarget(e.target)&&!$('saved-patch-pane').contains?.(e.target)){
/* 2988 */     if(matrixAllMode||!(selectedPin!==null||selectedSource!==null||selectedMaster))closeMatrixControls();else setEnvelopeEditTarget('all');
/* 2989 */    }
/* 2990 */   }
/* 2991 */   if(e.altKey&&!e.ctrlKey&&!e.metaKey&&!textEditingTarget(e.target)){
/* 2992 */    if(e.key==='ArrowRight'||e.key==='ArrowDown'){e.preventDefault();advancePalette(1);}
/* 2993 */    if(e.key==='ArrowLeft'||e.key==='ArrowUp'){e.preventDefault();advancePalette(-1);}
/* 2994 */   }
/* 2995 */  });
/* 2996 */  closeSavedPatchList();mountConsoleToolbar(document);
/* 2997 */  let restored=activePalette;try{restored=localStorage.getItem(activePaletteKey)||activePalette;}catch{}
/* 2998 */  switchPalette(paletteScreens.some(({screen})=>screen.id===restored)?restored:paletteScreens.find(({screen})=>screen.id===activePalette)?.screen.id??paletteScreens[0]?.screen.id);
/* 2999 */ }

/* 3033 */ function returnToEditedStep(){
/* 3034 */  if(!seqExplicitEdit||seqSelected<0||!sequence?.steps[seqSelected])return;
/* 3035 */  const i=seqSelected;if(!switchPalette('sequencer-panel'))return;
/* 3036 */  if(stepPaneIndex!==i)openStepPane(i);
/* 3037 */ }

/* 3038 */ function showMatrixContext(){
/* 3039 */  updateCenterFrequencySummary();
/* 3040 */  const note=$('matrix-context');if(!note)return;
/* 3041 */  const editing=seqExplicitEdit&&seqSelected>=0&&!seqPreviewPending;
/* 3042 */  $('matrix-step-indicator').hidden=!editing;
/* 3043 */  $('matrix-step-indicator').textContent=editing?(seqRunning?'Live editing step ':'Editing step ')+(seqSelected+1):'';
/* 3044 */  $('matrix-return-step').hidden=!editing;
/* 3045 */  note.textContent=seqSelected>=0
/* 3046 */   ?'Editing '+stepSelectionLabel()+' · '+(seqPreviewPending?(sequence.steps[seqSelected].patch==='mute'?'Mute — silent':sequence.steps[seqSelected].patch==='open'?'Open — continues previous note':'Random patch — waiting for this step to play'):voiceName(seqEditingVoice))
/* 3047 */   :seqRunning?'Matrix paused · Select a step to inspect or edit its patch.':'';
/* 3048 */  note.hidden=!note.textContent;
/* 3049 */  $('matrix-scroll').hidden=seqPreviewPending;syncMatrixControls();
/* 3050 */  for(const id of ['random','random-envelopes'])$(id).disabled=seqPreviewPending;updateSaveButton();
/* 3051 */  updateOutputAvailability();renderInstrumentCommands();
/* 3052 */ }

/* 3053 */ function clearStepSelection(render=true){
/* 3054 */  if(namedStepEdit)finishNamedStepEdit(false);
/* 3055 */  seqExplicitEdit=false;
/* 3056 */  if(seqSelected<0&&!seqPreviewPending){seqMulti=null;seqRange=null;seqAnchor=-1;return;}
/* 3057 */  stepScope='selected';seqSelected=-1;selectedPreset=presets.find(p=>p.name===workingPresetName)??null;seqMulti=null;seqRange=null;seqAnchor=-1;seqEditingVoice=undefined;seqPreviewPending=false;stepPreviewIndex=-1;
/* 3058 */  if(!seqRunning){send('step-preview-volume',{value:1});send('step-preview-clip',{enabled:true});}
/* 3059 */  updateStepSelectionUI();showMatrixContext();renderNoteStatus();
/* 3060 */  if(render){if(!seqRunning&&seqWorkingPatch)restorePreset(seqWorkingPatch,false,running,false);else{updatePinReadout();renderEnvelopeUI();updateFrequencyUI();}}
/* 3061 */ }

/* 3062 */ function patchForVoice(voice){
/* 3063 */  if(voice===null)return seqWorkingPatch??currentPreset('Current patch');
/* 3064 */  return sequence?.voiceDrafts?.[voice]??seqVoiceDrafts.get(voice)??presets.find(p=>'saved:'+p.name===voice);
/* 3065 */ }

/* 3066 */ function stepPatchFor(i,voice){
/* 3067 */  return fitPatch(sequence?.steps[i]?.drafts?.[voice??'current']??patchForVoice(voice));
/* 3068 */ }

/* 3069 */ function stepVoice(i){
/* 3070 */  const assignment=sequence.steps[i]?.patch;
/* 3071 */  if(assignment==='random'){
/* 3072 */   const step=sequence.steps[i];if(step.playMode==='solo'&&step.fixedPatch&&!specialStep(step.fixedPatch))return step.fixedPatch==='current'?null:step.fixedPatch;
/* 3073 */   const last=seqLastRandomNames.get(i);
/* 3074 */   if(last!==undefined){const voice=last==='Current patch'?null:'saved:'+last;if(patchForVoice(voice))return voice;}
/* 3075 */   return seqRandomVoices.get(i);
/* 3076 */  }
/* 3077 */  return specialStep(assignment)?undefined:assignment==='current'?null:assignment;
/* 3078 */ }

/* 3079 */ function showSelectedStep(){
/* 3080 */  if(seqSelected<0)return;
/* 3081 */  if(namedStepEdit){showMatrixContext();return;}
/* 3082 */  if(stepBaseAssignment(sequence.steps[seqSelected])==='random')seqExplicitEdit=false;
/* 3083 */  renderSelectedStepStatus();
/* 3084 */  const voice=sequence.steps[seqSelected].patch==='random'&&seqEditingVoice!==undefined&&!seqPreviewPending?seqEditingVoice:stepVoice(seqSelected);
/* 3085 */  const patch=voice===undefined?null:sharedCurrentEdit()?fitPatch(patchForVoice(null)):stepPatchFor(seqSelected,voice);
/* 3086 */  seqEditingVoice=voice;seqPreviewPending=!patch;
/* 3087 */  if(!patch){selectedPreset=null;selectedMaster=false;extraSelectedPins.clear();selectedPin=null;selectedSource=null;updatePinReadout();renderEnvelopeUI();updateFrequencyUI();showMatrixContext();return;}
/* 3088 */  const freqs=patch.frequency;
/* 3089 */  selectedPreset=presets.find(p=>'saved:'+p.name===voice)??null;
/* 3090 */  restorePreset({...patch,frequency:freqs},false,!seqRunning&&running,false,!reverbUnlocked,true);
/* 3091 */  showMatrixContext();
/* 3092 */ }

/* 3103 */ function selectSequenceStep(i,toggle=true,extend=false,keepRange=false,positionPaused=false,multi=false){
/* 3104 */  if(!sequence?.steps[i])return;
/* 3105 */  if(!seqRunning&&!ensureCapacityFor(sequence,seqWorkingPatch,patchForVoice(stepVoice(i))))return;
/* 3106 */  finishSliderEdit();
/* 3107 */  const selected=selectedStepIndices();
/* 3108 */  if(multi){
/* 3109 */   const next=new Set(selected);
/* 3110 */   if(next.has(i)){
/* 3111 */    next.delete(i);if(!next.size){clearStepSelection();return;}
/* 3112 */    if(i===seqSelected)i=[...next].at(-1);else i=seqSelected;
/* 3113 */    positionPaused=false;
/* 3114 */   }else next.add(i);
/* 3115 */   setStepIndices([...next].sort((a,b)=>a-b));seqAnchor=i;
/* 3116 */  }else if(extend&&seqSelected>=0){
/* 3117 */   if(seqAnchor<0||!selected.includes(seqAnchor))seqAnchor=seqSelected;
/* 3118 */   seqMulti=null;seqRange=[Math.min(seqAnchor,i),Math.max(seqAnchor,i)];
/* 3119 */  }else if(!(keepRange&&selected.includes(i))){
/* 3120 */   if(seqSelected===i&&toggle&&selected.length===1){if(positionPaused&&seqPaused)positionPausedStep(i);clearStepSelection();return;}
/* 3121 */   seqMulti=null;seqRange=null;seqAnchor=i;
/* 3122 */  }
/* 3123 */  if(!seqRunning&&seqSelected<0&&!seqWorkingPatch){seqWorkingPatch=sequence.currentPatch??currentPreset('Current patch');sequence.currentPatch=seqWorkingPatch;}
/* 3124 */  seqExplicitEdit=false;
/* 3125 */  if(seqSelected!==i)stepScope='selected';seqSelected=i;seqEditingVoice=undefined;seqPreviewPending=false;updateStepSelectionUI();showSelectedStep();
/* 3126 */  // Active playback is never disturbed by an editor selection. Paused
/* 3127 */  // positioning is explicit and the worklet owns the next beat deadline.
/* 3128 */  if(positionPaused&&seqPaused)positionPausedStep(i);
/* 3129 */  if(stepPaneIndex>=0&&stepPaneIndex!==i){seqPickers[stepPaneIndex]?.setAttribute('aria-expanded','false');stepPaneIndex=i;const step=sequence.steps[i];stepPaneChoice=stepBaseAssignment(step)==='random'?(step.fixedPatch??'current'):stepBaseAssignment(step);stepPaneGroupChoice=null;seqPickers[i]?.setAttribute('aria-expanded','true');renderStepPane();}
/* 3130 */ }

/* 3131 */ function ensureEditingStep(){
/* 3132 */  if(!seqRunning)return !seqPreviewPending;
/* 3133 */  if(seqSelected<0&&seqActive>=0)selectSequenceStep(seqActive,false);
/* 3134 */  return seqSelected>=0&&!seqPreviewPending;
/* 3135 */ }

/* 3161 */ function rememberStepPatch(index,voice,edited,retrigger=false){
/* 3162 */  const step=sequence.steps[index];if(!step||!edited)return;
/* 3163 */  stepDraftId(step);step.drafts={...step.drafts,[voice??'current']:edited};
/* 3164 */  if(seqRunning)send('sequence-step-patch',{id:seqId,index,voice,patch:wireSequencePatch(edited),retrigger});
/* 3165 */  if(seqActive===index&&seqLiveNote?.voice===voice)seqLiveNote={...seqLiveNote,patch:edited,frequency:edited.frequency};
/* 3166 */  deferSequenceSave();
/* 3167 */ }

/* 3168 */ function rememberSharedCurrentPatch(patch,retrigger=false){
/* 3169 */  // Remove only obsolete local Current overrides when an explicit shared
/* 3170 */  // Current edit is made. Other named drafts, including on these steps,
/* 3171 */  // remain untouched. Arrangement precedes the live voice update.
/* 3172 */  let changed=false;
/* 3173 */  for(const step of sequence.steps)if(stepBaseAssignment(step)==='current'&&Object.hasOwn(step.drafts??{},'current')){
/* 3174 */   const {current,...rest}=step.drafts;
/* 3175 */   if(Object.keys(rest).length)step.drafts=rest;else delete step.drafts;changed=true;
/* 3176 */  }
/* 3177 */  if(changed)syncSequenceArrangement(false);
/* 3178 */  rememberVoicePatch(null,{...patch,name:'Current patch'},retrigger);
/* 3179 */ }

/* 3180 */ function rememberRangePatch(voice,patch,retrigger=false,transform=null){
/* 3181 */  if(namedStepEdit){previewNamedStep(patch,retrigger);return;}
/* 3182 */  if(voice===null&&sharedCurrentEdit()){rememberSharedCurrentPatch(patch,retrigger);return;}
/* 3183 */  if(seqSelected<0){rememberVoicePatch(voice,patch,retrigger);return;}
/* 3184 */  const before=stepPatchFor(seqSelected,voice);
/* 3185 */  for(const index of editStepIndices(seqSelected)){
/* 3186 */   const other=index===seqSelected?voice:stepVoice(index);
/* 3187 */   if(other===undefined)continue;
/* 3188 */   const base=stepPatchFor(index,other);if(!base)continue;
/* 3189 */   let edited=index===seqSelected?patch:transform?transform(base):before?applyPatchDelta(base,normalizePreset(before),normalizePreset(patch)):null;
/* 3190 */   if(!edited)continue;
/* 3191 */   rememberStepPatch(index,other,edited,retrigger);
/* 3192 */  }
/* 3193 */  deferSequenceSave();
/* 3194 */ }

/* 3195 */ function rememberVoicePatch(voice,patch,retrigger=false){
/* 3196 */  if(voice===undefined||!sequence)return;
/* 3197 */  if(voice===null){seqWorkingPatch=patch;sequence.currentPatch=patch;}
/* 3198 */  else{seqVoiceDrafts.set(voice,patch);sequence.voiceDrafts[voice]=patch;}
/* 3199 */  seqVoiceFreqs.set(voice,patch.frequency);
/* 3200 */  seqPlaybackPatches.set(voice,patch);
/* 3201 */  if(seqLiveNote?.voice===voice)seqLiveNote={...seqLiveNote,patch,frequency:patch.frequency};
/* 3202 */  if(seqRunning){const wire=wireSequencePatch(patch);logSync('voice-edit',{step:seqSelected>=0?seqSelected+1:null,voice,patchId:wire.sequenceSnapshotId,retrigger});send('sequence-voice-patch',{id:seqId,voice,patch:wire,retrigger});}
/* 3203 */  deferSequenceSave();
/* 3204 */ }

/* 3205 */ function replaceWorkingPatch(){
/* 3206 */  const patch=currentPreset('Current patch');
/* 3207 */  seqWorkingPatch=patch;sequence.currentPatch=patch;
/* 3208 */  seqVoiceFreqs.delete(null);seqPlaybackPatches.set(null,patch);
/* 3209 */  if(seqLiveNote?.voice===null)seqLiveNote={...seqLiveNote,patch,frequency:patch.frequency};
/* 3210 */  send('sequence-set-current-patch',{patch:wireSequencePatch(patch)});
/* 3211 */  showMatrixContext();
/* 3212 */ }

/* 3221 */ function editPinGain(value){
/* 3222 */  const scope=pinGainScope();
/* 3223 */  if(!scope)return;
/* 3224 */  if(scope==='all'){
/* 3225 */   const transform=base=>({...base,pins:scaleModulationRoutes(base.pins,patchTopology(base).output,value)});
/* 3226 */   if(liveInspection()){
/* 3227 */    const voice=seqLiveNote.voice;if(seqActive>=0)rememberStepPatch(seqActive,voice,transform(seqLiveNote.patch));
/* 3228 */   }else{
/* 3229 */    for(const route of scaleModulationRoutes(pinArray(),topology.output,value))if(route.row!==topology.output)setRouteGain(pinKey(route.source,route.row),route.gain,route.modulationRatio);
/* 3230 */    sendPatch(false,transform);renderPinLabels();
/* 3231 */   }
/* 3232 */   updatePinReadout();return;
/* 3233 */  }
/* 3234 */  const keys=new Set(connectedSelectedPins());if(!keys.size)return;
/* 3235 */  const transform=base=>({...base,pins:base.pins.map(p=>{if(!keys.has(pinKey(p.source,p.row)))return p;const {modulationRatio,...route}=p;return {...route,gain:value};})});
/* 3236 */  if(liveInspection()){
/* 3237 */   const voice=seqLiveNote.voice,patch=transform(seqLiveNote.patch);
/* 3238 */   if(seqActive>=0)rememberStepPatch(seqActive,voice,patch);updatePinReadout();return;
/* 3239 */  }
/* 3240 */  for(const key of keys)setRouteGain(key,value);
/* 3241 */  updatePins();sendPatch(false,transform);
/* 3242 */ }

/* 3265 */ function renderOutputPlayback(){
/* 3266 */  if(!visibleConsole('output-palette'))return;
/* 3267 */  const readout=$('output-playback');if(!readout)return;
/* 3268 */  let text='';
/* 3269 */  if(seqRunning&&seqLastNote){
/* 3270 */   const {index,renderedIndex,name}=seqLastNote;
/* 3271 */   const step=index>=0?'Step '+(index+1)+' of '+sequence.steps.length:'Step '+(renderedIndex+1);
/* 3272 */   text=step+' · '+name;
/* 3273 */  }else if(!seqRunning&&!audioTest&&running)text=seqAuditionName??workingPresetName??'Current patch';
/* 3274 */  if(readout.textContent!==text)readout.textContent=text;
/* 3275 */  readout.hidden=!text;
/* 3276 */ }

/* 3299 */ function assignStepPatch(i,requested,fromPane=false){
/* 3300 */  const step=sequence.steps[i];if(!step)return;
/* 3301 */  if(requested!=='random'&&!specialStep(requested)&&!ensureCapacityFor(patchForVoice(requested==='current'?null:requested),step.drafts))return;
/* 3302 */  if(requested!=='random'&&!validFixedPatch(requested))return;
/* 3303 */  if(fromPane&&step.patch==='random'&&!specialStep(requested)){
/* 3304 */   editStepSettings(i,other=>other.patch==='random'?{fixedPatch:requested}:{patch:requested,fixedPatch:undefined});
/* 3305 */  }else{
/* 3306 */   editStepSettings(i,{patch:requested,resumePatch:undefined,fixedPatch:requested==='random'?(step.patch==='random'?step.fixedPatch:step.patch):undefined,...(step.patch==='mute'||step.patch==='open'?{playMode:undefined}:{})});
/* 3307 */  }
/* 3308 */  if(specialStep(requested)){
/* 3309 */    if(seqSelected>=0&&i===seqSelected){seqEditingVoice=undefined;showSelectedStep();}
/* 3310 */   renderNoteStatus();return;
/* 3311 */  }
/* 3312 */  if(requested==='random'){selectSequenceStep(i,false,false,true);return;}
/* 3313 */  return auditionStepPatch(i,requested,fromPane);
/* 3314 */ }

/* 3315 */ function auditionStepPatch(i,requested,fromPane=false){
/* 3316 */  seqExplicitEdit=false;
/* 3317 */  // Selecting an already assigned patch must always trigger it, and a
/* 3318 */  // selected entry in a random group's full list previews that exact voice.
/* 3319 */  const voice=requested==='current'?null:requested;
/* 3320 */  if(!ensureCapacityFor(patchForVoice(voice),sequence.steps[i]?.drafts))return;
/* 3321 */  const patch=stepPatchFor(i,voice);if(!patch)return;
/* 3322 */  finishSliderEdit();
/* 3323 */  if(!seqRunning&&seqSelected<0&&!seqWorkingPatch)seqWorkingPatch=sequence.currentPatch??currentPreset('Current patch');
/* 3324 */  if(!selectedStepIndices().includes(i)){seqMulti=null;seqRange=null;seqAnchor=i;}
/* 3325 */  seqSelected=i;seqEditingVoice=voice;seqPreviewPending=false;
/* 3326 */  if(sequence.steps[i].patch==='random')for(const j of editStepIndices(i))if(sequence.steps[j].patch==='random')seqRandomVoices.set(j,voice);
/* 3327 */  selectedPreset=presets.find(p=>'saved:'+p.name===voice)??null;
/* 3328 */  restorePreset(patch,false,false,false,!reverbUnlocked,true);
/* 3329 */  updateStepSelectionUI();showMatrixContext();renderNoteStatus();
/* 3330 */  stepPreviewIndex=i;seqAuditionName=voiceName(voice);
/* 3331 */ 
/* 3332 */  if(seqRunning){
/* 3333 */   // A patch choice is never a seek (fixed, random, or paused). It is
/* 3334 */   // heard at the next natural occurrence of the step. A paused audition
/* 3335 */   // may sound immediately, but cannot alter the held transport cursor.
/* 3336 */   if(seqPaused){
/* 3337 */    if(ctx?.state!=='running')ctx?.resume().catch(()=>{});
/* 3338 */    send('sequence-paused-audition',{id:seqId,index:i,voice,patch:wireSequencePatch(normalizePreset(patch))});
/* 3339 */   }
/* 3340 */   return;
/* 3341 */  }
/* 3342 */  // Start/resume inside the list button's real click gesture. An already
/* 3343 */  // running matrix uses the same atomic DSP start command, not just a
/* 3344 */  // preset restore (which may leave an exhausted envelope or paused gate).
/* 3345 */  if(!running)return startPlayback('matrix',sequence.steps[i].volume??1);
/* 3346 */  if(ctx?.state!=='running')ctx?.resume().catch(()=>{});
/* 3347 */  send('matrix-start',{patch:currentPreset(patch.name),id:++sourceId,stepVolume:sequence.steps[i].volume??1,stepSoftClip:sequence.steps[i].softClip!==false});
/* 3348 */  transport();
/* 3349 */ }

/* 3383 */ function sequenceSnapshot(){
/* 3384 */  const arrangement=sequenceArrangement();
/* 3385 */  return {...arrangement,voiceDrafts:clone(sequence.voiceDrafts),currentPatch:clone(seqWorkingPatch??currentPreset('Current patch'))};
/* 3386 */ }

/* 3401 */ async function renameLibraryItem(key,isPatch){
/* 3402 */  const items=isPatch?presets:savedSequences,item=items.find(p=>(isPatch?'saved:'+p.name:p.name)===key);
/* 3403 */  if(!item||projectSwitchBusy||projectSaveBusy)return false;
/* 3404 */  if(isPatch&&(seqRunning||seqStarting||namedStepEdit)){error('Stop sequence playback and finish the named step edit before renaming a patch.');return false;}
/* 3405 */  const workspace=activeProjectWorkspace(),previous=item.name;
/* 3406 */  const requested=await nameDialog.open({title:'Rename '+(isPatch?'patch':'sequence'),initial:previous,action:'Rename',validate:n=>nameValidation(n,previous)});
/* 3407 */  if(requested===null)return false;if(requested===previous)return true;
/* 3408 */  const name=await reserveChosenName(requested,previous);
/* 3409 */  if(!name||activeProjectWorkspace()!==workspace||!(isPatch?presets:savedSequences).includes(item))return false;
/* 3410 */  if(isPatch){
/* 3411 */   pushPatchUndo(capturePatchInverse({libraryState:true,action:'Rename patch'}));
/* 3412 */   const renamed={...item,name};presets=presets.map(p=>p===item?renamed:p);
/* 3413 */   if(selectedPreset===item)selectedPreset=renamed;
/* 3414 */   if(workingPresetName===previous)workingPresetName=name;
/* 3415 */   savedSequences=savedSequences.map(entry=>{const next=renamePatchReferences(entry.sequence,previous,name);return next===entry.sequence?entry:{...entry,sequence:next};});
/* 3416 */   if(sequence)applyLibraryArrangement(renamePatchReferences(sequence,previous,name));
/* 3417 */   renderPresets(false);persistPresets();persistSavedSequences();persistState();if(sequence)persistSequence();updateBack();
/* 3418 */  }else{
/* 3419 */   const picker=$('saved-sequences');pushSequenceUndo({saved:clone(savedSequences),selectedSequence:picker.value});
/* 3420 */   savedSequences=savedSequences.map(entry=>entry===item?{...entry,name}:entry);
/* 3421 */   if(picker.value===previous)picker.value=name;
/* 3422 */   persistSavedSequences();renderSequenceHistory();
/* 3423 */  }
/* 3424 */  return true;
/* 3425 */ }

/* 3553 */ function restoreProjectWorkspace(p,staged){
/* 3554 */  const state=p.workspace?.state,arrangement=p.workspace?.sequence??staged.sequences[0]?.sequence;
/* 3555 */  const patch=validPreset(state?.current)?state.current:validPreset(arrangement?.currentPatch)?arrangement.currentPatch:staged.patches[0];
/* 3556 */  const target=patch?patchTopology(patch):startingTopology;
/* 3557 */  clearStepSelection(false);endPinSolo();closeSavedPatchList();closeSequenceMenu();closeStepPane();
/* 3558 */  clearSequenceEnvelopeEdits();selectedRows.clear();seqRowOperation=null;seqRandomVoices.clear();seqLastRandomNames.clear();seqVoiceDrafts.clear();seqVoiceFreqs.clear();seqPlaybackPatches.clear();seqRenderedPatches.clear();seqSentLibrary=null;
/* 3559 */  pinClipboard=null;pinEnvelopeClipboard=null;stepClipboard=[];clearRedo();newRandomMode=false;templateGesture=null;lastEnvelopeSelection=null;
/* 3560 */  presets=staged.patches;savedSequences=staged.sequences;
/* 3561 */  unsupportedPresets=clone((p.draft??p).unsupportedPatches??[]);unsupportedSequences=clone((p.draft??p).unsupportedSequences??[]);
/* 3562 */  if(!sameTopology(target,topology))resizeWorkingTopology(target.audioCount,target.lfoCount);
/* 3563 */  randomTemplates=state?.randomTemplates?clone(state.randomTemplates):{amp:{all:{},pins:{}},freq:{all:{},pins:{}}};
/* 3564 */  pinMemory.clear();envelopeSettings.clear();
/* 3565 */  for(const [k,m] of state?.memory??[])if(validPinKey(k))pinMemory.set(k,clone(m));
/* 3566 */  workingPresetName=state&&Object.hasOwn(state,'workingPresetName')?state.workingPresetName:(patch&&presets.some(x=>x.name===patch.name)?patch.name:null);
/* 3567 */  selectedPreset=presets.find(x=>x.name===workingPresetName)??null;
/* 3568 */  readProjectSettings(state);
/* 3569 */  sequence={tempo:config.sequenceTempo.default,masterPitch:config.sequenceMasterPitch.default,mode:'forward',playMode:'loop',steps:[],voiceDrafts:{},currentPatch:null};
/* 3570 */  seqWorkingPatch=null;
/* 3571 */  if(patch)restorePreset(patch,false,false,false,true);else{resetPatch();applyEditorSelection();updatePins();updateFrequencyUI();}
/* 3572 */  // Current in the sequence remains its own stored definition, rather
/* 3573 */  // than accidentally taking the last selected named voice.
/* 3574 */  seqWorkingPatch=sequence.currentPatch=validPreset(arrangement?.currentPatch)?normalizeNative(arrangement.currentPatch):currentPreset('Current patch');
/* 3575 */  if(arrangement){
/* 3576 */   sequence.voiceDrafts=validatedDrafts(arrangement.voiceDrafts);
/* 3577 */   restoreSequenceArrangement(arrangement,null,true);
/* 3578 */  }else{rebuildSequenceRows();renderSequenceSettings();}
/* 3579 */  $('saved-sequences').value=p.workspace?.selectedSequence??staged.sequences[0]?.name??'';
/* 3580 */  // History IDs are local to the project. Reset the previous journal's
/* 3581 */  // prefix instead of rewriting every history entry with a new ID.
/* 3582 */  storage.resetUndo('patch');storage.resetUndo('sequence');
/* 3583 */  history=(p.workspace?.history??[]).map(e=>({...e}));sequenceHistory=(p.workspace?.sequenceHistory??[]).map(e=>({...e}));
/* 3584 */  for(const entries of [history,sequenceHistory])for(const e of entries)undoSerial=Math.max(undoSerial,e.undoOrder??0);
/* 3585 */  for(const e of p.workspace?.patchRedo??[])patchRedo.push({...e});for(const e of p.workspace?.sequenceRedo??[])sequenceRedo.push({...e});
/* 3586 */  for(const entries of [patchRedo,sequenceRedo])for(const e of entries)redoSerial=Math.max(redoSerial,e.redoOrder??0);
/* 3587 */  persistRedo();
/* 3588 */  renderPresets(false);renderSavedSequences();renderSequenceHistory();updateBack();renderOutput();renderSequenceTransport();transport();
/* 3589 */ }

/* 3590 */ async function loadProject(name){
/* 3591 */  if(projectSwitchBusy||projectSaveBusy)return false;
/* 3592 */  if(name===activeProjectName)return true;
/* 3593 */  const next=name===null?(unnamedProject??=projectRecord(null)):projects.find(p=>p.name===name);if(!next)return false;
/* 3594 */  if(namedStepEdit&&!finishNamedStepEdit())return false;
/* 3595 */  projectSwitchBusy=true;renderProjects();lockProjectUI(true);
/* 3596 */  const old=activeProjectWorkspace();let switching=false;
/* 3597 */  const started=performance.now(),timing={project:name},mark=stage=>{timing[stage]=+(performance.now()-started).toFixed(1);};
/* 3598 */  try{
/* 3599 */   await new Promise(resolve=>setTimeout(resolve,0));
/* 3600 */   await hydrateProject(next);const valid=next.draft??next;
/* 3601 */   const staged={patches:valid.patches.slice(),sequences:valid.sequences.slice()};mark('stage');
/* 3602 */   stopEnvelopeGestures();stopSequenceNumberControls();sequenceGesture=null;
/* 3603 */   await shutdownForEdit();const outgoingChanged=old&&captureProjectWorkspace(old);mark('captureOutgoing');
/* 3604 */   // Save outgoing data and index while the outgoing editor is still active.
/* 3605 */   await persistProjectCatalog(outgoingChanged?[old]:[]);mark('writeOutgoing');
/* 3606 */   switching=true;storage.hold();restoreProjectWorkspace(next,staged);activeProjectName=name;mark('restore');
/* 3607 */   persistPresets();persistSavedSequences();persistState();persistSequence(false);
/* 3608 */   await persistProjectCatalog();if(old)unloadProject(old);mark('commit');return true;
/* 3609 */  }catch(e){
/* 3610 */   if(switching&&old){try{
/* 3611 */    await hydrateProject(old);const library=old.draft??old;
/* 3612 */    restoreProjectWorkspace(old,{patches:library.patches.slice(),sequences:library.sequences.slice()});
/* 3613 */    activeProjectName=old.name;persistPresets();persistSavedSequences();persistState();persistSequence(false);await persistProjectCatalog([old]);
/* 3614 */   }catch(rollback){storage.write(projectManifestKey+':recovery',projectPayload(old));error('Project rollback failed; previous project retained in recovery storage: '+rollback.message);}}
/* 3615 */   console.error('Pin Synth project switch failed',e);error('Project switch failed: '+e.message);return false;
/* 3616 */  }
/* 3617 */  finally{storage.release();projectSwitchBusy=false;lockProjectUI(false);mark('total');projectTimings.push(timing);if(projectTimings.length>50)projectTimings.shift();console.info('Pin Synth project load',timing);renderProjects();}
/* 3618 */ }

/* 3735 */ function normalizeSequenceSteps(steps,saved=new Set(presets.map(p=>'saved:'+p.name))){
/* 3736 */  return steps.map(step=>{
/* 3737 */   const next={pitch:Number.isFinite(step?.pitch)?configuredValue(step.pitch,config.sequencePitch):config.sequencePitch.default,patch:patchAssignment(step?.patch)?step.patch:'current'};
/* 3738 */   if(validFixedPatch(step?.fixedPatch,saved))next.fixedPatch=step.fixedPatch;
/* 3739 */   if(Array.isArray(step?.randomGroup)&&step.randomGroup.length){next.randomGroup=[...new Set(step.randomGroup)];}
/* 3740 */   if(step?.randomPitch===true)next.randomPitch=true;
/* 3741 */   if(['solo','mute'].includes(step?.playMode))next.playMode=step.playMode;
/* 3742 */   if(validFixedPatch(step?.resumePatch,saved)||step?.resumePatch==='random')next.resumePatch=step.resumePatch;
/* 3743 */   if(typeof step?.draftId==='string')next.draftId=step.draftId;
/* 3744 */   if(step?.drafts&&typeof step.drafts==='object'){
/* 3745 */    const drafts=Object.fromEntries(Object.entries(step.drafts).filter(([v,p])=>(v==='current'||saved.has(v))&&validPreset(p)).map(([v,p])=>[v,normalizeNative(p)]));
/* 3746 */    if(Object.keys(drafts).length)next.drafts=drafts;
/* 3747 */   }
/* 3748 */   if(step?.softClip===false)next.softClip=false;
/* 3749 */   if(Number.isFinite(step?.volume)&&step.volume!==1)next.volume=configuredValue(step.volume,config.sequenceStepVolume);
/* 3750 */   cleanStepAssignments(next,saved);return next;
/* 3751 */  });
/* 3752 */ }

/* 3823 */ function replaceSequenceSteps(steps,indexMap=null,keepRows=false){
/* 3824 */  closeStepPane();stepPreviewIndex=-1;
/* 3825 */  // Never give a running transport an empty arrangement. Stop the source
/* 3826 */  // through its normal fade path; the reverb continues to render its tail.
/* 3827 */  if(!steps.length&&seqRunning)stopAll();
/* 3828 */  if(indexMap)remapSequenceSelection(indexMap);
/* 3829 */  sequence.steps=steps;
/* 3830 */ 
/* 3831 */  if(seqSelected>=steps.length)clearStepSelection();
/* 3832 */  if(!keepRows)selectedRows.clear();else for(const start of selectedRows)if(start>=steps.length)selectedRows.delete(start);seqRowOperation=null;
/* 3833 */  seqAssignmentRevision++;
/* 3834 */  for(const map of [seqRandomVoices,seqLastRandomNames])for(const index of map.keys())if(index>=steps.length)map.delete(index);
/* 3835 */  reconcileSequenceRows();
/* 3836 */  updateSequence(false,'transport',indexMap);
/* 3837 */  renderSequenceTransport();
/* 3838 */  if(seqSelected>=0){showMatrixContext();renderSelectedStepStatus();}
/* 3839 */ }

/* 3964 */ function restoreSequenceArrangement(a,indexMap=null,forceEditor=false,keepRows=false){
/* 3965 */  closeStepPane();stepPreviewIndex=-1;
/* 3966 */  const oldStep=sequence.steps[seqSelected],oldLength=sequence.steps.length,oldTempo=sequence.tempo,oldMode=sequence.mode,oldPlayMode=sequence.playMode,oldMaster=sequence.masterPitch;
/* 3967 */  const p=normalizeSequencePerformance(a);
/* 3968 */  sequence.tempo=p.tempo??sequence.tempo;
/* 3969 */  sequence.masterPitch=p.masterPitch??sequence.masterPitch;
/* 3970 */  sequence.mode=seqModes.includes(p.mode)?p.mode:'forward';sequence.playMode=p.playMode==='once'?'once':'loop';
/* 3971 */  if(Array.isArray(a.steps)){
/* 3972 */   const saved=new Set(presets.map(p=>'saved:'+p.name));
/* 3973 */   const steps=normalizeSequenceSteps(a.steps);for(const step of steps)if(step.patch.startsWith('saved:')&&!saved.has(step.patch))resetMutedStep(step);
/* 3974 */   if(!steps.length&&seqRunning)stopAll();
/* 3975 */   if(indexMap)remapSequenceSelection(indexMap);
/* 3976 */   if(seqSelected>=steps.length)clearStepSelection();
/* 3977 */   if(indexMap||steps.length!==sequence.steps.length){if(!keepRows)selectedRows.clear();else for(const start of selectedRows)if(start>=steps.length)selectedRows.delete(start);seqRowOperation=null;}
/* 3978 */   if(!indexMap)for(const map of [seqLastRandomNames,seqRandomVoices])for(const index of map.keys())if(steps[index]?.patch!==sequence.steps[index]?.patch)map.delete(index);
/* 3979 */   sequence.steps=steps;
/* 3980 */  }
/* 3981 */ 
/* 3982 */  seqAssignmentRevision++;renderSequenceSettings();
/* 3983 */  const changedTransport=indexMap||oldLength!==sequence.steps.length||oldTempo!==sequence.tempo||oldMode!==sequence.mode||oldPlayMode!==sequence.playMode||oldMaster!==sequence.masterPitch;
/* 3984 */  updateSequence(false,changedTransport?'transport':'arrangement',indexMap);renderSequenceTransport();
/* 3985 */  if(seqSelected>=0&&(forceEditor||oldStep?.patch!==sequence.steps[seqSelected]?.patch)){seqEditingVoice=undefined;showSelectedStep();}
/* 3986 */  else if(seqSelected>=0){showMatrixContext();renderSelectedStepStatus();}
/* 3987 */ 
/* 3988 */ }

/* 3989 */ function loadSavedSequence(name){
/* 3990 */  const item=savedSequences.find(x=>x.name===name);if(!item||!ensureCapacityFor(item.sequence,presets))return;
/* 3991 */  finishSliderEdit();sequenceGesture=null;
/* 3992 */  pushSequenceUndo({arrangement:sequenceArrangement(),patches:sequenceSnapshot(),checkedRows:[...selectedRows],keepRows:true,selectedSequence:$('saved-sequences').value});
/* 3993 */  const a=item.sequence;
/* 3994 */  // A loaded sequence begins with the entire arrangement selected for playback.
/* 3995 */  selectedRows.clear();seqRowOperation=null;clearStepSelection(false);
/* 3996 */  seqLastRandomNames.clear();seqRandomVoices.clear();
/* 3997 */  sequence.voiceDrafts=validatedDrafts(a.voiceDrafts);seqVoiceDrafts.clear();seqVoiceFreqs.clear();seqPlaybackPatches.clear();
/* 3998 */  if(validPreset(a.currentPatch)){workingPresetName=null;selectedPreset=null;seqWorkingPatch=sequence.currentPatch=normalizeNative(a.currentPatch);}
/* 3999 */  clearSequenceEnvelopeEdits();syncEditedLibrary();
/* 4000 */  restoreSequenceArrangement(a,null,true);
/* 4001 */  if(!seqRunning&&seqSelected<0&&seqWorkingPatch)restorePreset(seqWorkingPatch,false,true,false,!reverbUnlocked,false,true);
/* 4002 */  renderRowActions();syncSequenceLoop();
/* 4003 */  $('saved-sequences').value=name;renderSavedSequences();renderSequenceHistory();
/* 4004 */ }

/* 4026 */ function undoSequence(redo=false){
/* 4027 */  const started=typeof performance!=='undefined'?performance.now():0;
/* 4028 */  stopSequenceNumberControls();finishSliderEdit();sequenceGesture=null;const wasTransferring=!!seqRowOperation;seqRowOperation=null;redo=redo===true;const from=redo?sequenceRedo:sequenceHistory,to=redo?sequenceHistory:sequenceRedo;const pending=from.at(-1);if(!pending)return;const inverse=captureSequenceInverse(pending);if(!inverse||!ensureCapacityFor(pending))return;const entry=pending;moveHistoryEntry(from,to,inverse,redo);
/* 4029 */  if(entry.saved){savedSequences=entry.saved;if(typeof entry.selectedSequence==='string')$('saved-sequences').value=entry.selectedSequence;removeMissingSavedReferences();persistSavedSequences();}
/* 4030 */  if(entry.patches){sequence.voiceDrafts=validatedDrafts(entry.patches.voiceDrafts);seqVoiceDrafts.clear();seqVoiceFreqs.clear();seqPlaybackPatches.clear();seqWorkingPatch=sequence.currentPatch=entry.patches.currentPatch;clearSequenceEnvelopeEdits();syncEditedLibrary();}
/* 4031 */  if(entry.stepEdit){
/* 4032 */   const {i,field,value}=entry.stepEdit,step=sequence.steps[i];
/* 4033 */   if(step){
/* 4034 */    if(field==='settings'){sequence.steps[i]=normalizeSequenceSteps([value])[0];if(stepPreviewIndex===i&&(!seqRunning||seqPaused)){send('step-preview-volume',{value:sequence.steps[i].volume??1});send('step-preview-clip',{enabled:sequence.steps[i].softClip!==false});}}
/* 4035 */    else step[field]=field==='patch'&&value.startsWith('saved:')&&!presets.some(p=>'saved:'+p.name===value)?'mute':value;
/* 4036 */    if(field==='pitch')showStepPitch(i,value);
/* 4037 */    else{
/* 4038 */     seqAssignmentRevision++;if(sequence.steps[i].patch!==step.patch||field==='patch'){seqRandomVoices.delete(i);seqLastRandomNames.delete(i);}renderSequenceStepAssignment(i);
/* 4039 */     if(seqSelected===i){seqEditingVoice=undefined;showSelectedStep();}
/* 4040 */     if(stepPaneIndex===i){stepPaneChoice=sequence.steps[i].patch==='random'?sequence.steps[i].fixedPatch??null:sequence.steps[i].patch;renderStepPane();}
/* 4041 */    }
/* 4042 */    syncSequenceArrangement(field!=='pitch');renderNoteStatus();deferSequenceSave();
/* 4043 */   }
/* 4044 */  }else if(entry.fieldEdit){
/* 4045 */   const {field,value}=entry.fieldEdit;sequence[field]=field==='tempo'?configuredValue(value,config.sequenceTempo):value;
/* 4046 */   renderSequenceNumberControls();
/* 4047 */   if(field==='tempo')syncSequenceConfig();else send('sequence-master-pitch',{value:sequence[field]});
/* 4048 */   renderNoteStatus();deferSequenceSave();
/* 4049 */  }else if(entry.arrangement){
/* 4050 */   if(entry.checkedRows){selectedRows.clear();for(const row of entry.checkedRows)selectedRows.add(row);}
/* 4051 */   restoreSequenceArrangement(entry.arrangement,entry.indexMap??null,!!entry.patches,!!entry.keepRows);
/* 4052 */  }
/* 4053 */  if(typeof entry.selectedSequence==='string'&&!entry.saved){$('saved-sequences').value=entry.selectedSequence;renderSavedSequences();}
/* 4054 */  renderSequenceHistory();if(wasTransferring)renderRowActions();
/* 4055 */  // During playback let the native render loop paint before browser storage.
/* 4056 */  if(seqRunning)deferSequenceSave();else persistSequence();
/* 4057 */  logSync(redo?'sequence-redo':'sequence-undo',{steps:sequence.steps.length,kind:entry.stepEdit?'step':entry.fieldEdit?'field':'arrangement',elapsedMs:typeof performance!=='undefined'?Math.round((performance.now()-started)*100)/100:0});
/* 4058 */ }

/* 4069 */ function setupSequence(){
/* 4070 */  const tempo=config.sequenceTempo,pitch=config.sequencePitch,masterPitch=config.sequenceMasterPitch;
/* 4071 */  sequence={tempo:tempo.default,masterPitch:masterPitch.default,mode:'forward',playMode:'loop',voiceDrafts:{},currentPatch:null,steps:Array.from({length:config.sequencer.steps},(_,i)=>({pitch:configuredValue(pitch.default+[0,7,3,12,0,-5,7,3][i%8],pitch),patch:'current'}))};
/* 4072 */  try{
/* 4073 */   let saved=storage.read(sequenceKey,null);if(saved&&!supportedSavedSequence({name:'Current',sequence:saved})){storage.write(sequenceKey+':unsupported',saved);error('The previous working sequence uses an unsupported format and was retained separately.');saved=null;}const p=normalizeSequencePerformance(saved);
/* 4074 */   if(Number.isFinite(p.tempo))sequence.tempo=p.tempo;
/* 4075 */   if(Number.isFinite(p.masterPitch))sequence.masterPitch=p.masterPitch;
/* 4076 */   if(seqModes.includes(p.mode))sequence.mode=p.mode;
/* 4077 */   sequence.playMode=p.playMode==='once'?'once':'loop';
/* 4078 */ 
/* 4079 */   sequence.voiceDrafts=validatedDrafts(saved?.voiceDrafts);
/* 4080 */   if(validPreset(saved?.currentPatch)){sequence.currentPatch=normalizeNative(saved.currentPatch);seqWorkingPatch=sequence.currentPatch;}
/* 4081 */   if(Array.isArray(saved?.steps))sequence.steps=normalizeSequenceSteps(saved.steps);
/* 4082 */ 
/* 4083 */  }catch{}
/* 4084 */  setupSequenceNumberControls();
/* 4085 */  renderSequencePitchMode();$('sequence-mode').disabled=false;
/* 4086 */  renderSequencePlayMode();$('sequence-play-mode').addEventListener('click',()=>{beginSequenceChange();sequence.playMode=sequence.playMode==='once'?'loop':'once';renderSequencePlayMode();updateSequence();});
/* 4087 */  $('sequence-mode').addEventListener('change',e=>setSequenceMode(e.target.value));
/* 4088 */  $('sequence-random-pitch').addEventListener('click',()=>setSequenceMode(sequence.mode==='random-pitch'?'forward':'random-pitch'));
/* 4089 */  sequenceRowSize=Number.parseInt(globalThis.getComputedStyle?.($('sequence-steps'))?.getPropertyValue('--sequence-columns')??'8',10)||8;
/* 4090 */  rebuildSequenceRows();setupStepPane();
/* 4091 */  $('sequence-duplicate').addEventListener('click',()=>showDuplicatePicker('rows'));setupDuplicatePicker();
/* 4092 */  $('sequence-delete-rows').addEventListener('click',deleteSelectedSequenceRows);
/* 4093 */  $('sequence-delete-steps').addEventListener('click',()=>{if(!seqStarting&&!seqRowOperation)applyStepTransfer('cut',0,selectedStepIndices());});
/* 4094 */  $('sequence-clear-rows').addEventListener('click',clearSelectedSequenceRows);
/* 4095 */  $('sequence-add-row').addEventListener('click',addSequenceRow);
/* 4096 */  $('sequence-clear').addEventListener('click',clearSequence);
/* 4097 */  try{const saved=storage.read(savedSequencesKey,[]);if(Array.isArray(saved)){savedSequences=saved.filter(supportedSavedSequence).map(item=>({...item,sequence:encodeSequenceRecord(item.sequence)}));unsupportedSequences=saved.filter(x=>!supportedSavedSequence(x));if(unsupportedSequences.length)error(unsupportedSequences.length+' saved sequence(s) use an unsupported format and are retained without loading.');}}catch{}
/* 4098 */  try{$('saved-sequences').value=localStorage.getItem(selectedSequenceKey)||'';}catch{}
/* 4099 */  renderSavedSequences();renderSequenceHistory();
/* 4100 */  consoleSaves.get('sequence')?.setEnabled(true);
/* 4101 */  wireFileExchange(null,'sequence-file','sequences');
/* 4102 */  $('sequence-undo').addEventListener('click',()=>undoSequence());$('sequence-redo').addEventListener('click',redoSequence);
/* 4103 */  for(const id of ['sequence-play','output-sequence-play'])$(id).addEventListener('click',toggleSequence);setupSequenceView();renderSequenceTransport();
/* 4104 */ }

/* 4181 */ async function toggleSequence(){
/* 4182 */  if(projectSwitchBusy)return;
/* 4183 */  if(seqRunning){
/* 4184 */   if(seqPaused){
/* 4185 */    seqPaused=false;seqAwaitingResume=true;seqLastClockFrame=-1;seqLastClockAt=0;seqStallReported=false;setSequenceHealth('');logSync('resume',{beat:seqLatestRendered?.beat});
/* 4186 */    send('sequence-resume',{id:seqId});acquireScreenWake();recoverAudio();transport();
/* 4187 */   }else{
/* 4188 */    seqPaused=true;seqAwaitingResume=false;seqStallReported=false;seqLastClockFrame=-1;seqLastClockAt=0;setSequenceHealth('');
/* 4189 */    if(seqPresentationFrame!==null)cancelAnimationFrame(seqPresentationFrame);seqPresentationFrame=null;
/* 4190 */    logSync('pause',{beat:seqLatestRendered?.beat,displayBeat:seqVisualBeat});
/* 4191 */    send('sequence-pause',{id:seqId});releaseScreenWake();transport();
/* 4192 */   }
/* 4193 */   return;
/* 4194 */  }
/* 4195 */  if(seqStarting||busy||!sequence.steps.length||!ensureCapacityFor(presets,sequence,seqWorkingPatch))return;
/* 4196 */  seqStarting=true;syncPinInspection();renderSequenceTransport();renderRowActions();
/* 4197 */  if(!running)await startPlayback('sequence');
/* 4198 */  seqStarting=false;renderRowActions();
/* 4199 */  if(!running||!sequence.steps.length){if(running&&!sequence.steps.length)stopAll();renderSequenceTransport();return;}
/* 4200 */  resetNotePresentation();seqSentLibrary=null;playbackStatsSample=null;playbackStatsAt=-Infinity;outputTimingSample=null;outputTimingAt=-Infinity;finishSliderEdit();clearSequenceEnvelopeEdits();seqAuditionName=null;
/* 4201 */  seqVoiceDrafts.clear();seqVoiceFreqs.clear();seqPlaybackPatches.clear();
/* 4202 */  if(!seqWorkingPatch)seqWorkingPatch=sequence.currentPatch??currentPreset('Current patch');
/* 4203 */  seqWorkingPatch=fitPatch(seqWorkingPatch);sequence.currentPatch=seqWorkingPatch;persistSequence();
/* 4204 */  seqVoice=null;seqLiveNote={voice:null,patch:seqWorkingPatch,frequency:seqWorkingPatch.frequency};
/* 4205 */  seqRunning=true;seqPaused=false;seqAwaitingResume=false;setActiveStep(-1);seqLastNote=null;const id=++seqId;
/* 4206 */  acquireScreenWake();setSequenceHealth('');
/* 4207 */  logSync('start',{sampleRate:ctx?.sampleRate,tempo:sequence.tempo,baseLatency:ctx?.baseLatency,outputLatency:ctx?.outputLatency,latencyHint:'playback',playbackStatsSupported:!!ctx?.playbackStats,userAgent:navigator.userAgent});
/* 4208 */  syncSequencePatches();syncSequenceConfig();send('sequence-start',{id,sourceId:++sourceId,currentPatch:wireSequencePatch(seqWorkingPatch),startIndex:seqSelected>=0?seqSelected:undefined});
/* 4209 */  if(namedStepDirty())previewNamedStep(currentPreset(voiceName(namedStepEdit.voice)),true);
/* 4210 */  startNotePresentation();
/* 4211 */  if(seqSelected>=0)showSelectedStep();else{showMatrixContext();renderEnvelopeUI();updateLiveInspection();}
/* 4212 */  transport();if(!renderSelectedStepStatus())$('sequence-status').textContent='Playing';
/* 4213 */ }

/* 4214 */ function stopSequence(notify=true){
/* 4215 */  if(!seqRunning)return;
/* 4216 */  finishSliderEdit();
/* 4217 */  // Reconcile the final beat before returning to the working matrix.
/* 4218 */  logSync('stop',{lastRenderedBeat:seqLatestRendered?.beat,displayBeat:seqVisualBeat});
/* 4219 */  if(seqLatestRendered)sequenceNote(seqLatestRendered);
/* 4220 */  resetNotePresentation();
/* 4221 */  // Explicit Edit patch is an editor selection, independent of transport.
/* 4222 */  // Do not replace it even if playback ends or Matrix Start stops the sequence.
/* 4223 */  // Ordinary sequence inspection still returns to the standalone working patch.
/* 4224 */  const keepEditor=seqExplicitEdit&&seqSelected>=0&&!seqPreviewPending;
/* 4225 */  if(keepEditor)stepPreviewIndex=seqSelected;
/* 4226 */  else{
/* 4227 */   clearStepSelection(false);
/* 4228 */   if(seqWorkingPatch)restorePreset(seqWorkingPatch,false,false,false,!reverbUnlocked,true);
/* 4229 */  }
/* 4230 */  seqRunning=false;seqPaused=false;seqAwaitingResume=false;releaseScreenWake();setSequenceHealth('');seqVoice=null;if(!keepEditor)seqEditingVoice=undefined;clearSequenceEnvelopeEdits();
/* 4231 */  seqVoiceDrafts.clear();seqVoiceFreqs.clear();seqPlaybackPatches.clear();seqLiveNote=null;
/* 4232 */  setActiveStep(-1);seqLastNote=null;
/* 4233 */  const id=++seqId;if(notify)send('sequence-stop',{id});
/* 4234 */  showMatrixContext();updatePinReadout();renderEnvelopeUI();updateFrequencyUI();persistState();persistSequence();renderSequenceTransport();
/* 4235 */ }

/* 4327 */     setActiveStep(-1);seqLastNote=null;seqLiveNote=null;

/* 4377 */ function sequenceNote(m){
/* 4378 */  if(!seqRunning||m.id!==seqId)return;
/* 4379 */  // No matrix restore, aggregate envelope scan, Save comparison, or reverb
/* 4380 */  // redraw on ordinary beats. Keep only the small playhead and live note.
/* 4381 */  setActiveStep(visibleSequenceIndex(m));
/* 4382 */  seqVoice=m.voice??null;
/* 4383 */  if(m.patch)seqPlaybackPatches.set(seqVoice,m.patch);
/* 4384 */  const patch=m.queued?m.patch:stepPatchFor(m.index,seqVoice)??m.patch??seqPlaybackPatches.get(seqVoice);
/* 4385 */  if(patch&&!m.muted){
/* 4386 */   seqLiveNote={voice:seqVoice,patch,frequency:m.queued?(m.frequency??patch.frequency):patch.frequency??m.frequency};
/* 4387 */   if(!m.queued)seqVoiceFreqs.set(seqVoice,seqLiveNote.frequency);
/* 4388 */ 
/* 4389 */  }
/* 4390 */  if(rememberRandomNote(m)){
/* 4391 */   if(seqSelected===m.index&&seqPreviewPending)showSelectedStep();
/* 4392 */  }
/* 4393 */  seqLastNote={index:visibleSequenceIndex(m),renderedIndex:m.index,requested:m.requested,pitch:m.pitch,masterPitch:m.masterPitch??sequence.masterPitch,muted:!!m.muted,name:m.requested==='mute'?'Mute':m.requested==='open'?(m.muted?'Open · silent':'Open · '+voiceName(seqVoice)):m.patch?.name??voiceName(seqVoice)};
/* 4394 */  // Playback only updates lightweight transport/voice metadata. The matrix
/* 4395 */  // and its envelope controls stay frozen until a deliberate edit/selection.
/* 4396 */  renderNoteStatus();
/* 4397 */ }

/* 4398 */ function sequenceFrequencyState(m){
/* 4399 */  if(!seqRunning||m.id!==seqId)return;
/* 4400 */  const voice=m.voice??null;if(voice===null&&seqWorkingPatch||sequence.voiceDrafts[voice])return;seqVoiceFreqs.set(voice,m.frequency);
/* 4401 */  if(seqLiveNote?.voice===voice)seqLiveNote={...seqLiveNote,frequency:m.frequency};
/* 4402 */  if(seqSelected>=0&&!seqPreviewPending&&!seqExplicitEdit&&seqEditingVoice===voice&&!sequence.steps[seqSelected]?.drafts?.[voice??'current']){
/* 4403 */   frequency=[...m.frequency];if(selectedSource!==null)updateFrequencyUI(false);
/* 4404 */  }else if(seqSelected<0&&voice===seqVoice&&selectedSource!==null)updateFrequencyUI(false);
/* 4405 */ }

/* 4406 */ function editCenterFrequency(v){
/* 4407 */  if(seqPreviewPending||selectedMaster&&!allEnvelopeScope())return;
/* 4408 */  if(allEnvelopeScope()){setCenterScalePercent(v);return;}
/* 4409 */  if(selectedSource===null)return;
/* 4410 */  const indices=frequencyTargets();
/* 4411 */  if(indices.length>1){
/* 4412 */   const updates=new Map(indices.map(i=>[i,configuredValue(v,config[frequencyKeys[i]])]));
/* 4413 */   const transform=base=>({...base,frequency:base.frequency.map((f,i)=>updates.get(i)??f)});
/* 4414 */   if(seqRunning&&seqSelected<0){const voice=seqLiveNote?.voice??null,base=stepPatchFor(seqActive,voice);if(base&&seqActive>=0)rememberStepPatch(seqActive,voice,transform(base));}
/* 4415 */   else{for(const [i,value] of updates)frequency[i]=value;sendPatch(false,transform);}
/* 4416 */   updateFrequencyUI(false);return;
/* 4417 */  }
/* 4418 */  const index=selectedSource;v=configuredValue(v,config[frequencyKeys[index]]);
/* 4419 */  $('frequency-value').textContent=fmt(v);$('frequency').setAttribute('aria-valuetext',fmt(v)+' Hz · octave scale');
/* 4420 */  if(seqSelected>=0){
/* 4421 */   frequency[index]=v;rememberRangePatch(seqEditingVoice,currentPreset(voiceName(seqEditingVoice)),false,base=>{const f=[...base.frequency];f[index]=v;return {...base,frequency:f};});
/* 4422 */   if(!seqRunning)send('frequency',{index,value:v});
/* 4423 */  }else if(seqRunning){
/* 4424 */   const voice=seqLiveNote?.voice??null,step=seqActive,patch=stepPatchFor(step,voice);
/* 4425 */   if(patch&&step>=0){const f=[...patch.frequency];f[index]=v;rememberStepPatch(step,voice,{...patch,frequency:f});}
/* 4426 */  }else{frequency[index]=v;send('frequency',{index,value:v});if(sequence){seqWorkingPatch=sequence.currentPatch=currentPreset('Current patch');}}
/* 4427 */  updateCenterFrequencySummary();
/* 4428 */ }

/* 4793 */    if(sequence&&seqSelected<0){seqWorkingPatch=sequence.currentPatch=patch;deferSequenceSave();}

/* 4812 */   const actions={patch:(as,name)=>{if(seqPreviewPending){error('Patch is loading; retry when it is ready.');return;}return savePreset(as,name);},sequence:saveSequence,project:saveProject};

/* 4863 */     if(seqPreviewPending)return;

/* 4874 */     const enabled=()=>!seqPreviewPending&&(newRandomMode||envelopeTargets(kind).length>0)&&!(kind==='amp'&&field==='delay'&&(newRandomMode?outputDelayForbidden(templateFieldKey(kind,field)):envelopeTargets(kind).every(k=>outputDelayForbidden(k))));

/* 4878 */     const binding=bindNumberSpinner(spin,{min:0,max:100,step:10,getValue:()=>templateValue(kind,templateFieldKey(kind,field),field).percent,setValue:v=>{setTemplateField(kind,field,undefined,v);renderEnvelopeUI();},onStart:()=>{for(const k of envelopeKinds)$(k+'-graph').stop?.();beginTemplateGesture();},onEnd:finishTemplateGesture,isEnabled:()=>newRandomMode&&!seqPreviewPending&&!(kind==='amp'&&field==='delay'&&(extraSelectedPins.size&&!matrixAllMode?pinSelectionKeys().every(k=>outputDelayForbidden(k)):outputDelayForbidden(envelopeScope(kind)))),pixelsPerTick:8});
```

#### `src/js/engine.mjs`

```js
/* 556 */   /* this.sequenceFrequencyEdits=new Map(); */this.sequencePatchEdits=new Map();this.sequenceEditPreview=null;this.sentNotePatches=new WeakSet();this.sequenceVoice=null;this.sequenceCurrentPatch=null;this.sequenceSoundingIndex=-1;

/* 616 */     case 'sequence-edit-preview':{

/* 618 */      const previous=this.sequenceEditPreview?.voice;

/* 619 */      this.sequenceEditPreview=m.patch?{voice:m.voice,patch:m.patch}:null;

/* 634 */       this.sequenceCurrentPatch=m.currentPatch;

/* 638 */     case 'sequence-set-current-patch':

/* 640 */       this.sequenceCurrentPatch=m.patch;/* this.sequenceFrequencyEdits.delete(null); */

/* 676 */       if(m.currentPatch){this.sequenceCurrentPatch=m.currentPatch;/* this.sequenceFrequencyEdits.delete(null);this.sequenceVoiceEnvelopeEdits.delete(null); */}

/* 685 */      if(this.sequence?.steps.length){this.pinMeterActive=false;this.pinMeterFrames=0;if(!this.running)this.setSource(true,m.sourceId??this.sourceId);else if(m.sourceId!==undefined)this.sourceId=m.sourceId;/* this.clearSequenceEnvelopeEdits();this.sequenceFrequencyEdits.clear(); */this.sequencePatchEdits.clear();this.sequenceEditPreview=null;this.sentNotePatches=new WeakSet();this.sequenceVoice=null;this.sequenceCurrentPatch=m.currentPatch;this.sequenceMuted=true;if(this.level===0)this.muteGateFrames=0;this.sequenceHeldPatch=null;this.sequenceRunning=true;this.sequencePaused=false;this.sequenceResumePending=false;this.oncePlanDirty=true;this.onceEndBeat=null;this.sequenceId=m.id;this.transportDirty=true;this.transportSegment=null;this.transportSeed=(Math.random()*0x100000000)>>>0;this.randomOrderStartBeat=0;this.randomOrderFirstIndex=null;this.sequenceSeekToken=null;this.sequenceSeekIndex=Number.isInteger(m.startIndex)&&m.startIndex>=0&&m.startIndex<this.sequence.steps.length&&(!this.sequenceLoop||this.sequenceLoop.includes(m.startIndex))?m.startIndex:null;this.sequencePreviewVoice=undefined;/* this.sequencePaneAudition=null; */this.pausedVoiceState=null;this.stepVolume=this.stepVolumeTarget=1;this.stepSoftClip=true;this.randomPatches.reset();for(const bag of this.groupBags.values())bag.reset();this.randomPitches.reset();this.sequenceIndex=-1;this.sequenceStartPending=true;this.beatNumber=0;this.sequenceRatio=1;this.sequenceNotePitch=0;this.sequenceRandomOffset=0;}break;

/* 690 */       // const patch=this.sequencePatchFor(m.voice)??m.patch;

/* 880 */   this.sequencePreviewVoice=preview&&this.sequencePatchFor(previewVoice)?previewVoice:undefined;

/* 888 */     const patch=this.sequencePatchFor(voice);

/* 901 */   const step=this.sequence.steps[index],candidate=patch??this.stepPatchFor(index,voice);

/* 919 */   if(state.patch){const patch=this.stepPatchFor(this.sequenceSoundingIndex,state.voice)??state.patch;this.sequenceHeldPatch=patch;this.applyPreset(patch,state.voice,true);}

/* 988 */  stopSequence(){this.onceEndBeat=null;this.oncePlanDirty=true;this.sequencePreviewVoice=undefined;/* this.sequencePaneAudition=null; */this.pausedVoiceState=null;this.stepVolumeTarget=1;this.stepSoftClip=true;this.sequenceSeekIndex=null;this.sequenceSeekToken=null;this.randomOrderFirstIndex=null;this.sequencePaused=false;this.sequenceResumePending=false;this.sequenceStartPending=false;this.transportDirty=false;this.transportSegment=null;this.sequenceMuted=false;this.sequenceHeldPatch=null;this.sequenceRunning=false;/* this.clearSequenceEnvelopeEdits();this.sequenceFrequencyEdits.clear(); */this.sequencePatchEdits.clear();this.sequenceEditPreview=null;this.sentNotePatches=new WeakSet();this.sequenceVoice=null;this.sequenceCurrentPatch=null;this.sequenceSoundingIndex=-1;this.sequenceRatio=1;this.sequenceNotePitch=0;this.sequenceRandomOffset=0;this.sequenceIndex=-1;this.nextBeatFrame=this.nextBeatSample=0;}

/* 997 */  sequencePatchFor(voice){

/* 998 */   return voice===null?this.sequenceCurrentPatch:this.sequencePatchEdits.get(voice)??this.sequenceByName.get(voice);

/* 1000 */  stepPatchFor(index,voice){return this.sequenceEditPreview&&this.sequenceEditPreview.voice===voice?this.sequenceEditPreview.patch:this.sequence?.steps[index]?.drafts?.[voice??'current']??this.sequencePatchFor(voice);}

/* 1003 */   const patch=this.stepPatchFor(this.sequenceSoundingIndex,this.sequenceVoice);if(!patch)return;

/* 1011 */   // const patch=this.sequencePatchFor(target);if(!patch)return;

/* 1024 */   if(!this.sequenceRunning||id!==this.sequenceId||!this.sequencePatchFor(voice)||!patch)return;

/* 1025 */   if(voice===null)this.sequenceCurrentPatch=patch;else this.sequencePatchEdits.set(voice,patch);

/* 1036 */   if(this.sequenceRunning&&this.sequenceVoice===null&&this.sequenceCurrentPatch)

/* 1037 */    this.sequenceCurrentPatch={...this.sequenceCurrentPatch,...fields,sequenceSnapshotId:undefined};

/* 1064 */    const voice=solo==='current'?null:solo,selected=this.stepPatchFor(index,voice);

/* 1068 */   // const override=requested==='random'&&audition?.indices.includes(index)?this.sequencePatchFor(audition.voice)??audition.patch:null;

/* 1072 */   const selected=this.stepPatchFor(index,chosen);

/* 1074 */   if(this.sequenceCurrentPatch){this.applyPreset(this.sequenceCurrentPatch,null,true);return this.sequenceCurrentPatch;}
```

#### `index.html`

```js
/* 50 */   <div class="console-heading"><h1 class="console-brand" data-app-brand><img src="src/images/logo.svg" alt="Pin Synth" width="832" height="251"></h1><span class="console-context" id="matrix-step-indicator" role="status" hidden></span></div>

/* 52 */ <button id="pin-solo-reopen" class="save-button" type="button" aria-pressed="true" hidden>Solo ON</button><button id="pin-solo-stop" class="save-button" type="button" hidden>End solo</button><button id="matrix-return-step" class="save-button" type="button" hidden>Return to step</button>

/* 113 */     <div class="popup-header step-pane-header" data-popup-close-label="Close step pane" data-popup-close-id="step-pane-close"><button class="step-pane-title" id="step-pane-title" type="button" title="Close step pane">Step</button><button id="step-edit-patch" class="save-button" type="button" title="Open the selected patch in the matrix for editing">Edit patch</button><button id="step-duplicate" class="save-button" type="button" title="Duplicate selected steps">Duplicate</button></div>

/* 116 */      <div class="step-control-row" role="group" aria-label="Edit scope"><button class="seq-tool" id="step-all" type="button" aria-pressed="false">All steps</button><button class="seq-tool" id="step-same" type="button" aria-pressed="false">Same patch</button></div>
```

#### `src/js/model.mjs`

```js
/* 14 */ /** @typedef {{tempo:number,masterPitch:number,mode:string,steps:SequenceStep[],currentPatch?:Patch,voiceDrafts?:Record<string,Patch>}} Sequence */

/* 148 */ export function validSequenceItem(item){
/* 149 */  const a=item?.sequence,p=readPerformanceData(a);
/* 150 */  return typeof item?.name==='string'&&item.name.length>0&&item.name.length<=80&&a&&Number.isFinite(p.tempo)&&
/* 151 */   Number.isFinite(p.masterPitch)&&Array.isArray(a.steps)&&a.steps.length<=100000&&a.steps.every(step=>step&&Number.isFinite(step.pitch)&&typeof step.patch==='string'&&(!step.randomGroup||Array.isArray(step.randomGroup)&&step.randomGroup.every(v=>typeof v==='string'))&&(!step.drafts||typeof step.drafts==='object'&&Object.values(step.drafts).every(validPreset)))&&
/* 152 */   (!a.currentPatch||validPreset(a.currentPatch))&&(!a.voiceDrafts||typeof a.voiceDrafts==='object'&&Object.values(a.voiceDrafts).every(validPreset));
/* 153 */ }
```

#### `src/js/sequence-performance.mjs`

```js
/* 10 */ export function encodeSequenceRecord(a){
/* 11 */  const result={performanceData:readPerformanceData(a),steps:a.steps};
/* 12 */  // These are patch definitions, not global playback preferences.
/* 13 */  if(a.voiceDrafts!==undefined)result.voiceDrafts=a.voiceDrafts;
/* 14 */  if(a.currentPatch!==undefined)result.currentPatch=a.currentPatch;
/* 15 */  return result;
/* 16 */ }
```

#### `src/js/modulation-demos.mjs`

```js
/* 31 */ export function modulationDemoSequenceBundle(){
/* 32 */  const {patches}=modulationDemoBundle();
/* 33 */  const sequence={performanceData:{tempo:3,masterPitch:0,mode:'forward',playMode:'once'},
/* 34 */   steps:patches.map(p=>({patch:'saved:'+p.name,pitch:0})),
/* 35 */   voiceDrafts:{},currentPatch:patches[0]};
/* 36 */  return {...exportHeader('sequences','current'),patches,
/* 37 */   sequences:[{name:'Modulation demos — 7 × 20 seconds',sequence}]};
/* 38 */ }
```

## Per-step and per-sequence patch copies (v156)

- Design: Matrix edits made while a step was selected, or while the sequence ran with no step selected, were stored as that step's own version of its patch (`step.drafts`), played under the saved patch's name and saved with the sequence. Sequences could also hold unsaved versions of saved patches (`sequence.voiceDrafts`, engine `sequencePatchEdits`). The step pane's All steps and Same patch spread step versions to other steps. Import reported them as "local sound edits".
- Reason: saved patches in browser storage are the only source of truth. A patch used in a sequence must be saved with Save or Save As, or its edits are lost. Hidden copies kept only to make the sequencer code faster are allowed.
- Code: v156, `src/js/app.mjs` (`rememberStepPatch`, `rememberRangePatch`, `rememberVoicePatch`, `liveInspection`), `src/js/library-data.mjs`, `src/js/model.mjs`, `src/js/sequence-performance.mjs`, `src/js/modulation-demos.mjs`, `src/js/engine.mjs` (`sequencePatchEdits`). The code is copied below, verbatim from git commit a6f65ad (v156), with each line's number in a leading comment. A reference inside a function under 45 lines is copied with its whole function; otherwise only the line is copied.

### Code

#### `src/js/app.mjs`

```js
/* 12 */ import { literalFilter, newestFirst, planAppendNames, sequenceUsesDeleted, muteDeletedAssignments, undoMutedAssignments, clearNamedPatchDrafts, renamePatchReferences } from './library-data.mjs';

/* 82 */ function connectedSelectedPins(){return pinSelectionKeys().filter(key=>liveInspection()?!!livePin(key):pins.has(key));}

/* 187 */ function rememberedEnvelopeSelection(){
/* 188 */  const keys=(selectedPin!==null?pinSelectionKeys():lastEnvelopeSelection?.keys??[]).filter(k=>validPinKey(k)&&(pins.has(k)||liveInspection()&&livePin(k)));
/* 189 */  const source=selectedSource??lastEnvelopeSelection?.source??null;
/* 190 */  return {keys,source:source!==null&&topology.oscillators[source]?source:null};
/* 191 */ }

/* 261 */ let stepScope='selected',stepEditSerial=0;

/* 264 */ const seqVoiceDrafts=new Map(),seqVoiceFreqs=new Map(),seqRandomVoices=new Map(),seqVoiceEnvelopeEdits=new Map(),seqPlaybackPatches=new Map();

/* 265 */ const sequenceEnvelopeEdits={amp:new Map(),freq:new Map()};

/* 415 */ function clearSequenceEnvelopeEdits(){
/* 416 */  clearGlobalEnvelopeFields();
/* 417 */  for(const map of Object.values(sequenceEnvelopeEdits))map.clear();seqVoiceEnvelopeEdits.clear();
/* 418 */  if(seqRunning)send('sequence-envelope-clear');
/* 419 */ }

/* 508 */ function renderPinPan(){const keys=selectedOutputKeys(),el=$('pin-pan'),values=keys.map(k=>liveInspection()?livePin(k)?.pan??defaultPinPan(k):pinPan(k));el.disabled=!keys.length;el.title=keys.length?(allEnvelopeScope()?'Adjust all connected OUT pins':'Adjust selected OUT pins'):'Select an OUT pin to adjust stereo pan';const same=values.length&&values.every(v=>v===values[0]);setMixedRange(el,values.length>0&&!same);if(sliderEdit?.id!=='pin-pan')el.value=same?values[0]:config.pinPan.default;$('pin-pan-value').textContent=same?(values[0]===0?'Center':Math.round(Math.abs(values[0])*100)+'% '+(values[0]<0?'L':'R')):keys.length?'Mixed':'—';}

/* 648 */ function envelopeReadFields(kind,targets){
/* 649 */  return targets.map(k=>liveInspection()?liveEnvelope(kind,k):getEnvelope(kind,k)).filter(Boolean);
/* 650 */ }

/* 759 */ function setupEnvelopeProfiles(){
/* 760 */  const dialog=$('envelope-profile-dialog'),id='envelope-profile-list';
/* 761 */  for(const kind of envelopeKinds){
/* 762 */   envelopeProfiles[kind]??={};
/* 763 */   $(kind+'-profile').addEventListener('click',()=>{profileKind=kind;$('envelope-profile-heading').textContent=(kind==='amp'?'Amplitude':'Frequency')+' envelope profiles';$('envelope-profile-search').value='';if(!dialog.open)dialog.show();managedLists.get(id)?.clear();renderProfileList();});
/* 764 */   $(kind+'-profile-save').addEventListener('click',()=>{
/* 765 */    const targets=envelopeTargets(kind),envs=targets.map(k=>liveInspection()?liveEnvelope(kind,k):getEnvelope(kind,k)).filter(Boolean);
/* 766 */    if(!envs.length)return;
/* 767 */    const shape=Object.fromEntries(envelopeFields.map(f=>[f,commonEnvelopeField(envs,f)]));
/* 768 */    if(Object.values(shape).some(v=>v===undefined)){error('Select one envelope or matching envelopes to save a profile.');return;}
/* 769 */    let name=globalThis.prompt('Envelope profile name',selectedProfiles[kind]&&!isBuiltinProfile(selectedProfiles[kind])?selectedProfiles[kind]:'')?.trim();if(!name)return;
/* 770 */    if(name.length>80||isBuiltinProfile(name)){error('Choose a different name; built-in profiles cannot be replaced.');return;}
/* 771 */    const existing=Object.keys(envelopeProfiles[kind]).find(n=>n.toLowerCase()===name.toLowerCase());
/* 772 */    if(existing){if(!approve('Replace profile '+existing+'?'))return;name=existing;}
/* 773 */    Object.defineProperty(envelopeProfiles[kind],name,{value:shape,writable:true,enumerable:true,configurable:true});
/* 774 */    persistProfiles();refreshEnvelopeProfiles(kind,name);
/* 775 */   });
/* 776 */   $(kind+'-profile-delete').addEventListener('click',()=>deleteProfiles(kind,[selectedProfiles[kind]]));
/* 777 */  }
/* 778 */  managedLists.set(id,bindPowerList($(id),$('envelope-profile-search'),$(id+'-actions'),{
/* 779 */   availableKeys:()=>Object.entries(envelopeProfiles[profileKind]).filter(([n,e])=>!isBuiltinProfile(n)&&validEnvelope(e)).map(([n])=>n),
/* 780 */   render:renderProfileList,delete:keys=>deleteProfiles(profileKind,keys),
/* 781 */   duplicate:keys=>{const items=keys.filter(n=>!isBuiltinProfile(n)&&Object.hasOwn(envelopeProfiles[profileKind],n)).map(name=>({name}));if(!items.length)return false;const group=envelopeProfiles[profileKind];const {names}=planAppendNames(items,[...Object.keys(group),...builtinNames].map(name=>({name})));for(const item of items)Object.defineProperty(group,names.get(item.name),{value:clone(group[item.name]),writable:true,enumerable:true,configurable:true});persistProfiles();return true;},
/* 782 */   exportSelected:keys=>exportProfiles(keys),exportAll:()=>exportProfiles(),import:()=>$('envelope-profile-file').click(),hasItems:()=>envelopeKinds.some(k=>Object.entries(envelopeProfiles[k]).some(([n,e])=>!isBuiltinProfile(n)&&validEnvelope(e)))
/* 783 */  }));
/* 784 */  dialog.addEventListener('close',()=>managedLists.get(id)?.clear());
/* 785 */  $('envelope-profile-file').addEventListener('change',async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;try{if(file.size>50*1024*1024)throw Error('File exceeds 50 MB.');await importProfiles(JSON.parse(await file.text()));}catch(e){error('Profile import failed: '+e.message);}});
/* 786 */ }

/* 960 */ function pinConnected(key){return liveInspection()?!!livePin(key):pins.has(key);}

/* 1470 */   const next=clearNamedPatchDrafts(item.sequence,voice);

/* 1474 */   const next=clearNamedPatchDrafts(sequence,voice);

/* 1475 */   sequence.steps=next.steps;sequence.voiceDrafts=next.voiceDrafts??{};

/* 1476 */   seqVoiceDrafts.delete(voice);seqVoiceFreqs.delete(voice);seqPlaybackPatches.delete(voice);seqVoiceEnvelopeEdits.delete(voice);

/* 1494 */ function applyLibraryArrangement(next){
/* 1495 */  if(!sequence||next===sequence)return;
/* 1496 */  const old=sequence.steps;
/* 1497 */  sequence.steps=next.steps;sequence.voiceDrafts=next.voiceDrafts??{};
/* 1498 */  for(const [i,step] of sequence.steps.entries())if(old[i]!==step){seqRandomVoices.delete(i);seqLastRandomNames.delete(i);}
/* 1499 */  seqVoiceDrafts.clear();seqVoiceFreqs.clear();seqPlaybackPatches.clear();
/* 1500 */  seqAssignmentRevision++;
/* 1501 */  renderSequenceAssignments();renderNoteStatus();
/* 1502 */  if(seqSelected>=0){seqEditingVoice=undefined;showSelectedStep();}
/* 1503 */ }

/* 1504 */ function deletePresets(keys){
/* 1505 */  const deleted=new Set(keys.filter(key=>presets.some(p=>'saved:'+p.name===key)));
/* 1506 */  if(!deleted.size)return false;
/* 1507 */  const names=presets.filter(p=>deleted.has('saved:'+p.name)).map(p=>p.name);
/* 1508 */  const remaining=presets.length-deleted.size;
/* 1509 */  const affectedByDeletion=a=>sequenceUsesDeleted(a,deleted)||(!remaining&&a.steps.some(s=>s.patch==='random'&&!s.randomGroup?.length));
/* 1510 */  const used=savedSequences.filter(item=>affectedByDeletion(item.sequence)).map(item=>item.name);
/* 1511 */  if(sequence&&affectedByDeletion(sequence))used.unshift('Current sequence');
/* 1512 */  const plannedSaved=savedSequences.map(item=>muteDeletedAssignments(item.sequence,deleted,remaining,config.sequencePitch.default));
/* 1513 */  const next=sequence?muteDeletedAssignments(sequence,deleted,remaining,config.sequencePitch.default):null;
/* 1514 */  const mutes=(before,after)=>after&&before.steps.some((step,i)=>step.patch!=='mute'&&after.steps[i]?.patch==='mute');
/* 1515 */  const willMute=(sequence&&mutes(sequence,next))||savedSequences.some((item,i)=>mutes(item.sequence,plannedSaved[i]));
/* 1516 */  const message='Delete '+names.length+' saved '+(names.length===1?'patch':'patches')+'?\n\n'+names.join('\n')+
/* 1517 */   (used.length?'\n\n'+(remaining?'Sequences with explicit references to these patches:':'Sequences affected by deleting the last patches:')+'\n'+used.join('\n'):'')+
/* 1518 */   (willMute?'\n\nAffected sequencer steps will be muted.':'');
/* 1519 */  if(!approve(message))return false;
/* 1520 */  finishSliderEdit();
/* 1521 */  const affected=[];
/* 1522 */  const nextSaved=savedSequences.map((item,i)=>{
/* 1523 */   const next=plannedSaved[i];
/* 1524 */   if(next===item.sequence)return item;
/* 1525 */   affected.push({name:item.name,before:clone(item.sequence),after:clone(next)});
/* 1526 */   return {...item,sequence:next};
/* 1527 */  });
/* 1528 */  const active=next&&next!==sequence?{before:clone({steps:sequence.steps,voiceDrafts:sequence.voiceDrafts}),after:clone({steps:next.steps,voiceDrafts:next.voiceDrafts})}:null;
/* 1529 */  pushPatchUndo({saved:clone(presets.filter(p=>deleted.has('saved:'+p.name))),deletedReferences:{active,affected},libraryDelete:true});
/* 1530 */  if(selectedPreset&&deleted.has('saved:'+selectedPreset.name))selectedPreset=null;
/* 1531 */  if(workingPresetName&&deleted.has('saved:'+workingPresetName))workingPresetName=null;
/* 1532 */  presets=presets.filter(p=>!deleted.has('saved:'+p.name));savedSequences=nextSaved;
/* 1533 */  if(active)applyLibraryArrangement(next);
/* 1534 */  renderPresets(false);if(sequence){syncSequenceArrangement(true);persistSequence();}
/* 1535 */  persistPresets();persistSavedSequences();persistState();updateBack();
/* 1536 */  return true;
/* 1537 */ }

/* 1538 */ function removeMissingSavedReferences(){
/* 1539 */  const available=new Set(presets.map(p=>'saved:'+p.name));
/* 1540 */  const clean=a=>{
/* 1541 */   const missing=new Set();
/* 1542 */   for(const s of a.steps)for(const v of [s.patch,s.fixedPatch,s.resumePatch,...(s.randomGroup??[]),...Object.keys(s.drafts??{})])if(v?.startsWith('saved:')&&!available.has(v))missing.add(v);
/* 1543 */   for(const v of Object.keys(a.voiceDrafts??{}))if(!available.has(v))missing.add(v);
/* 1544 */   return missing.size?muteDeletedAssignments(a,missing,available.size,config.sequencePitch.default):a;
/* 1545 */  };
/* 1546 */  let changed=false;
/* 1547 */  savedSequences=savedSequences.map(item=>{
/* 1548 */   const next=clean(item.sequence);if(next===item.sequence)return item;
/* 1549 */   changed=true;return {...item,sequence:next};
/* 1550 */  });
/* 1551 */  if(changed)persistSavedSequences();
/* 1552 */  if(sequence){const next=clean(sequence);if(next!==sequence)applyLibraryArrangement(next);}
/* 1553 */ }

/* 1582 */ function sequenceBundle(all=false,keys=null){
/* 1583 */  const name=$('saved-sequences').value||'Current sequence';
/* 1584 */  const items=keys?savedSequences.filter(item=>keys.includes(item.name)):all?savedSequences:[{name,createdAt:Date.now(),sequence:sequenceSnapshot()}],required=new Set();
/* 1585 */  let unrestricted=false;
/* 1586 */  for(const {sequence:a} of items){
/* 1587 */   for(const step of a.steps){
/* 1588 */    if(step.patch==='random'&&!step.randomGroup?.length)unrestricted=true;
/* 1589 */    for(const voice of [step.patch,step.fixedPatch,step.resumePatch,...(step.randomGroup??[]),...Object.keys(step.drafts??{})])if(voice?.startsWith('saved:'))required.add(voice);
/* 1590 */   }
/* 1591 */   for(const voice of Object.keys(a.voiceDrafts??{}))required.add(voice);
/* 1592 */  }
/* 1593 */  return {...exportHeader('sequences',all?'all':'current'),
/* 1594 */   patches:unrestricted?presets:presets.filter(p=>required.has('saved:'+p.name)),sequences:items.map(item=>({...item,sequence:encodeSequenceRecord(item.sequence)}))};
/* 1595 */ }

/* 1614 */ function remapImportedSequence(raw,names,saved){
/* 1615 */  const a=clone(raw),remap=v=>names.get(v)??v;
/* 1616 */  a.steps=a.steps.map(step=>({...step,patch:remap(step.patch),fixedPatch:remap(step.fixedPatch),randomGroup:step.randomGroup?.map(remap),resumePatch:remap(step.resumePatch),drafts:step.drafts?Object.fromEntries(Object.entries(step.drafts).map(([voice,p])=>{const v=remap(voice);return [v,{...p,name:v.startsWith('saved:')?v.slice(6):p.name}]})):undefined}));
/* 1617 */  a.steps=normalizeSequenceSteps(a.steps,saved).map(step=>{delete step.draftId;return step});
/* 1618 */  a.voiceDrafts=Object.fromEntries(Object.entries(a.voiceDrafts??{}).map(([key,p])=>{
/* 1619 */   const voice=remap(key);return [voice,{...p,name:voice.startsWith('saved:')?voice.slice(6):p.name}];
/* 1620 */  }));
/* 1621 */  a.voiceDrafts=Object.fromEntries(Object.entries(validatedDrafts(a.voiceDrafts)).filter(([voice])=>saved.has(voice)));
/* 1622 */  a.performanceData=normalizeSequencePerformance(a);
/* 1623 */  a.performanceData.mode=seqModes.includes(a.performanceData.mode)?a.performanceData.mode:'forward';
/* 1624 */  return encodeSequenceRecord(a);
/* 1625 */ }

/* 1661 */    (affected.length?'\n\nThese sequences use matching patches. Their local sound edits for those patches will be replaced if you overwrite:\n'+affected.join('\n'):'')+

/* 1694 */    const clear=a=>[...patchVoices].reduce((v,voice)=>clearNamedPatchDrafts(v,voice),a);

/* 1698 */     for(const voice of patchVoices){seqVoiceDrafts.delete(voice);seqVoiceFreqs.delete(voice);seqPlaybackPatches.delete(voice);seqVoiceEnvelopeEdits.delete(voice);}

/* 1699 */     // Invalidate the corresponding worklet runtime overrides as well as saved drafts.

/* 1962 */ function stepDraftId(step){return step.draftId??=(globalThis.crypto?.randomUUID?.()??Date.now().toString(36)+'-'+(++stepEditSerial)+'-'+Math.random().toString(36).slice(2));}

/* 2033 */ function capturePatchInverse(entry){
/* 2034 */  if(entry.saved||entry.libraryState)return {libraryState:{presets:clone(presets),savedSequences:clone(savedSequences),workingPresetName,selectedPresetName:selectedPreset?.name??null,active:sequence?clone({steps:sequence.steps,voiceDrafts:sequence.voiceDrafts}):null},action:entry.action};
/* 2035 */  if(entry.randomTemplates)return {randomTemplates:clone(randomTemplates),templateTopology:topologyStamp(topology),action:entry.action};
/* 2036 */  const inverse={...patchUndoSnapshot(),action:entry.action};
/* 2037 */  if(entry.projectOutputOnly||entry.independentOutputOnly)return {projectOutputOnly:projectOutputSnapshot(),action:entry.action};
/* 2038 */  if(entry.instrumentTemplates)inverse.instrumentTemplates=clone(randomTemplates);
/* 2039 */  return inverse;
/* 2040 */ }

/* 2089 */   if(before.stepDrafts){

/* 2090 */    for(const step of sequence.steps)if(step.draftId&&Object.hasOwn(before.stepDrafts,step.draftId)){

/* 2091 */     const drafts=clone(before.stepDrafts[step.draftId]);if(Object.keys(drafts).length)step.drafts=drafts;else delete step.drafts;

/* 2096 */   sequence.voiceDrafts=clone(before.drafts);seqVoiceDrafts.clear();seqVoiceFreqs.clear();seqPlaybackPatches.clear();

/* 2097 */   for(const [voice,p] of Object.entries(sequence.voiceDrafts))seqVoiceDrafts.set(voice,p);

/* 2099 */   clearSequenceEnvelopeEdits();syncEditedLibrary();

/* 2151 */ function wireSteps(){
/* 2152 */  return sequence.steps.map(({drafts,...step})=>drafts?{...step,drafts:Object.fromEntries(Object.entries(drafts).map(([voice,p])=>[voice,wireSequencePatch(p)]))}:step);
/* 2153 */ }

/* 2372 */ function editStepSettings(i,changes,gesture=null,explicitIndices=null){
/* 2373 */  const step=sequence.steps[i];if(!step)return false;
/* 2374 */  const ids=explicitIndices??editStepIndices(i);
/* 2375 */  const fields=typeof changes==='function'?changes(step,i):changes;
/* 2376 */  const assignment=Object.keys(fields).some(k=>['patch','fixedPatch','randomGroup','playMode','resumePatch'].includes(k));
/* 2377 */  const targets=ids;
/* 2378 */  const updates=targets.map(index=>{
/* 2379 */   const original=sequence.steps[index],edit=typeof changes==='function'?changes(original,index):changes;
/* 2380 */   const next={...original,...cloneDefined(edit)};
/* 2381 */   for(const key of Object.keys(edit))if(edit[key]===undefined)delete next[key];
/* 2382 */   return {index,original,next};
/* 2383 */  });
/* 2384 */  const changed=updates.some(({original,next})=>!sameData(original,next));
/* 2385 */  if(!changed)return false;
/* 2386 */  finishSliderEdit();
/* 2387 */  if(gesture===null||sequenceGesture!==gesture){
/* 2388 */   if(targets.length>1)beginSequenceChange();
/* 2389 */   else {pushSequenceUndo({stepEdit:{i,field:'settings',value:clone(step)}});renderSequenceHistory();}
/* 2390 */  }
/* 2391 */  sequenceGesture=gesture;
/* 2392 */  for(const {index,next,original} of updates){
/* 2393 */   sequence.steps[index]=next;
/* 2394 */   if(original.patch!==next.patch){seqRandomVoices.delete(index);seqLastRandomNames.delete(index);}
/* 2395 */  }
/* 2396 */  if(assignment)seqAssignmentRevision++;
/* 2397 */  updateSequence(gesture!==null,assignment?'arrangement':'pitch');
/* 2398 */  for(const index of targets)renderSequenceStepAssignment(index);
/* 2399 */  return true;
/* 2400 */ }

/* 2417 */ function editStepGroup(add){
/* 2418 */  const i=stepPaneIndex,step=sequence.steps[i];if(!step||!editStepIndices(i).some(j=>stepBaseAssignment(sequence.steps[j])==='random'))return;
/* 2419 */  const group=[...new Set(editStepIndices(i).flatMap(j=>sequence.steps[j].randomGroup??[]))],choice=add?stepPaneChoice:stepPaneGroupChoice;
/* 2420 */  if(add&&(!choice?.startsWith('saved:')||!validFixedPatch(choice)||!editStepIndices(i).some(index=>!(sequence.steps[index].randomGroup??[]).includes(choice))))return;
/* 2421 */  if(!add&&!group.includes(choice))return;
/* 2422 */  editStepSettings(i,other=>{
/* 2423 */   const group=other.randomGroup??[];
/* 2424 */   const next=add?[...new Set([...group,choice])]:group.filter(x=>x!==choice);
/* 2425 */   return {randomGroup:next.length?next:undefined};
/* 2426 */  });
/* 2427 */  stepPaneGroupChoice=add?choice:null;renderStepPane();
/* 2428 */ }

/* 2492 */ function editStepPitch(i,pitch){
/* 2493 */  if(!selectedStepIndices().includes(i))selectSequenceStep(i,false);
/* 2494 */  const ids=editStepIndices(i);
/* 2495 */  const gesture='pitch:'+i;
/* 2496 */  if(ids.length>1){if(sequenceGesture!==gesture){beginSequenceChange();sequenceGesture=gesture;}}
/* 2497 */  else beginSequenceChange(gesture);
/* 2498 */  for(const index of ids){sequence.steps[index].pitch=pitch;showStepPitch(index,pitch);}
/* 2499 */  if(seqRunning)logSync('pitch-edit',{steps:ids.map(index=>index+1),pitch,revision:seqAssignmentRevision});
/* 2500 */  updateSequence(true,'pitch');renderNoteStatus();
/* 2501 */ }

/* 2832 */ function editStepIndices(i){
/* 2833 */  if(stepScope==='all')return sequence.steps.map((_,j)=>j);
/* 2834 */  if(stepScope==='same'){
/* 2835 */   const voice=i===seqSelected&&seqEditingVoice!==undefined?seqEditingVoice:stepScopeVoice(i);
/* 2836 */   if(voice!==undefined)return sequence.steps.flatMap((_,j)=>j===i||stepScopeVoice(j)===voice?[j]:[]);
/* 2837 */  }
/* 2838 */  const selected=selectedStepIndices();return selected.includes(i)?selected:[i];
/* 2839 */ }

/* 3213 */ function updateLiveInspection(){
/* 3214 */  if(!liveInspection())return;
/* 3215 */  if(activePalette!=='matrix-palette')return;
/* 3216 */  if(selectedPin!==null){updatePinReadout();envelopeDisplay('amp',true);}else if(allEnvelopeScope())renderPinPan();
/* 3217 */  else if(selectedMaster)envelopeDisplay('amp',true);
/* 3218 */  if(selectedSource!==null){updateFrequencyUI(false);envelopeDisplay('freq',true);}
/* 3219 */  if(!allEnvelopeScope())renderScopedEnabled();
/* 3220 */ }

/* 3351 */ function validatedDrafts(drafts){
/* 3352 */  const out={};if(drafts&&typeof drafts==='object')for(const [voice,p] of Object.entries(drafts))if(voice.startsWith('saved:')&&validPreset(p))out[voice]=normalizeNative(p);
/* 3353 */  return out;
/* 3354 */ }

/* 3512 */ function captureProjectWorkspace(p,commit=false){
/* 3513 */  // Keep drafts distinct from the committed library within the same archive.
/* 3514 */  persistState();persistSequence(false);
/* 3515 */  const oldLibrary=p.draft??savedProjectLibraries(p),oldDraft=!!p.draft;
/* 3516 */  if(commit){Object.assign(p,projectLibraries());delete p.draft;}else stageProjectLibraries(p);
/* 3517 */  const libraryChanged=oldDraft!==!!p.draft||!sameData(oldLibrary,p.draft??savedProjectLibraries(p));
/* 3518 */  const workspace={state:storage.read(stateKey,null),sequence:storage.read(sequenceKey,null),selectedSequence:$('saved-sequences').value,history,sequenceHistory,patchRedo,sequenceRedo};
/* 3519 */  const changed=!sameData(p.workspace,workspace);
/* 3520 */  if(changed)p.workspace={...workspace,state:structuredClone(workspace.state),sequence:structuredClone(workspace.sequence),history:[...history],sequenceHistory:[...sequenceHistory],patchRedo:[...patchRedo],sequenceRedo:[...sequenceRedo]};
/* 3521 */  return libraryChanged||changed||p._libraryDirty||!p._file;
/* 3522 */ }

/* 3851 */ function showDuplicatePicker(kind){
/* 3852 */  const indices=kind==='rows'?sequenceLoopIndices():editStepIndices(stepPaneIndex);
/* 3853 */  if(!indices?.length||seqStarting)return;
/* 3854 */  duplicateRequest={kind,indices:[...indices],steps:indices.map(i=>clone(sequence.steps[i]))};
/* 3855 */  const dialog=$('duplicate-dialog');dialog.returnValue='';
/* 3856 */  $('duplicate-title').textContent=kind==='rows'?'Duplicate rows':'Duplicate steps';
/* 3857 */  $('duplicate-description').textContent=indices.length+' '+(indices.length===1?'step':'steps')+' · '+(kind==='rows'?'append to sequence':'insert after selection');
/* 3858 */  setDuplicateCount(config.duplicateCount.default);
/* 3859 */  dialog.showModal();
/* 3860 */ }
```

#### `src/js/engine.mjs`

```js
/* 555 */   // this.sequenceEnvelopeEdits={amp:new Map(),freq:new Map()};this.sequenceVoiceEnvelopeEdits=new Map();

/* 615 */     case 'sequence-voice-patch':this.editSequenceVoicePatch(m);break;

/* 623 */     case 'sequence-step-patch':{

/* 625 */      const step=this.sequence.steps[m.index];step.drafts={...step.drafts,[m.voice??'current']:m.patch};

/* 633 */       this.sequencePatchEdits.clear();/* this.sequenceFrequencyEdits.clear();this.clearSequenceEnvelopeEdits(); */

/* 664 */     case 'sequence-envelope-clear':/* this.clearSequenceEnvelopeEdits(); */break;

/* 675 */       this.sequencePatchEdits.delete(m.updatedVoice);/* this.sequenceFrequencyEdits.delete(m.updatedVoice);this.sequenceVoiceEnvelopeEdits.delete(m.updatedVoice); */

/* 772 */  // clearSequenceEnvelopeEdits(){for(const map of Object.values(this.sequenceEnvelopeEdits))map.clear();this.sequenceVoiceEnvelopeEdits.clear();}

/* 774 */   // const fields=this.sequenceRunning?this.sequenceEnvelopeEdits[kind].get(key):null;

/* 775 */   // const local=this.sequenceRunning?this.sequenceVoiceEnvelopeEdits.get(this.sequenceVoice)?.[kind].get(key):null;

/* 785 */   // let map=this.sequenceEnvelopeEdits[kind];

/* 787 */    // if(!this.sequenceVoiceEnvelopeEdits.has(voice))this.sequenceVoiceEnvelopeEdits.set(voice,{amp:new Map(),freq:new Map()});

/* 788 */    // map=this.sequenceVoiceEnvelopeEdits.get(voice)[kind];

/* 792 */    // if(voice===undefined)for(const byVoice of this.sequenceVoiceEnvelopeEdits.values()){
```

#### `src/js/library-data.mjs`

```js
/* 40 */ export function sequenceUsesDeleted(a,deleted){
/* 41 */  return a.steps.some(s=>deleted.has(s.patch)||deleted.has(s.fixedPatch)||deleted.has(s.resumePatch)||Object.keys(s.drafts??{}).some(v=>deleted.has(v))||s.randomGroup?.some(v=>deleted.has(v)))
/* 42 */   ||Object.keys(a.voiceDrafts??{}).some(v=>deleted.has(v));
/* 43 */ }

/* 46 */ export function muteDeletedAssignments(a,deleted,remaining,defaultPitch=0){
/* 47 */  let changed=false;
/* 48 */  const steps=a.steps.map(s=>{
/* 49 */   let next={...s};
/* 50 */   if(deleted.has(s.patch)||deleted.has(s.resumePatch)||s.patch==='random'&&s.playMode==='solo'&&deleted.has(s.fixedPatch)){
/* 51 */    next={pitch:defaultPitch,patch:'mute'};
/* 52 */   }else{
/* 53 */    if(deleted.has(next.fixedPatch))delete next.fixedPatch;
/* 54 */    if(next.drafts){next.drafts=Object.fromEntries(Object.entries(next.drafts).filter(([voice])=>!deleted.has(voice)));if(!Object.keys(next.drafts).length)delete next.drafts;}
/* 55 */    if(next.randomGroup?.some(v=>deleted.has(v))){
/* 56 */     next.randomGroup=next.randomGroup.filter(v=>!deleted.has(v));
/* 57 */     if(!next.randomGroup.length){delete next.randomGroup;if(next.patch==='random'){next={pitch:defaultPitch,patch:'mute'};}}
/* 58 */    }
/* 59 */    if(next.patch==='random'&&!remaining){next={pitch:defaultPitch,patch:'mute'};}
/* 60 */   }
/* 61 */   if(JSON.stringify(next)===JSON.stringify(s))return s;
/* 62 */   changed=true;return next;
/* 63 */  });
/* 64 */  const drafts=a.voiceDrafts??{},voiceDrafts=Object.fromEntries(Object.entries(drafts).filter(([v])=>!deleted.has(v)));
/* 65 */  if(Object.keys(drafts).length!==Object.keys(voiceDrafts).length)changed=true;
/* 66 */  return changed?{...a,steps,voiceDrafts}:a;
/* 67 */ }

/* 70 */ export function undoMutedAssignments(current,before,after){
/* 71 */  const fields=['patch','fixedPatch','randomGroup'];
/* 72 */  const sig=s=>JSON.stringify(fields.map(k=>s[k]));
/* 73 */  const safe=current.steps.length===after.steps.length;
/* 74 */  const steps=safe?current.steps.map((step,i)=>{
/* 75 */   if(sig(before.steps[i])===sig(after.steps[i])||sig(step)!==sig(after.steps[i]))return step;
/* 76 */   if(JSON.stringify(step)===JSON.stringify(after.steps[i]))return {...before.steps[i]};
/* 77 */   const result={...step};
/* 78 */   for(const k of new Set([...Object.keys(before.steps[i]),...Object.keys(after.steps[i])])){
/* 79 */    if(JSON.stringify(step[k])!==JSON.stringify(after.steps[i][k]))continue;
/* 80 */    if(before.steps[i][k]===undefined)delete result[k];else result[k]=before.steps[i][k];
/* 81 */   }
/* 82 */   return result;
/* 83 */  }):current.steps;
/* 84 */  const voiceDrafts={...current.voiceDrafts};
/* 85 */  for(const [v,p] of Object.entries(before.voiceDrafts??{}))if(!Object.hasOwn(after.voiceDrafts??{},v)&&!Object.hasOwn(voiceDrafts,v))voiceDrafts[v]=p;
/* 86 */  return {...current,steps,voiceDrafts};
/* 87 */ }

/* 93 */ export function clearNamedPatchDrafts(arrangement,voice){
/* 94 */  let changed=false;
/* 95 */  const steps=arrangement.steps.map(step=>{
/* 96 */   if(!Object.hasOwn(step.drafts??{},voice))return step;
/* 97 */   const drafts={...step.drafts};delete drafts[voice];const next={...step};
/* 98 */   if(Object.keys(drafts).length)next.drafts=drafts;else delete next.drafts;
/* 99 */   changed=true;return next;
/* 100 */  });
/* 101 */  let voiceDrafts=arrangement.voiceDrafts;
/* 102 */  if(Object.hasOwn(voiceDrafts??{},voice)){voiceDrafts={...voiceDrafts};delete voiceDrafts[voice];changed=true;}
/* 103 */  return changed?{...arrangement,steps,voiceDrafts:voiceDrafts??{}}:arrangement;
/* 104 */ }

/* 107 */ export function renamePatchReferences(a,oldName,newName){
/* 108 */  const before='saved:'+oldName,after='saved:'+newName;
/* 109 */  const voice=v=>v===before?after:v;
/* 110 */  const draftMap=drafts=>{
/* 111 */   if(!drafts||!Object.hasOwn(drafts,before))return drafts;
/* 112 */   return Object.fromEntries(Object.entries(drafts).map(([key,p])=>[voice(key),p?.name===oldName?{...p,name:newName}:p]));
/* 113 */  };
/* 114 */  let changed=false;
/* 115 */  const steps=a.steps.map(step=>{
/* 116 */   const next={...step};
/* 117 */   for(const k of ['patch','fixedPatch','resumePatch'])if(step[k]===before)next[k]=after;
/* 118 */   if(step.randomGroup?.includes(before))next.randomGroup=step.randomGroup.map(voice);
/* 119 */   if(step.drafts)next.drafts=draftMap(step.drafts);
/* 120 */   if(Object.keys(next).every(k=>next[k]===step[k]))return step;
/* 121 */   changed=true;return next;
/* 122 */  });
/* 123 */  const drafts=draftMap(a.voiceDrafts);
/* 124 */  return changed||drafts!==a.voiceDrafts?{...a,steps,...(a.voiceDrafts?{voiceDrafts:drafts}:{})}:a;
/* 125 */ }
```

#### `src/js/model.mjs`

```js
/* 14 */ /** @typedef {{tempo:number,masterPitch:number,mode:string,steps:SequenceStep[],currentPatch?:Patch,voiceDrafts?:Record<string,Patch>}} Sequence */

/* 148 */ export function validSequenceItem(item){
/* 149 */  const a=item?.sequence,p=readPerformanceData(a);
/* 150 */  return typeof item?.name==='string'&&item.name.length>0&&item.name.length<=80&&a&&Number.isFinite(p.tempo)&&
/* 151 */   Number.isFinite(p.masterPitch)&&Array.isArray(a.steps)&&a.steps.length<=100000&&a.steps.every(step=>step&&Number.isFinite(step.pitch)&&typeof step.patch==='string'&&(!step.randomGroup||Array.isArray(step.randomGroup)&&step.randomGroup.every(v=>typeof v==='string'))&&(!step.drafts||typeof step.drafts==='object'&&Object.values(step.drafts).every(validPreset)))&&
/* 152 */   (!a.currentPatch||validPreset(a.currentPatch))&&(!a.voiceDrafts||typeof a.voiceDrafts==='object'&&Object.values(a.voiceDrafts).every(validPreset));
/* 153 */ }
```

#### `src/js/sequence-performance.mjs`

```js
/* 10 */ export function encodeSequenceRecord(a){
/* 11 */  const result={performanceData:readPerformanceData(a),steps:a.steps};
/* 12 */  // These are patch definitions, not global playback preferences.
/* 13 */  if(a.voiceDrafts!==undefined)result.voiceDrafts=a.voiceDrafts;
/* 14 */  if(a.currentPatch!==undefined)result.currentPatch=a.currentPatch;
/* 15 */  return result;
/* 16 */ }
```

#### `src/js/modulation-demos.mjs`

```js
/* 31 */ export function modulationDemoSequenceBundle(){
/* 32 */  const {patches}=modulationDemoBundle();
/* 33 */  const sequence={performanceData:{tempo:3,masterPitch:0,mode:'forward',playMode:'once'},
/* 34 */   steps:patches.map(p=>({patch:'saved:'+p.name,pitch:0})),
/* 35 */   voiceDrafts:{},currentPatch:patches[0]};
/* 36 */  return {...exportHeader('sequences','current'),patches,
/* 37 */   sequences:[{name:'Modulation demos — 7 × 20 seconds',sequence}]};
/* 38 */ }
```
