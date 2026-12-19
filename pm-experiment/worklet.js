const VOICE_COUNT = 10;
const VOICE_GAIN = 0.5 / VOICE_COUNT;
const Q_LEN = 1024;
const Q_MASK = Q_LEN - 1;
const Q_SCALE = Q_LEN * 4;
const TWO_PI = Math.PI * 2;
const SMOOTH_EPS = 1e-9;
const SLIDER_IDLE_SEC = 0.045;
const XFADE_SEC = 0.010;
const PHASE_SYNC_EPS = 1e-4;

// Contiguous per-voice state layout inside Float64Array(VOICE_COUNT * 10)
const VOICE_STRIDE = 10;
const S_PHASE = 0;
const S_MOD_PHASE = 1;
const S_CUR_FREQ = 2;
const S_CUR_MOD_FREQ = 3;
const S_CUR_MOD_AMP = 4;
const S_CUR_PM_DEPTH = 5;
const S_TGT_FREQ = 6;
const S_TGT_MOD_FREQ = 7;
const S_TGT_MOD_AMP = 8;
const S_TGT_PM_DEPTH = 9;

// Fading-out voice snapshot layout inside Float64Array(VOICE_COUNT * 6)
const OLD_STRIDE = 6;
const O_PHASE = 0;
const O_MOD_PHASE = 1;
const O_FREQ = 2;
const O_MOD_FREQ = 3;
const O_MOD_AMP = 4;
const O_PM_DEPTH = 5;

const HAS_PERF = typeof performance !== 'undefined' && typeof performance.now === 'function';
const WORKLET_CLOCK = HAS_PERF ? 'perf' : 'Date.now';

// Exact 1025-entry quarter-sine table (indices 0..1024, no padding needed for branchless fold)
const QUARTER_SINE = new Float32Array(Q_LEN + 1);
for (let j = 0; j < Q_LEN; j++) {
  QUARTER_SINE[j] = Math.sin((j / Q_LEN) * Math.PI * 0.5);
}
QUARTER_SINE[Q_LEN] = 1.0;

const INV_HARM = new Float64Array(11);
for (let h = 1; h <= 10; h++) {
  INV_HARM[h] = 1 / h;
}

function lutSine(t) {
  const u = t * Q_SCALE;
  const qi = u | 0;
  const quad = qi >>> 10;
  const odd = quad & 1;
  const step = 1 - (odd << 1);
  const idx = ((qi ^ -odd) & Q_MASK) + odd;
  const v0 = QUARTER_SINE[idx];
  return (1 - (quad & 2)) * (v0 + (QUARTER_SINE[idx + step] - v0) * (u - qi));
}

function lutSinCos(t, outPair) {
  const u = t * Q_SCALE;
  const qi = u | 0;
  const frac = u - qi;
  const quad = qi >>> 10;
  const odd = quad & 1;
  const step = 1 - (odd << 1);
  const sIdx = ((qi ^ -odd) & Q_MASK) + odd;
  const cIdx = Q_LEN - sIdx;
  const s0 = QUARTER_SINE[sIdx];
  const c0 = QUARTER_SINE[cIdx];
  outPair[0] = (1 - (quad & 2)) * (s0 + (QUARTER_SINE[sIdx + step] - s0) * frac);
  outPair[1] = (1 - ((quad + 1) & 2)) * (c0 + (QUARTER_SINE[cIdx - step] - c0) * frac);
}

function wrapPhaseFloor(x) {
  return x - Math.floor(x);
}

function wrapPhaseMod(x) {
  const w = x % 1;
  return w < 0 ? w + 1 : w;
}

function calcSyncedPhase(sampleIdx, sr, invSr, freq) {
  if (freq <= 0) return 0;
  const q = Math.floor(sampleIdx / sr);
  const r = sampleIdx - q * sr;
  const fracF = freq - Math.floor(freq);
  const p = q * fracF + (r * freq) * invSr;
  return p - Math.floor(p);
}

function circularPhaseDiff(a, b) {
  let d = a - b;
  d -= Math.floor(d + 0.5);
  return Math.abs(d);
}

