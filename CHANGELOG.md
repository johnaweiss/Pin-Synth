# Changelog

## December 8, 2026 — documentation-only pending review
- Moved the intact v148 Output sequencer transport and playback-status bullet from PENDING.md to proposed-done.md, based on the recorded completion and commit history. Kept mixed, deferred and unverified work pending. No source inspection, app testing, or application changes.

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

## Batch 4 — DSP
- v146 completed the 20 Hz effective audio center floor after offset/pitch and before envelope/FM. v147 completed the separate exact-zero instantaneous-frequency behavior.
- v147 completed user correction: an oscillator at zero instantaneous Hz must output zero, not its stationary waveform value. Test zero-frequency audio and modulation outputs, transitions to/from zero, feedback/FM-induced zero, phase continuity and DC behavior. Do not suppress legitimate nonzero sub-Hz signals with an output filter.
