# Approved pending work after v138

## Batch 3 — matrix and sequencer
14. Confirm random pitch and random order independence only if requested; v123 exposes the existing mutually exclusive random-pitch playback mode as a two-state button.

## Next batch — global Frequency Offset
25. Set the global Frequency Offset slider range to 0.1%–400%, with exactly 100% at the halfway position. Preserve patch ownership and the 20 Hz effective audio center floor; FM and frequency envelopes can still go below the floor.

## Pending device comparison — scope frame ghosting
26. v149 provides Direct (already display-synced), Double buffer, Clear then paint, Reset and opaque paint with matched fixed 960×300 backing and FPS selector. Native Canvas pixels verified; physical monitor/Chrome compositor and recording ghosting need device tests. Keep temporary diagnostics until analyzed. Do not assume a real display improvement from raster tests alone. Frame presentation selector includes Direct (existing display-synced rAF), Double buffer, Clear then paint, Reset and opaque paint. All use the same rAF cadence and real scope engines. Native Canvas pixel checks verify identical complete target frames after different preceding frames for all 12 combinations. Physical compositor/display/recording ghosting remains unverified; user device comparison needed. Browser integration could not launch because /usr/lib/chromium/chromium missing. Scope frame ghosting, the black overlay timing and the high-FPS behavior (v149–v155) were tested only in headless raster tests.

## Next batch — sequence transport ownership and editing
27. Make BPM, order, master pitch and loop fully sequence-owned. Verify BPM, play direction/order, master pitch offset, and loop/once are sequence-owned across saving, loading, importing, project switching, undo, and deferred rendering of the Sequencer console. Use sequences with intentionally different values and compare actual transport as well as displayed controls. The supplied Scope tests project explicitly stores 3 BPM, Forward, 0 semitones, Once in both the saved sequence and workspace; screenshot shows those expected numeric/order values. User reports possible retention of previous BPM; investigate rather than presume a defect. Current restoreSequenceArrangement falls back to preceding tempo/masterPitch if either field is missing; require current-format complete sequence performance data rather than carrying another sequence's values forward. No backwards-compatibility machinery.
28. Sequencer Add button: make it a dropdown with "Row" and "Step". Step inserts immediately after the selected step; Row inserts immediately after the row containing the selected step. Reuse the shared dropdown component and existing insertion/undo/transport remapping logic. Verify no-selection behavior with user before implementation if not already defined.
29. Sequencer drag insertion bug (video 20261208-1909-35.1454812.mp4): exactly one canonical insertion boundary and indicator between adjacent steps, with no pointer dead zone in the gutter. The inter-step gutter and adjacent insertion-edge regions must identify the identical insertion index and marker position; the step body is a replacement target. Current stepDragTarget returns separate before/after edge anchors for the same index, and pointerDragTarget returns null when elementFromPoint hits the gutter rather than a card. Fix both pointer and native drag/drop paths, including row boundaries, scroll during drag, and both move and copy gestures. Test releasing anywhere within the gap and crossing it without disappearing/jumping indicators. Do not introduce extra insertion slots.
30. Make insertion marker before the first sequence step fully visible and the same thickness as interior markers. Account for scroll-container clipping; test first/last, row edges and interior gaps.
31. Drag semantics (clarified by user): ordinary drag moves; Ctrl-drag (Cmd on Mac) copies, preserving originals. Pointer placement alone selects insert versus replace: drop on a step body to replace, drop between steps to insert. All four combinations supported, including move-replace (remove moved source items and replace destination items without losing unrelated steps). No Shift modifier required for drag/drop. Show distinct replacement highlight or single canonical insertion indicator and update drag help and regression tests. No change to non-drag keyboard shortcuts requested. Preserve the existing distinct replacement highlight and insertion marker. Distinguish copy from move by showing a small "+" beside the pointer during Ctrl/Cmd-drag (both insertion and replacement); remove "+" when modifier is released, with no drag restart. No plus for move; ensure native and pointer-driven drag reflect the same operation.

## Next batch — static markup
34. Sequencer transport order: Loop/Once, Stop, Next step, Play/Pause. Add a next-step (next-frame) icon matching the existing shared transport CSS; clicking advances one step in the active sequence order and preserves the current play/pause state. Do not automatically start or pause playback as part of advancing. Clarify stopped-state/end-of-once behavior if needed.

