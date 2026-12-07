# Approved pending work after v125

## Batch 2 — scopes
- Pin context Solo popup scope: inspect selected pin alone; for audio oscillator pins also solo in actual output. Closing scope must not end solo. Provide explicit exit from solo. Keep capture and measurement overhead low.

## Batch 3 — matrix and sequencer
- v125 completed: proportional Mod Pins Amplitude (OUT, master and reverb unchanged), immediate overwrite by Save (Save As alone creates names), Undo between Random Envelopes and Trigger. Added regression checks of editor gain, zero/recall, and sequence-reference updates.
- Continue centralized GUI styling/code sharing audit (outside the completed shared transport icons and sequencer slider row): eliminate obsolete static JS-authored presentation and consolidate duplicated CSS. Functional drag/resize geometry remains dynamic.
- Confirm random pitch and random order independence only if requested; v123 exposes the existing mutually exclusive random-pitch playback mode as a two-state button.
- Right-click pin menu: Solo, Delete, Copy/Paste envelopes (do not copy source center frequency); preserve multiselection behavior and approval before paste.
- Redo next to Undo, restoring the exact recorded post-change state (especially random patch); no rerandomization.
- Glow connected OUT pins at 10 Hz according to actual amplitude; do the same for modulation pins only if inexpensive, using existing engine data and no audio hot-path UI work.
- Random patch: compact all used audio oscillators at top, including modulation-only sources; verify direct OUT only from oscillators with modulation inputs or random-assigned envelopes. Test route and envelope eligibility explicitly.
- Add oscillator/LFO while playing without discontinuity if practical; never require manual stop or tail wait; remove outdated warning. Verify add-menu is never disabled except actual resource limit.
- Random sequence button; clarify sequence randomization parameters before implementation.
- Continue cleanup with explicit checks: remove orphaned CSS selectors for retired matrix/sequence menus; reuse list/picker and popup-shell code rather than duplicate controls. Consolidate duplicated layout rules and design tokens when safe; no extra DSP hot-path redirects.

## Batch 4 — DSP
- Second supplied static case (Orbit-3T26XNEW229L3, export v123): 11 modulation pins to OSC 2, all at 0.48. At 48 kHz, 24-second matrix render at 1× and 4× with saved wet 0.46 and envelopes enabled: no output clipping or reported render gaps. Offline ablations: dry high-frequency (>5 kHz) spectral energy 5.29% / 5.86% (1× / 4×), 0.12% / 0.11% with all 11 modulation pins removed. No single-pin deletion eliminated it. Keeping only four OSC 2 self-feedback routes yielded 1.48% / 1.89%; only PWM inputs yielded 6.31% / 8.05%. The 4× removal of OSC 3 Square → OSC 2 Amp reduced 5.86% to 3.75%. The current evidence implicates interaction of modulation inputs, not clipping or reverb, but an actual device capture and numerical replay are still necessary to distinguish expected harmonics from bad DSP math. Preserve supplied patch as test input; do not silently change it. Original gain ratios before the old slider flattened them cannot be reconstructed.
- Supplied static case: v123 isolated the dominant upper-frequency content to OSC 3 Square → OSC 2 Amp (route 8:5) by replaying both supplied files at 48 kHz, each DSP factor, and with/without that single route. No DAC clipping observed offline. Compare actual device diagnostic and global envelope/DSP settings before attributing the reported extreme static to a numerical defect; retain original patch and algorithm for future comparison.
- Retest the three retained feedback-math prototypes with matched inputs and deterministic captures before replacing DSP calculations.
- Trace clicks and distortion at each signal-chain point; compare expected numeric samples with actual samples, distinguish legitimate modulation spikes, clipping and scheduling/underruns. Compare the same patch with identical volume and each DSP factor. Benchmark diagnostic overhead, using light/heavy/off and matched output; test long playback with diagnostics off.