function evalVoiceSample(phase, modPhase, a, d, useLut, useFloor, useInvHarm, useEarlyStop, sc) {
  let fundPhase;
  if (d !== 0) {
    const modVal = useLut ? lutSine(modPhase) : Math.sin(modPhase * TWO_PI);
    const rawPm = phase + modVal * d;
    fundPhase = useFloor ? wrapPhaseFloor(rawPm) : wrapPhaseMod(rawPm);
  } else {
    fundPhase = phase;
  }

  const harmActive = !useEarlyStop || (1 + a) > 1;
  if (!harmActive) {
    return useLut ? lutSine(fundPhase) : Math.sin(fundPhase * TWO_PI);
  }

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
  let sample = s1;
  for (let h = 2; h <= maxH; h++) {
    const sH = twoC * prev1 - prev2;
    prev2 = prev1;
    prev1 = sH;
    const rem = level - (h - 1);
    const weight = rem <= 0 ? 0 : (rem < 1 ? rem : 1);
    const scale = useInvHarm ? INV_HARM[h] : (1 / h);
    sample += weight * sH * scale;
  }
  return sample;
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

function kernelPureSine(mix, len, phase, pInc) {
  const q = QUARTER_SINE;
  for (let i = 0; i < len; i++) {
    const u = phase * Q_SCALE;
    const qi = u | 0;
    const quad = qi >>> 10;
    const odd = quad & 1;
    const step = 1 - (odd << 1);
    const idx = ((qi ^ -odd) & Q_MASK) + odd;
    const v0 = q[idx];
    mix[i] += (1 - (quad & 2)) * (v0 + (q[idx + step] - v0) * (u - qi));
    phase += pInc;
    if (phase >= 1) phase -= 1;
  }
  return phase;
}

function kernelPmOnly(mix, len, phase, pInc, modPhase, mInc, d, outPhases) {
  const q = QUARTER_SINE;
  for (let i = 0; i < len; i++) {
    const mu = modPhase * Q_SCALE;
    const mqi = mu | 0;
    const mQuad = mqi >>> 10;
    const mOdd = mQuad & 1;
    const mStep = 1 - (mOdd << 1);
    const mIdx = ((mqi ^ -mOdd) & Q_MASK) + mOdd;
    const mv0 = q[mIdx];
    const modVal = (1 - (mQuad & 2)) * (mv0 + (q[mIdx + mStep] - mv0) * (mu - mqi));

    let pmNorm = phase + modVal * d;
    pmNorm -= Math.floor(pmNorm);

    const u = pmNorm * Q_SCALE;
    const qi = u | 0;
    const quad = qi >>> 10;
    const odd = quad & 1;
    const step = 1 - (odd << 1);
    const idx = ((qi ^ -odd) & Q_MASK) + odd;
    const v0 = q[idx];
    mix[i] += (1 - (quad & 2)) * (v0 + (q[idx + step] - v0) * (u - qi));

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
    const u = phase * Q_SCALE;
    const qi = u | 0;
    const frac = u - qi;
    const quad = qi >>> 10;
    const odd = quad & 1;
    const step = 1 - (odd << 1);
    const sIdx = ((qi ^ -odd) & Q_MASK) + odd;
    const cIdx = Q_LEN - sIdx;
    const s0 = q[sIdx];
    const c0 = q[cIdx];
    const s1 = (1 - (quad & 2)) * (s0 + (q[sIdx + step] - s0) * frac);
    const twoC = ((1 - ((quad + 1) & 2)) << 1) * (c0 + (q[cIdx - step] - c0) * frac);

    mix[i] += unrolledHarmonics(s1, twoC, maxH, lastScale);
    phase += pInc;
    if (phase >= 1) phase -= 1;
  }
  return phase;
}

function kernelPmHarm(mix, len, phase, pInc, modPhase, mInc, d, maxH, lastScale, outPhases) {
  const q = QUARTER_SINE;
  for (let i = 0; i < len; i++) {
    const mu = modPhase * Q_SCALE;
    const mqi = mu | 0;
    const mQuad = mqi >>> 10;
    const mOdd = mQuad & 1;
    const mStep = 1 - (mOdd << 1);
    const mIdx = ((mqi ^ -mOdd) & Q_MASK) + mOdd;
    const mv0 = q[mIdx];
    const modVal = (1 - (mQuad & 2)) * (mv0 + (q[mIdx + mStep] - mv0) * (mu - mqi));

    let pmNorm = phase + modVal * d;
    pmNorm -= Math.floor(pmNorm);

    const u = pmNorm * Q_SCALE;
    const qi = u | 0;
    const frac = u - qi;
    const quad = qi >>> 10;
    const odd = quad & 1;
    const step = 1 - (odd << 1);
    const sIdx = ((qi ^ -odd) & Q_MASK) + odd;
    const cIdx = Q_LEN - sIdx;
    const s0 = q[sIdx];
    const c0 = q[cIdx];
    const s1 = (1 - (quad & 2)) * (s0 + (q[sIdx + step] - s0) * frac);
    const twoC = ((1 - ((quad + 1) & 2)) << 1) * (c0 + (q[cIdx - step] - c0) * frac);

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
  constructor(options) {
    super(options);
    this.invSr = 1 / sampleRate;
    this.smoothAlpha = 1 - Math.exp(-1 / (0.01 * sampleRate)); // 10 ms one-pole smoother
    this.reportFrames = sampleRate;
    this.idleSamples = Math.max(1, Math.round(SLIDER_IDLE_SEC * sampleRate));
    this.xfadeSamples = Math.max(1, Math.round(XFADE_SEC * sampleRate));
    this.invXfadeSamples = 1 / this.xfadeSamples;
    this.totalSamples = 0;

    this.voiceState = new Float64Array(VOICE_COUNT * VOICE_STRIDE);
    for (let v = 0; v < VOICE_COUNT; v++) {
      const off = v * VOICE_STRIDE;
      this.voiceState[off + S_CUR_FREQ] = 110;
      this.voiceState[off + S_TGT_FREQ] = 110;
    }

    this.oldState = new Float64Array(VOICE_COUNT * OLD_STRIDE);
    this.needsSync = new Uint8Array(VOICE_COUNT);
    this.idleCountdown = new Int32Array(VOICE_COUNT);
    this.xfadeRem = new Int32Array(VOICE_COUNT);

    this.mixBuf = new Float64Array(128);
    this.phasePair = new Float64Array(2);
    this.sinCosPair = new Float64Array(2);
    this.harmWeights = new Float64Array(11);

    this.memBytes = QUARTER_SINE.byteLength + INV_HARM.byteLength +
      this.voiceState.byteLength + this.oldState.byteLength +
      this.needsSync.byteLength + this.idleCountdown.byteLength +
      this.xfadeRem.byteLength + this.mixBuf.byteLength +
      this.harmWeights.byteLength;

    this.reportedError = false;
    this.stopped = false;

    this.statBusyMs = 0;
    this.statFrames = 0;
    this.statMaxPerSampleMs = 0;
    // [busyMs, audioMs, frames, maxPerSampleMs]
    this.statsBuf = new Float64Array(4);

    this.useSmooth = true;
    this.useHoist = true;
    this.useLut = true;
    this.useFloor = true;
    this.useInvHarm = true;
    this.useEarlyStop = true;
    this.allFastOpts = true;

    const po = options && options.processorOptions;
    if (po && po.opts) {
      const o = po.opts;
      if ('audioParam' in o) this.useSmooth = Boolean(o.audioParam);
      if ('blockHoist' in o) this.useHoist = Boolean(o.blockHoist);
      if ('quarterLut' in o) this.useLut = Boolean(o.quarterLut);
      if ('floorWrap' in o) this.useFloor = Boolean(o.floorWrap);
      if ('invHarm' in o) this.useInvHarm = Boolean(o.invHarm);
      if ('earlyStop' in o) this.useEarlyStop = Boolean(o.earlyStop);
      this.allFastOpts = this.useHoist && this.useLut && this.useFloor &&
        this.useInvHarm && this.useEarlyStop;
    }
    if (po && po.voices && po.voices.length >= VOICE_COUNT * 4) {
      const src = po.voices;
      const vs = this.voiceState;
      for (let v = 0; v < VOICE_COUNT; v++) {
        const base = v * 4;
        const off = v * VOICE_STRIDE;
        vs[off + S_CUR_FREQ] = vs[off + S_TGT_FREQ] = src[base];
        vs[off + S_CUR_PM_DEPTH] = vs[off + S_TGT_PM_DEPTH] = src[base + 1];
        vs[off + S_CUR_MOD_FREQ] = vs[off + S_TGT_MOD_FREQ] = src[base + 2];
        vs[off + S_CUR_MOD_AMP] = vs[off + S_TGT_MOD_AMP] = src[base + 3];
      }
    }

    this.port.postMessage({
      meta: { memBytes: this.memBytes, clock: WORKLET_CLOCK }
    });

    this.port.onmessage = (e) => {
      if (!e || !e.data) return;
      const d = e.data;
      const vs = this.voiceState;

      if (d instanceof Float64Array) {
        if (d.length >= 5) {
          const v = d[0] | 0;
          if (v >= 0 && v < VOICE_COUNT) {
            const off = v * VOICE_STRIDE;
            const freq = d[1];
            const pmDepth = d[2];
            const modFreq = d[3];
            const modAmp = d[4];
            const freqChanged = freq !== vs[off + S_TGT_FREQ];
            const modFreqChanged = modFreq !== vs[off + S_TGT_MOD_FREQ];
            const pmTurnedOn = vs[off + S_TGT_PM_DEPTH] === 0 && pmDepth > 0 && modFreq > 0;

            vs[off + S_TGT_FREQ] = freq;
            vs[off + S_TGT_PM_DEPTH] = pmDepth;
            vs[off + S_TGT_MOD_FREQ] = modFreq;
            vs[off + S_TGT_MOD_AMP] = modAmp;
            if (!this.useSmooth) {
              vs[off + S_CUR_FREQ] = freq;
              vs[off + S_CUR_PM_DEPTH] = pmDepth;
              vs[off + S_CUR_MOD_FREQ] = modFreq;
              vs[off + S_CUR_MOD_AMP] = modAmp;
            }
            if (freqChanged || modFreqChanged || pmTurnedOn) {
              this.needsSync[v] = 1;
              this.idleCountdown[v] = this.idleSamples;
            }
          }
        }
        return;
      }

      if (d.stop) {
        this.stopped = true;
        return;
      }
      if (d.opts) {
        const o = d.opts;
        if ('audioParam' in o) this.useSmooth = Boolean(o.audioParam);
        if ('blockHoist' in o) this.useHoist = Boolean(o.blockHoist);
        if ('quarterLut' in o) this.useLut = Boolean(o.quarterLut);
        if ('floorWrap' in o) this.useFloor = Boolean(o.floorWrap);
        if ('invHarm' in o) this.useInvHarm = Boolean(o.invHarm);
        if ('earlyStop' in o) this.useEarlyStop = Boolean(o.earlyStop);
        this.allFastOpts = this.useHoist && this.useLut && this.useFloor &&
          this.useInvHarm && this.useEarlyStop;
      }
      if (d.voices instanceof Float64Array && d.voices.length >= VOICE_COUNT * 4) {
        const src = d.voices;
        const old = this.oldState;
        const invSr = this.invSr;
        const sampleIdx = this.totalSamples;
        for (let v = 0; v < VOICE_COUNT; v++) {
          const base = v * 4;
          const off = v * VOICE_STRIDE;
          const freq = src[base];
          const pmDepth = src[base + 1];
          const modFreq = src[base + 2];
          const modAmp = src[base + 3];

          const curF = vs[off + S_CUR_FREQ];
          const curD = vs[off + S_CUR_PM_DEPTH];
          const curM = vs[off + S_CUR_MOD_FREQ];
          const curA = vs[off + S_CUR_MOD_AMP];
          const curP = vs[off + S_PHASE];
          const curMP = vs[off + S_MOD_PHASE];

          const syncPhase = calcSyncedPhase(sampleIdx, sampleRate, invSr, freq);
          const syncModPhase = (pmDepth > 0 && modFreq > 0)
            ? calcSyncedPhase(sampleIdx, sampleRate, invSr, modFreq)
            : 0;

          const paramChanged = freq !== curF || pmDepth !== curD ||
            modFreq !== curM || modAmp !== curA;
          const phaseOff = circularPhaseDiff(curP, syncPhase) > PHASE_SYNC_EPS;
          const modPhaseOff = (pmDepth > 0 && modFreq > 0) &&
            circularPhaseDiff(curMP, syncModPhase) > PHASE_SYNC_EPS;

          vs[off + S_TGT_FREQ] = freq;
          vs[off + S_TGT_PM_DEPTH] = pmDepth;
          vs[off + S_TGT_MOD_FREQ] = modFreq;
          vs[off + S_TGT_MOD_AMP] = modAmp;
          this.needsSync[v] = 0;
          this.idleCountdown[v] = 0;

          if (!paramChanged && !phaseOff && !modPhaseOff) continue;

          if (!this.useSmooth) {
            vs[off + S_CUR_FREQ] = freq;
            vs[off + S_CUR_PM_DEPTH] = pmDepth;
            vs[off + S_CUR_MOD_FREQ] = modFreq;
            vs[off + S_CUR_MOD_AMP] = modAmp;
            vs[off + S_PHASE] = syncPhase;
            vs[off + S_MOD_PHASE] = syncModPhase;
            this.xfadeRem[v] = 0;
          } else {
            if (this.xfadeRem[v] === 0) {
              const oOff = v * OLD_STRIDE;
              old[oOff + O_PHASE] = curP;
              old[oOff + O_MOD_PHASE] = curMP;
              old[oOff + O_FREQ] = curF;
              old[oOff + O_MOD_FREQ] = curM;
              old[oOff + O_MOD_AMP] = curA;
              old[oOff + O_PM_DEPTH] = curD;
              this.xfadeRem[v] = this.xfadeSamples;
            }
            vs[off + S_CUR_FREQ] = freq;
            vs[off + S_CUR_PM_DEPTH] = pmDepth;
            vs[off + S_CUR_MOD_FREQ] = modFreq;
            vs[off + S_CUR_MOD_AMP] = modAmp;
            vs[off + S_PHASE] = syncPhase;
            vs[off + S_MOD_PHASE] = syncModPhase;
          }
        }
      }
    };
  }

  process(inputs, outputs) {
    if (this.stopped) return false;

    try {
      const out = outputs[0] && outputs[0][0];
      if (!out || out.length === 0) return true;

      const len = out.length;
      if (this.mixBuf.length < len) {
        this.mixBuf = new Float64Array(len);
      }
      const mix = this.mixBuf;

      const t0 = HAS_PERF ? performance.now() : Date.now();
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
      const xfadeSamples = this.xfadeSamples;
      const invXfadeSamples = this.invXfadeSamples;
      const blockStart = this.totalSamples;

      const vs = this.voiceState;
      const oldState = this.oldState;
      const needsSync = this.needsSync;
      const idleCountdown = this.idleCountdown;
      const xfadeRem = this.xfadeRem;
      const sc = this.sinCosPair;
      const pp = this.phasePair;
      const harmWeights = this.harmWeights;

      for (let v = 0; v < VOICE_COUNT; v++) {
        const off = v * VOICE_STRIDE;
        let f = vs[off + S_CUR_FREQ];
        let m = vs[off + S_CUR_MOD_FREQ];
        let a = vs[off + S_CUR_MOD_AMP];
        let d = vs[off + S_CUR_PM_DEPTH];
        const tf = vs[off + S_TGT_FREQ];
        const tm = vs[off + S_TGT_MOD_FREQ];
        const ta = vs[off + S_TGT_MOD_AMP];
        const td = vs[off + S_TGT_PM_DEPTH];

        if (!useSmooth) {
          f = tf; m = tm; a = ta; d = td;
          vs[off + S_CUR_FREQ] = f;
          vs[off + S_CUR_MOD_FREQ] = m;
          vs[off + S_CUR_MOD_AMP] = a;
          vs[off + S_CUR_PM_DEPTH] = d;
        } else {
          if (Math.abs(tf - f) < SMOOTH_EPS) { f = tf; vs[off + S_CUR_FREQ] = f; }
          if (Math.abs(tm - m) < SMOOTH_EPS) { m = tm; vs[off + S_CUR_MOD_FREQ] = m; }
          if (Math.abs(ta - a) < SMOOTH_EPS) { a = ta; vs[off + S_CUR_MOD_AMP] = a; }
          if (Math.abs(td - d) < SMOOTH_EPS) { d = td; vs[off + S_CUR_PM_DEPTH] = d; }
        }

        let phase = vs[off + S_PHASE];
        let modPhase = vs[off + S_MOD_PHASE];
        let xRem = xfadeRem[v];

        if (needsSync[v] && xRem === 0) {
          idleCountdown[v] -= len;
          if (idleCountdown[v] <= 0) {
            needsSync[v] = 0;
            idleCountdown[v] = 0;
            const syncPhase = calcSyncedPhase(blockStart, sampleRate, invSr, tf);
            const syncModPhase = (td > 0 && tm > 0)
              ? calcSyncedPhase(blockStart, sampleRate, invSr, tm)
              : 0;
            const phaseOff = circularPhaseDiff(phase, syncPhase) > PHASE_SYNC_EPS;
            const modPhaseOff = (td > 0 && tm > 0) &&
              circularPhaseDiff(modPhase, syncModPhase) > PHASE_SYNC_EPS;
            if (phaseOff || modPhaseOff) {
              const oOff = v * OLD_STRIDE;
              oldState[oOff + O_PHASE] = phase;
              oldState[oOff + O_MOD_PHASE] = modPhase;
              oldState[oOff + O_FREQ] = f;
              oldState[oOff + O_MOD_FREQ] = m;
              oldState[oOff + O_MOD_AMP] = a;
              oldState[oOff + O_PM_DEPTH] = d;

              f = tf; m = tm; a = ta; d = td;
              vs[off + S_CUR_FREQ] = f;
              vs[off + S_CUR_MOD_FREQ] = m;
              vs[off + S_CUR_MOD_AMP] = a;
              vs[off + S_CUR_PM_DEPTH] = d;
              phase = syncPhase;
              modPhase = syncModPhase;
              xRem = xfadeSamples;
            }
          }
        }

        const fVary = useSmooth && f !== tf;
        const mVary = useSmooth && m !== tm;
        const aVary = useSmooth && a !== ta;
        const dVary = useSmooth && d !== td;

        if (xRem > 0) {
          const oOff = v * OLD_STRIDE;
          let oldPhase = oldState[oOff + O_PHASE];
          let oldModPhase = oldState[oOff + O_MOD_PHASE];
          const oldF = oldState[oOff + O_FREQ];
          const oldM = oldState[oOff + O_MOD_FREQ];
          const oldA = oldState[oOff + O_MOD_AMP];
          const oldD = oldState[oOff + O_PM_DEPTH];
          const oldPmActive = oldD !== 0;
          const pmActive = dVary || d !== 0;

          for (let i = 0; i < len; i++) {
            if (fVary) f += (tf - f) * alpha;
            if (mVary) m += (tm - m) * alpha;
            if (aVary) a += (ta - a) * alpha;
            if (dVary) d += (td - d) * alpha;

            const newSample = evalVoiceSample(
              phase, modPhase, a, d,
              useLut, useFloor, useInvHarm, useEarlyStop, sc
            );

            if (xRem > 0) {
              const oldSample = evalVoiceSample(
                oldPhase, oldModPhase, oldA, oldD,
                useLut, useFloor, useInvHarm, useEarlyStop, sc
              );
              const t = (xfadeSamples - xRem) * invXfadeSamples;
              const g = t * t * (3 - 2 * t);
              mix[i] += oldSample * (1 - g) + newSample * g;

              oldPhase = useFloor
                ? wrapPhaseFloor(oldPhase + oldF * invSr)
                : wrapPhaseMod(oldPhase + oldF * invSr);
              if (oldPmActive) {
                oldModPhase = useFloor
                  ? wrapPhaseFloor(oldModPhase + oldM * invSr)
                  : wrapPhaseMod(oldModPhase + oldM * invSr);
              }
              xRem--;
            } else {
              mix[i] += newSample;
            }

            phase = useFloor ? wrapPhaseFloor(phase + f * invSr) : wrapPhaseMod(phase + f * invSr);
            if (pmActive) {
              modPhase = useFloor ? wrapPhaseFloor(modPhase + m * invSr) : wrapPhaseMod(modPhase + m * invSr);
            }
          }

          oldState[oOff + O_PHASE] = oldPhase;
          oldState[oOff + O_MOD_PHASE] = oldModPhase;
          xfadeRem[v] = xRem;
          vs[off + S_CUR_FREQ] = f;
          vs[off + S_CUR_MOD_FREQ] = m;
          vs[off + S_CUR_MOD_AMP] = a;
          vs[off + S_CUR_PM_DEPTH] = d;
        } else if (allFastOpts && !fVary && !mVary && !aVary && !dVary) {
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

          vs[off + S_CUR_FREQ] = f;
          vs[off + S_CUR_MOD_FREQ] = m;
          vs[off + S_CUR_MOD_AMP] = a;
          vs[off + S_CUR_PM_DEPTH] = d;
        }

        vs[off + S_PHASE] = phase;
        vs[off + S_MOD_PHASE] = modPhase;
      }

      for (let i = 0; i < len; i++) {
        out[i] = mix[i] * VOICE_GAIN;
      }

      this.totalSamples += len;

      const t1 = HAS_PERF ? performance.now() : Date.now();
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