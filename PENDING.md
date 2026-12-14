# Approved pending work after v138

Record new development tasks assigned in chat here and track them through the same status and completion process as existing entries.

## Work order

- Complete the purge script (entry 2) before publishing v158 for preview installations with existing data.
- Settle the engine output and scope tap order (entry 3) before adding soft-clipping controls (entry 4). The scope ghosting device comparison (entry 6) can proceed independently.
- Use patch save and deletion redo (entries 7–8) as regression checks for shared library management (entry 10). Settle project name persistence (entry 9) before finalizing that work's project adapter. Add native file extensions (entry 13) after the shared import flow. Establish startup and new-project behavior (entry 11) before deciding on change tracking (entry 12).
- Verify Matrix edits reach the engine during Sequencer playback (entry 14) before changing live instrument adds (entry 15). Review Frequency Offset and Randomize Settings together where both touch frequency controls (entries 16–17). The Random Connections rename and generator optimization (entries 18–19) concern the same generator.
- Implement sequence version checks and sequence-owned transport together (entries 23–24). Batch shared step insertion behavior (entries 25–26) with verification of the selection controls and list-panel actions (entries 27–28). Implement Next Step (entry 29) after sequence playback order (entry 24), and group later Output transport work with the shared transport markup.
- For future oscillator work, define source types and default outputs (entries 31–32) before the Add New controls and the unused-output filtering (entries 33–34).

## Draft naming

- **37.** Load exported drafts without a saved name.
  - “Ok, but on import/load, they should be unnamed things, meaning clicking save should not save something named "draft patch"”
  - Open imported draft patches and sequences in their editors as unnamed copies. Use the app's usual naming behavior on Save and Save As.

## Purge

### Purge script

- **2.** Purge script.
  - Following the pre-release rule, purge stored projects, sequences and app state that hold a step assigned Current, or a sequence copy of Current (CHANGELOG.md: Current removal), or obsolete edited patch copies in steps or sequences (CHANGELOG.md: Matrix patch editing and playback), or the superseded draft fields and working-state formats (CHANGELOG.md: v158 — draft naming). Target: write the purge as a development-only script, external to the app and not part of it; it deletes each whole stored project or sequence, and the app state, that holds any of these. Currently: there is no purge code.
  - During the pre-release period, every update can be accompanied by this script, which purges non-compliant sequences, if any.

## Audio engine

### Engine output names and output-stage order

- **3.** Engine outputs and output-stage order.
  - Rename the audio engine's two outputs in code: Output 1 (the dry observation output feeding the oscilloscope) becomes SynthOutput, and Output 0 (the speaker and diagnostic mix after reverb) becomes OutputStageOutput. In v155 they are called "Output 0" and "Output 1" in comments and are addressed by index (outputs[0], outputs[1], setGraph(audio,worklet,1)), with variables such as preEffectsLeft/preEffectsRight.
  - Structure the code to ensure future output-stage effects come after the scope tap (SynthOutput), so the scope always shows the signal before any output-stage effect. Note: possibly allow future effects to be before or after scope.

### Soft clipping (v145 review)

- **4.** Soft clipping controls.
  - Add red clip light to output screen, light whenever soft-knee is activated.
  - Add disable soft clip button to output screen.
  - Demo Boosted-step Clip OFF bypassing the knee.

### Future batch — DSP settings

- **5.** Configurable pan-center attenuation, which can be turned off. Configurable panning center attenuation in Settings, default 3.01 dB (current mathematical half-power center ~3.0103 dB). Preserve hard-pan full amplitude. Future DSP settings: Panning center attenuation also has enable/disable control, disabled means no center attenuation (normal pan still works). Center pan is already pan-center attenuated, but not configurable.

## Scope

### Pending device comparison — scope frame ghosting

- **6.** v149 provides Direct (already display-synced), Double buffer, Clear then paint, Reset and opaque paint with matched fixed 960×300 backing and FPS selector. Native Canvas pixels verified; physical monitor/Chrome compositor and recording ghosting need device tests. Keep temporary diagnostics until analyzed. Do not assume a real display improvement from raster tests alone. Frame presentation selector includes Direct (existing display-synced rAF), Double buffer, Clear then paint, Reset and opaque paint. All use the same rAF cadence and real scope engines. Native Canvas pixel checks verify identical complete target frames after different preceding frames for all 12 combinations. Physical compositor/display/recording ghosting remains unverified; user device comparison needed. Browser integration could not launch because /usr/lib/chromium/chromium missing. Scope frame ghosting, the black overlay timing and the high-FPS behavior (v149–v155) were tested only in headless raster tests.

