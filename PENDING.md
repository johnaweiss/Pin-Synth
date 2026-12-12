# Approved pending work after v138

## v140 JSON vs. v142 MessagePack — completed comparison (December 8, 2026)

| Operation, median durable ms | 5+5 v140 | 5+5 v142 | 10+10 v140 | 10+10 v142 |
|---|---:|---:|---:|---:|
| Import | 616 | 520 | 1221 | 1009 |
| Activate project | 744 | 472 | 1441 | 958 |
| Save unchanged | 685 | 281 | 1235 | 497 |
| Export | 739 | 27 | 1114 | 45 |
| Open Sequencer | 58 | 86 | 78 | 98 |
| Open Synthesizer | 86 | 65 | 140 | 208 |
| Open patch list | 26 | 26 | 36 | 41 |
| Select pin | 27 | 24 | 42 | 41 |
| Edit pin volume | 41 | 27 | 69 | 39 |
| Save modified patch | 1524 | 245 | 2868 | 494 |
| Save modified project | 616 | 262 | 1307 | 598 |
| Switch to Demo | 571 | 40 | 1177 | 61 |
| Switch back | 750 | 490 | 1508 | 894 |

## Batch 3 — matrix and sequencer
14. Confirm random pitch and random order independence only if requested; v123 exposes the existing mutually exclusive random-pitch playback mode as a two-state button.
15. Add oscillator/LFO while playing without discontinuity if practical; never require manual stop or tail wait; remove outdated warning. Verify add-menu is never disabled except actual resource limit.
16. Random sequence button; clarify sequence randomization parameters before implementation.

## Batch 4 — DSP
19. DC-offset-patch.json investigation: supplied v125 patch specifies OSC 1 (203 Hz) frequency-envelope start at zero with 38.6 s delay. Raw replay at 48 kHz/1× held OSC 1 phase at zero during that interval. v126 import normalization (10-octave maximum span) raises its start ratio to 2/1024, giving unmodulated 0.396484 Hz. Offline 65 s replay with saved wet .46 at 1×: at 18–19 s, L mean +0.1615 FS, min +0.0642, max +0.2448; OSC 1 phase advanced at 0–0.5301 Hz and its instantaneous frequency was zero at 42.1% of sampled block boundaries. Dry 4× replay at same second: mean +0.2734, min +0.2141, max +0.3302, zero at 44% of block boundaries. Dry output after 39 s has near-zero one-second averages. Removing OSC 1 FM eliminates zero-frequency stalls but still yields one-sided seconds due to the sub-Hz envelope. Isolating OSC 1 OUT reproduces the bias. This establishes very-low-frequency phase motion plus intermittent phase holds, not a proven permanent DC offset. Determine appropriate zero-frequency and DC handling at the source in the DSP batch; do not mask or alter legitimate low-frequency content with an unapproved output filter.
20. Continue the interacting modulation/feedback investigation of both supplied static cases; isolate combinations of simultaneous routes and compare numerical reference replay, including per-source envelope and modulation contributions. Do not infer a math error from harmonic energy alone.
21. Second supplied static case (Orbit-3T26XNEW229L3, export v123): 11 modulation pins to OSC 2, all at 0.48. At 48 kHz, 24-second matrix render at 1× and 4× with saved wet 0.46 and envelopes enabled: no output clipping or reported render gaps. Offline ablations: dry high-frequency (>5 kHz) spectral energy 5.29% / 5.86% (1× / 4×), 0.12% / 0.11% with all 11 modulation pins removed. No single-pin deletion eliminated it. Keeping only four OSC 2 self-feedback routes yielded 1.48% / 1.89%; only PWM inputs yielded 6.31% / 8.05%. The 4× removal of OSC 3 Square → OSC 2 Amp reduced 5.86% to 3.75%. The current evidence implicates interaction of modulation inputs, not clipping or reverb, but an actual device capture and numerical replay are still necessary to distinguish expected harmonics from bad DSP math. Preserve supplied patch as test input; do not silently change it. Original gain ratios before the old slider flattened them cannot be reconstructed.
22. Supplied static case: v123 isolated the dominant upper-frequency content to OSC 3 Square → OSC 2 Amp (route 8:5) by replaying both supplied files at 48 kHz, each DSP factor, and with/without that single route. No DAC clipping observed offline. Compare actual device diagnostic and global envelope/DSP settings before attributing the reported extreme static to a numerical defect; retain original patch and algorithm for future comparison.
23. Retest the three retained feedback-math prototypes with matched inputs and deterministic captures before replacing DSP calculations.
24. Trace clicks and distortion at each signal-chain point; compare expected numeric samples with actual samples, distinguish legitimate modulation spikes, clipping and scheduling/underruns. Compare the same patch with identical volume and each DSP factor. Benchmark diagnostic overhead, using light/heavy/off and matched output; test long playback with diagnostics off.

