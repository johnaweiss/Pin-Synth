## **Pure Repeating Buffer (Math.sin Reference)**

* **Exact integer-cycle buffer length (GCD):** Computes the exact repeating sample count from `gcd(sr, gcd(freq, modFreq))` so carrier and modulator phases return to `0` at the end of the buffer.

  * *Artifacts:* None.
  * *Below noise floor:* Yes.
  * *One change to push below noise floor:* Not needed.
* **Implicit full-buffer looping (`src.loop = true` without `loopStart`/`loopEnd`):** Omits `src.loopStart = 0` and `src.loopEnd = audioBuffer.duration` so `AudioBufferSourceNode` loops the exact integer frame count instead of converting floating-point seconds back to samples.

  * *Artifacts:* Eliminates the 1-sample truncation click on every loop wrap.
  * *Below noise floor:* Yes.
  * *One change to push below noise floor:* Not needed.
* **Direct `Math.sin` rendering:** Uses `Math.sin` instead of a LUT to provide an artifact-free reference waveform.

  * *Artifacts:* None.
  * *Below noise floor:* Yes.
  * *One change to push below noise floor:* Not needed.

## **Pure-Wavetable Method (1/4-Wave LUT Repeating Buffer)**

* **Exact integer-cycle buffer with 1/4-wave LUT:** Pre-renders one exact repeating cycle into an `AudioBuffer` (using the GCD sample count and implicit full-buffer looping) while replacing `Math.sin` with a 1,024-entry `Int16Array` quarter-sine table.

  * *Artifacts:* Eliminates loop-wrap clicks and avoids `Math.sin` calls during buffer generation.
  * *Below noise floor:* Yes, when combined with linear interpolation and peak clamping.
  * *One change to push below noise floor:* Use `Float32Array` table values if sub-16-bit precision is required.
* **Odd/even quadrant folding:** Mirrors odd quadrants (`quad \& 1`) and negates the second half-cycle (`quad \& 2`) to reconstruct a full sine wave from 1/4-wave memory.

  * *Artifacts:* None (mathematically identical to full-wave symmetry).
  * *Below noise floor:* Yes.
  * *One change to push below noise floor:* Not needed.
* **Linear interpolation with peak clamping:** Interpolates between `qSine\[idx0]` and `qSine\[idx0 + 1]` (clamping `idx0 >= Q\_LEN` to `sign` and `idx0 + 1 >= Q\_LEN` to `32767`) instead of nearest-neighbor `\& qMask`.

  * *Artifacts:* Eliminates both peak-drop spikes (buzzing when phase hits exact `0.25` or `0.75`) and high-frequency staircase ringing on slow modulation sweeps (pushing LUT error below -130 dB).
  * *Below noise floor:* Yes.
  * *One change to push below noise floor:* Increase `Q\_LEN` (e.g., to 2048 or 4096) or use a `Float32Array` table.

## **Single-Voice Optimizations (Streaming / Per-Sample)**

* **Direct 128-sample `process()` output:** Evaluates samples directly on the audio thread instead of double-buffering whole periods.

  * *Artifacts:* None from buffer swaps; minor staircase quantization at low carrier frequencies or high harmonics (`h = 8..10`) if using nearest-neighbor lookup.
  * *Below noise floor:* Usually yes on music/speech, no on pure low tones or inharmonic ratios without interpolation.
  * *One change to push below noise floor:* Use linear interpolation or increase quarter-sine table length (e.g., from 1024 to 4096 entries).
* **Power-of-two quarter-sine LUT (`Int16Array`) with linear interpolation \& peak clamping:** Uses a 1,024-entry quarter-wave table with linear interpolation (`v0 + (v1 - v0) \* (fIdx - idx0)`) and bounds checking (`if (idx0 >= qLen) return sign`) instead of bitwise masking (`\& qMask`).

  * *Artifacts:* Fixes two artifacts from uninterpolated `\& qMask` lookups: (1) exact peak wraps (`1024 \& 1023 === 0`) dropping peaks from `1.0` to `0.0` (buzzing), and (2) staircase ringing on slow phase sweeps (e.g., 6,963 Hz ringing at 1.7 Hz mod / depth 4).
  * *Below noise floor:* Yes (error < -130 dB).
  * *One change to push below noise floor:* Store table values in `Float32Array` instead of `Int16Array`.
* **Branchless quadrant symmetry:** Computes table index and sign using `(quad \& 1)` and `(quad \& 2)` without branching `if` statements.

  * *Artifacts:* None (mathematically identical to quadrant `if` branches).
  * *Below noise floor:* Yes.
  * *One change to push below noise floor:* Not needed (zero added artifact); to lower base LUT noise, increase `qLen`.
