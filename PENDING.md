# Approved pending work after v138

## v148 — small transport and interface update
- Output has Sequencer play/pause and stop using the same actions, icon styling and state as the Sequencer console; the existing post-reverb Output stop is separate. Actual audio-aligned step and patch name (including resolved Random voices, Mute, Open and pause/resume) appear above the waveform. Standalone playback shows the patch name. Removed explanatory scope caption. Hidden console rendering remains deferred.
- Component, app regression, patch recall, naming, scope fidelity and new output transport state regressions pass. Physical browser visual test unavailable (Chromium executable missing). No DSP or storage schema changes beyond version metadata; no data purge. Larger drag/drop, frequency offset, scope ghosting and static markup batches remain queued.

## v147 — independent capped scopes, data ownership, source zero-frequency fix
- Each of the three independent Output scope renderers retains at most one actual sample vertex per horizontal backing pixel. Current and Vanilla select uniformly spaced real input indices; Mathiasvr keeps integer sample stride plus real endpoints. No forced min/max vertices. Auto amplitude scans all samples, including omitted values; manual range is fixed, no peak scan. Trigger algorithms, actual sample locations, hold, dry tap, resolutions and refresh options retained. Geometry tests: 144 checks, 32 exact sparse-view baseline comparisons; skipped isolated peaks tested for auto gain. No new physical-device or browser FPS benchmark (browser executable unavailable).
- Global Frequency Offset is patch-owned, including sequence recall, per-step edits, signatures, imports/exports and undo. Reverb wet/tail/mode and random-envelope distributions/templates are project-owned. Output level, oscilloscope settings and editor selection/display settings are installation preferences, independent of patch/project recall. Missing new fields use defaults, so old projects may sound different. New snapshots exclude output controls and random settings from patches; preferences export excludes project-specific settings. Existing historical archives not rewritten just to strip unused fields. No general data purge.
- Oscillators and LFOs produce exact zero at zero instantaneous frequency, including feedback reconstruction, without changing phase, filtering legitimate sub-Hz signals, or adding a DC blocker. Tested at 1×/2×/4×/8×: exact source and outgoing route zero, resumed oscillation, FM and feedback stalls, sub-Hz preservation, patch/sequence offset and independent output level/reverb. Original DC-offset-patch.json normalized as in current app, 42 s dry replay: v146→v147 left mean at 18–19 s 0.244118→0.150645 FS (1×), 0.280922→0.160195 FS (4×); nonzero source outputs at sampled stalled points 748/748→0/735 and 791/791→0/782 respectively. Remaining one-sided low-frequency activity not removed. Full details tests/benchmarks/dc-v146-v147.jsonl. Windows recorder error not reproducible without Windows/device capture; Light diagnostic records AudioContext state events and independent output settings. No speculative device fix.
- Deferred by user: interface/static HTML cleanup (main-menu layout required universal; fixed HTML, shared CSS/behavior); add oscillators/LFOs while playing; Random Sequence; modulation-related click and distortion investigations.

## v144 — scope resolution and dry tap
- Restored independent implementations: Current owns the existing ordered min/max renderer and its own stereo analyser/trigger/range/hold code; Vanilla owns the original full-sample Canvas drawing loop and separately implemented forward adaptive trigger, range, sampling and hold; Mathiasvr owns its actual upstream-style alternate-record drawing loop (all samples at sparse zoom), native analyser objects and independent trigger/range/hold code. Console settings and benchmark deadline policy only are shared. Switching modes releases the previous scope and creates only one replacement observation branch, with no audible graph changes. Dense Mathiasvr omission is explicitly indicated; no invented sample points. User's new recording showed intermittent visible waveform holds at 3 FPS and no permanent halfway audio loss in that recording; the earlier Windows recorder error is unresolved.

### Independent scope benchmark (v144)
- Real headless Chromium 158.0.8127.0 using SwiftShader/in-process GPU. Same physical backing dimensions chosen with actual resolution selector; 960×300 CSS size; 48 kHz stereo 500 ms auto-range independent rising trigger. One run per cell, 4 s nominal at 3 FPS and 2.2 s at 12/24 FPS; actual elapsed grows under raster stalls. CPU includes browser processes, in percent of one logical core. Callback lateness does not include unexecuted frames. Unserved slots approximate target FPS × measured wall time minus observed draws (±1 due to phase); distinct from scheduler counter, which cannot count trailing stalls until a subsequent callback.