## Next batch — global Frequency Offset
25. Set the global Frequency Offset slider range to 0.1%–400%, with exactly 100% at the halfway position. Preserve patch ownership and the 20 Hz effective audio center floor; FM and frequency envelopes can still go below the floor.

## Pending device comparison — scope frame ghosting
26. v149 provides Direct (already display-synced), Double buffer, Clear then paint, Reset and opaque paint with matched fixed 960×300 backing and FPS selector. Native Canvas pixels verified; physical monitor/Chrome compositor and recording ghosting need device tests. Keep temporary diagnostics until analyzed. Do not assume a real display improvement from raster tests alone.

## Next batch — sequence transport ownership and editing
27. Verify BPM, play direction/order, master pitch offset, and loop/once are sequence-owned across saving, loading, importing, project switching, undo, and deferred rendering of the Sequencer console. Use sequences with intentionally different values and compare actual transport as well as displayed controls. The supplied Scope tests project explicitly stores 3 BPM, Forward, 0 semitones, Once in both the saved sequence and workspace; screenshot shows those expected numeric/order values. User reports possible retention of previous BPM; investigate rather than presume a defect. Current restoreSequenceArrangement falls back to preceding tempo/masterPitch if either field is missing; require current-format complete sequence performance data rather than carrying another sequence's values forward. No backwards-compatibility machinery.
28. Sequencer Add button: make it a dropdown with "Row" and "Step". Step inserts immediately after the selected step; Row inserts immediately after the row containing the selected step. Reuse the shared dropdown component and existing insertion/undo/transport remapping logic. Verify no-selection behavior with user before implementation if not already defined.
29. Sequencer drag insertion bug (video 20261208-1909-35.1454812.mp4): exactly one canonical insertion boundary and indicator between adjacent steps, with no pointer dead zone in the gutter. The inter-step gutter and adjacent insertion-edge regions must identify the identical insertion index and marker position; the step body is a replacement target. Current stepDragTarget returns separate before/after edge anchors for the same index, and pointerDragTarget returns null when elementFromPoint hits the gutter rather than a card. Fix both pointer and native drag/drop paths, including row boundaries, scroll during drag, and both move and copy gestures. Test releasing anywhere within the gap and crossing it without disappearing/jumping indicators. Do not introduce extra insertion slots.
30. Make insertion marker before the first sequence step fully visible and the same thickness as interior markers. Account for scroll-container clipping; test first/last, row edges and interior gaps.
31. Drag semantics (clarified by user): ordinary drag moves; Ctrl-drag (Cmd on Mac) copies, preserving originals. Pointer placement alone selects insert versus replace: drop on a step body to replace, drop between steps to insert. All four combinations supported, including move-replace (remove moved source items and replace destination items without losing unrelated steps). No Shift modifier required for drag/drop. Show distinct replacement highlight or single canonical insertion indicator and update drag help and regression tests. No change to non-drag keyboard shortcuts requested.
32. Preserve the existing distinct replacement highlight and insertion marker. Distinguish copy from move by showing a small "+" beside the pointer during Ctrl/Cmd-drag (both insertion and replacement); remove "+" when modifier is released, with no drag restart. No plus for move; ensure native and pointer-driven drag reflect the same operation.

## Next batch — static markup
33. Audit all HTML generation in the app; move invariant markup to static HTML (including fixed shared popup chrome, using static reusable templates where needed). Keep genuinely dynamic content/structure dynamic, e.g. variable matrix instrument counts, sequence steps and list membership. Reuse existing shared CSS, behavior and components; do not copy/paste divergent variants. Avoid generating immutable presentation at app startup.
34. Sequencer transport order: Loop/Once, Stop, Next step, Play/Pause. Add a next-step (next-frame) icon matching the existing shared transport CSS; clicking advances one step in the active sequence order and preserves the current play/pause state. Do not automatically start or pause playback as part of advancing. Clarify stopped-state/end-of-once behavior if needed.