* **Floor phase wrapping (`x -= Math.floor(x)`):** Wraps phase variables into `\[0, 1)` without `%` or negative-phase branches.

  * *Artifacts:* Tiny floating-point rounding drift (1 ULP) when `x` is very large, though resetting or wrapping keeps magnitude small.
  * *Below noise floor:* Yes.
  * *One change to push below noise floor:* Periodically wrap accumulated phase or use `Float64Array` for phase accumulators.
* **Single `pmNorm` wrap per sample:** Wraps `let pmNorm = phase + modVal \* pmDepth; pmNorm -= Math.floor(pmNorm);` once per sample before evaluating partials.

  * *Artifacts:* Up to 1 ULP rounding difference vs. wrapping inside each partial; potential aliasing if `modFreq \* pmDepth` sweeps phase faster than Nyquist.
  * *Below noise floor:* Yes for rounding; no if modulation induces high-frequency aliasing.
  * *One change to push below noise floor:* Oversample the synthesis loop (e.g., 2x or 4x) to push alias sidebands above audible range.
* **Precomputed harmonic reciprocals (`invHarm\[h] = 1 / h`):** Multiplies by `invHarm\[h]` instead of dividing by `h` inside the harmonic loop.

  * *Artifacts:* <= 1 ULP floating-point rounding difference compared to `/ h`.
  * *Below noise floor:* Yes.
  * *One change to push below noise floor:* Store `invHarm` in `Float64Array` instead of `Float32Array`.
* **Early harmonic stop / active harmonic count (`maxH = Math.ceil(level)`):** Stops the `h` loop once `h - 1 >= level` (or `h > activeHarmonics`) instead of iterating to 10.

  * *Artifacts:* None when `level` is clamped to valid bounds; could cause a step if `level` jumps discontinuously across an integer boundary without smoothing.
  * *Below noise floor:* Yes when `level` changes smoothly per sample.
  * *One change to push below noise floor:* Smooth `level` (or `lfoAmp` / `pmDepth`) per sample or via `AudioParam` automation.
* **Block-constant a-rate hoist:** Checks `paramArr.length > 1` once per 128-sample quantum rather than every sample.

  * *Artifacts:* 128-sample control-rate step if an automation curve starts mid-block while treated as constant, though Web Audio passes `length === 128` whenever a-rate varies.
  * *Below noise floor:* Yes.
  * *One change to push below noise floor:* Keep `automationRate: 'a-rate'` and read `paramArr\[i]` whenever `paramArr.length > 1`.
* **Audio-rate AudioParams:** Exposes `freq`, `lfoFreq`, and `lfoAmp` (or `pmDepth`) as `AudioParams` for glitch-free scheduling.

  * *Artifacts:* Zipper noise only if parameters jump abruptly without ramp/smoothing (`setTargetAtTime` / linear ramp).
  * *Below noise floor:* Yes when automated smoothly.
  * *One change to push below noise floor:* Increase smoothing time constant or apply per-sample parameter interpolation.

## **Multi-Voice Optimizations**

* **Hoisted per-voice a-rate flags:** Caches `fArr.length > 1`, `mArr.length > 1`, and depth flags in flat arrays outside the sample loop across N voices (10 oscillators + 10 LFOs).

  * *Artifacts:* None (identical sample values to per-sample `.length` checks).
  * *Below noise floor:* Yes.
  * *One change to push below noise floor:* Not needed (zero added artifact); if voice count scales high, maintain higher `sampleRate` to avoid aliasing.



* **Block-level harmonic weights when modulation is slow/zero:** Computes `maxH` and harmonic weights once per 128-sample block when `modAmp === 0` or `modFreq` is low.

  * *Artifacts:* Slight stair-stepping of harmonic weights at `sampleRate / 128` (\~375 Hz at 48 kHz) if `modFreq` is non-zero.
  * *Below noise floor:* Yes for very slow LFOs, no for fast modulation or high depth.
  * *One change to push below noise floor:* Reduce the render block size (or compute weights per sample when `modAmp > 0`).



* **Voice gating / bypass for silent or static unmodulated voices:** Skips harmonic/PM math for muted, zero-gain, or static pure-sine voices (`modAmp === 0 \&\& pmDepth === 0`).

  * *Artifacts:* Click or thud if a gated voice unmutes or jumps from zero amplitude instantaneously.
  * *Below noise floor:* No if unmuting has a zero-crossing or instantaneous step.
  * *One change to push below noise floor:* Apply a short amplitude envelope ramp (e.g., 5–10 ms) when gating voices on or off.