| Resolution | Target FPS | Actual FPS (C/V/M) | CPU % one core (C/V/M) | p95 callback lateness ms (C/V/M) | Unserved slots approx. (C/V/M) |
|---|---:|---:|---:|---:|---:|
| 320×150 | 3 | 3.0 / 2.2 / 2.7 | 18.5 / 257.1 / 136.6 | 150.0 / 183.6 / 250.3 | 0 / 3 / 1 |
| 320×150 | 12 | 11.8 / 0.6 / 1.2 | 72.6 / 760.1 / 726.8 | 0.4 / 0.5 / 0.2 | 0 / 102 / 46 |
| 320×150 | 24 | 20.0 / 0.8 / 1.3 | 160.6 / 766.8 / 754.6 | 10.6 / 8.5 / 12.4 | 9 / 259 / 156 |
| 960×300 | 3 | 3.0 / 1.5 / 2.7 | 35.4 / 445.3 / 127.1 | 80.6 / 150.1 / 217.0 | 0 / 6 / 1 |
| 960×300 | 12 | 9.1 / 0.6 / 1.3 | 246.8 / 749.2 / 692.6 | 0.3 / 0.1 / 2.0 | 6 / 91 / 43 |
| 960×300 | 24 | 15.4 / 0.6 / 1.1 | 308.7 / 763.9 / 753.8 | 8.6 / 8.5 / 8.7 | 19 / 324 / 182 |
| 1920×600 | 3 | 3.0 / 2.0 / 2.5 | 43.7 / 343.3 / 167.3 | 133.5 / 300.1 / 133.5 | 0 / 4 / 2 |
| 1920×600 | 12 | 4.1 / 0.8 / 1.5 | 533.1 / 748.8 / 706.0 | 0.2 / 9.6 / 0.3 | 17 / 73 / 35 |
| 1920×600 | 24 | 8.2 / 0.6 / 1.3 | 555.8 / 772.9 / 754.3 | 382.0 / 8.7 / 8.6 | 35 / 331 / 154 |

- Geometry, same 48,000 raw stereo samples: Current retains per-bucket extrema (zero omitted extrema), Vanilla all sample vertices, Mathiasvr 24,002 alternate vertices + endpoints total and may omit extrema. Exact raw/held Float32 allocation 454,144 bytes for all three; no claim of isolated native memory. Whole-browser PSS and measured audio-clock advance in raw JSON. No physical audio-device claim. Severe raster stalls also slow simulated audio-clock progress, so zero worklet frame-gap messages do not establish continuous playback.
- Integrated implementation raw file bytes: Current 7,647, Vanilla 4,859, Mathiasvr 8,513, Shared console 8,620, Shared canvas size 762. Mathiasvr includes upstream byte/animation APIs; Current includes Pin-scope utilities.
- 144 geometry checks retained real sample coordinates (max error 9.90e-10 px); 48 exact Current baseline comparisons. All observed draws in 27 runs locked both channels. Raw records: `tests/benchmarks/scope-v144-independent.json`. No universal Windows/GPU performance claim.

## v140 JSON vs. v142 MessagePack — completed comparison (December 8, 2026)
- Actual UI handlers in temporary headless Chromium copies of v140 (`d5c6d71`) and v142 (`d65422e`); three fresh browser trials per version per configuration, alternated version order. Measured action-to-UI-ready and storage flush / download, not just codec microbenchmarks. No production app changes for this test.
- Original 2 OSC + 1 LFO baseline: 2,000 patches, 60 × 1,000 steps; matched topology because the original mixed-size fixture did not activate in v140. Median durable times in ms (v140 → v142): import 646 → 901; load 767 → 524; save unchanged 437 → 314; export 537 → 18; save modified patch 1,180 → 220. Export file 30.25 → 2.52 MiB.
- Dense follow-up uses matched 300 patches, 8 × 1,000 steps, 728 step-draft copies. Six routes per audio oscillator (one OUT, one PWM, one amplitude, two frequency, one sync), active distinct amplitude/frequency envelopes. 5+5: 30 pins; 10+10: 60 pins. Verified identical decoded patch and sequence input content. Matched input excludes working state/undo because v140 cannot exchange them; v142 actual exports include workspace. 10+10 topology and connected pins verified during activation in both versions. Input standard/compact JSON and MessagePack sizes: 5+5 = 31.50/12.19/4.95 MiB; 10+10 = 61.50/23.75/9.66 MiB. Confirmed v140 rejects its own >50 MiB standard JSON export; compact JSON was used for both dense timing tests, with app's standard export format unchanged. All 12 timing trials successful.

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

