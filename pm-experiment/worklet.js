const VOICE_COUNT = 10;
const VOICE_GAIN = 0.5 / VOICE_COUNT;
const Q_LEN = 1024;
const Q_SCALE = Q_LEN * 4; // 4096
const HALF_Q_SCALE = Q_LEN * 2; // 2048
const TWO_PI = Math.PI * 2;
const SMOOTH_EPS = 1e-9;

const HAS_PERF = typeof performance !== 'undefined' && typeof performance.now === 'function';
const WORKLET_CLOCK = HAS_PERF ? 'perf' : 'Date.now';

// Leading-zero padded quarter-sine table (1027 entries eliminates all bounds checks)
const QUARTER_SINE = new Float32Array(Q_LEN + 3);
QUARTER_SINE[0] = 0.0;
for (let j = 0; j < Q_LEN; j++) {
  QUARTER_SINE[j + 1] = Math.sin((j / Q_LEN) * Math.PI * 0.5);
}
QUARTER_SINE[Q_LEN + 1] = 1.0;
QUARTER_SINE[Q_LEN + 2] = 1.0;

const INV_HARM = new Float64Array(11);
for (let h = 1; h <= 10; h++) {
  INV_HARM[h] = 1 / h;
}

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
  const sIdx = idx + 1;
  const v0 = QUARTER_SINE[sIdx];
  return sign * (v0 + (QUARTER_SINE[sIdx + 1] - v0) * (u - idx));
}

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
  const sIdx = idx + 1;
  const cIdx = Q_LEN + 1 - idx;
  const s0 = QUARTER_SINE[sIdx];
  const c0 = QUARTER_SINE[cIdx];
  outPair[0] = sinSign * (s0 + (QUARTER_SINE[sIdx + 1] - s0) * frac);
  outPair[1] = cosSign * (c0 + (QUARTER_SINE[cIdx - 1] - c0) * frac);
}

function wrapPhaseFloor(x) {
  return x - Math.floor(x);
}

function wrapPhaseMod(x) {
  const w = x % 1;
  return w < 0 ? w + 1 : w;
}

function unrolledHarmonics(s1, twoC, maxH, lastScale) {
  const s2 = twoC * s1;
  if (maxH === 2) return s1 + s2 * lastScale;
  const s3 = twoC * s2 - s1;
  if (maxH === 3) return s1 + s2 * 0.5 + s3 * lastScale;
  const s4 = twoC * s3 - s2;
  if (maxH === 4) return s1 + s2 * 0.5 + s3 * 0.3333333333333333 + s4 * lastScale;
  const s5 = twoC * s4 - s3;
  if (maxH === 5) return s1 + s2 * 0.5 + s3 * 0.3333333333333333 + s4 * 0.25 + s5 * lastScale;
  const s6 = twoC * s5 - s4;
  return s1 + s2 * 0.5 + s3 * 0.3333333333333333 + s4 * 0.25 + s5 * 0.2 + s6 * lastScale;
}

// Monomorphic fast-path kernels (accumulate unscaled into Float64Array mix)
function kernelPureSine(mix, len, phase, pInc) {
  const q = QUARTER_SINE;
  for (let i = 0; i < len; i++) {
    let u = phase * Q_SCALE;
    let sign = 1;
    if (u >= HALF_Q_SCALE) { u -= HALF_Q_SCALE; sign = -1; }
    if (u > Q_LEN) u = HALF_Q_SCALE - u;
    const idx = u | 0;
    const sIdx = idx + 1;
    const v0 = q[sIdx];
    mix[i] += sign * (v0 + (q[sIdx + 1] - v0) * (u - idx));
    phase += pInc;
    if (phase >= 1) phase -= 1;
  }
  return phase;
}

