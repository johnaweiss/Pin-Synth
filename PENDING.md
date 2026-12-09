# Approved pending work after v138

Standing preferences: spell out visible labels unless space prevents it; accumulate small changes into batches; retain new-format saved data through every future update.

## v148 — small transport and interface update

- Component, app regression, patch recall, naming, scope fidelity and new output transport state regressions pass. Physical browser visual test unavailable (Chromium executable missing). No DSP or storage schema changes beyond version metadata; no data purge. Larger drag/drop, frequency offset, scope ghosting and static markup batches remain queued.

## v147 — independent capped scopes, data ownership, source zero-frequency fix

- Oscillators and LFOs produce exact zero at zero instantaneous frequency, including feedback reconstruction, without changing phase, filtering legitimate sub-Hz signals, or adding a DC blocker. Tested at 1×/2×/4×/8×: exact source and outgoing route zero, resumed oscillation, FM and feedback stalls, sub-Hz preservation, patch/sequence offset and independent output level/reverb. Original DC-offset-patch.json normalized as in current app, 42 s dry replay: v146→v147 left mean at 18–19 s 0.244118→0.150645 FS (1×), 0.280922→0.160195 FS (4×); nonzero source outputs at sampled stalled points 748/748→0/735 and 791/791→0/782 respectively. Remaining one-sided low-frequency activity not removed. Full details tests/benchmarks/dc-v146-v147.jsonl. Windows recorder error not reproducible without Windows/device capture; Light diagnostic records AudioContext state events and independent output settings. No speculative device fix.
- Deferred by user: interface/static HTML cleanup (main-menu layout required universal; fixed HTML, shared CSS/behavior); Bluetooth until user captures Light diagnostic during loss; add oscillators/LFOs while playing; Random Sequence; modulation-related click and distortion investigations.

## v144 — scope resolution and dry tap

- Restored independent implementations: Current owns the existing ordered min/max renderer and its own stereo analyser/trigger/range/hold code; Vanilla owns the original full-sample Canvas drawing loop and separately implemented forward adaptive trigger, range, sampling and hold; Mathiasvr owns its actual upstream-style alternate-record drawing loop (all samples at sparse zoom), native analyser objects and independent trigger/range/hold code. Console settings and benchmark deadline policy only are shared. Switching modes releases the previous scope and creates only one replacement observation branch, with no audible graph changes. Dense Mathiasvr omission is explicitly indicated; no invented sample points. User's new recording showed intermittent visible waveform holds at 3 FPS and no permanent halfway audio loss in that recording; the earlier Windows recorder error is unresolved. No claim of physical audio-device or Bluetooth fix.

## v143 — oscilloscope batch (tested; publication requested)

- No codec/storage format reset or migration. Keep all three modes for user to compare; do not remove without approval.

## Bluetooth playback investigation

- User reports Bose SoundLink remains powered on, and the PC still reports it connected, but sequence audio stops reaching the speaker. Toggling PC Bluetooth off and back on restores speaker audio. Ordinary music playback through this Bose for years has not shown this problem. This is loss of audio with an apparently connected device, not confirmed Bluetooth link loss or speaker auto-off.
- Investigate the device audio route/stream, browser AudioContext state, audio rendering and sustained output; capture a Light diagnostic spanning the loss. Compare timestamped native destination input PCM, device counters (if exposed), context state and recovery events. The diagnostic cannot prove hardware/DAC/Bluetooth output. No evidence yet for silence detection or a specific OS/driver bug; do not inject a silent/inaudible keep-alive signal or change DSP without evidence and user approval. Confirm exact Bose model, host OS/browser, elapsed time and whether playback presentation continues when sound stops.

## Batch 2 — scopes

- Comparison notes: user reports v1 original edge trigger more stable than alternatives, but L trace nearly invisible on the supplied "invisible L" patch, while both alternatives show the trace with a stair-step appearance. Offline replay of that file (65 s, 48 kHz, 1× and 4×, saved wet .46) found L peak >= .227 / .231 in each 200 ms interval and not smaller than R; the original drawing artifact was not silent audio. v126 dense renderer generated zero-length disconnected column segments, and the two other renderers quantized to 8-bit samples. v127 corrects those rendering paths; retain user feedback on trigger stability, compare again on device; no CPU benchmark claim.

## Batch 3 — matrix and sequencer