## Next batch — project import conflicts
35. Reimporting a project with an existing name must present the same shared Overwrite / Create New / Cancel import-conflict dialog as patch and sequence imports, including case-insensitive matches. Current project-file handler silently allocates a fresh name on collision and appends a duplicate. Overwrite only the matching project after explicit choice; Create New preserves the original and assigns a unique name; Cancel leaves everything unchanged. Resolve before reserving names or persisting. Handle active-project overwrite by restoring the imported workspace without accidentally resaving the outgoing workspace over it; respect full project history/data, atomic storage and independent user preferences. Test all three choices for active and inactive projects, including multi-project import.
36. Consolidate patch, sequence and project library management into one shared parameterized component and operation code, built on the existing Power List rather than creating a second list system. Audit all three implementations and centralize common rename/duplicate/delete/import/export/conflict-handling behavior. Shared code must own the common action flow and confirmation/conflict decisions; per-kind arguments/adapters should supply only real differences (record validation, storage, references, active working state, naming and payload format). Do not reimplement the same import conflict flow in project-specific code. Preserve project isolation, reference updates, undo and persistence, and test every common behavior across all three kinds.

## Next batch — random patch optimization and matrix pin actions
37. Add a deterministic sound-preserving optimization pass to newly generated Random Patch results only. Investigate reuse of multiple waveform outputs from one oscillator when effective center frequency, initial phase, frequency envelope, input routing/AM/FM/PWM/sync, feedback dependencies and timing are demonstrably equivalent; equal center frequency alone is insufficient. Preserve separate pin gains, pans, envelopes, modulation targets, topology/capacity requirements and intended waveform/phase relationships. Find other provably safe optimizations (e.g. redundant/dead routes or source work with no path to an audible output), verify with numerical waveform/DSP comparisons and quantify CPU savings; do not change manually built/saved patches, introduce artistic changes, or silently prune feedback paths. Avoid extra hot-path DSP work.
38. Move matrix pin-operation controls into the unused left part of the matrix stats/header row above source/oscillator headers, including the pin removal action. Rename that action "Delete"; preserve context/selection-dependent behavior and use the existing shared button components. Retain connection count/legend on the right and responsive wrapping.

## Future batch — native Pin Synth file extensions
42. Export MessagePack patch archives with .pinpat, sequence archives with .pinseq, and project archives with .pinprj. Use the correct extension on all corresponding export/save-to-disk paths, including built-in downloadable fixtures when regenerated. This is an extension/selection/validation change, not a new serialization codec. Shared import logic must enforce the extension for the requested archive kind (including drag/drop and any alternate import path) and the file picker must filter to that extension; multi-kind pickers if any route only the three valid extensions. Validate decoded archive kind too; a renamed wrong-content file must not be accepted. Keep collision and confirmation flows shared. No legacy extension handling or migration; this change alone does not require purging in-browser stored data.

## Future batch — Output transport
44. Remove the separate Stop Output button (leave Sequencer transport controls).
45. Shared transport/header batch: common static HTML/CSS and logic for logo and transport on consoles with Play. Add Play dropdown Patch | Sequence, label the assigned mode under controls; starts in editor assign that editor's mode. Changing assignment alone must not interrupt currently audible playback; controls reflect assigned mode's actual stopped/paused/playing state. Pressing Play starts/resumes assigned mode and stops other mode. Patch is current patch only. Sequence-only controls Loop/Once, Stop, Next Step, Play/Pause in that order on Output and Sequencer.
46. Selected steps restrict sequence playback to those steps; Loop/Once retains its function. No selection plays full sequence. Reconcile existing checked-row playback without changing ordinary editing operations.

## Future batch — Matrix interface controls
47. Move existing Pin | Source | Master | All | Random envelope scope segmented control to top of controls panel, replacing changing controls heading; retain Envelopes heading.

## Future batch — DSP settings
48. Configurable pan-center attenuation, which can be turned off. Configurable panning center attenuation in Settings, default 3.01 dB (current mathematical half-power center ~3.0103 dB). Preserve hard-pan full amplitude. Future DSP settings: Panning center attenuation also has enable/disable control, disabled means no center attenuation (normal pan still works). Center pan is already pan-center attenuated, but not configurable.

