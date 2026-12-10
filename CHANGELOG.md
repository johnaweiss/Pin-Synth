# Changelog

## December 9, 2026 — documentation reorganization

- Merged CHANGED.md and proposed-done.md into CHANGELOG.md and PENDING.md and left both files empty. Paragraphs were kept intact. A paragraph is in CHANGELOG.md only when it explicitly declares its change completed, fixed, removed, replaced, added, corrected or published, or when its section heading marks the whole section published or completed (v141, v142, and the v140 vs. v142 comparison). Everything else, including test reports, present-tense descriptions, instruction-phrased entries and anything naming open work, is in PENDING.md. Removed one duplicate paragraph (Batch 4 "v146 completed the 20 Hz effective audio center floor… v147 completed the separate exact-zero…"). README.md unchanged. No application changes.

## December 8, 2026 — documentation reclassification

- Rebuilt PENDING.md, proposed-done.md and CHANGED.md from the original v155 PENDING.md at commit `b411ec6`, disregarding the intervening classifications. Retained 76 original bullets pending, moved 65 intact bullets to proposed-done.md, and moved the explicitly published v141 and v142 release entries (16 bullets) to CHANGED.md. Preserved all original table rows and standing preferences. The separately headed Bluetooth investigation remains pending. Removed the superseded NEEDS-REVIEW.md classification. No source inspection, application testing, or application changes. Publication status of proposed entries is inferred from the original wording, not independently verified.

## v155 — animated black overlay phase-lock fix

- Replaced the infinitely repeating animation with separate one-shot opacity pulses. Only queue a pulse on a spare waveform callback within the requested blank interval; it goes transparent by the next nominal deadline even if JS stalls. Cancel/hide the layer before each actual waveform draw when Black duration is <100%; at 100% explicitly cover continuously, and reducing duration immediately reveals the trace. At excessive FPS targets where every callback draws a waveform, no partial black pulse is queued. Keep requested duration and report last queued pulse/omitted count, rather than implying physical black timing. No change to DSP, waveform sampling, renderers, scope settings or waveform schedule.

## v152 — audio startup version hotfix

- Added a current-version regression that exercises the real worklet prepare-start acknowledgement, silent initialization, audible PCM after matrix-start and matrix-signal revision. The test reproduced the v151 mismatch (150 vs 151) and passes v152. It also verifies the versioned HTML, app load path and service worker metadata; runs automatically in the normal regression suite.

## v149 — truthful live scope, trigger correction, fixture and temporary diagnostics

- Corrected stereo reference tests 1 and 17 to use one oscillator. Corrected step 15 to mix same-oscillator sine and triangle on L (phase-aligned 1.4 input) and a 0.7 R reference. Actual 18 and 3 BPM sequencer runs reach ±1 on L, R peak 0.7, no clipped R samples. Steps 7/8 confirmed silent, exact-zero stall raw outputs pass. Corrected archive named Scope tests v149, distinct from old project.

## v146 — shared popup chrome, patch recall and audio center limit

- False unsaved status fixed by comparing the saved patch normalized to the same instrument capacity as the recalled editor/sequence patch, with cache keyed on the target topology; original instrument removal remains a change. Extra default unused instrument capacity itself is not a patch edit; edits to its settings are compared. Actual comparison tests: 2+0, 2+2, 3+2, 10+10 and 1+0, including pin gain, pan, frequency, envelopes, changed extra source and original topology removal.

## v145 — transparent peak-only soft clipping

- Removed unconditional mixer tanh from dry and independent reverb sends. Mix and all envelope/volume gains are linear until the 0.99 FS knee. One C1-continuous quadratic knee runs at the internal DSP rate, reaches 0.9975 at unit input and saturates at 1.0 for inputs >= 1.01 (symmetric for negatives). The existing boosted-step Clip OFF bypasses this knee; the native-rate safety clamp still bounds any over-range samples, including decimator overshoot, before de-click/observation. The final speaker safety clamp and reverb topology are unchanged.

## v143 — oscilloscope batch (tested; publication requested)

- **Refresh rate and resolution matrix:** added actual Output selector 3–24 FPS, shared deadline scheduler and actual backing-resolution/FPS readout. Fixed 500 ms auto-range, independent rising trigger, 48 kHz, stereo 48,000 window samples. 27 matrix runs + six heavy repeats. All bucket extrema retained and no worklet callback-frame gaps during observation. All modes use exact sample RAM 443.5 KiB. At 320×150, 960×300, 1920×600, one RGBA8 canvas payload is 187.5, 1125, 4500 KiB (estimate, browser may allocate more). Unique sample vertices 1,282, 3,840, 7,680; omitted from geometry 97.33%, 92%, 84%, not audio drops. Actual whole-process PSS approximately 183–185, 190–191, 206–208 MiB respectively (whole browser, not attributable to scope). Values below in Current / Vanilla / Mathiasvr order; one 4 s trial at 3 FPS, one 2.2 s at 12/24 FPS. CPU is percent of one logical core; p95 lateness is JS callback arrival relative to latest scheduled draw deadline (not physical pixel presentation).