function kernelPmOnly(mix, len, phase, pInc, modPhase, mInc, d, outPhases) {
  const q = QUARTER_SINE;
  for (let i = 0; i < len; i++) {
    let mu = modPhase * Q_SCALE;
    let mSign = 1;
    if (mu >= HALF_Q_SCALE) { mu -= HALF_Q_SCALE; mSign = -1; }
    if (mu > Q_LEN) mu = HALF_Q_SCALE - mu;
    const mIdx = mu | 0;
    const msIdx = mIdx + 1;
    const mv0 = q[msIdx];
    const modVal = mSign * (mv0 + (q[msIdx + 1] - mv0) * (mu - mIdx));

    let pmNorm = phase + modVal * d;
    pmNorm -= Math.floor(pmNorm);

    let u = pmNorm * Q_SCALE;
    let sign = 1;
    if (u >= HALF_Q_SCALE) { u -= HALF_Q_SCALE; sign = -1; }
    if (u > Q_LEN) u = HALF_Q_SCALE - u;
    const idx = u | 0;
    const sIdx = idx + 1;
    const v0 = q[sIdx];
    mix[i] += sign * (v0 + (q[sIdx + 1] - v0) * (u - idx));

    phase += pInc;
    if (phase >= 1) phase -= 1;
    modPhase += mInc;
    if (modPhase >= 1) modPhase -= 1;
  }
  outPhases[0] = phase;
  outPhases[1] = modPhase;
}

function kernelHarmOnly(mix, len, phase, pInc, maxH, lastScale) {
  const q = QUARTER_SINE;
  for (let i = 0; i < len; i++) {
    let u = phase * Q_SCALE;
    let sinSign = 1;
    let cosSign = 1;
    if (u >= HALF_Q_SCALE) { u -= HALF_Q_SCALE; sinSign = -1; cosSign = -1; }
    if (u > Q_LEN) { u = HALF_Q_SCALE - u; cosSign = -cosSign; }
    const idx = u | 0;
    const frac = u - idx;
    const sIdx = idx + 1;
    const cIdx = Q_LEN + 1 - idx;
    const s0 = q[sIdx];
    const c0 = q[cIdx];
    const s1 = sinSign * (s0 + (q[sIdx + 1] - s0) * frac);
    const twoC = 2 * cosSign * (c0 + (q[cIdx - 1] - c0) * frac);

    mix[i] += unrolledHarmonics(s1, twoC, maxH, lastScale);
    phase += pInc;
    if (phase >= 1) phase -= 1;
  }
  return phase;
}

function kernelPmHarm(mix, len, phase, pInc, modPhase, mInc, d, maxH, lastScale, outPhases) {
  const q = QUARTER_SINE;
  for (let i = 0; i < len; i++) {
    let mu = modPhase * Q_SCALE;
    let mSign = 1;
    if (mu >= HALF_Q_SCALE) { mu -= HALF_Q_SCALE; mSign = -1; }
    if (mu > Q_LEN) mu = HALF_Q_SCALE - mu;
    const mIdx = mu | 0;
    const msIdx = mIdx + 1;
    const mv0 = q[msIdx];
    const modVal = mSign * (mv0 + (q[msIdx + 1] - mv0) * (mu - mIdx));

    let pmNorm = phase + modVal * d;
    pmNorm -= Math.floor(pmNorm);

    let u = pmNorm * Q_SCALE;
    let sinSign = 1;
    let cosSign = 1;
    if (u >= HALF_Q_SCALE) { u -= HALF_Q_SCALE; sinSign = -1; cosSign = -1; }
    if (u > Q_LEN) { u = HALF_Q_SCALE - u; cosSign = -cosSign; }
    const idx = u | 0;
    const frac = u - idx;
    const sIdx = idx + 1;
    const cIdx = Q_LEN + 1 - idx;
    const s0 = q[sIdx];
    const c0 = q[cIdx];
    const s1 = sinSign * (s0 + (q[sIdx + 1] - s0) * frac);
    const twoC = 2 * cosSign * (c0 + (q[cIdx - 1] - c0) * frac);

    mix[i] += unrolledHarmonics(s1, twoC, maxH, lastScale);
    phase += pInc;
    if (phase >= 1) phase -= 1;
    modPhase += mInc;
    if (modPhase >= 1) modPhase -= 1;
  }
  outPhases[0] = phase;
  outPhases[1] = modPhase;
}

class ConfigurablePmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.invSr = 1 / sampleRate;
    this.smoothAlpha = 1 - Math.exp(-1 / (0.01 * sampleRate)); // 10 ms one-pole smoother
    this.reportFrames = sampleRate;

    this.phases = new Float64Array(VOICE_COUNT);
    this.modPhases = new Float64Array(VOICE_COUNT);
    this.curFreq = new Float64Array(VOICE_COUNT);
    this.curModFreq = new Float64Array(VOICE_COUNT);
    this.curModAmp = new Float64Array(VOICE_COUNT);
    this.curPmDepth = new Float64Array(VOICE_COUNT);
    this.tgtFreq = new Float64Array(VOICE_COUNT);
    this.tgtModFreq = new Float64Array(VOICE_COUNT);
    this.tgtModAmp = new Float64Array(VOICE_COUNT);
    this.tgtPmDepth = new Float64Array(VOICE_COUNT);
    this.curFreq.fill(110);
    this.tgtFreq.fill(110);

    this.sharedParams = null;
    this.mixBuf = new Float64Array(128);
    this.phasePair = new Float64Array(2);
    this.sinCosPair = new Float64Array(2);
    this.harmWeights = new Float64Array(11);

    this.memBytes = QUARTER_SINE.byteLength + INV_HARM.byteLength +
      this.phases.byteLength + this.modPhases.byteLength +
      this.curFreq.byteLength + this.curModFreq.byteLength +
      this.curModAmp.byteLength + this.curPmDepth.byteLength +
      this.tgtFreq.byteLength + this.tgtModFreq.byteLength +
      this.tgtModAmp.byteLength + this.tgtPmDepth.byteLength +
      this.mixBuf.byteLength + this.harmWeights.byteLength;

    this.reportedError = false;
    this.stopped = false;

    this.statBusyMs = 0;
    this.statFrames = 0;
    this.statsBuf = new Float64Array(2);

    this.useSmooth = true;
    this.useHoist = true;
    this.useLut = true;
    this.useFloor = true;
    this.useSingleWrap = true;
    this.useInvHarm = true;
    this.useEarlyStop = true;
    this.allFastOpts = true;

    this.port.postMessage({
      meta: { memBytes: this.memBytes, clock: WORKLET_CLOCK }
    });

    this.port.onmessage = (e) => {
      if (!e || !e.data) return;
      const d = e.data;
      if (d.stop) {
        this.stopped = true;
        return;
      }
      if (d.sharedBuf) {
        this.sharedParams = new Float64Array(d.sharedBuf);
      }
      if (d.opts) {
        const o = d.opts;
        if ('audioParam' in o) this.useSmooth = Boolean(o.audioParam);
        if ('blockHoist' in o) this.useHoist = Boolean(o.blockHoist);
        if ('quarterLut' in o) this.useLut = Boolean(o.quarterLut);
        if ('floorWrap' in o) this.useFloor = Boolean(o.floorWrap);
        if ('singlePmWrap' in o) this.useSingleWrap = Boolean(o.singlePmWrap);
        if ('invHarm' in o) this.useInvHarm = Boolean(o.invHarm);
        if ('earlyStop' in o) this.useEarlyStop = Boolean(o.earlyStop);
        this.allFastOpts = this.useHoist && this.useLut && this.useFloor &&
          this.useSingleWrap && this.useInvHarm && this.useEarlyStop;
      }
      if (Array.isArray(d.voices)) {
        const n = Math.min(VOICE_COUNT, d.voices.length);
        const snap = Boolean(d.snap) || !this.useSmooth;
        for (let v = 0; v < n; v++) {
          const vp = d.voices[v];
          if (!vp) continue;
          if (typeof vp.freq === 'number') {
            this.tgtFreq[v] = vp.freq;
            if (snap) this.curFreq[v] = vp.freq;
          }
          if (typeof vp.modFreq === 'number') {
            this.tgtModFreq[v] = vp.modFreq;
            if (snap) this.curModFreq[v] = vp.modFreq;
          }
          if (typeof vp.modAmp === 'number') {
            this.tgtModAmp[v] = vp.modAmp;
            if (snap) this.curModAmp[v] = vp.modAmp;
          }
          if (typeof vp.pmDepth === 'number') {
            this.tgtPmDepth[v] = vp.pmDepth;
            if (snap) this.curPmDepth[v] = vp.pmDepth;
          }
        }
      } else if (typeof d.voice === 'number' && d.voice >= 0 && d.voice < VOICE_COUNT) {
        const v = d.voice;
        const snap = !this.useSmooth;
        if (typeof d.freq === 'number') {
          this.tgtFreq[v] = d.freq;
          if (snap) this.curFreq[v] = d.freq;
        }
        if (typeof d.modFreq === 'number') {
          this.tgtModFreq[v] = d.modFreq;
          if (snap) this.curModFreq[v] = d.modFreq;
        }
        if (typeof d.modAmp === 'number') {
          this.tgtModAmp[v] = d.modAmp;
          if (snap) this.curModAmp[v] = d.modAmp;
        }
        if (typeof d.pmDepth === 'number') {
          this.tgtPmDepth[v] = d.pmDepth;
          if (snap) this.curPmDepth[v] = d.pmDepth;
        }
      }
    };
  }

  process(inputs, outputs) {
    if (this.stopped) return false;
    const t0 = HAS_PERF ? performance.now() : Date.now();

    try {
      const out = outputs[0] && outputs[0][0];
      if (!out || out.length === 0) return true;

      const len = out.length;
      if (this.mixBuf.length < len) {
        this.mixBuf = new Float64Array(len);
      }
      const mix = this.mixBuf;
      mix.fill(0, 0, len);

      const invSr = this.invSr;
      const alpha = this.smoothAlpha;
      const useSmooth = this.useSmooth;
      const useHoist = this.useHoist;
      const useLut = this.useLut;
      const useFloor = this.useFloor;
      const useInvHarm = this.useInvHarm;
      const useEarlyStop = this.useEarlyStop;
      const allFastOpts = this.allFastOpts;

      const phases = this.phases;
      const modPhases = this.modPhases;
      const curFreq = this.curFreq;
      const curModFreq = this.curModFreq;
      const curModAmp = this.curModAmp;
      const curPmDepth = this.curPmDepth;
      const tgtFreq = this.tgtFreq;
      const tgtModFreq = this.tgtModFreq;
      const tgtModAmp = this.tgtModAmp;
      const tgtPmDepth = this.tgtPmDepth;
      const shared = this.sharedParams;
      const sc = this.sinCosPair;
      const pp = this.phasePair;
      const harmWeights = this.harmWeights;

      if (shared) {
        for (let v = 0; v < VOICE_COUNT; v++) {
          const base = v * 4;
          tgtFreq[v] = shared[base];
          tgtPmDepth[v] = shared[base + 1];
          tgtModFreq[v] = shared[base + 2];
          tgtModAmp[v] = shared[base + 3];
        }
      }

      for (let v = 0; v < VOICE_COUNT; v++) {
        let f = curFreq[v];
        let m = curModFreq[v];
        let a = curModAmp[v];
        let d = curPmDepth[v];
        const tf = tgtFreq[v];
        const tm = tgtModFreq[v];
        const ta = tgtModAmp[v];
        const td = tgtPmDepth[v];

        if (!useSmooth) {
          f = tf; m = tm; a = ta; d = td;
          curFreq[v] = f; curModFreq[v] = m; curModAmp[v] = a; curPmDepth[v] = d;
        } else {
          if (Math.abs(tf - f) < SMOOTH_EPS) { f = tf; curFreq[v] = f; }
          if (Math.abs(tm - m) < SMOOTH_EPS) { m = tm; curModFreq[v] = m; }
          if (Math.abs(ta - a) < SMOOTH_EPS) { a = ta; curModAmp[v] = a; }
          if (Math.abs(td - d) < SMOOTH_EPS) { d = td; curPmDepth[v] = d; }
        }

        const fVary = useSmooth && f !== tf;
        const mVary = useSmooth && m !== tm;
        const aVary = useSmooth && a !== ta;
        const dVary = useSmooth && d !== td;

        let phase = phases[v];
        let modPhase = modPhases[v];

        // Fast path: all optimizations enabled + settled parameters
        if (allFastOpts && !fVary && !mVary && !aVary && !dVary) {
          const pInc = f * invSr;
          const mInc = m * invSr;
          const hasHarm = (1 + a) > 1;

          if (d === 0 && !hasHarm) {
            phase = kernelPureSine(mix, len, phase, pInc);
          } else if (!hasHarm) {
            kernelPmOnly(mix, len, phase, pInc, modPhase, mInc, d, pp);
            phase = pp[0];
            modPhase = pp[1];
          } else if (d === 0) {
            const rawLevel = 1 + a;
            const level = rawLevel > 6 ? 6 : rawLevel;
            const maxH = Math.ceil(level) | 0;
            const rem = level - (maxH - 1);
            const lastScale = (rem < 1 ? rem : 1) * INV_HARM[maxH];
            phase = kernelHarmOnly(mix, len, phase, pInc, maxH, lastScale);
          } else {
            const rawLevel = 1 + a;
            const level = rawLevel > 6 ? 6 : rawLevel;
            const maxH = Math.ceil(level) | 0;
            const rem = level - (maxH - 1);
            const lastScale = (rem < 1 ? rem : 1) * INV_HARM[maxH];
            kernelPmHarm(mix, len, phase, pInc, modPhase, mInc, d, maxH, lastScale, pp);
            phase = pp[0];
            modPhase = pp[1];
          }
        } else {
          // Configurable / actively smoothing path
          const pmActive = dVary || d !== 0;
          const harmActive = !useEarlyStop || aVary || (1 + a) > 1;
          const hoistHarm = harmActive && useHoist && !aVary;
          let blockMaxH = 1;

          if (hoistHarm) {
            const rawLevel = 1 + a;
            const blockLevel = rawLevel < 1 ? 1 : (rawLevel > 10 ? 10 : rawLevel);
            blockMaxH = useEarlyStop ? (Math.ceil(blockLevel) | 0) : 10;
            for (let h = 2; h <= blockMaxH; h++) {
              const rem = blockLevel - (h - 1);
              const weight = rem <= 0 ? 0 : (rem < 1 ? rem : 1);
              harmWeights[h] = weight * (useInvHarm ? INV_HARM[h] : (1 / h));
            }
          }

          for (let i = 0; i < len; i++) {
            if (fVary) f += (tf - f) * alpha;
            if (mVary) m += (tm - m) * alpha;
            if (aVary) a += (ta - a) * alpha;
            if (dVary) d += (td - d) * alpha;

            let fundPhase;
            if (pmActive) {
              const modVal = useLut ? lutSine(modPhase) : Math.sin(modPhase * TWO_PI);
              const rawPm = phase + modVal * d;
              fundPhase = useFloor ? wrapPhaseFloor(rawPm) : wrapPhaseMod(rawPm);
            } else {
              fundPhase = phase;
            }

            let sample;
            if (hoistHarm) {
              if (blockMaxH <= 1) {
                sample = useLut ? lutSine(fundPhase) : Math.sin(fundPhase * TWO_PI);
              } else {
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
                for (let h = 2; h <= blockMaxH; h++) {
                  const sH = twoC * prev1 - prev2;
                  prev2 = prev1;
                  prev1 = sH;
                  sample += sH * harmWeights[h];
                }
              }
            } else if (harmActive) {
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

            mix[i] += sample;
            phase = useFloor ? wrapPhaseFloor(phase + f * invSr) : wrapPhaseMod(phase + f * invSr);
            if (pmActive) {
              modPhase = useFloor ? wrapPhaseFloor(modPhase + m * invSr) : wrapPhaseMod(modPhase + m * invSr);
            }
          }

          curFreq[v] = f;
          curModFreq[v] = m;
          curModAmp[v] = a;
          curPmDepth[v] = d;
        }

        phases[v] = phase;
        modPhases[v] = modPhase;
      }

      for (let i = 0; i < len; i++) {
        out[i] = mix[i] * VOICE_GAIN;
      }

      const t1 = HAS_PERF ? performance.now() : Date.now();
      this.statBusyMs += (t1 - t0);
      this.statFrames += len;
      if (this.statFrames >= this.reportFrames) {
        this.statsBuf[0] = this.statBusyMs;
        this.statsBuf[1] = (this.statFrames * invSr) * 1000;
        this.port.postMessage(this.statsBuf);
        this.statBusyMs = 0;
        this.statFrames = 0;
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