## Next batch — project import conflicts
35. Reimporting a project with an existing name must present the same shared Overwrite / Create New / Cancel import-conflict dialog as patch and sequence imports, including case-insensitive matches. Current project-file handler silently allocates a fresh name on collision and appends a duplicate. Overwrite only the matching project after explicit choice; Create New preserves the original and assigns a unique name; Cancel leaves everything unchanged. Resolve before reserving names or persisting. Handle active-project overwrite by restoring the imported workspace without accidentally resaving the outgoing workspace over it; respect full project history/data, atomic storage and independent user preferences. Test all three choices for active and inactive projects, including multi-project import.
36. Consolidate patch, sequence and project library management into one shared parameterized component and operation code, built on the existing Power List rather than creating a second list system. Audit all three implementations and centralize common list/selection/search/rename/duplicate/delete/import/export/conflict-handling and applicable Save/Save As behavior. Shared code must own the common action flow and confirmation/conflict decisions; per-kind arguments/adapters should supply only real differences (record validation, storage, references, active working state, naming and payload format). Do not reimplement the same import conflict flow in project-specific code. Preserve project isolation, reference updates, undo and persistence, and test every common behavior across all three kinds.

## Next batch — random patch optimization and matrix pin actions
37. Add a deterministic sound-preserving optimization pass to newly generated Random Patch results only. Investigate reuse of multiple waveform outputs from one oscillator when effective center frequency, initial phase, frequency envelope, input routing/AM/FM/PWM/sync, feedback dependencies and timing are demonstrably equivalent; equal center frequency alone is insufficient. Preserve separate pin gains, pans, envelopes, modulation targets, topology/capacity requirements and intended waveform/phase relationships. Find other provably safe optimizations (e.g. redundant/dead routes or source work with no path to an audible output), verify with numerical waveform/DSP comparisons and quantify CPU savings; do not change manually built/saved patches, introduce artistic changes, or silently prune feedback paths. Avoid extra hot-path DSP work.
38. Move matrix pin-operation controls into the unused left part of the matrix stats/header row above source/oscillator headers, including the pin removal action. Rename that action "Delete"; preserve context/selection-dependent behavior and use the existing shared button components. Retain connection count/legend on the right and responsive wrapping.

## v149 — truthful live scope, trigger correction, fixture and temporary diagnostics
39. Output fixed at 960×300 backing while visible, removed resolution preference/selector, FPS 3–24 unchanged (11 FPS highlight explicitly deferred). Reordered controls and Freeze immediately above scope; playback readout only step/patch with no transport-state labels. Suppressed normal stop-acknowledgment in Output; kept in Settings and diagnostic capture. Temporary readouts show draw time, deadline lateness, missed updates, audio context time, actual window and latest window sample extrema/means, trigger method/fractional offset and window-end lag. No DC subtraction or fake samples.
40. Frame presentation selector includes Direct (existing display-synced rAF), Double buffer, Clear then paint, Reset and opaque paint. All use the same rAF cadence and real scope engines. Native Canvas pixel checks verify identical complete target frames after different preceding frames for all 12 combinations. Physical compositor/display/recording ghosting remains unverified; user device comparison needed. Browser integration could not launch because /usr/lib/chromium/chromium missing.
41. Modulation investigation: offline diagnostic copies (not edits to user patches) show real mean change from removing self-FM on step 14 (−0.125 → +0.0024) and step 18 R (−0.0485 → +0.0024 over 42 seconds). At the exact zero blocks no nonzero raw oscillator outputs were observed. Step 21 R remains genuinely biased (+0.3405 over 8 seconds); disabling PWM routes yields +0.0720, disabling AM yields +0.0996. These are modulation-created waveforms, not stale traces or clipping defects; need separate modulation math investigation if unintended. No high-pass/DC subtraction or DSP waveform changes in this update. Step 16 dense fast PWM still limited by visible samples per pixel; narrow the time window for individual cycles.