- v137 verified: live v135 right-click on OSC 1 Sine → OUT displayed Solo, Delete, Copy envelopes and Paste envelopes (disabled before copy). Added actual handler regression for viewport placement and restrictions: connected editable pins only, not empty sockets, New Random templates or pending sequence previews. Updated matrix help. User-reported missing menu not reproduced; ask for the affected patch/mode if it recurs.
- GUI/code cleanup: remove confirmed dead JavaScript, CSS and HTML. v131 removes obsolete sequence slider markup and unused toolbar/top-row selectors and no-op audition code; continue auditing runtime-generated hooks before further removal.
- Continue centralized GUI styling/code sharing audit (outside the completed shared transport icons and sequencer slider row): eliminate obsolete static JS-authored presentation and consolidate duplicated CSS. Functional drag/resize geometry remains dynamic.
- Confirm random pitch and random order independence only if requested; v123 exposes the existing mutually exclusive random-pitch playback mode as a two-state button.
- v134 completed: OUT pins glow at 10 Hz according to measured route peaks, only while Matrix plays and without extra per-sample allocations. Modulation pin glows deferred until the cost is measured.
- Add oscillator/LFO while playing without discontinuity if practical; never require manual stop or tail wait; remove outdated warning. Verify add-menu is never disabled except actual resource limit.
- Random sequence button; clarify sequence randomization parameters before implementation.
- Continue cleanup with explicit checks: remove orphaned CSS selectors for retired matrix/sequence menus; reuse list/picker and popup-shell code rather than duplicate controls. Consolidate duplicated layout rules and design tokens when safe; no extra DSP hot-path redirects.

## Batch 4 — DSP

- Bluetooth dropout reported after several minutes. Matrix playback has no intentional inactivity timer but lacks the existing sequencer AudioContext interruption/resume recovery. Capture Light diagnostic through a dropout and check context state, PCM signal level and device behavior; do not introduce an always-on signal or claim speaker standby without evidence.
- Cinder-EHZAN7WC27DXK (patch-clicks.json, v130): OSC 1 (41 Hz) PWM from OSC 5 sine (14,748 Hz, .29) and OSC 3 sine (241 Hz, .52); triangle and square feed OUT. Six-second dry replay at 48 kHz, enabled envelopes, at 1×/4×: removing PWM reduced right-channel adjacent-sample jumps exceeding 0.1 FS from 73,817/65,439 to 859/1,045; removing FM or sync did not materially reduce them. No reported render gaps. Audio-rate PWM repeatedly crosses the slow carrier phase; this explains dominant sharp transitions but does not prove every reported click is expected. No DSP changes applied.
- DC-offset-patch.json investigation: supplied v125 patch specifies OSC 1 (203 Hz) frequency-envelope start at zero with 38.6 s delay. Raw replay at 48 kHz/1× held OSC 1 phase at zero during that interval. v126 import normalization (10-octave maximum span) raises its start ratio to 2/1024, giving unmodulated 0.396484 Hz. Offline 65 s replay with saved wet .46 at 1×: at 18–19 s, L mean +0.1615 FS, min +0.0642, max +0.2448; OSC 1 phase advanced at 0–0.5301 Hz and its instantaneous frequency was zero at 42.1% of sampled block boundaries. Dry 4× replay at same second: mean +0.2734, min +0.2141, max +0.3302, zero at 44% of block boundaries. Dry output after 39 s has near-zero one-second averages. Removing OSC 1 FM eliminates zero-frequency stalls but still yields one-sided seconds due to the sub-Hz envelope. Isolating OSC 1 OUT reproduces the bias. This establishes very-low-frequency phase motion plus intermittent phase holds, not a proven permanent DC offset. Determine appropriate zero-frequency and DC handling at the source in the DSP batch; do not mask or alter legitimate low-frequency content with an unapproved output filter.
- Continue the interacting modulation/feedback investigation of both supplied static cases; isolate combinations of simultaneous routes and compare numerical reference replay, including per-source envelope and modulation contributions. Do not infer a math error from harmonic energy alone.
- Second supplied static case (Orbit-3T26XNEW229L3, export v123): 11 modulation pins to OSC 2, all at 0.48. At 48 kHz, 24-second matrix render at 1× and 4× with saved wet 0.46 and envelopes enabled: no output clipping or reported render gaps. Offline ablations: dry high-frequency (>5 kHz) spectral energy 5.29% / 5.86% (1× / 4×), 0.12% / 0.11% with all 11 modulation pins removed. No single-pin deletion eliminated it. Keeping only four OSC 2 self-feedback routes yielded 1.48% / 1.89%; only PWM inputs yielded 6.31% / 8.05%. The 4× removal of OSC 3 Square → OSC 2 Amp reduced 5.86% to 3.75%. The current evidence implicates interaction of modulation inputs, not clipping or reverb, but an actual device capture and numerical replay are still necessary to distinguish expected harmonics from bad DSP math. Preserve supplied patch as test input; do not silently change it. Original gain ratios before the old slider flattened them cannot be reconstructed.
- Supplied static case: v123 isolated the dominant upper-frequency content to OSC 3 Square → OSC 2 Amp (route 8:5) by replaying both supplied files at 48 kHz, each DSP factor, and with/without that single route. No DAC clipping observed offline. Compare actual device diagnostic and global envelope/DSP settings before attributing the reported extreme static to a numerical defect; retain original patch and algorithm for future comparison.
- Retest the three retained feedback-math prototypes with matched inputs and deterministic captures before replacing DSP calculations.
- Trace clicks and distortion at each signal-chain point; compare expected numeric samples with actual samples, distinguish legitimate modulation spikes, clipping and scheduling/underruns. Compare the same patch with identical volume and each DSP factor. Benchmark diagnostic overhead, using light/heavy/off and matched output; test long playback with diagnostics off.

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

