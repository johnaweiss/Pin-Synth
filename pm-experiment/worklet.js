const VOICE_COUNT = 10;
const VOICE_GAIN = 0.5 / VOICE_COUNT;
const Q_LEN = 1024;
const Q_SCALE = Q_LEN * 4; // 4096
const HALF_Q_SCALE = Q_LEN * 2; // 2048
const TWO_PI = Math.PI * 2;

const FREQ_KEYS = [];
const MOD_FREQ_KEYS = [];
const MOD_AMP_KEYS = [];
const PM_DEPTH_KEYS = [];
for (let v = 1; v <= VOICE_COUNT; v++) {
  FREQ_KEYS.push(`freq${v}`);
  MOD_FREQ_KEYS.push(`modFreq${v}`);
  MOD_AMP_KEYS.push(`modAmp${v}`);
  PM_DEPTH_KEYS.push(`pmDepth${v}`);
}

const workletNow = (typeof performance !== 'undefined' && typeof performance.now === 'function')
  ? () => performance.now()
  : () => Date.now();
const workletClock = (typeof performance !== 'undefined' && typeof performance.now === 'function')
  ? 'perf'
  : 'Date.now';

// Padded 4 KB Float32Array quarter-sine table (1026 entries eliminates bounds checks)
const QUARTER_SINE = new Float32Array(Q_LEN + 2);
for (let j = 0; j < Q_LEN; j++) {
  QUARTER_SINE[j] = Math.sin((j / Q_LEN) * Math.PI * 0.5);
}
QUARTER_SINE[Q_LEN] = 1.0;
QUARTER_SINE[Q_LEN + 1] = 1.0;

const INV_HARM = new Float32Array(11);
for (let h = 1; h <= 10; h++) {
  INV_HARM[h] = 1 / h;
}

// Single-scale quadrant fold lookup (no bounds checks, no int-to-float conversion)
function lutSine(t) {
  let u = t * Q_SCALE;
  let sign = 1;
  if (u >= HALF_Q_SCALE) {
    u -= HALF_Q_SCALE;
    sign = -1;
  }
  if (u > Q_LEN) {
    u = HALF_Q_SCALE - u;
  }
  const idx = u | 0;
  const v0 = QUARTER_SINE[idx];
  return sign * (v0 + (QUARTER_SINE[idx + 1] - v0) * (u - idx));
}

// Single-fold sin + cos extraction using mirror index in the quarter-wave LUT
function lutSinCos(t, outPair) {
  let u = t * Q_SCALE;
  let sinSign = 1;
  let cosSign = 1;
  if (u >= HALF_Q_SCALE) {
    u -= HALF_Q_SCALE;
    sinSign = -1;
    cosSign = -1;
  }
  if (u > Q_LEN) {
    u = HALF_Q_SCALE - u;
    cosSign = -cosSign;
  }
  const idx = u | 0;
  const frac = u - idx;
  const s0 = QUARTER_SINE[idx];
  const cIdx = Q_LEN - idx;
  const c0 = QUARTER_SINE[cIdx];
  outPair[0] = sinSign * (s0 + (QUARTER_SINE[idx + 1] - s0) * frac);
  outPair[1] = cIdx > 0 ? cosSign * (c0 + (QUARTER_SINE[cIdx - 1] - c0) * frac) : 0;
}

function wrapPhase(x, useFloor) {
  if (useFloor) return x - Math.floor(x);
  const w = x % 1;
  return w < 0 ? w + 1 : w;
}

class ConfigurablePmProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    const desc = [];
    for (let v = 0; v < VOICE_COUNT; v++) {
      desc.push(
        { name: FREQ_KEYS[v], defaultValue: 110, minValue: 1, maxValue: 20000, automationRate: 'a-rate' },
        { name: MOD_FREQ_KEYS[v], defaultValue: 0, minValue: 0, maxValue: 20000, automationRate: 'a-rate' },
        { name: MOD_AMP_KEYS[v], defaultValue: 0, minValue: 0, maxValue: 5, automationRate: 'a-rate' },
        { name: PM_DEPTH_KEYS[v], defaultValue: 0, minValue: 0, maxValue: 50, automationRate: 'a-rate' }
      );
    }
    return desc;
  }

  constructor() {
    super();
    this.invSr = 1 / sampleRate;
    this.reportFrames = sampleRate; // Report every 1.0 s to cut IPC 4x

    this.phases = new Float64Array(VOICE_COUNT);
    this.modPhases = new Float64Array(VOICE_COUNT);
    this.curFreq = new Float64Array(VOICE_COUNT);
    this.curModFreq = new Float64Array(VOICE_COUNT);
    this.curModAmp = new Float64Array(VOICE_COUNT);
    this.curPmDepth = new Float64Array(VOICE_COUNT);
    this.curFreq.fill(110);

    this.memBytes = QUARTER_SINE.byteLength + INV_HARM.byteLength +
      this.phases.byteLength + this.modPhases.byteLength +
      this.curFreq.byteLength + this.curModFreq.byteLength +
      this.curModAmp.byteLength + this.curPmDepth.byteLength;

    this.reportedError = false;
    this.stopped = false;

    this.statBusyMs = 0;
    this.statFrames = 0;
    this.statMaxPerSampleMs = 0;
    // [busyMs, audioMs, frames, maxPerSampleMs] — zero-allocation IPC
    this.statsBuf = new Float64Array(4);
    this.sinCosPair = new Float32Array(2);

    this.useParam = true;
    this.useHoist = true;
    this.useLut = true;
    this.useFloor = true;
    this.useSingleWrap = true;
    this.useInvHarm = true;
    this.useEarlyStop = true;

    this.port.postMessage({
      meta: { memBytes: this.memBytes, clock: workletClock }
    });

    this.port.onmessage = (e) => {
      if (!e || !e.data) return;
      const d = e.data;
      if (d.stop) {
        this.stopped = true;
        return;
      }
      if (d.opts) {
        const o = d.opts;
        if ('audioParam' in o) this.useParam = Boolean(o.audioParam);
        if ('blockHoist' in o) this.useHoist = Boolean(o.blockHoist);
        if ('quarterLut' in o) this.useLut = Boolean(o.quarterLut);
        if ('floorWrap' in o) this.useFloor = Boolean(o.floorWrap);
        if ('singlePmWrap' in o) this.useSingleWrap = Boolean(o.singlePmWrap);
        if ('invHarm' in o) this.useInvHarm = Boolean(o.invHarm);
        if ('earlyStop' in o) this.useEarlyStop = Boolean(o.earlyStop);
      }
      if (Array.isArray(d.voices)) {
        const n = Math.min(VOICE_COUNT, d.voices.length);
        for (let v = 0; v < n; v++) {
          const vp = d.voices[v];
          if (!vp) continue;
          if (typeof vp.freq === 'number') this.curFreq[v] = vp.freq;
          if (typeof vp.modFreq === 'number') this.curModFreq[v] = vp.modFreq;
          if (typeof vp.modAmp === 'number') this.curModAmp[v] = vp.modAmp;
          if (typeof vp.pmDepth === 'number') this.curPmDepth[v] = vp.pmDepth;
        }
      } else if (typeof d.voice === 'number' && d.voice >= 0 && d.voice < VOICE_COUNT) {
        const v = d.voice;
        if (typeof d.freq === 'number') this.curFreq[v] = d.freq;
        if (typeof d.modFreq === 'number') this.curModFreq[v] = d.modFreq;
        if (typeof d.modAmp === 'number') this.curModAmp[v] = d.modAmp;
        if (typeof d.pmDepth === 'number') this.curPmDepth[v] = d.pmDepth;
      }
    };
  }

  process(inputs, outputs, parameters) {
    if (this.stopped) return false;

    try {
      const out = outputs[0] && outputs[0][0];
      if (!out || out.length === 0) return true;

      const len = out.length;

      // Timer wraps strictly the per-block DSP computation
      const t0 = workletNow();

      const invSr = this.invSr;
      const useParam = this.useParam;
      const useHoist = this.useHoist;
      const useLut = this.useLut;
      const useFloor = this.useFloor;
      const useSingleWrap = this.useSingleWrap;
      const useInvHarm = this.useInvHarm;
      const useEarlyStop = this.useEarlyStop;
      const allFastOpts = useHoist && useLut && useFloor && useSingleWrap && useInvHarm && useEarlyStop;

      const phases = this.phases;
      const modPhases = this.modPhases;
      const curFreq = this.curFreq;
      const curModFreq = this.curModFreq;
      const curModAmp = this.curModAmp;
      const curPmDepth = this.curPmDepth;
      const sc = this.sinCosPair;

      out.fill(0);

      for (let v = 0; v < VOICE_COUNT; v++) {
        const fArr = parameters[FREQ_KEYS[v]];
        const mArr = parameters[MOD_FREQ_KEYS[v]];
        const aArr = parameters[MOD_AMP_KEYS[v]];
        const dArr = parameters[PM_DEPTH_KEYS[v]];

        const fVary = useParam && fArr.length > 1;
        const mVary = useParam && mArr.length > 1;
        const aVary = useParam && aArr.length > 1;
        const dVary = useParam && dArr.length > 1;

        let phase = phases[v];
        let modPhase = modPhases[v];

        // Fast path: all optimizations on + constant block parameters (hoisted increments + Chebyshev)
        if (allFastOpts && !fVary && !mVary && !aVary && !dVary) {
          const f = useParam ? fArr[0] : curFreq[v];
          const m = useParam ? mArr[0] : curModFreq[v];
          const a = useParam ? aArr[0] : curModAmp[v];
          const d = useParam ? dArr[0] : curPmDepth[v];
          const pInc = f * invSr;
          const mInc = m * invSr;

          if (d === 0 && a === 0) {
            for (let i = 0; i < len; i++) {
              out[i] += lutSine(phase) * VOICE_GAIN;
              phase += pInc;
              if (phase >= 1) phase -= 1;
            }
          } else if (a === 0) {
            for (let i = 0; i < len; i++) {
              const modVal = lutSine(modPhase);
              let pmNorm = phase + modVal * d;
              pmNorm -= Math.floor(pmNorm);
              out[i] += lutSine(pmNorm) * VOICE_GAIN;
              phase += pInc;
              if (phase >= 1) phase -= 1;
              modPhase += mInc;
              if (modPhase >= 1) modPhase -= 1;
            }
          } else if (d === 0) {
            const rawLevel = 1 + a;
            const level = rawLevel > 10 ? 10 : rawLevel;
            const maxH = Math.ceil(level) | 0;
            const rem = level - (maxH - 1);
            const lastW = rem < 1 ? rem : 1;

            for (let i = 0; i < len; i++) {
              lutSinCos(phase, sc);
              const s1 = sc[0];
              const twoC = 2 * sc[1];
              let prev2 = 0;
              let prev1 = s1;
              let sample = s1;

              for (let h = 2; h < maxH; h++) {
                const sH = twoC * prev1 - prev2;
                prev2 = prev1;
                prev1 = sH;
                sample += sH * INV_HARM[h];
              }
              const sLast = twoC * prev1 - prev2;
              sample += lastW * sLast * INV_HARM[maxH];

              out[i] += sample * VOICE_GAIN;
              phase += pInc;
              if (phase >= 1) phase -= 1;
            }
          } else {
            const rawLevel = 1 + a;
            const level = rawLevel > 10 ? 10 : rawLevel;
            const maxH = Math.ceil(level) | 0;
            const rem = level - (maxH - 1);
            const lastW = rem < 1 ? rem : 1;

            for (let i = 0; i < len; i++) {
              const modVal = lutSine(modPhase);
              let pmNorm = phase + modVal * d;
              pmNorm -= Math.floor(pmNorm);

              lutSinCos(pmNorm, sc);
              const s1 = sc[0];
              const twoC = 2 * sc[1];
              let prev2 = 0;
              let prev1 = s1;
              let sample = s1;

              for (let h = 2; h < maxH; h++) {
                const sH = twoC * prev1 - prev2;
                prev2 = prev1;
                prev1 = sH;
                sample += sH * INV_HARM[h];
              }
              const sLast = twoC * prev1 - prev2;
              sample += lastW * sLast * INV_HARM[maxH];

              out[i] += sample * VOICE_GAIN;
              phase += pInc;
              if (phase >= 1) phase -= 1;
              modPhase += mInc;
              if (modPhase >= 1) modPhase -= 1;
            }
          }
        } else {
          // Configurable path for benchmarking individual optimization toggles
          let f = useParam ? fArr[0] : curFreq[v];
          let m = useParam ? mArr[0] : curModFreq[v];
          let a = useParam ? aArr[0] : curModAmp[v];
          let d = useParam ? dArr[0] : curPmDepth[v];

          for (let i = 0; i < len; i++) {
            if (useParam) {
              if (!useHoist) {
                f = fArr.length > 1 ? fArr[i] : fArr[0];
                m = mArr.length > 1 ? mArr[i] : mArr[0];
                a = aArr.length > 1 ? aArr[i] : aArr[0];
                d = dArr.length > 1 ? dArr[i] : dArr[0];
              } else {
                if (fVary) f = fArr[i];
                if (mVary) m = mArr[i];
                if (aVary) a = aArr[i];
                if (dVary) d = dArr[i];
              }
            }

            const modVal = useLut ? lutSine(modPhase) : Math.sin(modPhase * TWO_PI);
            const rawPm = phase + modVal * d;
            const basePhase = useSingleWrap ? wrapPhase(rawPm, useFloor) : rawPm;
            const fundPhase = useSingleWrap ? basePhase : wrapPhase(rawPm, useFloor);

            let sample;
            if (a > 0 || !useEarlyStop) {
              const rawLevel = 1 + a;
              const level = rawLevel < 1 ? 1 : (rawLevel > 10 ? 10 : rawLevel);
              const maxH = useEarlyStop ? (Math.ceil(level) | 0) : 10;

              let s1, twoC;
              if (useLut) {
                lutSinCos(fundPhase, sc);
                s1 = sc[0];
                twoC = 2 * sc[1];
              } else {
                const rad = fundPhase * TWO_PI;
                s1 = Math.sin(rad);
                twoC = 2 * Math.cos(rad);
              }

              let prev2 = 0;
              let prev1 = s1;
              sample = s1;

              for (let h = 2; h <= maxH; h++) {
                const sH = twoC * prev1 - prev2;
                prev2 = prev1;
                prev1 = sH;
                const rem = level - (h - 1);
                const weight = rem <= 0 ? 0 : (rem < 1 ? rem : 1);
                const scale = useInvHarm ? INV_HARM[h] : (1 / h);
                sample += weight * sH * scale;
              }
            } else {
              sample = useLut ? lutSine(fundPhase) : Math.sin(fundPhase * TWO_PI);
            }

            out[i] += sample * VOICE_GAIN;
            phase = wrapPhase(phase + f * invSr, useFloor);
            modPhase = wrapPhase(modPhase + m * invSr, useFloor);
          }
        }

        phases[v] = phase;
        modPhases[v] = modPhase;
      }

      const t1 = workletNow();
      const blockMs = t1 - t0;
      const perSampleMs = blockMs / len;
      this.statBusyMs += blockMs;
      this.statFrames += len;
      if (perSampleMs > this.statMaxPerSampleMs) this.statMaxPerSampleMs = perSampleMs;

      if (this.statFrames >= this.reportFrames) {
        this.statsBuf[0] = this.statBusyMs;
        this.statsBuf[1] = (this.statFrames * invSr) * 1000;
        this.statsBuf[2] = this.statFrames;
        this.statsBuf[3] = this.statMaxPerSampleMs;
        this.port.postMessage(this.statsBuf);
        this.statBusyMs = 0;
        this.statFrames = 0;
        this.statMaxPerSampleMs = 0;
      }

      return true;
    } catch (err) {
      if (!this.reportedError) {
        this.reportedError = true;
        this.port.postMessage({ error: String(err && err.message ? err.message : err) });
      }
      return true;
    }
  }
}

registerProcessor('configurable-pm', ConfigurablePmProcessor);