## Future batch — native Pin Synth file extensions
42. Export MessagePack patch archives with .pinpat, sequence archives with .pinseq, and project archives with .pinprj. Use the correct extension on all corresponding export/save-to-disk paths, including built-in downloadable fixtures when regenerated. This is an extension/selection/validation change, not a new serialization codec.
43. Shared import logic must enforce the extension for the requested archive kind (including drag/drop and any alternate import path) and the file picker must filter to that extension; multi-kind pickers if any route only the three valid extensions. Validate decoded archive kind too; a renamed wrong-content file must not be accepted. Keep collision and confirmation flows shared. No legacy extension handling or migration; this change alone does not require purging in-browser stored data.

## Future batch — Output transport
44. Remove the separate Stop Output button (leave Sequencer transport controls).
45. Shared transport/header batch: common static HTML/CSS and logic for logo and transport on consoles with Play. Add Play dropdown Patch | Sequence, label the assigned mode under controls; starts in editor assign that editor's mode. Changing assignment alone must not interrupt currently audible playback; controls reflect assigned mode's actual stopped/paused/playing state. Pressing Play starts/resumes assigned mode and stops other mode. Patch is current patch only. Sequence-only controls Loop/Once, Stop, Next Step, Play/Pause in that order on Output and Sequencer.
46. Selected steps restrict sequence playback to those steps; Loop/Once retains its function. No selection plays full sequence. Reconcile existing checked-row playback without changing ordinary editing operations.

## Future batch — Matrix interface controls
47. Move existing Pin | Source | Master | All | Random envelope scope segmented control to top of controls panel, replacing changing controls heading; retain Envelopes heading.

## Future batch — DSP settings
48. Configurable panning center attenuation in Settings, default 3.01 dB (current mathematical half-power center ~3.0103 dB). Preserve hard-pan full amplitude.
49. Soft clipping: narrowly round the sharp clipping corners with extremely simple low-code math; preserve unchanged waveform below transition; no tanh or global compression. Inspect existing quadratic knee before changes.

## Next batch — patch save
50. Investigate Glob patch showing unsaved immediately after clicking Save; verify stored content, normalized equality/dirty indicator, and reload.

## Scope diagnostic follow-up
51. User's Glob patch has center-panned sine with LFO FM. Offline v149 replay at 1/2/4/8x: both channel extrema +/-0.707107 with zero stereo difference. 2234 video shows plot bottom cut by viewport, inferred ~21 hidden screen pixels; asymmetry consistent with centered panning waveform. Ask user to scroll down to expose full plot and diagnostic footer; no DC fix justified by this evidence.

## v150 — scope presentation and cycle controls
53. Future envelope-interface batch: remove the redundant "Bypassed · check Enabled" caption; retain Enabled checkbox behavior.
54. Future DSP settings: Panning center attenuation also has enable/disable control, disabled means no center attenuation (normal pan still works).

## v151 — scope diagnostic layout and trace width
55. Recording 20261208-2306-30.1671446.mp4 shows a 22 screen-pixel transient shift at 6.333 s and 25.267 s: the footer's long two-line channel diagnostic temporarily becomes one line when the new analyser reports flat zero input. Keep timing, caption and channel diagnostics at stable heights; overflow remains scrollable. Reserve stable Black duration value space, including its full-black indicator.

## v152 — audio startup version hotfix
58. All 184 existing regression checks, 274 component checks, 144 waveform-coordinate checks, 159 raster checks, 270 cadence comparisons and Output transport pass. No audio DSP or scope scheduling changes. Actual device playback still needs verification.

## v153 — thicker scope traces
59. Extend the existing Trace width options with 3×, 3.5×, 4×, 4.5× and 5× (7.5 backing pixels). Preserve the default and all existing options; the three independent renderers reserve only the additional vertical padding required to fit strokes wider than 4 pixels. No change to measured samples, ranges, triggering, time coordinates, or scheduling.

## v153 — higher refresh targets, separate black overlay, trace brightness
60. Add refresh-rate targets through 240 FPS (retain all 3–24 choices). Actual waveform rate remains limited by browser/display callbacks and workload; no invented intermediate frames.