## Next batch — patch save
50. Investigate Glob patch showing unsaved immediately after clicking Save; verify stored content, normalized equality/dirty indicator, and reload.

## v150 — scope presentation and cycle controls
53. Future envelope-interface batch: remove the redundant "Bypassed · check Enabled" caption; retain Enabled checkbox behavior.

## Next batch — project rename
67. Renaming a project must not recapture the entire project when only its name changed. Currently (v155 renameProject) a rename captures the active project's working session and re-encodes and rewrites the project's entire OPFS file, because the name is stored inside the file. Eliminate this unnecessary capture. Persist the project name with its full project file without reading or writing the entire file, e.g. as metadata or another externally editable property. Consider whether the file name and the project name can be identical, removing the need for separate project-name storage.

## Next batch — project change tracking
69. A "changed since last save" flag instead of snapshot comparison, with crash recovery considered. Investigate replacing the save/switch snapshot copy and deep comparison of the working patch and sequence with a "changed since last save" flag set by each edit, which would remove both. Consider crash recovery.

## Next batch — pre-release update purge notice
70. Include a pre-release message in the update confirmation dialog which states the number of patches, projects and sequences which are going to be purged. Don't mention any that are zero.

## Next batch — Delete steps visibility
72. Make Delete steps visible whenever steps are selected. Its button sits in the row-actions area, which is shown only when a sequencer row is selected, so selecting steps alone leaves it hidden (found in v148; the same rule is still in v155 code). Unverified claim moved from CHANGELOG.md (v148): "Delete steps appears for selected steps".

## Next batch — soft clipping (v145 review)
74. Add red clip light to output screen, light whenever soft-knee is activated.
75. Add disable soft clip button to output screen.
121. Demo Boosted-step Clip OFF bypassing the knee.

## Next batch — engine output names and output-stage order
78. Rename the audio engine's two outputs in code: Output 1 (the dry observation output feeding the oscilloscope) becomes SynthOutput, and Output 0 (the speaker and diagnostic mix after reverb) becomes OutputStageOutput. In v155 they are called "Output 0" and "Output 1" in comments and are addressed by index (outputs[0], outputs[1], setGraph(audio,worklet,1)), with variables such as preEffectsLeft/preEffectsRight.
79. Structure the code to ensure future output-stage effects come after the scope tap (SynthOutput), so the scope always shows the signal before any output-stage effect. Note: possibly allow future effects to be before or after scope.

## Next batch — swipe navigation
81. Make Output last in swipe navigation between screens. v131 has no swipe navigation. Unverified claim moved from CHANGELOG.md (v131): "Output is last in … swipe navigation". Note: a global mobile usability review is needed, since most dev has been done on desktop.

## Next batch — list panel actions at small sizes
82. Keep list panel actions inside the panel at every size the panel allows. In v129, with the step panel resized to 400 px, both of its lists collapse and its add-group button lies outside the panel, below its bottom edge. Unverified claim moved from CHANGELOG.md (v129): "actions … track the panel bottom". Note: the list component generally required continued refinement.

## Next batch — Frequency Offset wording
83. Finish renaming the center-frequency control Frequency Offset in accessible and tooltip text. In v127 the source buttons' accessible label still says "select center frequency", and the Add oscillator button's tooltip says "standard center frequency".


## Pending enhancements

The full list is in `PENDING.md`.

### Libraries, projects and storage
117. Dead code to confirm (src/js/app.mjs, clearSequenceEnvelopeEdits): The app's own sequenceEnvelopeEdits map, which the same function clears, also appears never to be filled. I haven't confirmed that one yet.

## Matrix
15. Add oscillator/LFO while playing without discontinuity if practical; never require manual stop or tail wait; remove outdated warning. Verify add-menu is never disabled except actual resource limit.

## Seq
16. Random sequence button; clarify sequence randomization parameters before implementation.

## GUI
13. v131: isolated named-step edit sessions; unsaved edits are transient audio previews only, discard on return with confirmation; Save overwrites the original shared name, Save As assigns only the edited step, buffered Current is preserved.