| Resolution | FPS target | CPU % | p95 lateness ms | Missed slots |
|---|---:|---:|---:|---:|
| 320×150 | 3 | 12.2 / 11.5 / 10.2 | 16.9 / 16.8 / 0.9 | 0 / 0 / 0 |
| 320×150 | 12 | 16.8 / 16.8 / 17.2 | 0.6 / 0.3 / 0.4 | 0 / 0 / 0 |
| 320×150 | 24 | 25.0 / 24.1 / 24.0 | 8.6 / 8.8 / 8.6 | 0 / 0 / 0 |
| 960×300 | 3 | 17.7 / 14.2 / 15.2 | 0.8 / 16.7 / 0.4 | 0 / 0 / 0 |
| 960×300 | 12 | 37.3 / 39.2 / 40.1 | 0.3 / 0.2 / 0.9 | 0 / 0 / 0 |
| 960×300 | 24 | 69.4 / 68.1 / 68.1 | 8.6 / 8.6 / 8.6 | 0 / 0 / 0 |
| 1920×600 | 3 | 25.2 / 26.5 / 25.5 | 0.4 / 0.4 / 0.9 | 0 / 0 / 0 |
| 1920×600 | 12 | 61.1 / 65.2 / 66.1 | 0.4 / 0.5 / 0.3 | 0 / 0 / 0 |
| 1920×600 | 24 | 112.2 / 112.9 / 112.5 | 43.6 / 44.9 / 41.0 | 5 / 6 / 4 |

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

- Dense 10+10 longest main-thread task (median per operation, ms): load 1300 → 166; unchanged save 1161 → 122; export 1026 → no long task >=50 ms; modified patch save 2825 → 126; changed project save 1214 → 173. Modified patch UI ready at 2859 → 142 ms; complete write 2868 → 494 ms. Actual exports 5+5: 33,035,193 → 5,532,655 bytes; 10+10: 64,483,913 → 10,777,374 bytes, including workspace on v142 side. Size and responsiveness gains reflect both codec and storage/render changes; not an isolated codec comparison. First opening some consoles remains slower due to deferred rendering. No real speaker playback or device-underrun claim from headless tests.
- Separate exploratory playback (one trial/version, same 10+10 patch library at 120 BPM): each sequencer reached step index 29 after 15 seconds at reported 44.1 kHz. Longest UI task was 158 → 150 ms, 15 tasks ≥50 ms in each. Audio render-gap/device diagnostics were unavailable (v140 measuring; v142 empty). No demonstrated playback speed or audio-quality gain from the new storage format; headless execution cannot validate physical speaker output.

## v142 — published source (approved, main commit 9fb644b)

- Main menu Update Available action above console navigation; minimum height includes it and actual last console.
- Half-width Output volume, shorter shared native horizontal sliders across consoles. Removed Measuring playback status only; diagnostic measurement retained.
- Center frequencies in oscillator headers and first LFO source row, with no separate summary row.
- Five envelope targets: Pin, Source, Master, All, Random. Selecting a source opens frequency only; selecting modulation/OUT pins opens amplitude only. Controls separate: modulation pin volume; OUT connection volume and pan; source frequency. Master amplitude only (frequency editor disabled); All retains combined scope; Random templates are separate.
- Removed redundant Global scope button and both global envelope bypass switches, preferences, diagnostics and DSP handling. Every target checkbox is Enabled. Random checked uses distributions, unchecked fully random. Pin envelope clipboard and multi-pin Random Envelopes affect amplitude only, not shared source frequency envelopes.
- Mixed Pin or All targets show only genuine agreement per individual numeric field. A neutral stage schematic shows agreed legs and dots without an invented time scale or last-selected/average values. Editing a numeric item applies to every target; a precise curve appears only after agreement. Single-target and template shapes remain concrete.
- Defer Output and pin scope drawing while hidden (including hidden browser tabs); preserve audio and diagnostic processing.
- Reuse v141 storage format with no reset or migration; actual v141→v142 browser reload tested.
- Reproducible large importable test archive: 2,000 patches, 60 × 1,000-step sequences, 12,000 entries in each undo history. Generator: node tests/create-large-project.mjs /path/to/Large-test.project.msgpack. MessagePack size 5,067,784 bytes. Browser import, activation, save, export, switching and both undo histories verified. Performance investigation remains open for long tasks during very large imports and saves.

## v141 — published source (approved, main commit 0d27b1d)

