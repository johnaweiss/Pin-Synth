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

For the actual v144-to-v145 retention check, set `PREVIOUS_APP_ROOT` to an extracted
v144 source tree; the test saves in v144, then loads v145 at the same origin.


## Oscilloscope comparison

The three scopes independently own their sample read, trigger, hold, range and drawing code. Only console controls, visibility, time window setting, physical resolution and the selected 3–24 FPS deadline policy (default 20) are shared. Current uses ordered peak extrema in dense windows; Vanilla uses its original per-sample Canvas path; Mathiasvr uses the restored native alternate-sample loop for dense windows and all samples at sample-resolved zoom. The status identifies the actual active drawing strategy. Each draws real Float32 samples without manufactured points; Mathiasvr can omit isolated peaks at long windows. The resolution picker selects Native (device pixels), 320×150, 960×300 or 1920×600 backing pixels; it does not alter CSS size or sample rate. The scope taps the engine’s dry stereo output after master and before reverb/effects. Rising/falling trigger uses the observed signal mid-level, with a real directional-slope fallback; no zero-crossing requirement.

Run the real app browser integration check with Playwright and Chromium:

```sh
node tests/scope-integration.cjs
```
Reproduce the triggered-mode benchmark using the same 48 kHz stereo signal,
500 ms auto-range window, canvas backing resolution and cadence for all modes:

```sh
MATRIX=1 EQUAL_FPS=1 WORKLOADS=dense-auto RATES=3,12,24 TRIALS=1 MS=2200 node tests/scope-benchmark.cjs v145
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
node tests/scope-fidelity.mjs /path/to/v144 v145
```