## Batch 2 — scopes
- Comparison notes: user reports v1 original edge trigger more stable than alternatives, but L trace nearly invisible on the supplied "invisible L" patch, while both alternatives show the trace with a stair-step appearance. Offline replay of that file (65 s, 48 kHz, 1× and 4×, saved wet .46) found L peak >= .227 / .231 in each 200 ms interval and not smaller than R; the original drawing artifact was not silent audio. v126 dense renderer generated zero-length disconnected column segments, and the two other renderers quantized to 8-bit samples. v127 corrects those rendering paths; retain user feedback on trigger stability, compare again on device; no CPU benchmark claim.
- v126 completed: preserve analyser history during Freeze; on thaw resume independent selected-edge triggering, retaining the last locked trace when an edge is missing.

## Batch 3 — matrix and sequencer
- v138 completed: check update version at launch and only when main menu opens thereafter (no focus polling). Startup automatically reloads once for a newer version if online; during use Update avail remains explicit with storage flush and approval.
- v137 verified: live v135 right-click on OSC 1 Sine → OUT displayed Solo, Delete, Copy envelopes and Paste envelopes (disabled before copy). Added actual handler regression for viewport placement and restrictions: connected editable pins only, not empty sockets, New Random templates or pending sequence previews. Updated matrix help. User-reported missing menu not reproduced; ask for the affected patch/mode if it recurs.
- v132: preserve open screen-specific modeless dialogs while switching palettes, including searches, selection, list scrolling, position and size; unrelated screen pickers and Escape no longer close hidden dialogs.
- v131: isolated named-step edit sessions; unsaved edits are transient audio previews only, discard on return with confirmation; Save overwrites the original shared name, Save As assigns only the edited step, buffered Current is preserved.
- GUI/code cleanup: remove confirmed dead JavaScript, CSS and HTML. v131 removes obsolete sequence slider markup and unused toolbar/top-row selectors and no-op audition code; continue auditing runtime-generated hooks before further removal.
- v131 completed: all shared library list toolbars keep Delete visible in ordinary and multi-select modes; delete the active visible item or explicit selected items through existing confirmation/reference handling. Protected entries and empty selections disable Delete.
- v130 completed: unify screen header padding and toolbar styles; rename Output; loop immediately left of play/pause. Preserve explicit Edit patch targeting across navigation. Show the live edit indicator and Return to step; keep the original step pane mounted so its settings/search survive returning. Matrix saved-patch recall for a named step assigns only that step, leaving shared Current, other steps, transport and saved library untouched. Explicit Current-step editing and recall instead update the one shared Current patch, preserving all Current assignments and leaving named steps unchanged; remove obsolete Current-only step overrides when replacing the shared Current (undo snapshots retain them). Random Patch steps cannot open Edit patch. Rename both Random Pitches controls.
- v128 completed: group LFO rows by instrument number without changing saved wire coordinates. Mixed-value pan, gain, multi-source frequency sliders, and envelope spinners share gray hatched, editable treatment; global relative frequency offset remains a single shared value.
- Continue centralized GUI styling/code sharing audit (outside the completed shared transport icons and sequencer slider row): eliminate obsolete static JS-authored presentation and consolidate duplicated CSS. Functional drag/resize geometry remains dynamic.
- Confirm random pitch and random order independence only if requested; v123 exposes the existing mutually exclusive random-pitch playback mode as a two-state button.
- v134 completed: right-click connected pin menu with Solo, Delete, and amplitude/source-frequency envelope-only Copy/Paste. Preserve multiselection and confirmation before paste; do not change gain, pan or center frequency.
- v135 completed: Redo beside Undo on Matrix and Sequencer plus main-menu and keyboard shortcuts. Capture inverse state at Undo, preserving exact random results without regenerating them; a new edit clears Redo. Redo stacks are session-only; existing Undo persistence is unchanged.
- v134 completed: OUT pins glow at 10 Hz according to measured route peaks, only while Matrix plays and without extra per-sample allocations. Modulation pin glows deferred until the cost is measured.
- v126 completed: compact random-patch audio oscillators at top, verify OUT only from modulated oscillators, and independently draw stereo pan rather than recall existing/global pan. Explicit New Random distribution templates remain in effect. Grouped pan, amplitude and frequency above envelopes; moved post-reverb stop to Output; shared supplied logo; ten-octave frequency-envelope data and viewport limit.
- Add oscillator/LFO while playing without discontinuity if practical; never require manual stop or tail wait; remove outdated warning. Verify add-menu is never disabled except actual resource limit.
- Random sequence button; clarify sequence randomization parameters before implementation.
- Continue cleanup with explicit checks: remove orphaned CSS selectors for retired matrix/sequence menus; reuse list/picker and popup-shell code rather than duplicate controls. Consolidate duplicated layout rules and design tokens when safe; no extra DSP hot-path redirects.