## v149 — truthful live scope, trigger correction, fixture and temporary diagnostics

- Output fixed at 960×300 backing while visible, removed resolution preference/selector, FPS 3–24 unchanged (11 FPS highlight explicitly deferred). Reordered controls and Freeze immediately above scope; playback readout only step/patch with no transport-state labels. Suppressed normal stop-acknowledgment in Output; kept in Settings and diagnostic capture. Temporary readouts show draw time, deadline lateness, missed updates, audio context time, actual window and latest window sample extrema/means, trigger method/fractional offset and window-end lag. No DC subtraction or fake samples.
- Frame presentation selector includes Direct (existing display-synced rAF), Double buffer, Clear then paint, Reset and opaque paint. All use the same rAF cadence and real scope engines. Native Canvas pixel checks verify identical complete target frames after different preceding frames for all 12 combinations. Physical compositor/display/recording ghosting remains unverified; user device comparison needed. Browser integration could not launch because /usr/lib/chromium/chromium missing.
- Modulation investigation: offline diagnostic copies (not edits to user patches) show real mean change from removing self-FM on step 14 (−0.125 → +0.0024) and step 18 R (−0.0485 → +0.0024 over 42 seconds). At the exact zero blocks no nonzero raw oscillator outputs were observed. Step 21 R remains genuinely biased (+0.3405 over 8 seconds); disabling PWM routes yields +0.0720, disabling AM yields +0.0996. These are modulation-created waveforms, not stale traces or clipping defects; need separate modulation math investigation if unintended. No high-pass/DC subtraction or DSP waveform changes in this update. Step 16 dense fast PWM still limited by visible samples per pixel; narrow the time window for individual cycles.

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
- Future DSP settings: Panning center attenuation also has enable/disable control, disabled means no center attenuation (normal pan still works).
- Soft clipping: narrowly round the sharp clipping corners with extremely simple low-code math; preserve unchanged waveform below transition; no tanh or global compression. Inspect existing quadratic knee before changes.

## Next batch — patch save

- Investigate Glob patch showing unsaved immediately after clicking Save; verify stored content, normalized equality/dirty indicator, and reload.

## Scope diagnostic follow-up

- User's Glob patch has center-panned sine with LFO FM. Offline v149 replay at 1/2/4/8x: both channel extrema +/-0.707107 with zero stereo difference. 2234 video shows plot bottom cut by viewport, inferred ~21 hidden screen pixels; asymmetry consistent with centered panning waveform. Ask user to scroll down to expose full plot and diagnostic footer; no DC fix justified by this evidence.

## v150 — scope presentation and cycle controls

- Native raster: each of the three independent implementations renders true opaque blanks and identical following waveforms; full-black offscreen data matches normal. 270 simulated scheduling comparisons verify identical waveform timestamps and missed counts at 3/11/24 FPS, 30–144 Hz display cadence, 5 slider positions, regular, jittered and delayed callbacks. Original 253 component, 184 regression, 144 coordinate fidelity, 33 native live-scope, 40 recall and transport checks passed. Real browser/compositor verification pending (Chromium executable unavailable locally).

## v151 — scope diagnostic layout and trace width

