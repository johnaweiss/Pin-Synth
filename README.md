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

For the actual v141-to-v142 retention check, set `PREVIOUS_APP_ROOT` to an extracted
v141 source tree; the test saves in v141, then loads v142 at the same origin.