## Projects / Power List batch
- v136 completed: renamed reusable component Power List (plist), shared by Projects, patches, sequences and envelope profiles. New Projects screen is first in menu and screen order; create/load/copy/delete/import/export projects through the shared list toolbar. Single-project JSON bundles saved patches and sequences; normal member exports remain unchanged. Existing collections were migrated locally into a named project in v136; v138 removes automatic naming. Demo is a separate pre-created project with seven patches and one sequence at 3 BPM, not a menu import. Preserve local unsaved workspace and Undo history when switching; v136 exports excluded local unsaved drafts; superseded by complete v141 exports.

## Batch 4 — DSP
- Cinder-EHZAN7WC27DXK (patch-clicks.json, v130): OSC 1 (41 Hz) PWM from OSC 5 sine (14,748 Hz, .29) and OSC 3 sine (241 Hz, .52); triangle and square feed OUT. Six-second dry replay at 48 kHz, enabled envelopes, at 1×/4×: removing PWM reduced right-channel adjacent-sample jumps exceeding 0.1 FS from 73,817/65,439 to 859/1,045; removing FM or sync did not materially reduce them. No reported render gaps. Audio-rate PWM repeatedly crosses the slow carrier phase; this explains dominant sharp transitions but does not prove every reported click is expected. No DSP changes applied.
- v147 completed user correction: an oscillator at zero instantaneous Hz must output zero, not its stationary waveform value. Test zero-frequency audio and modulation outputs, transitions to/from zero, feedback/FM-induced zero, phase continuity and DC behavior. Do not suppress legitimate nonzero sub-Hz signals with an output filter.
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

## Future batch — DSP settings
- Configurable panning center attenuation in Settings, default 3.01 dB (current mathematical half-power center ~3.0103 dB). Preserve hard-pan full amplitude.
- Soft clipping: narrowly round the sharp clipping corners with extremely simple low-code math; preserve unchanged waveform below transition; no tanh or global compression. Inspect existing quadratic knee before changes.

## Next batch — patch save
- Investigate Glob patch showing unsaved immediately after clicking Save; verify stored content, normalized equality/dirty indicator, and reload.

## Scope diagnostic follow-up
- User's Glob patch has center-panned sine with LFO FM. Offline v149 replay at 1/2/4/8x: both channel extrema +/-0.707107 with zero stereo difference. 2234 video shows plot bottom cut by viewport, inferred ~21 hidden screen pixels; asymmetry consistent with centered panning waveform. Ask user to scroll down to expose full plot and diagnostic footer; no DC fix justified by this evidence.

## v150 — scope presentation and cycle controls
- Native raster: each of the three independent implementations renders true opaque blanks and identical following waveforms; full-black offscreen data matches normal. 270 simulated scheduling comparisons verify identical waveform timestamps and missed counts at 3/11/24 FPS, 30–144 Hz display cadence, 5 slider positions, regular, jittered and delayed callbacks. Original 253 component, 184 regression, 144 coordinate fidelity, 33 native live-scope, 40 recall and transport checks passed. Real browser/compositor verification pending (Chromium executable unavailable locally).
- Future envelope-interface batch: remove the redundant "Bypassed · check Enabled" caption; retain Enabled checkbox behavior.
- Future DSP settings: Panning center attenuation also has enable/disable control, disabled means no center attenuation (normal pan still works).

