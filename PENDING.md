# Approved pending work after v123

## Batch 2 — scopes
- Pin context Solo popup scope: inspect selected pin alone; for audio oscillator pins also solo in actual output. Closing scope must not end solo. Provide explicit exit from solo. Keep capture and measurement overhead low.

## Batch 3 — matrix and sequencer
- Shared transport icons across all screens: reproduce the reference shapes in our own consistent icon style (straight right-pointing arrow for Once; rounded circular arrow for Loop; triangle for Play, two vertical bars for Pause, square for Stop). No visible text on these buttons; retain accessible names and tooltips.
- Reuse the existing shared toolbar/transport button component and consistent icon sizing, color, stroke and visual weight. Place Stop immediately beside Play/Pause. Preserve existing transport semantics, including matrix Stop/tail behavior.
- Centralize all GUI presentation in shared CSS and design tokens; remove JavaScript-authored styling, inline presentation attributes and duplicate styles. JavaScript may switch semantic state/classes; data-dependent drawing and geometry remain functional rather than static styling.
- Confirm random pitch and random order independence only if requested; v123 exposes the existing mutually exclusive random-pitch playback mode as a two-state button.
- Right-click pin menu: Solo, Delete, Copy/Paste envelopes (do not copy source center frequency); preserve multiselection behavior and approval before paste.
- Redo next to Undo, restoring the exact recorded post-change state (especially random patch); no rerandomization.
- Glow connected OUT pins at 10 Hz according to actual amplitude; do the same for modulation pins only if inexpensive, using existing engine data and no audio hot-path UI work.
- Random patch: compact all used audio oscillators at top, including modulation-only sources; verify direct OUT only from oscillators with modulation inputs or random-assigned envelopes. Test route and envelope eligibility explicitly.
- Add oscillator/LFO while playing without discontinuity if practical; never require manual stop or tail wait; remove outdated warning. Verify add-menu is never disabled except actual resource limit.
- Random sequence button; clarify sequence randomization parameters before implementation.
- Continue cleanup with explicit checks: remove orphaned CSS selectors for retired matrix/sequence menus; reuse list/picker and popup-shell code rather than duplicate controls. Consolidate duplicated layout rules and design tokens when safe; no extra DSP hot-path redirects.

## Batch 4 — DSP
- Retest the three retained feedback-math prototypes with matched inputs and deterministic captures before replacing DSP calculations.
- Trace clicks and distortion at each signal-chain point; compare expected numeric samples with actual samples, distinguish legitimate modulation spikes, clipping and scheduling/underruns. Compare the same patch with identical volume and each DSP factor. Benchmark diagnostic overhead, using light/heavy/off and matched output; test long playback with diagnostics off.
