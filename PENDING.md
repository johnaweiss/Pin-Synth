# Approved pending work after v138

## Patch copies

### Next batch — patch copies in steps
2. Patch copies in steps.
   - Currently: selecting a step loads its patch into the Matrix, and Matrix edits are stored in that step as its own copy; during playback with no step selected, Matrix edits made while a step's patch sounds are stored in that step's copy. Steps hold their own edited copies of their patches (step.drafts).
   - Currently: sequences have a field for edited patch copies (sequence.voiceDrafts). No code puts new edits into it, because the only code that would (rememberVoicePatch) can't be reached; its contents come only from stored, imported or undo data. The app uses those contents in place of the saved patches, saves them, and sends them to the engine.
   - Currently: saving Matrix edits under the patch's existing name deletes that patch's copies from the steps of the open sequence and of saved sequences (clearNamedPatchDrafts), so those steps play the saved patch.
   - Currently: assigning a patch to a step stores no copy in the step.
   - Currently: step copies (step.drafts) are saved with the sequence, in saved sequences and in exports.
   - Currently: when the sequence starts, the app sends the engine a copy of every saved patch assigned to a step; if the sequence has a step assigned Random Patch, it sends the entire saved library, and the engine picks each random patch itself when the step plays.
   - Target: Do NOT remove step copies of their patches. Instead, disallow editing of patch copies stored in sequence steps. Use those copies only as hidden copies of saved patches, for performance benefit (to make the sequencer code faster). Each hidden copy should be a copy of a saved, named patch, and the user should never see it.
   - Target: when Matrix edits are saved, copy the new patch to the hidden performance copy of all steps which use the patch, whether a step is selected or the sequence is playing.
   - Target: remove the sequence field for edited patch copies (sequence.voiceDrafts) and all related, unused code.
   - Target: load the hidden copy of a named patch into a step when the patch is assigned to the step.
   - Target: for a step assigned Random Patch, preload only its next randomly selected patch into that step, at the first opportunity after the last time the step was played. A step assigned Random Patch can draw from hundreds or thousands of patches, too many to preload them all.
   - Target: Matrix edits should go to the patch being edited in the Matrix, never into a step's copy. Which step is selected shouldn't matter; it only decides which patch Edit patch loads into the Matrix.
   - Target: except while live sequence preview is enabled for the patch being edited (entry 22), steps should play the saved patch only from their hidden copy. If the Matrix edit session on a patch ends without saving, leave the hidden copies unchanged.
   - Target: keep hidden copies in memory only; build them from the saved patch when a sequence loads. Stored sequences and exports should hold no copies.
   - Target: for a step assigned Random Patch, the app should pick the step's next patch right after the step plays and send only that copy to the engine. The engine should no longer receive the whole library; move random selection (balanced shuffle, groups) from the engine to the app.

### Next batch — draft naming
3. Draft naming.
   - Target: "draft" means any unsaved object, qualified by kind: "draft patch", "draft sequence" or "draft project", never bare "draft". Rename the code to match. Currently: the code uses bare "draft" for a project's unsaved working state (p.draft, hasDraft, localDraftSnapshot), and for patch copies inside steps and sequences (step.drafts, voiceDrafts, seqVoiceDrafts, validatedDrafts, draftId, stepDraftId, draftMap), which entry 2 changes.

## Purge

### Next batch — purge script
4. Purge script.
   - Following the pre-release rule, purge stored projects, sequences and app state that hold a step assigned Current, or a sequence copy of Current (CHANGELOG.md: Current removal), or edited patch copies in steps or sequences (entry 2), or the bare "draft" names that entry 3 renames. Target: write the purge as a development-only script, external to the app and not part of it; it deletes each whole stored project or sequence, and the app state, that holds any of these. Currently: there is no purge code.
   - During the pre-release period, every update can be accompanied by this script, which purges non-compliant sequences, if any.

## Audio engine