- Main menu: Update Available, no Menu heading, shared Close × at top, move-only top grip, bottom-only resizing constrained by the actual screen buttons and content. Synthesizer replaces Patch Matrix. Add panel stays open through repeated additions, closes via the shared X or outside click.
- Envelope editor: mutually exclusive Pin, Master, All, Random targets, in that order. Selecting a pin switches to Pin. Master edits amplitude only; All excludes master. Independent global amplitude and frequency bypasses (frequency includes LFOs, per latest correction). Random's per-editor Use distributions checkbox: enabled uses configured distributions; disabled is fully random, for both Random Patch and Random Envelopes. No separate New Random button or Random Patch dropdown.
- One shared Save/Save As split button and naming dialog for patch, sequence and project. Save As starts blank; Rename on long hold uses the same dialog with the existing name fully selected. Patch rename also updates sequence assignments. Selection count below each list; project list uses approximately one quarter of the console width (minimum width for usability).
- Project storage: independent export-ready MessagePack files in OPFS, compact binary IndexedDB index and active editor/undo journal. Worker performs binary codec and OPFS I/O; unchanged projects retain their file, no full catalog serialization, no encoding/decoding deep copies of live state. Undo journal uses 32-entry blocks to avoid thousands of independently encoded records on a large switch. Complete project archives include working patch, sequence, unsaved library draft, undo and redo. Patch/sequence saves and exports use the same codec. Hidden expensive matrix/sequence/project/output display updates are deferred until opening, with model/audio changes kept independent. Save/load timings are available in Settings → Download project timings.
- **v141 only storage-format break:** no conversion, migration, legacy JSON project/patch/sequence imports, or fallback writes. The new database and OPFS directory are stable across subsequent versions; no recurring purge/reset. The old database is not opened or deleted by v141; its data is not carried forward. Keep the existing installation name history (separate OPFS store) and localStorage preferences. Settings/profile export formats are unchanged; old custom profiles in the old DB are not carried forward.
- Codec benchmark: MessagePack (msgpackr 2.1.4) and CBOR (cbor-x 1.6.9), record-aware modes, against JSON. Tested real shipped Demo data plus generated fixtures based on actual patch/sequence/undo structures. Node v24 and Chromium 158.0.8127.0 headless, no native codec acceleration, standalone records with fresh decoders. All data round-tripped exactly for fixtures. Large fixture (2,000 patches, 60×1,000 sequence steps, 12,000 entries per undo history) size: JSON 27,008,127 B; MessagePack 5,158,356 B (-80.9%); CBOR 6,227,365 B (-76.9%). Chromium medians of 5 independent operations (encode / OPFS write / OPFS read / decode, ms): JSON 159.5 / 65.2 / 14.6 / 84.2; MessagePack 113.1 / 15.3 / 4.8 / 56.5; CBOR 146.6 / 23.1 / 5.4 / 62.8. Codec-only Node patch export: 84.9% smaller with MessagePack; sequence export: 76.5% smaller. Not a measurement of IndexedDB's prior native object representation or user's own device.
- Actual app worker-backed archive of equivalent synthetic large fixture: 5,067,784 bytes. Real headless Chromium integration test imports and activates it, verifies all 24,000 undo entries, saves and switches back to Demo. Final observed test: activate 1,821 ms, project Save 681 ms, switch back 65 ms. Longest observed import/activation main-thread task 904 ms; save/switch tasks after excluding test-only inspection 206 ms. Device and workload timings can differ. Normal-size fresh install, shared blank Save As, long-hold rename, unchanged file reuse, full project export/import, patch and sequence exports, and reload/undo retention pass. 313 existing Node checks and actual Chromium panel/resize tests pass.

## Batch 2 — scopes

- v137 completed: Output volume stays full width; Wet and Reverb Tail share a row above 650 CSS px and stack at narrower widths. Removed the locked-reverb caption; independent-mode explanation remains only when unlocked.
- v137 completed: both canvases use one shared one-pixel black frame (v1, v2, v3 and pin solo) outside the plotting area; waveform range and native draw algorithms unchanged.
- v128 completed: all three dense renderers share ordered per-pixel extrema with exact endpoints, preserving Float32 precision and isolated spikes; short float windows still show every sample. At 48 kHz / 500 ms / 320px each channel generates at most 642 Canvas vertices instead of 24,000 (v2) or 12,000 (v3). This measures path work, not real-world FPS; v1 is still throttled to one draw per ≥40ms while v2/v3 request each display frame. Added an actual draw FPS readout; edge-hold can still repeat a locked trace. Trigger and Independent checkbox now share one group.
- v127 completed: seven-cycle target for Auto time window from instantaneous oscillator frequencies (limited by native analyser history); Independent trigger checkbox, linked stereo window referenced to the channel carrying the lowest positive oscillator frequency. Independent peak-based auto range, actual zero stays centered; Float32 acquisition for all three renderers, original renderer joins dense columns continuously and preserves extrema.
- v126 completed: preserve analyser history during Freeze; on thaw resume independent selected-edge triggering, retaining the last locked trace when an edge is missing.
- v134 completed: modeless pin Solo scope with shared edge triggering, bounded 32,768-sample history and native device-frame sample cadence. Audio pins also solo in output without changing the modulation network; LFOs remain scope-only. Closing the scope preserves solo and stops sample capture; End solo restores full mix. Scope history is limited to 500 ms in Auto, so slow LFOs may show partial cycles.