## v151 — scope diagnostic layout and trace width
- Recording 20261208-2306-30.1671446.mp4 shows a 22 screen-pixel transient shift at 6.333 s and 25.267 s: the footer's long two-line channel diagnostic temporarily becomes one line when the new analyser reports flat zero input. Keep timing, caption and channel diagnostics at stable heights; overflow remains scrollable. Reserve stable Black duration value space, including its full-black indicator.
- Black mode can flicker even at minimum (one display refresh). At 24 FPS and approximately 60 Hz, visible-trace duration can differ between two- and three-refresh frame intervals; the 30 FPS recording cannot establish individual physical display intervals. No changes to Black scheduling.
- Verified 274 component checks (including actual stroke-width selection on all three modes), 159 native live/raster checks (same waveform data/coordinates for all widths and matching presentations), 144 coordinate-fidelity checks, 270 simulated cadence comparisons, 184 regression checks, and Output transport. Added browser test of stationary canvas/footer across all three choices and actual width selection; cannot execute here because the Chromium binary is absent. Visual verification on user's system still required.

## v152 — audio startup version hotfix
- All 184 existing regression checks, 274 component checks, 144 waveform-coordinate checks, 159 raster checks, 270 cadence comparisons and Output transport pass. No audio DSP or scope scheduling changes. Actual device playback still needs verification.

## v153 — thicker scope traces
- Extend the existing Trace width options with 3×, 3.5×, 4×, 4.5× and 5× (7.5 backing pixels). Preserve the default and all existing options; the three independent renderers reserve only the additional vertical padding required to fit strokes wider than 4 pixels. No change to measured samples, ranges, triggering, time coordinates, or scheduling.

## v153 — higher refresh targets, separate black overlay, trace brightness
- Add refresh-rate targets through 240 FPS (retain all 3–24 choices). Actual waveform rate remains limited by browser/display callbacks and workload; no invented intermediate frames.
- Verification: 313 component checks; 312 native Canvas raster checks (including monotonic brightness and identical signal results across presentations); 144 coordinate-fidelity checks; 1,665 overlay/Direct cadence comparisons, 180 high-rate canvas-black/Direct comparisons and 270 original cadence comparisons; 184 regression checks, 40 patch-recall checks, 21 clipping checks, zero and center frequency checks, and current-version startup and Output transport. Actual browser/compositor and physical monitor flicker verification remain pending: no runnable Chromium executable in the local environment.

## v154 — restored scope resolution and shorter black duration
- Restore the Output oscilloscope resolution picker for all three independent implementations. Keep 960×300 as the default, with Native resolution available. The previously explicitly removed 320×150 and 1920×600 options remain excluded unless the user requests their return. Store selection as a user preference; apply equally to all implementations, preserving waveform fidelity and stable layout.
- Change Black duration's minimum from one estimated display refresh to zero, with the existing slider spanning 0–100% of the selected trace period (0 = no black, 100 = continuous black; intermediate values retain sub-refresh requested timing). At 240 target FPS the full period is only 4.1667 ms. Both black methods retain waveform scheduling priority; actual visible blank and trace intervals remain constrained by the display/compositor cadence. Show requested duration accurately, including sub-millisecond values, without claiming physical display timing.
- Verified 322 component checks, 348 native Canvas raster checks (including fixed and device-pixel-ratio Native backing and bit-identical completed rasters across frame methods at each resolution), 144 waveform-coordinate checks, 2,775 overlay/Direct cadence comparisons, 300 high-rate canvas-black/Direct comparisons, 270 original cadence comparisons, 184 regression checks, startup/transport, 40 recall, 21 clipping, naming and zero/center frequency tests. Both black methods have no blanking at 0%; 1% at 240 FPS requests 0.042 ms. Real browser test could not run because the local Chromium executable is absent. User reports improved ghosting at high FPS; actual device timing and performance above 240 are unmeasured. Recommended uncapped display-callback mode for future consideration, not implemented without approval.