## v154 — restored scope resolution and shorter black duration
62. Restore the Output oscilloscope resolution picker for all three independent implementations. Keep 960×300 as the default, with Native resolution available. The previously explicitly removed 320×150 and 1920×600 options remain excluded unless the user requests their return. Store selection as a user preference; apply equally to all implementations, preserving waveform fidelity and stable layout.
63. Change Black duration's minimum from one estimated display refresh to zero, with the existing slider spanning 0–100% of the selected trace period (0 = no black, 100 = continuous black; intermediate values retain sub-refresh requested timing). At 240 target FPS the full period is only 4.1667 ms. Both black methods retain waveform scheduling priority; actual visible blank and trace intervals remain constrained by the display/compositor cadence. Show requested duration accurately, including sub-millisecond values, without claiming physical display timing.

## Next batch — project rename
67. Renaming a project must not recapture the entire project when only its name changed. Currently (v155 renameProject) a rename captures the active project's working session and re-encodes and rewrites the project's entire OPFS file, because the name is stored inside the file. Eliminate this unnecessary capture.
68. Persist the project name with its full project file without reading or writing the entire file, e.g. as metadata or another externally editable property. Consider whether the file name and the project name can be identical, removing the need for separate project-name storage.

## Next batch — project change tracking
69. Investigate replacing the save/switch snapshot copy and deep comparison of the working patch and sequence with a "changed since last save" flag set by each edit, which would remove both. Consider crash recovery.

## Next batch — pre-release update purge notice
70. Include a pre-release message in the update confirmation dialog which states the number of patches, projects and sequences which are going to be purged. Don't mention any that are zero.

## Next batch — rebuild and rerun codec benchmark
71. Rebuild and rerun the v141 codec benchmark, including the cbor-x 1.6.9 download from npm. Unverified claims moved from CHANGELOG.md (v141): "MessagePack (msgpackr 2.1.4) and CBOR (cbor-x 1.6.9), record-aware modes, against JSON. Tested real shipped Demo data plus generated fixtures based on actual patch/sequence/undo structures. Node v24 and Chromium 158.0.8127.0 headless, no native codec acceleration, standalone records with fresh decoders. All data round-tripped exactly for fixtures. Large fixture ... size: ... MessagePack 5,158,356 B (-80.9%); CBOR 6,227,365 B (-76.9%). Chromium medians of 5 independent operations (encode / OPFS write / OPFS read / decode, ms): JSON 159.5 / 65.2 / 14.6 / 84.2; MessagePack 113.1 / 15.3 / 4.8 / 56.5; CBOR 146.6 / 23.1 / 5.4 / 62.8. Codec-only Node patch export: 84.9% smaller with MessagePack; sequence export: 76.5% smaller. Not a measurement of IndexedDB's prior native object representation or user's own device."

## Next batch — Delete steps visibility
72. Make Delete steps visible whenever steps are selected. Its button sits in the row-actions area, which is shown only when a sequencer row is selected, so selecting steps alone leaves it hidden (found in v148; the same rule is still in v155 code). Unverified claim moved from CHANGELOG.md (v148): "Delete steps appears for selected steps".

## Next batch — soft clipping (v145 review)
73. Determine if soft-clip knee is linear, round, or other.
74. Add red clip light to output screen, light whenever soft-knee is activated.
75. Add disable soft clip button to output screen.
76. Review Boosted-step Clip OFF bypasses the knee.
77. Unverified claim moved from CHANGELOG.md (v145): "the native-rate safety clamp still bounds any over-range samples". The word "still" describes the clamp as already existing, but v145 added it; before v145, over-range samples were bounded only at the final output. Question for owner: correct the CHANGELOG.md wording to say v145 added the native-rate safety clamp?

## Next batch — engine output names and output-stage order
78. Rename the audio engine's two outputs in code: Output 1 (the dry observation output feeding the oscilloscope) becomes SynthOutput, and Output 0 (the speaker and diagnostic mix after reverb) becomes OutputStageOutput. In v155 they are called "Output 0" and "Output 1" in comments and are addressed by index (outputs[0], outputs[1], setGraph(audio,worklet,1)), with variables such as preEffectsLeft/preEffectsRight.
79. Structure the code to ensure future output-stage effects come after the scope tap (SynthOutput), so the scope always shows the signal before any output-stage effect.

## Next batch — main menu resize
80. When the main menu is resized shorter than its content, make the inner content scroll and keep both grips visible. Found in v138: the content is clipped with no scrolling, and the bottom grip is pushed out of the menu and hidden. Unverified claims moved from CHANGELOG.md (v138): "inner content scrolls" and "grips stay visible".