## Batch 3 — matrix and sequencer

- v138 completed: main menu shares top/bottom vertical sizing handles; inner content scrolls while header and grips stay visible. Matrix, Sequence and Projects mount one shared Save / Save As split button. Added End solo to the soloed pin menu; New Random has no effect on context actions. Pin metering disabled during sequence startup and playback, both UI and worklet.
- v138 completed: check update version at launch and only when main menu opens thereafter (no focus polling). Startup automatically reloads once for a newer version if online; during use Update avail remains explicit with storage flush and approval.
- v137 completed: main menu uses the shared close X and remains open through screen changes, actions, settings, keyboard shortcuts, outside clicks and Escape. Only X or hamburger closes it; current palette and selection keep menu actions synchronized.
- v131 completed: all shared library list toolbars keep Delete visible in ordinary and multi-select modes; delete the active visible item or explicit selected items through existing confirmation/reference handling. Protected entries and empty selections disable Delete.
- v130 completed: unify screen header padding and toolbar styles; rename Output; loop immediately left of play/pause. Preserve explicit Edit patch targeting across navigation. Show the live edit indicator and Return to step; keep the original step pane mounted so its settings/search survive returning. Matrix saved-patch recall for a named step assigns only that step, leaving shared Current, other steps, transport and saved library untouched. Explicit Current-step editing and recall instead update the one shared Current patch, preserving all Current assignments and leaving named steps unchanged; remove obsolete Current-only step overrides when replacing the shared Current (undo snapshots retain them). Random Patch steps cannot open Edit patch. Rename both Random Pitches controls.
- v128 completed: group LFO rows by instrument number without changing saved wire coordinates. Mixed-value pan, gain, multi-source frequency sliders, and envelope spinners share gray hatched, editable treatment; global relative frequency offset remains a single shared value.
- v127 completed: Save creates a name for unnamed patches while overwriting existing names directly; Random Patch and Random Envelopes preserve existing master/source/pin enable flags and global bypass settings; renamed center-frequency control Frequency Offset.
- v125 completed: proportional Mod Pins Amplitude (OUT, master and reverb unchanged), immediate overwrite by Save (Save As alone creates names), Undo between Random Envelopes and Trigger. Added regression checks of editor gain, zero/recall, and sequence-reference updates.
- v134 completed: right-click connected pin menu with Solo, Delete, and amplitude/source-frequency envelope-only Copy/Paste. Preserve multiselection and confirmation before paste; do not change gain, pan or center frequency.
- v135 completed: Redo beside Undo on Matrix and Sequencer plus main-menu and keyboard shortcuts. Capture inverse state at Undo, preserving exact random results without regenerating them; a new edit clears Redo. Redo stacks are session-only; existing Undo persistence is unchanged.
- v135 completed: integer-only BPM (including rounded legacy values on recall), secondary octave/semitone decomposition by all semitone controls.
- v126 completed: compact random-patch audio oscillators at top, verify OUT only from modulated oscillators, and independently draw stereo pan rather than recall existing/global pan. Explicit New Random distribution templates remain in effect. Grouped pan, amplitude and frequency above envelopes; moved post-reverb stop to Output; shared supplied logo; ten-octave frequency-envelope data and viewport limit.

## Projects / Power List batch

- v138 completed: only Demo is factory-supplied. Existing user projects retained; unassigned legacy libraries stay in a browser-local unnamed workspace until Save. Project Save commits saved-member snapshot; Save As creates independent named project. Historically v138 excluded drafts from exports; v141 includes them.
- v136 completed: renamed reusable component Power List (plist), shared by Projects, patches, sequences and envelope profiles. New Projects screen is first in menu and screen order; create/load/copy/delete/import/export projects through the shared list toolbar. Single-project JSON bundles saved patches and sequences; normal member exports remain unchanged. Existing collections were migrated locally into a named project in v136; v138 removes automatic naming. Demo is a separate pre-created project with seven patches and one sequence at 3 BPM, not a menu import. Preserve local unsaved workspace and Undo history when switching; v136 exports excluded local unsaved drafts; superseded by complete v141 exports.