## v155 — animated black overlay phase-lock fix
- Replaced the infinitely repeating animation with separate one-shot opacity pulses. Only queue a pulse on a spare waveform callback within the requested blank interval; it goes transparent by the next nominal deadline even if JS stalls. Cancel/hide the layer before each actual waveform draw when Black duration is <100%; at 100% explicitly cover continuously, and reducing duration immediately reveals the trace. At excessive FPS targets where every callback draws a waveform, no partial black pulse is queued. Keep requested duration and report last queued pulse/omitted count, rather than implying physical black timing. No change to DSP, waveform sampling, renderers, scope settings or waveform schedule.
- Verified 7,104 overlay/Direct comparisons across all selectable targets, 20–240 Hz callbacks, zero/partial/full black, jitter and stalls, including 240 target / 60 Hz full-to-partial recovery; every due waveform callback has hidden overlay below 100% and each queued animation expires. 300 high-rate and 270 original canvas-black comparisons; 348 native raster, 144 waveform-coordinate, 322 component, 184 regression, current-version startup, 21 clipping, 40 recall, naming, transport and frequency tests passed. Actual browser integration could not run because the local Chromium executable is absent; physical display verification pending.

## Next batch — project rename
- Renaming a project must not recapture the entire project when only its name changed. Currently (v155 renameProject) a rename captures the active project's working session and re-encodes and rewrites the project's entire OPFS file, because the name is stored inside the file. Eliminate this unnecessary capture.
- Persist the project name with its full project file without reading or writing the entire file, e.g. as metadata or another externally editable property. Consider whether the file name and the project name can be identical, removing the need for separate project-name storage.

## Next batch — project change tracking
- Investigate replacing the save/switch snapshot copy and deep comparison of the working patch and sequence with a "changed since last save" flag set by each edit, which would remove both. Consider crash recovery.

## Next batch — pre-release update purge notice
- Include a pre-release message in the update confirmation dialog which states the number of patches, projects and sequences which are going to be purged. Don't mention any that are zero.

## Next batch — rebuild and rerun codec benchmark
- Rebuild and rerun the v141 codec benchmark, including the cbor-x 1.6.9 download from npm. Unverified claims moved from CHANGELOG.md (v141): "MessagePack (msgpackr 2.1.4) and CBOR (cbor-x 1.6.9), record-aware modes, against JSON. Tested real shipped Demo data plus generated fixtures based on actual patch/sequence/undo structures. Node v24 and Chromium 158.0.8127.0 headless, no native codec acceleration, standalone records with fresh decoders. All data round-tripped exactly for fixtures. Large fixture ... size: ... MessagePack 5,158,356 B (-80.9%); CBOR 6,227,365 B (-76.9%). Chromium medians of 5 independent operations (encode / OPFS write / OPFS read / decode, ms): JSON 159.5 / 65.2 / 14.6 / 84.2; MessagePack 113.1 / 15.3 / 4.8 / 56.5; CBOR 146.6 / 23.1 / 5.4 / 62.8. Codec-only Node patch export: 84.9% smaller with MessagePack; sequence export: 76.5% smaller. Not a measurement of IndexedDB's prior native object representation or user's own device."

## Next batch — Delete steps visibility
- Make Delete steps visible whenever steps are selected. Its button sits in the row-actions area, which is shown only when a sequencer row is selected, so selecting steps alone leaves it hidden (found in v148; the same rule is still in v155 code). Unverified claim moved from CHANGELOG.md (v148): "Delete steps appears for selected steps".

## Next batch — soft clipping (v145 review)
- Determine if soft-clip knee is linear, round, or other.
- Add red clip light to output screen, light whenever soft-knee is activated.
- Add disable soft clip button to output screen.
- Review Boosted-step Clip OFF bypasses the knee.
- Unverified claim moved from CHANGELOG.md (v145): "the native-rate safety clamp still bounds any over-range samples". The word "still" describes the clamp as already existing, but v145 added it; before v145, over-range samples were bounded only at the final output. Question for owner: correct the CHANGELOG.md wording to say v145 added the native-rate safety clamp?

## Next batch — engine output names and output-stage order
- Rename the audio engine's two outputs in code: Output 1 (the dry observation output feeding the oscilloscope) becomes SynthOutput, and Output 0 (the speaker and diagnostic mix after reverb) becomes OutputStageOutput. In v155 they are called "Output 0" and "Output 1" in comments and are addressed by index (outputs[0], outputs[1], setGraph(audio,worklet,1)), with variables such as preEffectsLeft/preEffectsRight.
- Structure the code to ensure future output-stage effects come after the scope tap (SynthOutput), so the scope always shows the signal before any output-stage effect.

