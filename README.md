# Pin-Synth
Pin matrix synthesizer and sequencer as a local web app.


## Large-project stress test

Generate the portable test project (2,000 patches, 60 sequences of 1,000 steps each,
24,000 total undo entries):

```sh
node tests/create-large-project.mjs Large-test.project.msgpack
```

Import the file using Projects. It does not automatically populate a user's library.

Run the Chromium storage integration and performance workload with Playwright installed:

```sh
LARGE_PROJECT_TEST=1 node tests/project-storage.cjs
```

For the actual v145-to-v147 retention check, set `PREVIOUS_APP_ROOT` to an extracted
v145 source tree; the test saves in v145, then loads v147 at the same origin.


## Oscilloscope comparison

The three scopes independently own sampling, trigger, range and drawing code. Each renders at most one real sample per horizontal backing pixel. Skipped peaks inform automatic amplitude range only, not drawing geometry. Console controls, time window, physical resolution and the 3–24 FPS deadline policy are shared. The app uses one fixed 960×300 backing canvas at every display pixel ratio. Offline benchmark resolution overrides do not alter sample rate. The scope observes dry stereo after master, before reverb/effects. Rising/falling trigger qualifies actual adaptive-midpoint edges with a large excursion, estimates fractional crossing time without changing any sample amplitude, and falls back to the newest actual samples when no edge exists. The optional frame presentation methods (direct, double buffer, clear then paint, reset and opaque paint, black between traces) use the same display-aligned waveform deadline scheduler. The black method uses spare display refreshes; the duration slider spans one display refresh to the full waveform interval, at which point waveforms are rendered offscreen and the visible scope remains black. The Auto window Cycles setting controls the target number of cycles (1–32, default 7), subject to available history. Temporary diagnostics report measured sample minima/maxima, means, trigger/end lag and draw timing.

Run the real app browser integration check with Playwright and Chromium:

```sh
node tests/scope-integration.cjs
```
Reproduce the triggered-mode benchmark using the same 48 kHz stereo signal,
500 ms auto-range window, canvas backing resolution and cadence for all modes:

```sh
MATRIX=1 EQUAL_FPS=1 WORKLOADS=dense-auto RATES=3,12,24 TRIALS=1 MS=2200 node tests/scope-benchmark.cjs v152
```

The matrix mode measures all three renderers at 320×150, 960×300, and
1920×600 physical pixels and every listed target rate. It records deadline
lateness, missed refresh slots and exact retained sample vertices separately
from audio callback gaps.
`CHROMIUM_PATH` selects an installed Chromium executable. The benchmark asserts
actual backing dimensions; CPU includes all measured browser processes, and PSS
is whole-browser memory, not scope-only RAM. The frame counter is measured, not
assumed from the requested cap. Physical audio-device underruns are not measured.

Current waveform-coordinate regression against the previous version, and retained-sample fidelity tests for all three independent modes:

```sh
node tests/scope-fidelity.mjs v151 v152
node tests/scope-black.mjs
```

Verify the live flat-signal, fractional sample geometry and presentation paths with a native Canvas raster test (requires @napi-rs/canvas):

```sh
node tests/scope-live.mjs
```

Rebuild and validate the corrected scope test project (existing tour archive as input; output uses a distinct project name):

```sh
node tests/scope-tour.mjs Scope-tests.project.msgpack Scope-tests-v149.project.msgpack
```
