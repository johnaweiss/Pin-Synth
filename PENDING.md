# Approved pending work after v138

Standing preferences: spell out visible labels unless space prevents it; accumulate small changes into batches; retain new-format saved data through every future update.

## Deferred work (v147)
- Deferred by user: interface/static HTML cleanup (main-menu layout required universal; fixed HTML, shared CSS/behavior); Bluetooth until user captures Light diagnostic during loss; add oscillators/LFOs while playing; Random Sequence; modulation-related click and distortion investigations.

## Pending — matrix and sequencer
- Pending: Modulation pin glows deferred until the cost is measured.

## Next batch — global Frequency Offset
- Set the global Frequency Offset slider range to 0.1%–400%, with exactly 100% at the halfway position. Preserve patch ownership and the 20 Hz effective audio center floor; FM and frequency envelopes can still go below the floor.

## Pending device comparison — scope frame ghosting
- v149 provides Direct (already display-synced), Double buffer, Clear then paint, Reset and opaque paint with matched fixed 960×300 backing and FPS selector. Native Canvas pixels verified; physical monitor/Chrome compositor and recording ghosting need device tests. Keep temporary diagnostics until analyzed. Do not assume a real display improvement from raster tests alone.

## Next batch — sequence transport ownership and editing
- Verify BPM, play direction/order, master pitch offset, and loop/once are sequence-owned across saving, loading, importing, project switching, undo, and deferred rendering of the Sequencer console. Use sequences with intentionally different values and compare actual transport as well as displayed controls. The supplied Scope tests project explicitly stores 3 BPM, Forward, 0 semitones, Once in both the saved sequence and workspace; screenshot shows those expected numeric/order values. User reports possible retention of previous BPM; investigate rather than presume a defect. Current restoreSequenceArrangement falls back to preceding tempo/masterPitch if either field is missing; require current-format complete sequence performance data rather than carrying another sequence's values forward. No backwards-compatibility machinery.
- Sequencer Add button: make it a dropdown with "Row" and "Step". Step inserts immediately after the selected step; Row inserts immediately after the row containing the selected step. Reuse the shared dropdown component and existing insertion/undo/transport remapping logic. Verify no-selection behavior with user before implementation if not already defined.
- Sequencer drag insertion bug (video 20261208-1909-35.1454812.mp4): exactly one canonical insertion boundary and indicator between adjacent steps, with no pointer dead zone in the gutter. The inter-step gutter and adjacent insertion-edge regions must identify the identical insertion index and marker position; the step body is a replacement target. Current stepDragTarget returns separate before/after edge anchors for the same index, and pointerDragTarget returns null when elementFromPoint hits the gutter rather than a card. Fix both pointer and native drag/drop paths, including row boundaries, scroll during drag, and both move and copy gestures. Test releasing anywhere within the gap and crossing it without disappearing/jumping indicators. Do not introduce extra insertion slots.
- Make insertion marker before the first sequence step fully visible and the same thickness as interior markers. Account for scroll-container clipping; test first/last, row edges and interior gaps.
- Drag semantics (clarified by user): ordinary drag moves; Ctrl-drag (Cmd on Mac) copies, preserving originals. Pointer placement alone selects insert versus replace: drop on a step body to replace, drop between steps to insert. All four combinations supported, including move-replace (remove moved source items and replace destination items without losing unrelated steps). No Shift modifier required for drag/drop. Show distinct replacement highlight or single canonical insertion indicator and update drag help and regression tests. No change to non-drag keyboard shortcuts requested.
- Preserve the existing distinct replacement highlight and insertion marker. Distinguish copy from move by showing a small "+" beside the pointer during Ctrl/Cmd-drag (both insertion and replacement); remove "+" when modifier is released, with no drag restart. No plus for move; ensure native and pointer-driven drag reflect the same operation.

## Next batch — static markup
- Audit all HTML generation in the app; move invariant markup to static HTML (including fixed shared popup chrome, using static reusable templates where needed). Keep genuinely dynamic content/structure dynamic, e.g. variable matrix instrument counts, sequence steps and list membership. Reuse existing shared CSS, behavior and components; do not copy/paste divergent variants. Avoid generating immutable presentation at app startup.
- Sequencer transport order: Loop/Once, Stop, Next step, Play/Pause. Add a next-step (next-frame) icon matching the existing shared transport CSS; clicking advances one step in the active sequence order and preserves the current play/pause state. Do not automatically start or pause playback as part of advancing. Clarify stopped-state/end-of-once behavior if needed.