### Next batch — engine output names and output-stage order
5. Engine outputs and output-stage order.
   - Rename the audio engine's two outputs in code: Output 1 (the dry observation output feeding the oscilloscope) becomes SynthOutput, and Output 0 (the speaker and diagnostic mix after reverb) becomes OutputStageOutput. In v155 they are called "Output 0" and "Output 1" in comments and are addressed by index (outputs[0], outputs[1], setGraph(audio,worklet,1)), with variables such as preEffectsLeft/preEffectsRight.
   - Structure the code to ensure future output-stage effects come after the scope tap (SynthOutput), so the scope always shows the signal before any output-stage effect. Note: possibly allow future effects to be before or after scope.

### Future batch — DSP settings
6. Configurable pan-center attenuation, which can be turned off. Configurable panning center attenuation in Settings, default 3.01 dB (current mathematical half-power center ~3.0103 dB). Preserve hard-pan full amplitude. Future DSP settings: Panning center attenuation also has enable/disable control, disabled means no center attenuation (normal pan still works). Center pan is already pan-center attenuated, but not configurable.

### Next batch — soft clipping (v145 review)
7. Soft clipping controls.
   - Add red clip light to output screen, light whenever soft-knee is activated.
   - Add disable soft clip button to output screen.
   - Demo Boosted-step Clip OFF bypassing the knee.

## Scope

### Pending device comparison — scope frame ghosting
8. v149 provides Direct (already display-synced), Double buffer, Clear then paint, Reset and opaque paint with matched fixed 960×300 backing and FPS selector. Native Canvas pixels verified; physical monitor/Chrome compositor and recording ghosting need device tests. Keep temporary diagnostics until analyzed. Do not assume a real display improvement from raster tests alone. Frame presentation selector includes Direct (existing display-synced rAF), Double buffer, Clear then paint, Reset and opaque paint. All use the same rAF cadence and real scope engines. Native Canvas pixel checks verify identical complete target frames after different preceding frames for all 12 combinations. Physical compositor/display/recording ghosting remains unverified; user device comparison needed. Browser integration could not launch because /usr/lib/chromium/chromium missing. Scope frame ghosting, the black overlay timing and the high-FPS behavior (v149–v155) were tested only in headless raster tests.

## Libraries, projects and storage

### Next batch — project import conflicts
9. Library import conflicts and shared library management.
   - Reimporting a project with an existing name must present the same shared Overwrite / Create New / Cancel import-conflict dialog as patch and sequence imports, including case-insensitive matches. Current project-file handler silently allocates a fresh name on collision and appends a duplicate. Overwrite only the matching project after explicit choice; Create New preserves the original and assigns a unique name; Cancel leaves everything unchanged. Resolve before reserving names or persisting. Handle active-project overwrite by restoring the imported workspace without accidentally resaving the outgoing workspace over it; respect full project history/data, atomic storage and independent user preferences. Test all three choices for active and inactive projects, including multi-project import.
   - Consolidate patch, sequence and project library management into one shared parameterized component and operation code, built on the existing Power List rather than creating a second list system. Audit all three implementations and centralize common rename/duplicate/delete/import/export/conflict-handling behavior. Shared code must own the common action flow and confirmation/conflict decisions; per-kind arguments/adapters should supply only real differences (record validation, storage, references, active working state, naming and payload format). Do not reimplement the same import conflict flow in project-specific code. Preserve project isolation, reference updates, undo and persistence, and test every common behavior across all three kinds.

### Future batch — native Pin Synth file extensions
10. Export MessagePack patch archives with .pinpat, sequence archives with .pinseq, and project archives with .pinprj. Use the correct extension on all corresponding export/save-to-disk paths, including built-in downloadable fixtures when regenerated. This is an extension/selection/validation change, not a new serialization codec. Shared import logic must enforce the extension for the requested archive kind (including drag/drop and any alternate import path) and the file picker must filter to that extension; multi-kind pickers if any route only the three valid extensions. Validate decoded archive kind too; a renamed wrong-content file must not be accepted. Keep collision and confirmation flows shared. No legacy extension handling or migration; this change alone does not require purging in-browser stored data.