## Libraries, projects and storage

### Patch save and deletion redo

- **7.** Patch save.
  - Investigate Glob patch showing unsaved immediately after clicking Save; verify stored content, normalized equality/dirty indicator, and reload.
- **8.** Fix: after deleting a saved patch and undoing the deletion, Redo does not delete the patch again.

### Project rename

- **9.** Renaming a project must not recapture the entire project when only its name changed. Currently (v155 renameProject) a rename captures the active project's working session and re-encodes and rewrites the project's entire OPFS file, because the name is stored inside the file. Eliminate this unnecessary capture. Persist the project name with its full project file without reading or writing the entire file, e.g. as metadata or another externally editable property. Consider whether the file name and the project name can be identical, removing the need for separate project-name storage.

### Library import conflicts and shared management

- **10.** Library import conflicts and shared library management.
  - Reimporting a project with an existing name must present the same shared Overwrite / Create New / Cancel import-conflict dialog as patch and sequence imports, including case-insensitive matches. Current project-file handler silently allocates a fresh name on collision and appends a duplicate. Overwrite only the matching project after explicit choice; Create New preserves the original and assigns a unique name; Cancel leaves everything unchanged. Resolve before reserving names or persisting. Handle active-project overwrite by restoring the imported workspace without accidentally resaving the outgoing workspace over it; respect full project history/data, atomic storage and independent user preferences. Test all three choices for active and inactive projects, including multi-project import.
  - Consolidate patch, sequence and project library management into one shared parameterized component and operation code, built on the existing Power List rather than creating a second list system. Audit all three implementations and centralize common rename/duplicate/delete/import/export/conflict-handling behavior. Shared code must own the common action flow and confirmation/conflict decisions; per-kind arguments/adapters should supply only real differences (record validation, storage, references, active working state, naming and payload format). Do not reimplement the same import conflict flow in project-specific code. Preserve project isolation, reference updates, undo and persistence, and test every common behavior across all three kinds.

### App start and new project

- **11.** App start and new project.
  - Target: app start loads the project that was active at last exit. First start, or any start with no project active at last exit, loads a new, unsaved project named "New Project". Currently: start-up reopens the active project recorded in the project index, or the unnamed project; on first start (no project index) the app creates the Demo project and an unnamed project ("Unsaved"), which captures the built-in fallback sequence of 1 step with no patch.
  - Target: the first save of "New Project" forces Save As, to prevent saving with the name "New Project". Currently: not checked.
  - Target: a new project has no loaded patch, and gets an unnamed, unsaved sequence with 1 unassigned step (no patch). Currently: a new project opens with an empty sequence (no steps) and the Matrix reset to its default patch.

### Project change tracking

- **12.** A "changed since last save" flag instead of snapshot comparison, with crash recovery considered. Investigate replacing the save/switch snapshot copy and deep comparison of the working patch and sequence with a "changed since last save" flag set by each edit, which would remove both. Consider crash recovery.

### Future batch — native Pin Synth file extensions

- **13.** Export MessagePack patch archives with .pinpat, sequence archives with .pinseq, and project archives with .pinprj. Use the correct extension on all corresponding export/save-to-disk paths, including built-in downloadable fixtures when regenerated. This is an extension/selection/validation change, not a new serialization codec. Shared import logic must enforce the extension for the requested archive kind (including drag/drop and any alternate import path) and the file picker must filter to that extension; multi-kind pickers if any route only the three valid extensions. Validate decoded archive kind too; a renamed wrong-content file must not be accepted. Keep collision and confirmation flows shared. No legacy extension handling or migration; this change alone does not require purging in-browser stored data.

## Matrix

### Live Matrix playback

- **14.** Matrix output to the engine during playback.
  - Target: enable Matrix output to reach the audio engine during playback, including before the first step's patch sounds. Currently: during playback with no step selected, until the first step's patch sounds, Matrix output from frequency changes of a selected source and from envelope changes (field values, vertical shift, enable) doesn't reach the engine.
- **15.** Add oscillator/LFO while playing without discontinuity if practical; never require manual stop or tail wait; remove outdated warning. Verify add-menu is never disabled except actual resource limit.

### Frequency Offset and Randomize Settings

- **16.** Frequency Offset control.
  - Set the global Frequency Offset slider range to 0.1%–400%, with exactly 100% at the halfway position. Preserve patch ownership and the 20 Hz effective audio center floor; FM and frequency envelopes can still go below the floor.
  - Next batch — Frequency Offset wording: Finish renaming the center-frequency control Frequency Offset in accessible and tooltip text. In v127 the source buttons' accessible label still says "select center frequency", and the Add oscillator button's tooltip says "standard center frequency".
