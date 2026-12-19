const VOICE_COUNT = 10;
const VOICE_GAIN = 0.5 / VOICE_COUNT;
const Q_LEN = 1024;
const Q_MASK = Q_LEN - 1;
const Q_SCALE = Q_LEN * 4;
const TWO_PI = Math.PI * 2;
const SMOOTH_EPS = 1e-9;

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
  constructor() {
    super();
    this.invSr = 1 / sampleRate;
    this.smoothAlpha = 1 - Math.exp(-1 / (0.01 * sampleRate)); // 10 ms one-pole smoother
    this.reportFrames = sampleRate;

    this.voiceState = new Float64Array(VOICE_COUNT * VOICE_STRIDE);
    for (let v = 0; v < VOICE_COUNT; v++) {
      const off = v * VOICE_STRIDE;
      this.voiceState[off + S_CUR_FREQ] = 110;
      this.voiceState[off + S_TGT_FREQ] = 110;
    }

    this.mixBuf = new Float64Array(128);
    this.phasePair = new Float64Array(2);
    this.sinCosPair = new Float64Array(2);
    this.harmWeights = new Float64Array(11);

    this.memBytes = QUARTER_SINE.byteLength + INV_HARM.byteLength +
      this.voiceState.byteLength + this.mixBuf.byteLength +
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

    this.debugBlock = 0;
    this.debugLogOnSettle = false;
    this.debugEmitState = (event) => {
      const vs = this.voiceState;
      const f0 = vs[S_CUR_FREQ] || 110;
      const p0 = vs[S_PHASE];
      const voices = [];
      for (let v = 0; v < VOICE_COUNT; v++) {
        const off = v * VOICE_STRIDE;
        const fv = vs[off + S_CUR_FREQ];
        const pv = vs[off + S_PHASE];
        const hv = vs[off + S_CUR_MOD_AMP];
        if (v >= 4 && fv === 110 && hv === 0) continue;
        let diff = (pv - (fv / f0) * p0) % 1;
        if (diff > 0.5) diff -= 1;
        if (diff < -0.5) diff += 1;
        voices.push({
          v: v + 1,
          curFreq: +fv.toFixed(4),
          tgtFreq: vs[off + S_TGT_FREQ],
          curHarm: +hv.toFixed(4),
          tgtHarm: vs[off + S_TGT_MOD_AMP],
          phase: +pv.toFixed(6),
          relPhaseDeg: +(diff * 360).toFixed(2)
        });
      }
      this.port.postMessage({
        debug: {
          event,
          block: this.debugBlock,
          useSmooth: this.useSmooth,
          allFastOpts: this.allFastOpts,
          voices
        }
      });
    };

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
            const prevFreq = vs[off + S_CUR_FREQ];
            const prevHarm = vs[off + S_CUR_MOD_AMP];
            const freq = d[1];
            const pmDepth = d[2];
            const modFreq = d[3];
            const modAmp = d[4];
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
            this.debugLogOnSettle = true;
            this.port.postMessage({
              debug: {
                event: 'onmessage-voice',
                block: this.debugBlock,
                v: v + 1,
                useSmooth: this.useSmooth,
                prevFreq,
                tgtFreq: freq,
                prevHarm,
                tgtHarm: modAmp,
                phaseAtMsg: +vs[off + S_PHASE].toFixed(6)
              }
            });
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
        const snap = Boolean(d.snap) || !this.useSmooth;
        for (let v = 0; v < VOICE_COUNT; v++) {
          const base = v * 4;
          const off = v * VOICE_STRIDE;
          const freq = src[base];
          const pmDepth = src[base + 1];
          const modFreq = src[base + 2];
          const modAmp = src[base + 3];
          vs[off + S_TGT_FREQ] = freq;
          vs[off + S_TGT_PM_DEPTH] = pmDepth;
          vs[off + S_TGT_MOD_FREQ] = modFreq;
          vs[off + S_TGT_MOD_AMP] = modAmp;
          if (snap) {
            vs[off + S_CUR_FREQ] = freq;
            vs[off + S_CUR_PM_DEPTH] = pmDepth;
            vs[off + S_CUR_MOD_FREQ] = modFreq;
            vs[off + S_CUR_MOD_AMP] = modAmp;
          }
        }
        this.debugLogOnSettle = true;
        this.debugEmitState(`onmessage-bulk(snap=${snap})`);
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

      this.debugBlock++;
      let debugAnyVary = false;

      const invSr = this.invSr;
      const alpha = this.smoothAlpha;
      const useSmooth = this.useSmooth;
      const useHoist = this.useHoist;
      const useLut = this.useLut;
      const useFloor = this.useFloor;
      const useInvHarm = this.useInvHarm;
      const useEarlyStop = this.useEarlyStop;
      const allFastOpts = this.allFastOpts;

      const vs = this.voiceState;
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

        const fVary = useSmooth && f !== tf;
        const mVary = useSmooth && m !== tm;
        const aVary = useSmooth && a !== ta;
        const dVary = useSmooth && d !== td;
        if (fVary || mVary || aVary || dVary) debugAnyVary = true;

        let phase = vs[off + S_PHASE];
        let modPhase = vs[off + S_MOD_PHASE];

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

      if (this.debugBlock === 1) {
        this.debugEmitState('first-block');
        if (!debugAnyVary) this.debugLogOnSettle = false;
      } else if (this.debugLogOnSettle && !debugAnyVary) {
        this.debugLogOnSettle = false;
        this.debugEmitState('settled');
      }

      for (let i = 0; i < len; i++) {
        out[i] = mix[i] * VOICE_GAIN;
      }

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