### Next batch — patch save
11. Patch save.
   - Investigate Glob patch showing unsaved immediately after clicking Save; verify stored content, normalized equality/dirty indicator, and reload.

### Next batch — project rename
12. Renaming a project must not recapture the entire project when only its name changed. Currently (v155 renameProject) a rename captures the active project's working session and re-encodes and rewrites the project's entire OPFS file, because the name is stored inside the file. Eliminate this unnecessary capture. Persist the project name with its full project file without reading or writing the entire file, e.g. as metadata or another externally editable property. Consider whether the file name and the project name can be identical, removing the need for separate project-name storage.

### Next batch — project change tracking
13. A "changed since last save" flag instead of snapshot comparison, with crash recovery considered. Investigate replacing the save/switch snapshot copy and deep comparison of the working patch and sequence with a "changed since last save" flag set by each edit, which would remove both. Consider crash recovery.

### Next batch — app start and new project
14. App start and new project.
   - Target: app start loads the project that was active at last exit. First start, or any start with no project active at last exit, loads a new, unsaved project named "New Project". Currently: start-up reopens the active project recorded in the project index, or the unnamed project; on first start (no project index) the app creates the Demo project and an unnamed project ("Unsaved"), which captures the built-in fallback sequence of 1 step with no patch.
   - Target: the first save of "New Project" forces Save As, to prevent saving with the name "New Project". Currently: not checked.
   - Target: a new project has no loaded patch, and gets an unnamed, unsaved sequence with 1 unassigned step (no patch). Currently: a new project opens with an empty sequence (no steps) and the Matrix reset to its default patch.

### Next batch — patch deletion redo
15. Fix: after deleting a saved patch and undoing the deletion, Redo does not delete the patch again.

## Matrix
16. Add oscillator/LFO while playing without discontinuity if practical; never require manual stop or tail wait; remove outdated warning. Verify add-menu is never disabled except actual resource limit.

### Next batch — global Frequency Offset
17. Frequency Offset control.
   - Set the global Frequency Offset slider range to 0.1%–400%, with exactly 100% at the halfway position. Preserve patch ownership and the 20 Hz effective audio center floor; FM and frequency envelopes can still go below the floor.
   - Next batch — Frequency Offset wording: Finish renaming the center-frequency control Frequency Offset in accessible and tooltip text. In v127 the source buttons' accessible label still says "select center frequency", and the Add oscillator button's tooltip says "standard center frequency".

### Next batch — random patch optimization and matrix pin actions
18. Add a deterministic sound-preserving optimization pass to newly generated Random Patch results only. Investigate reuse of multiple waveform outputs from one oscillator when effective center frequency, initial phase, frequency envelope, input routing/AM/FM/PWM/sync, feedback dependencies and timing are demonstrably equivalent; equal center frequency alone is insufficient. Preserve separate pin gains, pans, envelopes, modulation targets, topology/capacity requirements and intended waveform/phase relationships. Find other provably safe optimizations (e.g. redundant/dead routes or source work with no path to an audible output), verify with numerical waveform/DSP comparisons and quantify CPU savings; do not change manually built/saved patches, introduce artistic changes, or silently prune feedback paths. Avoid extra hot-path DSP work.
19. Move matrix pin-operation controls into the unused left part of the matrix stats/header row above source/oscillator headers, including the pin removal action. Rename that action "Delete"; preserve context/selection-dependent behavior and use the existing shared button components. Retain connection count/legend on the right and responsive wrapping.

### Matrix randomize buttons
32. Rename the Matrix's "Random Envelopes" button "Randomize Settings". Target: it randomizes all settings, including envelopes, center frequencies, etc., except patch connections. Currently: the Random Envelopes button randomizes only envelopes.
33. Rename the Matrix's "Random Patch" button "Random Connections", so the Matrix's patch generator isn't confused with the Random Patch step assignment.