- **17.** Rename the Matrix's "Random Envelopes" button "Randomize Settings". Target: it randomizes all settings, including envelopes, center frequencies, etc., except patch connections. Currently: the Random Envelopes button randomizes only envelopes.

### Random Connections generator

- **18.** Rename the Matrix's "Random Patch" button "Random Connections", so the Matrix's patch generator isn't confused with the Random Patch step assignment.
- **19.** Add a deterministic sound-preserving optimization pass to newly generated Random Patch results only. Investigate reuse of multiple waveform outputs from one oscillator when effective center frequency, initial phase, frequency envelope, input routing/AM/FM/PWM/sync, feedback dependencies and timing are demonstrably equivalent; equal center frequency alone is insufficient. Preserve separate pin gains, pans, envelopes, modulation targets, topology/capacity requirements and intended waveform/phase relationships. Find other provably safe optimizations (e.g. redundant/dead routes or source work with no path to an audible output), verify with numerical waveform/DSP comparisons and quantify CPU savings; do not change manually built/saved patches, introduce artistic changes, or silently prune feedback paths. Avoid extra hot-path DSP work.

### Matrix pin actions

- **20.** Move matrix pin-operation controls into the unused left part of the matrix stats/header row above source/oscillator headers, including the pin removal action. Rename that action "Delete"; preserve context/selection-dependent behavior and use the existing shared button components. Retain connection count/legend on the right and responsive wrapping.

### Future batch — Matrix interface controls

- **21.** Envelope interface.
  - v150 — scope presentation and cycle controls: Future envelope-interface batch: remove the redundant "Bypassed · check Enabled" caption; retain Enabled checkbox behavior.
  - Future batch — Matrix interface controls: Move existing Pin | Source | Master | All | Random envelope scope segmented control to top of controls panel, replacing changing controls heading; retain Envelopes heading.

## Seq

### Sequence randomization

- **22.** Sequence randomization.
  - Random sequence button; clarify sequence randomization parameters before implementation.
  - Batch 3 — matrix and sequencer: Confirm random pitch and random order independence only if requested; v123 exposes the existing mutually exclusive random-pitch playback mode as a two-state button.

### Sequence format and transport ownership

- **23.** Sequence version blocking.
  - Target: prevent loading any sequence created with any earlier app version. Stored sequences and projects are supposed to carry the app version in their data or metadata. Currently: export files carry applicationVersion, and import only checks that it is an integer; saved sequence records in browser storage (name, createdAt, sequence) carry no version; the project index stores its own format version, not the app version; stored project files not yet checked.
- **24.** Make BPM, order, master pitch and loop fully sequence-owned. Verify BPM, play direction/order, master pitch offset, and loop/once are sequence-owned across saving, loading, importing, project switching, undo, and deferred rendering of the Sequencer console. Use sequences with intentionally different values and compare actual transport as well as displayed controls. The supplied Scope tests project explicitly stores 3 BPM, Forward, 0 semitones, Once in both the saved sequence and workspace; screenshot shows those expected numeric/order values. User reports possible retention of previous BPM; investigate rather than presume a defect. Current restoreSequenceArrangement falls back to preceding tempo/masterPitch if either field is missing; require current-format complete sequence performance data rather than carrying another sequence's values forward (see entry 23: sequences created with an earlier app version are not loaded). No backwards-compatibility machinery.

### Step and row insertion

