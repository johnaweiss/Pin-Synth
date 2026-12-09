# Needs review

## Batch 4 — DSP
- Cinder-EHZAN7WC27DXK (patch-clicks.json, v130): OSC 1 (41 Hz) PWM from OSC 5 sine (14,748 Hz, .29) and OSC 3 sine (241 Hz, .52); triangle and square feed OUT. Six-second dry replay at 48 kHz, enabled envelopes, at 1×/4×: removing PWM reduced right-channel adjacent-sample jumps exceeding 0.1 FS from 73,817/65,439 to 859/1,045; removing FM or sync did not materially reduce them. No reported render gaps. Audio-rate PWM repeatedly crosses the slow carrier phase; this explains dominant sharp transitions but does not prove every reported click is expected. No DSP changes applied.

## v151 — scope diagnostic layout and trace width
- Recording 20261208-2306-30.1671446.mp4 shows a 22 screen-pixel transient shift at 6.333 s and 25.267 s: the footer's long two-line channel diagnostic temporarily becomes one line when the new analyser reports flat zero input. Keep timing, caption and channel diagnostics at stable heights; overflow remains scrollable. Reserve stable Black duration value space, including its full-black indicator.
- Black mode can flicker even at minimum (one display refresh). At 24 FPS and approximately 60 Hz, visible-trace duration can differ between two- and three-refresh frame intervals; the 30 FPS recording cannot establish individual physical display intervals. No changes to Black scheduling.

## v153 — thicker scope traces
- New user recording flicker black between(1).mp4: 123 decoded frames, approximately 21.35 FPS between first/last frame, target 12 scope FPS and 2.5× trace. On-screen diagnostics show measured black 50–83.3 ms despite requested ~53–59 ms; omitted black count increases, waveform missed count remains zero on sampled diagnostics. Unequal visible durations plausibly explain perceived inconsistent brightness. Actual monitor timing is not established by the variable-rate recording. Original canvas-black scheduler remains unchanged; a separate alternative presentation is implemented below.

## v155 — animated black overlay phase-lock fix
- User recording black bug.webm: 1,624 decoded video frames, 50.61 average FPS (variable frame intervals), target 240 FPS, Native, 0.5× trace, 100% brightness. Recorded uninterrupted black from 16.985–27.527 s, including continued black after lowering the slider below 100%. At 26 s duration is 2.042 ms; on-screen callbacks estimate 27.4 Hz, far below target. Free-running repeating overlay at the nominal 240-Hz period could repeatedly cover all actual presentation opportunities. Video does not establish physical monitor refresh or GPU timing.
- User's Chrome Task Manager snapshots at 240 vs 3 FPS: Pin Synth process 21.3% vs 21.2% CPU, 117,332 vs 113,380 K memory; single snapshots do not establish sustained rate-specific CPU cost. No changes to trace width or FPS choices requested in this batch.