### Future batch — Matrix interface controls
20. Envelope interface.
   - v150 — scope presentation and cycle controls: Future envelope-interface batch: remove the redundant "Bypassed · check Enabled" caption; retain Enabled checkbox behavior.
   - Future batch — Matrix interface controls: Move existing Pin | Source | Master | All | Random envelope scope segmented control to top of controls panel, replacing changing controls heading; retain Envelopes heading.

### Next batch — Matrix output during playback
39. Matrix output to the engine during playback.
   - Target: enable Matrix output to reach the audio engine during playback, including before the first step's patch sounds. Currently: during playback with no step selected, until the first step's patch sounds, Matrix output from frequency changes of a selected source and from envelope changes (field values, vertical shift, enable) doesn't reach the engine.

## Seq
21. Sequence randomization.
   - Random sequence button; clarify sequence randomization parameters before implementation.
   - Batch 3 — matrix and sequencer: Confirm random pitch and random order independence only if requested; v123 exposes the existing mutually exclusive random-pitch playback mode as a two-state button.
22. Patch editing and sequencer steps. Merges the former entries on Edit patch, step selection, saved patches as the only source of truth, and the envelope-map dead code; the earlier version of this entry merged the former v131 entry with the Edit patch claims of CHANGELOG.md v130, whose implemented parts are recorded in CHANGELOG.md.
   - Because Current can't be assigned to a step (CHANGELOG.md: Step patch assignment), editing a step's patch is simply a normal patch editing session, eliminating special handling and the step editing session indicator with its Return to step button.
   - The Edit patch button remains in the step pane. On click, the step's patch loads into the Matrix through the normal load operation, the same as loading a patch from browser storage through the list component, and the Matrix behaves as a normal patch editing session. The Matrix is never linked to a step, even if the user clicked Edit patch on a step.
   - Currently: during playback with no step selected, the Matrix grid stays frozen, but when the readouts of the selected pins, sources and envelopes are redrawn they show the sounding step's values, and edits made then go into the sounding step's copy (liveInspection). Target: remove this; the readouts should show the Matrix's own patch.
   - There is only one definition of ending a patch edit, the same however the patch got loaded into the Matrix, using the same code: when something else gets loaded into the Matrix (including a step's patch loaded by Edit patch), when the Matrix is cleared, or when the app is closed. Closing an edit that has unsaved changes asks the user's approval. If the Matrix holds an unsaved patch, the user is asked to save or discard it before another patch is loaded (including a step's patch loaded by Edit patch), or when the user clears the Matrix by clicking New, identical to normal patch editing.
   - Target: the save-or-discard prompt should offer Save, Discard and Cancel; Cancel keeps the current patch in the Matrix and doesn't load the other one or clear it. The Matrix holds unsaved changes when it differs from its last save or load: a saved patch whose settings changed since it was loaded or saved, or a new patch that was edited. An untouched new patch shouldn't prompt.
   - Target: on Save, or on Save As onto an existing patch's name, which overwrites that patch, every step assigned that patch gets the new patch of the same name, because a step's assigned patch is based on its saved name. Steps with other patches are unchanged. Currently: in v156 Save As onto an existing name is refused ("That name is already in use."). Target: Save As onto an existing name should ask "Overwrite X?" before overwriting.
   - Live sequence preview: live preview any patch being edited in the steps it's assigned to, if/when the sequence is played. This holds however the patch got loaded into the Matrix: loaded manually from storage through the patch list component in the Matrix, or loaded by clicking Edit patch on a step. If the Matrix is then cleared or loaded with a different patch without saving the patch changes, the assigned steps retain the saved version of the patch.
   - Target: steps never sound with the Matrix's settings, unless the user is editing a patch used in the active sequence; in that case, while live sequence preview is enabled, steps using that patch always sound with the Matrix's settings. Currently: the engine holds one set of patch settings, so a Matrix 'patch' message it receives while a sequence plays changes the sounding step until the next step loads its patch.
   - Add an enable/disable button to the Matrix editor for live sequence preview, to hear unsaved patch edits in a playing sequence. With it turned off, sequences play the saved patch instead of the unsaved edits. The button should be auto-enabled only when the user clicks Edit patch. Its label is "Step Preview".
   - Loading any patch from storage, editing it and clicking Save or Save As behaves the same way, and both scenarios share the same code and operations.
   - The Matrix holds the only copy of Current. A patch used in a sequence must be saved with Save or Save As, or its edits are lost. Saved patches in browser storage are the only source of truth (see entry 2 for patch copies in steps).
   - Dead code to confirm (src/js/app.mjs, clearSequenceEnvelopeEdits): The app's own sequenceEnvelopeEdits map, which the same function clears, also appears never to be filled. I haven't confirmed that one yet.
   - The code this entry and entry 2 remove is saved, for possible later reuse, in step-patch.md ("Step patch editing session" and "Per-step and per-sequence patch copies").
23. Sequence version blocking.
   - Target: prevent loading any sequence created with any earlier app version. Stored sequences and projects are supposed to carry the app version in their data or metadata. Currently: export files carry applicationVersion, and import only checks that it is an integer; saved sequence records in browser storage (name, createdAt, sequence) carry no version; the project index stores its own format version, not the app version; stored project files not yet checked.

### Next batch — sequence transport ownership and editing
24. Make BPM, order, master pitch and loop fully sequence-owned. Verify BPM, play direction/order, master pitch offset, and loop/once are sequence-owned across saving, loading, importing, project switching, undo, and deferred rendering of the Sequencer console. Use sequences with intentionally different values and compare actual transport as well as displayed controls. The supplied Scope tests project explicitly stores 3 BPM, Forward, 0 semitones, Once in both the saved sequence and workspace; screenshot shows those expected numeric/order values. User reports possible retention of previous BPM; investigate rather than presume a defect. Current restoreSequenceArrangement falls back to preceding tempo/masterPitch if either field is missing; require current-format complete sequence performance data rather than carrying another sequence's values forward (see entry 23: sequences created with an earlier app version are not loaded). No backwards-compatibility machinery.
25. Sequencer Add button: make it a dropdown with "Row" and "Step". Step inserts immediately after the selected step; Row inserts immediately after the row containing the selected step. Reuse the shared dropdown component and existing insertion/undo/transport remapping logic. Verify no-selection behavior with user before implementation if not already defined.
26. Sequencer drag and drop.
   - Sequencer drag insertion bug (video 20261208-1909-35.1454812.mp4): exactly one canonical insertion boundary and indicator between adjacent steps, with no pointer dead zone in the gutter. The inter-step gutter and adjacent insertion-edge regions must identify the identical insertion index and marker position; the step body is a replacement target. Current stepDragTarget returns separate before/after edge anchors for the same index, and pointerDragTarget returns null when elementFromPoint hits the gutter rather than a card. Fix both pointer and native drag/drop paths, including row boundaries, scroll during drag, and both move and copy gestures. Test releasing anywhere within the gap and crossing it without disappearing/jumping indicators. Do not introduce extra insertion slots.
   - Make insertion marker before the first sequence step fully visible and the same thickness as interior markers. Account for scroll-container clipping; test first/last, row edges and interior gaps.
   - Drag semantics (clarified by user): ordinary drag moves; Ctrl-drag (Cmd on Mac) copies, preserving originals. Pointer placement alone selects insert versus replace: drop on a step body to replace, drop between steps to insert. All four combinations supported, including move-replace (remove moved source items and replace destination items without losing unrelated steps). No Shift modifier required for drag/drop. Show distinct replacement highlight or single canonical insertion indicator and update drag help and regression tests. No change to non-drag keyboard shortcuts requested. Preserve the existing distinct replacement highlight and insertion marker. Distinguish copy from move by showing a small "+" beside the pointer during Ctrl/Cmd-drag (both insertion and replacement); remove "+" when modifier is released, with no drag restart. No plus for move; ensure native and pointer-driven drag reflect the same operation.

### Next batch — Delete steps visibility
27. Make Delete steps visible whenever steps are selected. Its button sits in the row-actions area, which is shown only when a sequencer row is selected, so selecting steps alone leaves it hidden (found in v148; the same rule is still in v155 code). Unverified claim moved from CHANGELOG.md (v148): "Delete steps appears for selected steps".

### Next batch — step selection and the Matrix
40. Step selection and the Matrix.
   - Currently: selecting a step loads its patch into the Matrix.
   - Target: selecting a step in the Sequencer shouldn't load its patch into the Matrix. Current should stay loaded in the Matrix unless the user clicks Edit patch in a step, or loads a different patch from browser storage through the Matrix loading operation.

## Transport
28. Transport controls.
   - Next batch — static markup: Sequencer transport order: Loop/Once, Stop, Next step, Play/Pause. Add a next-step (next-frame) icon matching the existing shared transport CSS; clicking advances one step in the active sequence order and preserves the current play/pause state. Do not automatically start or pause playback as part of advancing. Clarify stopped-state/end-of-once behavior if needed.
   - Future batch — Output transport: Remove the separate Stop Output button (leave Sequencer transport controls).
   - Future batch — Output transport: Shared transport/header batch: common static HTML/CSS and logic for logo and transport on consoles with Play. Sequence-only controls Loop/Once, Stop, Next Step, Play/Pause in that order on Output and Sequencer.
   - Future batch — Output transport: Add Play dropdown Patch | Sequence, label the assigned mode under controls; starts in editor assign that editor's mode. Changing assignment alone must not interrupt currently audible playback; controls reflect assigned mode's actual stopped/paused/playing state. Pressing Play starts/resumes assigned mode and stops other mode. Patch is current patch only.
   - Future batch — Output transport: Selected steps restrict sequence playback to those steps; Loop/Once retains its function. No selection plays full sequence. Reconcile existing checked-row playback without changing ordinary editing operations. This remains a separate feature from Solo: it doesn't change the soloing rules and isn't changed by them.

## GUI

### Next batch — swipe navigation
29. Make Output last in swipe navigation between screens. v131 has no swipe navigation. Unverified claim moved from CHANGELOG.md (v131): "Output is last in … swipe navigation". Note: a global mobile usability review is needed, since most dev has been done on desktop.

### Next batch — list panel actions at small sizes
30. Keep list panel actions inside the panel at every size the panel allows. In v129, with the step panel resized to 400 px, both of its lists collapse and its add-group button lies outside the panel, below its bottom edge. Unverified claim moved from CHANGELOG.md (v129): "actions … track the panel bottom". Note: the list component generally required continued refinement.

## Future version

### Osc
34. Show only used source types and outputs.
   - Target: show only used source types, show only used outputs. Eg, on osc, don't show all available waveshapes. Currently: every oscillator shows all three waveshape outputs (Sine, Triangle, Square), and every LFO shows its Triangle output and its Square trigger output, whether used or not.
35. More source types.
   - Target: support more types of sources: osc, LFO, wavetable, function, more later. Most shall support one or more modulations. Blank cell on mods unsupported for that type of source. Currently: the only source types are oscillators and LFOs.
36. Add New by type and position.
   - Target: on click Add New, user chooses which type. Option in settings to add new to top, bottom, or under selected row. Currently: the Matrix's Add menu offers Oscillator or LFO; a new oscillator is added after the last oscillator, and a new LFO after the last LFO.
37. Default output per source.
   - Target: each type starts with default output (sine for osc). Right-click existing output to add more outputs from those available. Currently: every oscillator has all three waveshape outputs from the start.

### New patch
38. New patch contents.
   - Target: start new patch with single osc, sine, 1 amp env on output pin. Currently: New keeps the configured starting size (2 oscillators and 2 LFOs by default), connects OSC 1 Sine to the output pin with its amplitude envelope enabled, and enables the master envelope.