- **25.** Sequencer Add button: make it a dropdown with "Row" and "Step". Step inserts immediately after the selected step; Row inserts immediately after the row containing the selected step. Reuse the shared dropdown component and existing insertion/undo/transport remapping logic. Verify no-selection behavior with user before implementation if not already defined.
- **26.** Sequencer drag and drop.
  - Sequencer drag insertion bug (video 20261208-1909-35.1454812.mp4): exactly one canonical insertion boundary and indicator between adjacent steps, with no pointer dead zone in the gutter. The inter-step gutter and adjacent insertion-edge regions must identify the identical insertion index and marker position; the step body is a replacement target. Current stepDragTarget returns separate before/after edge anchors for the same index, and pointerDragTarget returns null when elementFromPoint hits the gutter rather than a card. Fix both pointer and native drag/drop paths, including row boundaries, scroll during drag, and both move and copy gestures. Test releasing anywhere within the gap and crossing it without disappearing/jumping indicators. Do not introduce extra insertion slots.
  - Make insertion marker before the first sequence step fully visible and the same thickness as interior markers. Account for scroll-container clipping; test first/last, row edges and interior gaps.
  - Drag semantics (clarified by user): ordinary drag moves; Ctrl-drag (Cmd on Mac) copies, preserving originals. Pointer placement alone selects insert versus replace: drop on a step body to replace, drop between steps to insert. All four combinations supported, including move-replace (remove moved source items and replace destination items without losing unrelated steps). No Shift modifier required for drag/drop. Show distinct replacement highlight or single canonical insertion indicator and update drag help and regression tests. No change to non-drag keyboard shortcuts requested. Preserve the existing distinct replacement highlight and insertion marker. Distinguish copy from move by showing a small "+" beside the pointer during Ctrl/Cmd-drag (both insertion and replacement); remove "+" when modifier is released, with no drag restart. No plus for move; ensure native and pointer-driven drag reflect the same operation.

### Step selection and list-panel actions

- **27.** Make Delete steps visible whenever steps are selected. Its button sits in the row-actions area, which is shown only when a sequencer row is selected, so selecting steps alone leaves it hidden (found in v148; the same rule is still in v155 code). Unverified claim moved from CHANGELOG.md (v148): "Delete steps appears for selected steps".
- **28.** Keep list panel actions inside the panel at every size the panel allows. In v129, with the step panel resized to 400 px, both of its lists collapse and its add-group button lies outside the panel, below its bottom edge. Unverified claim moved from CHANGELOG.md (v129): "actions … track the panel bottom". Note: the list component generally required continued refinement.

## Transport

- **29.** Transport controls.
  - Next batch — static markup: Sequencer transport order: Loop/Once, Stop, Next step, Play/Pause. Add a next-step (next-frame) icon matching the existing shared transport CSS; clicking advances one step in the active sequence order and preserves the current play/pause state. Do not automatically start or pause playback as part of advancing. Clarify stopped-state/end-of-once behavior if needed.
  - Future batch — Output transport: Remove the separate Stop Output button (leave Sequencer transport controls).
  - Future batch — Output transport: Shared transport/header batch: common static HTML/CSS and logic for logo and transport on consoles with Play. Sequence-only controls Loop/Once, Stop, Next Step, Play/Pause in that order on Output and Sequencer.
  - Future batch — Output transport: Add Play dropdown Patch | Sequence, label the assigned mode under controls; starts in editor assign that editor's mode. Changing assignment alone must not interrupt currently audible playback; controls reflect assigned mode's actual stopped/paused/playing state. Pressing Play starts/resumes assigned mode and stops other mode. Patch is current patch only.
  - Future batch — Output transport: Selected steps restrict sequence playback to those steps; Loop/Once retains its function. No selection plays full sequence. Reconcile existing checked-row playback without changing ordinary editing operations. This remains a separate feature from Solo: it doesn't change the soloing rules and isn't changed by them.

## GUI

### Swipe navigation

- **30.** Make Output last in swipe navigation between screens. v131 has no swipe navigation. Unverified claim moved from CHANGELOG.md (v131): "Output is last in … swipe navigation". Note: a global mobile usability review is needed, since most dev has been done on desktop.

## Future version

### Osc

- **31.** More source types.
  - Target: support more types of sources: osc, LFO, wavetable, function, more later. Most shall support one or more modulations. Blank cell on mods unsupported for that type of source. Currently: the only source types are oscillators and LFOs.
- **32.** Default output per source.
  - Target: each type starts with default output (sine for osc). Right-click existing output to add more outputs from those available. Currently: every oscillator has all three waveshape outputs from the start.
- **33.** Add New by type and position.
  - Target: on click Add New, user chooses which type. Option in settings to add new to top, bottom, or under selected row. Currently: the Matrix's Add menu offers Oscillator or LFO; a new oscillator is added after the last oscillator, and a new LFO after the last LFO.
- **34.** Show only used source types and outputs.
  - Target: show only used source types, show only used outputs. Eg, on osc, don't show all available waveshapes. Currently: every oscillator shows all three waveshape outputs (Sine, Triangle, Square), and every LFO shows its Triangle output and its Square trigger output, whether used or not.

### New patch

- **35.** New patch contents.
  - Target: start new patch with single osc, sine, 1 amp env on output pin. Currently: New keeps the configured starting size (2 oscillators and 2 LFOs by default), connects OSC 1 Sine to the output pin with its amplitude envelope enabled, and enables the master envelope.