## Next batch — swipe navigation
81. Make Output last in swipe navigation between screens. v131 has no swipe navigation. Unverified claim moved from CHANGELOG.md (v131): "Output is last in … swipe navigation".

## Next batch — list panel actions at small sizes
82. Keep list panel actions inside the panel at every size the panel allows. In v129, with the step panel resized to 400 px, both of its lists collapse and its add-group button lies outside the panel, below its bottom edge. Unverified claim moved from CHANGELOG.md (v129): "actions … track the panel bottom".

## Next batch — Frequency Offset wording
83. Finish renaming the center-frequency control Frequency Offset in accessible and tooltip text. In v127 the source buttons' accessible label still says "select center frequency", and the Add oscillator button's tooltip says "standard center frequency".


## Known bugs and issues

### Confirmed defects
84. **Delete steps hidden:** Delete steps doesn't appear when only steps are selected. A sequencer row must also be selected.
85. **Drag insertion between steps:** the gap between steps has a dead zone, and its two edges give two different insertion markers for the same position.
86. **First insertion marker:** the marker before the first step is clipped and thinner than the others.
87. **Duplicate project on reimport:** reimporting a project with an existing name silently creates a duplicate, instead of offering Overwrite / Create New / Cancel.
88. **Project rename:** renaming a project rewrites the whole project file.

### Reported, not yet reproduced
89. A patch ("Glob") shows unsaved immediately after Save.
90. A sequence may keep the previous sequence's BPM. The code falls back to the preceding tempo and master pitch when either field is missing.
91. **Clicks and static with dense modulation:** offline analysis attributes them to interacting modulation routes, such as audio-rate PWM, not to clipping. A device capture is still needed.
93. **Windows recorder error:** unresolved, and not reproducible without the device.

### Not yet verified on a real device
94. Scope frame ghosting, the black overlay timing and the high-FPS behavior (v149–v155) were tested only in headless raster tests.

## Pending enhancements

The full list is in `PENDING.md`.

### Sequencer
96. Add dropdown with Row and Step.
97. Drag: plain drag moves and Ctrl/Cmd-drag copies; dropping on a step replaces it and dropping between steps inserts. Show a "+" beside the pointer while copying.
98. Transport order Loop/Once, Stop, Next step, Play/Pause, with a new Next step control.
99. Random Sequence.
100. Make BPM, order, master pitch and loop fully sequence-owned.

### Synthesizer and DSP
101. Global Frequency Offset range of 0.1%–400%, with 100% at the midpoint.
102. Add oscillators and LFOs while playing, without stopping audio.
103. Deterministic, sound-preserving optimization of new Random Patch results.
104. Move pin actions into the matrix header row, renamed Delete.
105. Configurable pan-center attenuation, which can be turned off. Simple soft-clip corner rounding.
106. Continue the modulation click/static and feedback-math investigations with deterministic captures.

### Output and interface
107. Shared transport header with a Play dropdown (Patch | Sequence). Selected steps restrict playback.
108. Remove the separate Output Stop button.
109. Move invariant markup into static HTML.
110. Move the envelope-scope selector to the top of the controls panel. Remove the "Bypassed · check Enabled" caption.

### Libraries, projects and storage
111. One shared library component for patches, sequences and projects, including the import-conflict dialog for projects.
112. Native file extensions `.pinpat`, `.pinseq` and `.pinprj`, enforced on import.
113. Rename a project without rewriting its file.
114. A "changed since last save" flag instead of snapshot comparison, with crash recovery considered.
115. A pre-release update notice that counts the patches, projects and sequences to be purged.
116. Rebuild and rerun the v141 codec benchmark.
117. Dead code to confirm (src/js/app.mjs, clearSequenceEnvelopeEdits): The app's own sequenceEnvelopeEdits map, which the same function clears, also appears never to be filled. I haven't confirmed that one yet.
118. Continue centralized GUI styling/code sharing audit (outside the completed shared transport icons and sequencer slider row): eliminate obsolete static JS-authored presentation and consolidate duplicated CSS. Functional drag/resize geometry remains dynamic.

## Matrix
119. add oscillators/LFOs while playing;

## Seq
120. Random Sequence;

## GUI
13. v131: isolated named-step edit sessions; unsaved edits are transient audio previews only, discard on return with confirmation; Save overwrites the original shared name, Save As assigns only the edited step, buffered Current is preserved.
