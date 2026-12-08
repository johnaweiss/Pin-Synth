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

For the actual v142-to-v143 retention check, set `PREVIOUS_APP_ROOT` to an extracted
v142 source tree; the test saves in v142, then loads v143 at the same origin.


## Oscilloscope comparison

All current renderers share the selected 3–24 FPS deadline schedule (default 20).
Reproduce the triggered-mode benchmark using the same 48 kHz stereo signal,
500 ms auto-range window, canvas backing resolution and cadence for all modes:

```sh
MATRIX=1 EQUAL_FPS=1 WORKLOADS=dense-auto RATES=3,12,24 TRIALS=1 MS=2200 node tests/scope-benchmark.cjs v143
```

The matrix mode measures all three renderers at 320×150, 960×300, and
1920×600 physical pixels and every listed target rate. It records deadline
lateness, missed refresh slots and exact retained sample vertices separately
from audio callback gaps.
`CHROMIUM_PATH` selects an installed Chromium executable. The benchmark asserts
actual backing dimensions; CPU includes all measured browser processes, and PSS
is whole-browser memory, not scope-only RAM. The frame counter is measured, not
assumed from the requested cap. Physical audio-device underruns are not measured.

Waveform-coordinate regression against the previous version:

```sh
node tests/scope-fidelity.mjs /path/to/v142 v143
```