## Next batch — main menu resize
- When the main menu is resized shorter than its content, make the inner content scroll and keep both grips visible. Found in v138: the content is clipped with no scrolling, and the bottom grip is pushed out of the menu and hidden. Unverified claims moved from CHANGELOG.md (v138): "inner content scrolls" and "grips stay visible".

## Next batch — swipe navigation
- Make Output last in swipe navigation between screens. v131 has no swipe navigation. Unverified claim moved from CHANGELOG.md (v131): "Output is last in … swipe navigation".

## Next batch — list panel actions at small sizes
- Keep list panel actions inside the panel at every size the panel allows. In v129, with the step panel resized to 400 px, both of its lists collapse and its add-group button lies outside the panel, below its bottom edge. Unverified claim moved from CHANGELOG.md (v129): "actions … track the panel bottom".

## Next batch — Frequency Offset wording
- Finish renaming the center-frequency control Frequency Offset in accessible and tooltip text. In v127 the source buttons' accessible label still says "select center frequency", and the Add oscillator button's tooltip says "standard center frequency".


## Known bugs and issues

### Confirmed defects
- **Delete steps hidden:** Delete steps doesn't appear when only steps are selected. A sequencer row must also be selected.
- **Drag insertion between steps:** the gap between steps has a dead zone, and its two edges give two different insertion markers for the same position.
- **First insertion marker:** the marker before the first step is clipped and thinner than the others.
- **Duplicate project on reimport:** reimporting a project with an existing name silently creates a duplicate, instead of offering Overwrite / Create New / Cancel.
- **Project rename:** renaming a project rewrites the whole project file.

### Reported, not yet reproduced
- A patch ("Glob") shows unsaved immediately after Save.
- A sequence may keep the previous sequence's BPM. The code falls back to the preceding tempo and master pitch when either field is missing.
- **Clicks and static with dense modulation:** offline analysis attributes them to interacting modulation routes, such as audio-rate PWM, not to clipping. A device capture is still needed.
- **One-sided low-frequency output:** sub-Hz and self-FM patches give one-sided output that is modulation-created, not a proven DC fault. No output filter is to be added.
- **Windows recorder error:** unresolved, and not reproducible without the device.

### Not yet verified on a real device
- Scope frame ghosting, the black overlay timing and the high-FPS behavior (v149–v155) were tested only in headless raster tests.
- Audio dropouts over Bluetooth are caused by the user's other Bluetooth devices, not by the app.

## Pending enhancements

The full list is in `PENDING.md`.

### Sequencer
- Add dropdown with Row and Step.
- Drag: plain drag moves and Ctrl/Cmd-drag copies; dropping on a step replaces it and dropping between steps inserts. Show a "+" beside the pointer while copying.
- Transport order Loop/Once, Stop, Next step, Play/Pause, with a new Next step control.
- Random Sequence.
- Make BPM, order, master pitch and loop fully sequence-owned.

### Synthesizer and DSP
- Global Frequency Offset range of 0.1%–400%, with 100% at the midpoint.
- Add oscillators and LFOs while playing, without stopping audio.
- Deterministic, sound-preserving optimization of new Random Patch results.
- Move pin actions into the matrix header row, renamed Delete.
- Configurable pan-center attenuation, which can be turned off. Simple soft-clip corner rounding.
- Continue the modulation click/static and feedback-math investigations with deterministic captures.

### Output and interface
- Shared transport header with a Play dropdown (Patch | Sequence). Selected steps restrict playback.
- Remove the separate Output Stop button.
- Move invariant markup into static HTML.
- Move the envelope-scope selector to the top of the controls panel. Remove the "Bypassed · check Enabled" caption.
- Remove obsolete CSS and JavaScript.

### Libraries, projects and storage
- One shared library component for patches, sequences and projects, including the import-conflict dialog for projects.
- Native file extensions `.pinpat`, `.pinseq` and `.pinprj`, enforced on import.
- Rename a project without rewriting its file.
- A "changed since last save" flag instead of snapshot comparison, with crash recovery considered.
- A pre-release update notice that counts the patches, projects and sequences to be purged.
- Rebuild and rerun the v141 codec benchmark.
