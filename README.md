# Pin Synth
![Status: Work in Progress](https://img.shields.io/badge/Status-Work%20in%20Progress-yellow)

Pin Synth is a pin-matrix synthesizer and step sequencer that runs entirely in the browser as an installable, offline-capable web app (PWA). There is no server-side code. This file orients a new agent quickly. Details live in the documents listed under "Project documents".

## Project documents

- `CHANGELOG.md`: completed work, verified entry by entry with the owner.
- `PENDING.md`: approved pending work, version notes not yet verified, and claims moved out of CHANGELOG.md because they failed or could not be verified.
- `step-patch.md`: the rejected step patch editing design and its PENDING.md items, with the reasons, kept for possible reuse.
- `REVIEW.md`: the former README, which gives test instructions (large-project stress test, oscilloscope comparison and benchmark commands).
- `CLAUDE.md`: project instructions for agents (commit policy, data compatibility).
- `Miscellaneous/`: user-supplied sample patches, recordings and recovered archives, used as test inputs. Never modify them.

## Repository layout

- `index.html`: the single page. It loads the five stylesheets in `src/css/` and uses `src/js/pwa-startup.mjs` to start the editor or offer an update if an older service worker controls the page.
- `src/`: the current app.
  - `css/`: stylesheets. `deprecated.css` holds unused rules moved out of the live sheets; it is not loaded.
  - `js/`: modules, with third-party code in `js/vendor/`.
  - `images/`: the logo and the app icons.
  - `config.ini`: ranges, defaults and DSP constants.
- Folders `v144`–`v155` are earlier versions kept in the tree; older ones are in git history.
- `sw.js`: service worker. It serves the editor page and its files together from the installed version's cache, including offline. Updates use a versioned registration URL.
- `version.json`: the deployed version number, read by the update checker.
- `name-dictionaries/`: word lists for generated patch, sequence and project names.
- `tests/`: Node and Playwright tests; raw benchmark records are in `tests/benchmarks/`.
- `scripts/release.ps1`: tags and publishes the next GitHub Release (r1, r2, ...).

## Architecture

### Threads
- **Editor (main thread):** `app.mjs` owns the interface, draft patch and draft sequence state, undo/redo, the libraries and projects.
- **Audio engine (AudioWorklet):** `engine.mjs` renders oscillators, LFOs, envelopes, modulation routes and reverb. Matrix and Sequencer run in independent processors and mix into one Output stage in the same audio context. The engine does no storage work.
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
- Waveforms that peak at or below full scale pass unchanged. The shared Output stage rounds only overloaded peaks and their nearby shoulders. **Soft clip: OFF** bypasses the rounding for the whole mix. The final full-scale safety clamp remains active.
- The reverb's wet and dry sends are independent.

### Storage
- **IndexedDB `pin-synth-storage-v2`:** one `records` store holding binary MessagePack values (the vendored msgpackr 2.1.4). Each project's catalog metadata has its own key. A separate record identifies the active project. Patch, Sequence and Project Undo logs use 32-entry blocks (`undo:patch:N`, `undo:sequence:N`, `undo:project:N`). A pagehide journal in localStorage protects edits made just before the page closes.
- **OPFS folder `pin-synth-projects-v2`:** one standalone MessagePack file per project.
- **localStorage:** installation preferences, which are independent of any patch or project. They include output level, scope settings, selections and diagnostics.
- **Name history:** in OPFS (`name-allocator.mjs`), with a Web Lock serializing tabs.
- The database name identifies the storage format.
- During this pre-release development, there shall be no backwards compatibility machinery or operations. Whenever necessary , updates should Purge existing stored objects if the update would make them incompatible.

### Interface components

Entire app should share behavior and GUI code, panels, powerlist, and other components where ever appearance and behavior are identical or nearly so.

- `plist.mjs` (Power List): the shared accessible list used by Projects, patches, sequences and envelope profiles.
- `popup-panel.mjs` / `ui-components.mjs`: shared popup chrome (move grip, close X, bottom resize grip) and the shared number spinner.
- `envelope-graph.mjs`: the envelope editor (amplitude, or logarithmic frequency).
- `transport.mjs`: pure transport math shared by audio rendering and visual playback.
- `update-checker.mjs`: checks for a newer deployed version at startup and when the main menu opens. It never polls. Update approval is always required.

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
- When updating to the current version from a release before v171, Pin Synth shows **Purge** in place of the editor. Close any other Pin Synth tabs and windows, then click **Purge** to delete saved objects and unsaved work. Pin Synth restarts when the purge finishes, including offline.
- If your installed v158 already stops at the incompatible-storage notice, close Pin Synth and run the [standalone purge page](https://johnaweiss.github.io/Pin-Synth/scripts/purge-prerelease-storage.html) in the same browser profile.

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
- **Undo/Redo:** Patch, Sequence and Project keep separate edit histories. Undo restores the live saved indicator when it reverses the edit that made the object unsaved.
- **Saved status:** the patch picker shows "unsaved" only for real edits. Unused extra instrument capacity doesn't count as an edit.

### Sequencer
- Steps are arranged in rows of four. Each step has a pitch offset, a volume and a patch: a named patch, Random, Mute, Open or no patch. Current can't be assigned to a step. A new step has no patch assigned, and a Mute or Open step with no earlier patch returns to no patch when Mute or Open is turned off. A step with no patch plays nothing for its duration. A step whose saved patch is missing shows "Missing Patch" and plays nothing. A Random step plays nothing while no saved patch exists.
- Sequence-owned settings: tempo (BPM), master pitch, Order (Forward / Random order), and Loop or Once.
- Steps can be selected, duplicated, deleted, moved and copied (drag), and rows can be selected for row operations.
- **Edit patch** opens a step's saved patch in the Matrix. Selecting a step alone leaves the Matrix as it is.

### Output
- Output level, soft-clipping bypass and clip light, reverb wet/tail, and a post-reverb stop.
- Sequencer play/pause and stop, with the playing step and patch name.
- **Oscilloscope:** three independent implementations (Current, Vanilla, Mathiasvr).
  - Display: Freeze, refresh targets up to 240 FPS, resolution (960×300 default or Native), trace width and brightness.
  - Black-overlay ghosting controls, and frame presentation modes.

### Libraries and projects
- **Libraries:** saved patches, sequences and envelope profiles, each with search, select, import, export and delete.
- **Projects:** a project bundles its patches, sequences, draft patch, draft sequence, and undo history. A Demo project is pre-created.
- Projects can be created, loaded, copied, renamed, deleted, imported and exported as a single MessagePack file. Deleting the open saved project keeps its name and editor open as an unsaved project. The browser asks for confirmation if you try to leave while project deletion or archive cleanup is in progress.
- Settings can be exported and imported separately.

### App
- Installable PWA that works offline.
- **Update notice:** "Update Available" appears when a newer version is deployed. Updating flushes storage and asks for approval. If reopening an older install shows "Update Pin Synth", choose "Install update" there.

## User interface and workflows

Screenshots are in `docs/gui/`, taken from v156 with the Demo project, in a 1440×900 window.

### Layout
- The app shows one console at a time: Projects, Synthesizer, Sequencer or Output. Open a console from the main menu (☰, top right), or with Alt + arrow.
- Each console has a header with the logo and its own toolbar. The Projects, Sequencer and Output headers also show the console name.
- Panels are popups with a move grip at the top, a close button (×) and a resize grip at the bottom. The main menu, Saved patches, Saved sequences and Step Panel stay open while you work in the console. When space is tight, scroll inside the Step Panel, Saved patches, Saved sequences or Envelope profiles to reach their actions. Dialogs (Settings, Duplicate, Import, Keyboard shortcuts, Envelope profiles) take focus until closed.
- Every library (projects, patches, sequences, envelope profiles) uses the same list: a search field that accepts `*` wildcards, the list, and the actions Select (multi-select mode), Export All, Export current, Import and Delete. Choosing an item in the list acts on it immediately (load, play or assign).
- Project, patch and sequence library operations block interaction with the rest of the app until they finish. The active operation's dialog remains available. Deleted items stay visible until storage confirms the deletion.
- Projects, patches and sequences use space-free codenames for internal references and show friendly names in the interface. Rename changes the friendly name in the catalog while keeping existing references and the archive file in place. Save As to a new name creates a separate object. Standalone exports use friendly names for objects and their references.
- Export current works from the active project, Matrix or Sequencer, including unnamed drafts. Import opens a draft as unnamed work. Save generates a new name, and Save As lets you choose one.

### Main menu
![Main menu, from the Synthesizer](docs/gui/main-menu.png)
![Main menu, from the Sequencer](docs/gui/main-menu-sequencer.png)
- **Consoles:** Projects, Synthesizer, Sequencer, Output.
- **Edit section:** changes with the console. From the Synthesizer it is "Edit pins": Copy, plus Paste and Clear clipboard once pin settings are copied. From the Sequencer it is "Edit sequence": Cut and Copy; once steps are copied, these are replaced by Paste, Insert and Clear clipboard. Undo and Redo act on the open console.
- End pin solo appears while a pin is soloed. Update Available appears when a newer version is deployed.
- **Preferences:** Dark Mode, Settings, Keyboard shortcuts.

![Settings](docs/gui/settings.png)
- **Settings:** starting oscillator and LFO counts for a new or reset matrix, the internal DSP rate, diagnostic logging (Light or Heavy), Device tone and Engine tone click tests, diagnostic downloads, feedback trace, and Export/Import settings. Changes take effect on Apply.

![Keyboard shortcuts](docs/gui/keyboard-shortcuts.png)

### Projects console
![Projects](docs/gui/projects.png)
![Project Save options](docs/gui/projects-save-options.png)
- The list labels unnamed projects "Unsaved". New project opens an unnamed, unsaved project with a blank Matrix and an empty Sequencer. At startup, the app resumes the last active project or opens a fresh unnamed project if none was active. Choosing a project loads it, with its patches, sequences, working state and undo history. The loaded project is highlighted; "· unsaved" marks unsaved changes.
- Header: Save, and ▾ Save As.
- List actions: New project, Select, Export All, Export current, Import, Delete. The footer shows the active project and its patch and sequence counts.

### Synthesizer console
![Synthesizer](docs/gui/synthesizer.png)
- **Header:**
  - Patch picker: shows the patch in the Matrix, or "Patch · Unsaved". It opens the Saved patches panel, where choosing a patch loads it into the Matrix and plays or retriggers it.
  - New: reset the Matrix to a new patch.
  - Save: overwrite the saved patch shown in the picker, or name a new one. ▾ Save As saves under a new name.
  - Remove: remove the selected oscillator or LFO.
  - Add ▾: add an Oscillator or an LFO. Adding stops audio.
  - Random Patch, Random Envelopes, Undo, Redo.
  - Trigger: restart all source, pin and master envelopes.
  - Play: start or stop the Matrix.
- **Matrix:**
  - Rows are sources: each oscillator's Sine, Triangle and Square outputs, and each LFO's Triangle and Square outputs.
  - Columns are inputs: each oscillator's PWM, Amp, Freq and Sync, and OUT (the output mix).
  - Click an empty pin to connect it, and a connected pin to select it. Ctrl-click selects several pins. Right-click a connected pin for the pin menu. Click a source or an oscillator heading to select it.
  - The line above the Matrix shows the editing context, the connection count and the legend (Empty, Connected, Selected).
- **Controls panel** (right): its heading is "All controls", or "Pin controls" for a selection.
  - Stereo pan; pin volume (or the modulation pins' amplitude); Frequency Offset.
  - Envelopes, with the scope buttons Pin, Source, Master, All and Random.
  - The amplitude envelope and the frequency envelope. Each has Enabled, a profile picker (opens the Envelope profiles dialog), Save and Delete for profiles, the graph, and the Delay, Attack, Sustain, Release, Start, Max and End fields.

![Saved patches panel](docs/gui/synthesizer-saved-patches.png)
![Patch Save options](docs/gui/synthesizer-save-options.png)
![Add menu](docs/gui/synthesizer-add-menu.png)
![A selected pin](docs/gui/synthesizer-pin-selected.png)
![Pin menu](docs/gui/synthesizer-pin-menu.png)
- **Pin menu:** Solo, Delete, Copy envelopes, Paste envelopes.

![Pin scope](docs/gui/synthesizer-pin-scope.png)
- **Solo:** plays only that pin and opens the Pin scope. "Solo ON" and "End solo" appear in the header.

![Envelope profiles](docs/gui/envelope-profiles.png)
- **Envelope profiles:** saved envelope shapes. Choosing one applies it to the envelope in scope.

![Import conflict](docs/gui/import-conflict-dialog.png)
- **Import conflict:** importing a patch, sequence or project with an existing name offers Overwrite, Create New or Cancel. It also lists the sequences that use the matching patches.

### Sequencer console
![Sequencer](docs/gui/sequencer.png)
- **Header:**
  - Sequence picker: shows the sequence name and whether it is unsaved. It opens the Saved sequences panel, where choosing a sequence loads it.
  - Reset: clear the whole current sequence, after confirmation. Saved sequences are kept.
  - Add row.
  - Save, and ▾ Save As.
  - Random Pitches: a playback mode that randomizes pitch.
  - Follow: keep the playing row centered.
  - Zoom out / Zoom in: compact rows, to see more of them.
  - Undo, Redo.
  - Stop: stop and return to the first step.
  - Loop/Once (arrow icon), Play/Pause.
- **Sequence settings:** Tempo (BPM), Order (Forward or Random order) and Pitch Offset. Each sequence owns these.
- **Steps:** each step card has three parts.
  - The step number: click to select; Ctrl-click to toggle; Shift-click for a range. Drag it to move steps; Ctrl-drag copies; Ctrl+Shift-drag inserts.
  - A pitch slider, in semitones.
  - The patch name at the bottom of a step opens the Step Panel.
- **Rows:** the checkbox at the right of a row selects the row. Row actions then appear above the steps: Duplicate, Delete steps, Delete rows, Clear Selected (reset the rows' step settings and unassign their patches; a step with no patch plays nothing), Copy and Move. Copy and Move ask for a target, with End and Cancel.
- The footer shows the selection and playback status.

![Selected step](docs/gui/sequencer-step-selected.png)
![Row actions](docs/gui/sequencer-row-actions.png)
![Saved sequences panel](docs/gui/sequencer-saved-sequences.png)
![Sequence Save options](docs/gui/sequencer-save-options.png)

#### Step Panel
![Step Panel](docs/gui/step-pane.png)
- It opens from a step's patch button. Its title is "Step N · patch name"; clicking the title closes it.
- Edit patch: open this step's saved patch in the Matrix and enable Step Preview. For a Random step its tooltip says "Turn off Random Patch to edit this step".
- Duplicate: opens the Duplicate dialog (number of copies, inserted after the selection).
- Mute: the step is silent. Open: the step continues the previous note. Solo: while any step is soloed, every non soloed step plays nothing; more than one step can be soloed. Solo is only available on steps that have an assigned and available patch or available random patches (not on Open, No patch or Missing Patch steps, or on Random steps when no saved patches exist). Auditioning is still available on non-soloed steps during pause/stop mode. Solo and Mute are mutually exclusive: Solo on a Mute step replaces Mute. A soloed Random step plays a random patch, the same as a non-soloed one.
- All steps / Same patch: when one is on, changes made in the pane apply to every step, or to every step with the same patch, instead of only to the selected steps. Same patch is disabled when the step has no single patch. Changing the step selection turns both off.
- Random Patch: the step plays a random patch from its Random Group. An empty group means all saved patches.
- Random Pitches: the step plays a random pitch.
- Step volume up to 200%.
- All patches list (every saved patch): choosing one assigns it to the step. Random steps also show the Random Group list, with Add and Remove.

![Step Panel for a random step](docs/gui/step-pane-random-group.png)
![Duplicate dialog](docs/gui/duplicate-dialog.png)

### Output console
![Output](docs/gui/output.png)
- Header: Sequencer Play/Pause and Stop, and Output stop (stop audio after the reverb). Unlock/Unlocked makes the reverb settings and wet send independent of the amplitude envelopes.
- Output volume adjusts the mixed stereo signal after reverb and before the shared **Soft clip** knee. The red **CLIP** light follows the displayed oscilloscope window in either switch position. A single pre-knee sample whose magnitude exceeds full scale lights it for that frame. Soft clip rounds the corners of overloaded peaks of either polarity. With Soft clip off, the Output stage clips those peaks at full scale.
- The Output oscilloscope shows the signal sent to the speakers after the shared Output stage. Settings include Version, Refresh rate, Resolution, Frame method, Trace width, Trace brightness, Black duration, Trigger, Independent, Window, Cycles and Range. Freeze holds the waveform, patch name, playback position and CLIP light while audio plays on. Copy window puts the captured scope settings and samples on the clipboard as JSON, including each sample’s playback time, pre-knee and post-knee amplitude, and clipping status.

![Output while the sequence plays](docs/gui/output-playing.png)

### Workflows
- **Projects:** open Projects, then choose a project to load it, or use New project. Save stores the project; Save As stores a copy under a new name. Export and Import move projects as files.
- **Building a patch:**
  - In the Synthesizer, connect pins, then set pan, volume, Frequency Offset and envelopes.
  - Press Play to hear the Matrix, and Trigger to restart its envelopes.
  - Save names the patch, or overwrites the saved patch it was loaded from. Save As stores a new one.
  - Choosing a patch in the Saved patches panel loads it into the Matrix.
- **Building a sequence:**
  - In the Sequencer, add rows and set each step's pitch.
  - Open a step's pane from its patch button, then choose its patch (a saved patch, Random Patch, Mute or Open) and volume.
  - Select steps or rows to duplicate, delete, copy or move them.
  - Set Tempo, Order and Pitch Offset, and Loop or Once.
  - Save names the sequence.
- **Editing a step's patch (Edit patch):**
  - In the Step Panel, click Edit patch to load the saved patch into the Matrix.
  - With Step Preview on, the Sequencer uses unsaved Matrix edits for steps playing that patch. Turn Step Preview off to hear the saved patch.
  - Use Save to update the library and every step assigned to that patch. Save As to an existing name asks before overwriting it.
  - Loading another patch or clicking New offers Save, Discard or Cancel when the Matrix has unsaved changes. Closing the browser tab uses the browser's confirmation.
- **Playing:** Play in the Sequencer or Output header plays the sequence. Play in the Synthesizer plays the Matrix independently, including while the Sequencer is playing.

  ![Sequencer while playing](docs/gui/sequencer-playing.png)
  ![Synthesizer while the sequence plays](docs/gui/synthesizer-during-sequence.png)

### Step patch editing behavior

Selecting a step doesn't store edits, or make any direct edits to patches. Nor does "Edit patch" button -- it's supposed to load the patch in the matrix and switch to matrix, at which point any edits are applied to the hidden patch copy in all steps that use it, but not persisted to disk until user does save or save-as. If edits aren't persisted, then all steps that use the patch should revert to the persisted (pre-edits) copy.