- Recording 20261208-2306-30.1671446.mp4 shows a 22 screen-pixel transient shift at 6.333 s and 25.267 s: the footer's long two-line channel diagnostic temporarily becomes one line when the new analyser reports flat zero input. Keep timing, caption and channel diagnostics at stable heights; overflow remains scrollable. Reserve stable Black duration value space, including its full-black indicator.
- Black mode can flicker even at minimum (one display refresh). At 24 FPS and approximately 60 Hz, visible-trace duration can differ between two- and three-refresh frame intervals; the 30 FPS recording cannot establish individual physical display intervals. No changes to Black scheduling.
- Verified 274 component checks (including actual stroke-width selection on all three modes), 159 native live/raster checks (same waveform data/coordinates for all widths and matching presentations), 144 coordinate-fidelity checks, 270 simulated cadence comparisons, 184 regression checks, and Output transport. Added browser test of stationary canvas/footer across all three choices and actual width selection; cannot execute here because the Chromium binary is absent. Visual verification on user's system still required.

## v152 — audio startup version hotfix

- All 184 existing regression checks, 274 component checks, 144 waveform-coordinate checks, 159 raster checks, 270 cadence comparisons and Output transport pass. No audio DSP or scope scheduling changes. Actual device playback still needs verification.

## v153 — thicker scope traces

- New user recording flicker black between(1).mp4: 123 decoded frames, approximately 21.35 FPS between first/last frame, target 12 scope FPS and 2.5× trace. On-screen diagnostics show measured black 50–83.3 ms despite requested ~53–59 ms; omitted black count increases, waveform missed count remains zero on sampled diagnostics. Unequal visible durations plausibly explain perceived inconsistent brightness. Actual monitor timing is not established by the variable-rate recording. Original canvas-black scheduler remains unchanged; a separate alternative presentation is implemented below.

## v153 — higher refresh targets, separate black overlay, trace brightness

- Verification: 313 component checks; 312 native Canvas raster checks (including monotonic brightness and identical signal results across presentations); 144 coordinate-fidelity checks; 1,665 overlay/Direct cadence comparisons, 180 high-rate canvas-black/Direct comparisons and 270 original cadence comparisons; 184 regression checks, 40 patch-recall checks, 21 clipping checks, zero and center frequency checks, and current-version startup and Output transport. Actual browser/compositor and physical monitor flicker verification remain pending: no runnable Chromium executable in the local environment.

## v154 — restored scope resolution and shorter black duration

- Verified 322 component checks, 348 native Canvas raster checks (including fixed and device-pixel-ratio Native backing and bit-identical completed rasters across frame methods at each resolution), 144 waveform-coordinate checks, 2,775 overlay/Direct cadence comparisons, 300 high-rate canvas-black/Direct comparisons, 270 original cadence comparisons, 184 regression checks, startup/transport, 40 recall, 21 clipping, naming and zero/center frequency tests. Both black methods have no blanking at 0%; 1% at 240 FPS requests 0.042 ms. Real browser test could not run because the local Chromium executable is absent. User reports improved ghosting at high FPS; actual device timing and performance above 240 are unmeasured. Recommended uncapped display-callback mode for future consideration, not implemented without approval.

## v155 — animated black overlay phase-lock fix

- User recording black bug.webm: 1,624 decoded video frames, 50.61 average FPS (variable frame intervals), target 240 FPS, Native, 0.5× trace, 100% brightness. Recorded uninterrupted black from 16.985–27.527 s, including continued black after lowering the slider below 100%. At 26 s duration is 2.042 ms; on-screen callbacks estimate 27.4 Hz, far below target. Free-running repeating overlay at the nominal 240-Hz period could repeatedly cover all actual presentation opportunities. Video does not establish physical monitor refresh or GPU timing.
- Verified 7,104 overlay/Direct comparisons across all selectable targets, 20–240 Hz callbacks, zero/partial/full black, jitter and stalls, including 240 target / 60 Hz full-to-partial recovery; every due waveform callback has hidden overlay below 100% and each queued animation expires. 300 high-rate and 270 original canvas-black comparisons; 348 native raster, 144 waveform-coordinate, 322 component, 184 regression, current-version startup, 21 clipping, 40 recall, naming, transport and frequency tests passed. Actual browser integration could not run because the local Chromium executable is absent; physical display verification pending.
- User's Chrome Task Manager snapshots at 240 vs 3 FPS: Pin Synth process 21.3% vs 21.2% CPU, 117,332 vs 113,380 K memory; single snapshots do not establish sustained rate-specific CPU cost. No changes to trace width or FPS choices requested in this batch.