## Next batch — project import conflicts
- Reimporting a project with an existing name must present the same shared Overwrite / Create New / Cancel import-conflict dialog as patch and sequence imports, including case-insensitive matches. Current project-file handler silently allocates a fresh name on collision and appends a duplicate. Overwrite only the matching project after explicit choice; Create New preserves the original and assigns a unique name; Cancel leaves everything unchanged. Resolve before reserving names or persisting. Handle active-project overwrite by restoring the imported workspace without accidentally resaving the outgoing workspace over it; respect full project history/data, atomic storage and independent user preferences. Test all three choices for active and inactive projects, including multi-project import.
- Consolidate patch, sequence and project library management into one shared parameterized component and operation code, built on the existing Power List rather than creating a second list system. Audit all three implementations and centralize common list/selection/search/rename/duplicate/delete/import/export/conflict-handling and applicable Save/Save As behavior. Shared code must own the common action flow and confirmation/conflict decisions; per-kind arguments/adapters should supply only real differences (record validation, storage, references, active working state, naming and payload format). Do not reimplement the same import conflict flow in project-specific code. Preserve project isolation, reference updates, undo and persistence, and test every common behavior across all three kinds.

## Next batch — random patch optimization and matrix pin actions
- Add a deterministic sound-preserving optimization pass to newly generated Random Patch results only. Investigate reuse of multiple waveform outputs from one oscillator when effective center frequency, initial phase, frequency envelope, input routing/AM/FM/PWM/sync, feedback dependencies and timing are demonstrably equivalent; equal center frequency alone is insufficient. Preserve separate pin gains, pans, envelopes, modulation targets, topology/capacity requirements and intended waveform/phase relationships. Find other provably safe optimizations (e.g. redundant/dead routes or source work with no path to an audible output), verify with numerical waveform/DSP comparisons and quantify CPU savings; do not change manually built/saved patches, introduce artistic changes, or silently prune feedback paths. Avoid extra hot-path DSP work.
- Move matrix pin-operation controls into the unused left part of the matrix stats/header row above source/oscillator headers, including the pin removal action. Rename that action "Delete"; preserve context/selection-dependent behavior and use the existing shared button components. Retain connection count/legend on the right and responsive wrapping.

## Future batch — native Pin Synth file extensions
- Export MessagePack patch archives with .pinpat, sequence archives with .pinseq, and project archives with .pinprj. Use the correct extension on all corresponding export/save-to-disk paths, including built-in downloadable fixtures when regenerated. This is an extension/selection/validation change, not a new serialization codec.
- Shared import logic must enforce the extension for the requested archive kind (including drag/drop and any alternate import path) and the file picker must filter to that extension; multi-kind pickers if any route only the three valid extensions. Validate decoded archive kind too; a renamed wrong-content file must not be accepted. Keep collision and confirmation flows shared. No legacy extension handling or migration; this change alone does not require purging in-browser stored data.

## Future batch — Output transport
- Remove the separate Stop Output button (leave Sequencer transport controls).
- Shared transport/header batch: common static HTML/CSS and logic for logo and transport on consoles with Play. Add Play dropdown Patch | Sequence, label the assigned mode under controls; starts in editor assign that editor's mode. Changing assignment alone must not interrupt currently audible playback; controls reflect assigned mode's actual stopped/paused/playing state. Pressing Play starts/resumes assigned mode and stops other mode. Patch is current patch only. Sequence-only controls Loop/Once, Stop, Next Step, Play/Pause in that order on Output and Sequencer.
- Selected steps restrict sequence playback to those steps; Loop/Once retains its function. No selection plays full sequence. Reconcile existing checked-row playback without changing ordinary editing operations.

## Future batch — interface controls
- Move existing Pin | Source | Master | All | Random envelope scope segmented control to top of controls panel, replacing changing controls heading; retain Envelopes heading.
- Future envelope-interface batch: remove the redundant "Bypassed · check Enabled" caption; retain Enabled checkbox behavior.

## Future batch — DSP settings
- Configurable panning center attenuation in Settings, default 3.01 dB (current mathematical half-power center ~3.0103 dB). Preserve hard-pan full amplitude.
- Soft clipping: narrowly round the sharp clipping corners with extremely simple low-code math; preserve unchanged waveform below transition; no tanh or global compression. Inspect existing quadratic knee before changes.
- Future DSP settings: Panning center attenuation also has enable/disable control, disabled means no center attenuation (normal pan still works).

## Next batch — patch save
- Investigate Glob patch showing unsaved immediately after clicking Save; verify stored content, normalized equality/dirty indicator, and reload.
