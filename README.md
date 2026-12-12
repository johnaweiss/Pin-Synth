# Pin Synth
![Status: Work in Progress](https://img.shields.io/badge/Status-Work%20in%20Progress-yellow)

Pin Synth is a pin-matrix synthesizer and step sequencer that runs entirely in the browser as an installable, offline-capable web app (PWA). There is no server-side code. This file orients a new agent quickly. Details live in the documents listed under "Project documents".

## Project documents

- `CHANGELOG.md`: completed work, verified entry by entry with the owner.
- `PENDING.md`: approved pending work, version notes not yet verified, and claims moved out of CHANGELOG.md because they failed or could not be verified.
- `REVIEW.md`: the former README, which gives test instructions (large-project stress test, oscilloscope comparison and benchmark commands).
- `CLAUDE.md`: project instructions for agents (commit policy, data compatibility).
- `Miscellaneous/`: user-supplied sample patches, recordings and recovered archives, used as test inputs. Never modify them.

## Repository layout

- `index.html`: the single page. It loads `src/js/app.mjs` and the five live stylesheets in `src/css/`, and `src/js/pwa.js` registers `sw.js`.
- `src/`: the current app.
  - `css/`: stylesheets. `deprecated.css` holds unused rules moved out of the live sheets; it is not loaded.
  - `js/`: modules, with third-party code in `js/vendor/`.
  - `images/`: the logo and the app icons.
  - `config.ini`: ranges, defaults and DSP constants.
- Folders `v144`–`v155` are earlier versions kept in the tree; older ones are in git history.
- `sw.js`: service worker. It caches every file of the current version under a cache named for that version (`pin-synth-v156`), for offline use.
- `version.json`: the deployed version number, read by the update checker.
- `name-dictionaries/`: word lists for generated patch, sequence and project names.
- `tests/`: Node and Playwright tests; raw benchmark records are in `tests/benchmarks/`.
- `scripts/release.ps1`: tags and publishes the next GitHub Release (r1, r2, ...).

## Architecture

### Threads
- **Editor (main thread):** `app.mjs` owns the interface, the state of the working patch and sequence, undo/redo, the libraries and projects.
- **Audio engine (AudioWorklet):** `engine.mjs` renders every oscillator, LFO, envelope, modulation route, the sequencer transport, the mix, soft clipping and reverb. The engine does no storage work.
- **Storage worker:** `archive-worker.mjs`, through `archive-client.mjs`, does all OPFS file access and whole-file MessagePack encoding and decoding off the editor thread.
- **Shared version:** `version.mjs` holds `APPLICATION_VERSION`. The editor refuses an engine whose version differs and asks for a reload.

### Instrument model
- `topology-v103.mjs` describes an instrument of 1–10 audio oscillators and 0–10 LFOs. Pin coordinates are wire-format indices, and stable IDs keep patches portable between instrument sizes.
- Each audio oscillator has Sine, Triangle and Square outputs, and PWM, amplitude, frequency and sync inputs. Sync accepts square waves only.
- Each LFO has Triangle and Square outputs.
- A patch stores its topology, center frequencies, pins (source, destination row, gain, pan, amplitude envelope), per-source frequency envelopes, the master envelope, the global Frequency Offset, volume and reverb settings.
- `model.mjs` holds normalization, validation and the import/export headers. `config.ini` sets the ranges, defaults and DSP constants for every control.

### Signal path
- The DSP rate is 1×, 2×, 4× or 8× the device rate. Downsampling comes before the device-rate reverb.
- **20 Hz floor:** an audio oscillator's effective center frequency (center × global Frequency Offset × sequencer pitch) never goes below 20 Hz. Frequency envelopes and FM, feedback FM included, apply after the floor, so they can go below it. LFOs are not floored.
- Oscillators and LFOs output exactly zero at zero instantaneous frequency.
- The mix is linear up to a peak-only soft-clipping knee at 0.99 FS. The boosted-step Clip OFF setting bypasses the knee.
- The reverb's wet and dry sends are independent.

### Storage
- **IndexedDB `pin-synth-storage-v2`:** one `records` store holding binary MessagePack values (the vendored msgpackr 2.1.4). Undo history is kept in 32-entry blocks (`undo:patch:N`, `undo:sequence:N`). A pagehide journal in localStorage protects edits made just before the page closes.
- **OPFS folder `pin-synth-projects-v2`:** one standalone MessagePack file per project.
- **localStorage:** installation preferences, which are independent of any patch or project. They include output level, scope settings, selections, diagnostics and the project manifest.
- **Name history:** in OPFS (`name-allocator.mjs`), with a Web Lock serializing tabs.
- The database name is a storage-format identifier, not a release number. During pre-release there is no backwards-compatibility machinery: data incompatible with an update is purged rather than migrated.

### Interface components
- `plist.mjs` (Power List): the shared accessible list used by Projects, patches, sequences and envelope profiles.
- `popup-panel.mjs` / `ui-components.mjs`: shared popup chrome (move grip, close X, bottom resize grip) and the shared number spinner.
- `envelope-graph.mjs`: the envelope editor (amplitude, or logarithmic frequency).
- `transport.mjs`: pure transport math shared by audio rendering and visual playback.
- `update-checker.mjs`: checks for a newer deployed version at startup (it may reload once, before editing begins) and when the main menu opens. It never polls.

## Operations

### Running locally
- Serve the repository root over HTTP; module workers and the service worker need an origin, not a `file://` page.
- Every origin has its own storage, so a fresh port gives a clean app.

### Tests
- Run Node tests from the repository root, e.g. `node tests/regression.mjs`.
  - Main suites: `components`, `regression`, `patch-recall`, `peak-clip`, `names`, `center-frequency`, `output-transport`, `scope-*`.
  - `scope-fidelity.mjs` takes two version folders as arguments.
- Playwright tests (`*.cjs`) need Chromium; see `REVIEW.md` for the stress test and benchmarks.
- Tests and benchmarks run on isolated copies, never on live data.

### Releases
- The current version's code is always in `src/`. A new version raises the number in `src/js/version.mjs`, `version.json`, the `index.html` title and `data-version`, and the cache name in `sw.js`.
- Until the first GitHub Release exists, development is committed directly to `main` (see `CLAUDE.md`).

### Diagnostics
- Settings can record one ZIP per Start–Stop cycle, in Light or Heavy detail. It also has Device tone and Engine tone click tests, a feedback trace and a project-timings download.
- Turn diagnostics off on test origins (Settings → Apply), or every stop will offer a save dialog.

## Features

### Consoles
- **Projects, Synthesizer, Sequencer, Output:** the four consoles, opened from the global drawer (main menu). The menu also holds edit commands, Dark Mode, Settings and Keyboard shortcuts.
- Rendering of hidden consoles is deferred until they open.

### Synthesizer
- **Matrix:** tap a pin to connect or select it. Gain and pan are set per pin; center frequency per source, with a global Frequency Offset.
- **Envelopes:** amplitude envelopes per pin, frequency envelopes per source and a master envelope. Each has independent delay, attack, sustain and release stages, and release may be infinite. Envelope profiles can be saved.
- **Instruments:** add or remove oscillators and LFOs. Adding one stops audio.
- **Random:** Random Patch and Random Envelopes, with distribution templates.
- **Pin menu:** right-click a connected pin for Solo, Delete, and Copy/Paste envelopes.
- **Undo/Redo:** Undo is persisted; Redo lasts for the session only.
- **Saved status:** the patch picker shows "unsaved" only for real edits. Unused extra instrument capacity doesn't count as an edit.

### Sequencer
- Steps are arranged in rows of four. Each step has a pitch offset, a volume and a patch: Current, a named patch, Random, Mute or Open.
- Sequence-owned settings: tempo (BPM), master pitch, Order (Forward / Random order), and Loop or Once.
- Steps can be selected, duplicated, deleted, moved and copied (drag), and rows can be selected for row operations.
- A step's patch can be opened in the Synthesizer and edited in an isolated session, then returned to the step.

### Output
- Output level, reverb wet/tail, and a post-reverb stop.
- Sequencer play/pause and stop, with the playing step and patch name.
- **Oscilloscope:** three independent implementations (Current, Vanilla, Mathiasvr).
  - Display: Freeze, refresh targets up to 240 FPS, resolution (960×300 default or Native), trace width and brightness.
  - Black-overlay ghosting controls, and frame presentation modes.

### Libraries and projects
- **Libraries:** saved patches, sequences and envelope profiles, each with search, select, import, export and delete.
- **Projects:** a project bundles its patches, sequences, working state and undo history. A Demo project is pre-created.
- Projects can be created, loaded, copied, renamed, deleted, imported and exported as a single MessagePack file.
- Settings can be exported and imported separately.

### App
- Installable PWA that works offline.
- **Update notice:** "Update avail" appears when a newer version is deployed. Updating flushes storage first and asks for approval.
