const VOICE_COUNT = 10;
const VOICE_PARAM_STRIDE = 5;
const VOICE_GAIN = 0.5 / VOICE_COUNT;
const Q_LEN = 1024;
const Q_MASK = Q_LEN - 1;
const Q_SCALE = Q_LEN * 4;
const TWO_PI = Math.PI * 2;
const INV_TWO_PI = 1 / TWO_PI;
const SMOOTH_EPS = 1e-9;
const SLIDER_IDLE_SEC = 0.080;
const PASTE_XFADE_SEC = 0.010;
const SYNC_XFADE_SEC = 0.035;
const PHASE_SYNC_EPS = 1e-4;
const RATIO_MAX = 12;
const RATIO_TOL_HZ = 0.01;

// Anti-foldback tri-state modes
const TRI_OFF = 0;
const TRI_NEEDED = 1;
const TRI_ALWAYS = 2;

// 512-entry exp(-x) LUT for x in [0, 16] (-139 dB floor, ~-110 dB upper-sideband rejection)
const EXP_LEN = 512;
const EXP_MAX = 16;
const EXP_SCALE = EXP_LEN / EXP_MAX;
const EXP_NEG_LUT = new Float32Array(EXP_LEN + 1);
for (let j = 0; j <= EXP_LEN; j++) {
  EXP_NEG_LUT[j] = Math.exp(-j / EXP_SCALE);
}

// Contiguous per-voice state layout inside Float64Array(VOICE_COUNT * 13)
const VOICE_STRIDE = 13;
const S_PHASE = 0;
const S_MOD_PHASE = 1;
const S_CUR_FREQ = 2;
const S_CUR_MOD_FREQ = 3;
const S_CUR_MOD_AMP = 4;  // effective (post-cap) smoothed harmonics
const S_CUR_PM_DEPTH = 5; // effective (post-cap) smoothed PM depth
const S_CUR_VOL = 6;
const S_CUR_LSSB = 7;     // smoothed LSSB-PM mix [0..1]
const S_TGT_FREQ = 8;
const S_TGT_MOD_FREQ = 9;
const S_TGT_MOD_AMP = 10;  // raw slider harmonics
const S_TGT_PM_DEPTH = 11; // raw slider PM depth
const S_TGT_VOL = 12;

// Fading-out voice snapshot layout inside Float64Array(VOICE_COUNT * 8)
const OLD_STRIDE = 8;
const O_PHASE = 0;
const O_MOD_PHASE = 1;
const O_FREQ = 2;
const O_MOD_FREQ = 3;
const O_MOD_AMP = 4;
const O_PM_DEPTH = 5;
const O_VOL = 6;
const O_LSSB = 7;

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

function parseTriMode(val) {
  if (val === 'needed' || val === TRI_NEEDED) return TRI_NEEDED;
  if (val === 'always' || val === TRI_ALWAYS) return TRI_ALWAYS;
  return TRI_OFF;
}

// Compute effective (pmDepth, modAmp, lssbMix) into outTri[0..2]
function computeEffectiveParams(rawD, rawA, effF, effM, nyq, capMode, lssbMode, outTri) {
  let lssbMix = 0;
  if (rawD > 0 && effM > 0) {
    if (lssbMode === TRI_ALWAYS) {
      lssbMix = 1;
    } else if (lssbMode === TRI_NEEDED) {
      // Engage LSSB-PM only when standard PM upper Carson sidebands cross Nyquist
      if (effF + (TWO_PI * rawD + 1) * effM > nyq) {
        lssbMix = 1;
      }
    }
  }

  let effD = rawD;
  if (rawD > 0 && effM > 0 && capMode !== TRI_OFF) {
    if (capMode === TRI_NEEDED) {
      // Hard Carson clamp at Nyquist; LSSB-PM only needs to guard reflected lower sidebands
      const headroom = lssbMix > 0 ? (nyq + effF) : (nyq - effF);
      const dMax = ((headroom / effM) - 1) * INV_TWO_PI;
      if (dMax <= 0) {
        effD = 0;
      } else if (rawD > dMax) {
        effD = dMax;
      }
    } else {
      // Always: strict 85% Nyquist ceiling + smooth tanh knee across the entire range
      const strictCeil = nyq * 0.85;
      const headroom = lssbMix > 0 ? (strictCeil + effF) : (strictCeil - effF);
      const dMax = ((headroom / effM) - 1.5) * INV_TWO_PI;
      effD = dMax <= 0 ? 0 : (dMax * Math.tanh(rawD / dMax));
    }
  }

  let effA = rawA;
  if (rawA > 0 && effF > 0 && capMode !== TRI_OFF) {
    const harmCeil = capMode === TRI_ALWAYS ? (nyq * 0.85) : nyq;
    const maxSafeA = Math.max(0, Math.floor(harmCeil / effF) - 1);
    if (effA > maxSafeA) effA = maxSafeA;
  }

  outTri[0] = effD;
  outTri[1] = effA;
  outTri[2] = effD > 0 ? lssbMix : 0;
}

function fastExpNeg(x) {
  if (x <= 0) return 1;
  if (x >= EXP_MAX) return 0;
  const u = x * EXP_SCALE;
  const i = u | 0;
  const e0 = EXP_NEG_LUT[i];
  return e0 + (EXP_NEG_LUT[i + 1] - e0) * (u - i);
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

// Precision-safe synced phase from split (whole effective seconds, fractional sample remainder)
function calcSyncedPhase(secInt, sampleRem, invSr, freq) {
  if (freq <= 0) return 0;
  const fracF = freq - Math.floor(freq);
  const p = secInt * fracF + (sampleRem * freq) * invSr;
  return p - Math.floor(p);
}

function circularPhaseDiff(a, b) {
  let d = a - b;
  d -= Math.floor(d + 0.5);
  return Math.abs(d);
}

function areHarmonicallyRelated(f1, f2) {
  if (f1 <= 0 || f2 <= 0) return false;
  const hi = f1 >= f2 ? f1 : f2;
  const lo = f1 >= f2 ? f2 : f1;
  if (hi > lo * (RATIO_MAX + 0.5)) return false;
  for (let q = 1; q <= RATIO_MAX; q++) {
    const p = Math.round((hi * q) / lo);
    if (p < 1 || p > RATIO_MAX) continue;
    if (Math.abs(q * hi - p * lo) < RATIO_TOL_HZ) return true;
  }
  return false;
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

function kernelPureSine(mix, len, phase, pInc, vol) {
  const q = QUARTER_SINE;
  for (let i = 0; i < len; i++) {
    const u = phase * Q_SCALE;
    const qi = u | 0;
    const quad = qi >>> 10;
    const odd = quad & 1;
    const step = 1 - (odd << 1);
    const idx = ((qi ^ -odd) & Q_MASK) + odd;
    const v0 = q[idx];
    mix[i] += (1 - (quad & 2)) * (v0 + (q[idx + step] - v0) * (u - qi)) * vol;
    phase += pInc;
    if (phase >= 1) phase -= 1;
  }
  return phase;
}

function kernelPmOnly(mix, len, phase, pInc, modPhase, mInc, d, vol, outPhases) {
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
    mix[i] += (1 - (quad & 2)) * (v0 + (q[idx + step] - v0) * (u - qi)) * vol;

    phase += pInc;
    if (phase >= 1) phase -= 1;
    modPhase += mInc;
    if (modPhase >= 1) modPhase -= 1;
  }
  outPhases[0] = phase;
  outPhases[1] = modPhase;
}

function kernelHarmOnly(mix, len, phase, pInc, maxH, lastScale, vol) {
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

    mix[i] += unrolledHarmonics(s1, twoC, maxH, lastScale) * vol;
    phase += pInc;
    if (phase >= 1) phase -= 1;
  }
  return phase;
}

function kernelPmHarm(mix, len, phase, pInc, modPhase, mInc, d, maxH, lastScale, vol, outPhases) {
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

    mix[i] += unrolledHarmonics(s1, twoC, maxH, lastScale) * vol;
    phase += pInc;
    if (phase >= 1) phase -= 1;
    modPhase += mInc;
    if (modPhase >= 1) modPhase -= 1;
  }
  outPhases[0] = phase;
  outPhases[1] = modPhase;
}

// Cheap LUT-based LSSB-PM kernels: single-fold mod sin/cos + 512-entry exp(-x) LUT
function kernelLssbPmOnly(mix, len, phase, pInc, modPhase, mInc, d, betaEnv, vol, outPhases) {
  const q = QUARTER_SINE;
  const expTbl = EXP_NEG_LUT;
  for (let i = 0; i < len; i++) {
    const mu = modPhase * Q_SCALE;
    const mqi = mu | 0;
    const mFrac = mu - mqi;
    const mQuad = mqi >>> 10;
    const mOdd = mQuad & 1;
    const mStep = 1 - (mOdd << 1);
    const msIdx = ((mqi ^ -mOdd) & Q_MASK) + mOdd;
    const mcIdx = Q_LEN - msIdx;
    const ms0 = q[msIdx];
    const mc0 = q[mcIdx];
    const modSin = (1 - (mQuad & 2)) * (ms0 + (q[msIdx + mStep] - ms0) * mFrac);
    const modCos = (1 - ((mQuad + 1) & 2)) * (mc0 + (q[mcIdx - mStep] - mc0) * mFrac);

    const ex = betaEnv * (1 + modCos);
    if (ex < EXP_MAX) {
      const eu = ex * EXP_SCALE;
      const ei = eu | 0;
      const e0 = expTbl[ei];
      const env = e0 + (expTbl[ei + 1] - e0) * (eu - ei);

      let pmNorm = phase + modSin * d;
      pmNorm -= Math.floor(pmNorm);

      const u = pmNorm * Q_SCALE;
      const qi = u | 0;
      const quad = qi >>> 10;
      const odd = quad & 1;
      const step = 1 - (odd << 1);
      const idx = ((qi ^ -odd) & Q_MASK) + odd;
      const v0 = q[idx];
      mix[i] += (1 - (quad & 2)) * (v0 + (q[idx + step] - v0) * (u - qi)) * env * vol;
    }

    phase += pInc;
    if (phase >= 1) phase -= 1;
    modPhase += mInc;
    if (modPhase >= 1) modPhase -= 1;
  }
  outPhases[0] = phase;
  outPhases[1] = modPhase;
}

function kernelLssbPmHarm(mix, len, phase, pInc, modPhase, mInc, d, betaEnv, maxH, lastScale, vol, outPhases) {
  const q = QUARTER_SINE;
  const expTbl = EXP_NEG_LUT;
  for (let i = 0; i < len; i++) {
    const mu = modPhase * Q_SCALE;
    const mqi = mu | 0;
    const mFrac = mu - mqi;
    const mQuad = mqi >>> 10;
    const mOdd = mQuad & 1;
    const mStep = 1 - (mOdd << 1);
    const msIdx = ((mqi ^ -mOdd) & Q_MASK) + mOdd;
    const mcIdx = Q_LEN - msIdx;
    const ms0 = q[msIdx];
    const mc0 = q[mcIdx];
    const modSin = (1 - (mQuad & 2)) * (ms0 + (q[msIdx + mStep] - ms0) * mFrac);
    const modCos = (1 - ((mQuad + 1) & 2)) * (mc0 + (q[mcIdx - mStep] - mc0) * mFrac);

    const ex = betaEnv * (1 + modCos);
    if (ex < EXP_MAX) {
      const eu = ex * EXP_SCALE;
      const ei = eu | 0;
      const e0 = expTbl[ei];
      const env = e0 + (expTbl[ei + 1] - e0) * (eu - ei);

      let pmNorm = phase + modSin * d;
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

      mix[i] += unrolledHarmonics(s1, twoC, maxH, lastScale) * env * vol;
    }

    phase += pInc;
    if (phase >= 1) phase -= 1;
    modPhase += mInc;
    if (modPhase >= 1) modPhase -= 1;
  }
  outPhases[0] = phase;
  outPhases[1] = modPhase;
}

// Accumulates a constant-parameter voice into dst[0..len) (supports shared multivoice fade buffers)
function addConstantVoice(
  dst, len, pos, phase, modPhase, f, m, a, d, vol, lssb,
  invSr, effInvSr, detuneVary, detuneMulBuf, detuneCumBuf,
  useLut, useFloor, useInvHarm, useEarlyStop, allFastOpts,
  sc, pp, harmWeights
) {
  if (vol <= 0) {
    const deltaEff = detuneVary
      ? (detuneCumBuf[pos + len] - detuneCumBuf[pos])
      : (len * (effInvSr / invSr));
    pp[0] = wrapPhaseFloor(phase + f * invSr * deltaEff);
    pp[1] = d !== 0 ? wrapPhaseFloor(modPhase + m * invSr * deltaEff) : modPhase;
    return;
  }

  const lssbActive = lssb > 0 && d > 0;
  const betaEnv = lssbActive ? (TWO_PI * d * lssb) : 0;

  if (allFastOpts && !detuneVary) {
    const pInc = f * effInvSr;
    const mInc = m * effInvSr;
    const hasHarm = (1 + a) > 1;
    if (d === 0 && !hasHarm) {
      pp[0] = kernelPureSine(dst, len, phase, pInc, vol);
      pp[1] = modPhase;
    } else if (!hasHarm) {
      if (lssbActive) {
        kernelLssbPmOnly(dst, len, phase, pInc, modPhase, mInc, d, betaEnv, vol, pp);
      } else {
        kernelPmOnly(dst, len, phase, pInc, modPhase, mInc, d, vol, pp);
      }
    } else if (d === 0) {
      const rawLevel = 1 + a;
      const level = rawLevel > 6 ? 6 : rawLevel;
      const maxH = Math.ceil(level) | 0;
      const rem = level - (maxH - 1);
      const lastScale = (rem < 1 ? rem : 1) * INV_HARM[maxH];
      pp[0] = kernelHarmOnly(dst, len, phase, pInc, maxH, lastScale, vol);
      pp[1] = modPhase;
    } else {
      const rawLevel = 1 + a;
      const level = rawLevel > 6 ? 6 : rawLevel;
      const maxH = Math.ceil(level) | 0;
      const rem = level - (maxH - 1);
      const lastScale = (rem < 1 ? rem : 1) * INV_HARM[maxH];
      if (lssbActive) {
        kernelLssbPmHarm(dst, len, phase, pInc, modPhase, mInc, d, betaEnv, maxH, lastScale, vol, pp);
      } else {
        kernelPmHarm(dst, len, phase, pInc, modPhase, mInc, d, maxH, lastScale, vol, pp);
      }
    }
    return;
  }

  const pmActive = d !== 0;
  const harmActive = !useEarlyStop || (1 + a) > 1;
  let maxH = 1;
  if (harmActive) {
    const rawLevel = 1 + a;
    const level = rawLevel < 1 ? 1 : (rawLevel > 10 ? 10 : rawLevel);
    maxH = useEarlyStop ? (Math.ceil(level) | 0) : 10;
    for (let h = 2; h <= maxH; h++) {
      const rem = level - (h - 1);
      const weight = rem <= 0 ? 0 : (rem < 1 ? rem : 1);
      harmWeights[h] = weight * (useInvHarm ? INV_HARM[h] : (1 / h));
    }
  }

  for (let i = 0; i < len; i++) {
    let fundPhase;
    let env = 1;
    if (pmActive) {
      let modVal;
      if (lssbActive) {
        if (useLut) {
          lutSinCos(modPhase, sc);
          modVal = sc[0];
          env = fastExpNeg(betaEnv * (1 + sc[1]));
        } else {
          const mRad = modPhase * TWO_PI;
          modVal = Math.sin(mRad);
          env = Math.exp(-betaEnv * (1 + Math.cos(mRad)));
        }
      } else {
        modVal = useLut ? lutSine(modPhase) : Math.sin(modPhase * TWO_PI);
      }
      const rawPm = phase + modVal * d;
      fundPhase = useFloor ? wrapPhaseFloor(rawPm) : wrapPhaseMod(rawPm);
    } else {
      fundPhase = phase;
    }

    if (env > 0) {
      let sample;
      if (harmActive && maxH > 1) {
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
          sample += sH * harmWeights[h];
        }
      } else {
        sample = useLut ? lutSine(fundPhase) : Math.sin(fundPhase * TWO_PI);
      }
      dst[i] += sample * env * vol;
    }

    const stepInvSr = detuneVary ? (invSr * detuneMulBuf[pos + i]) : effInvSr;
    phase = useFloor ? wrapPhaseFloor(phase + f * stepInvSr) : wrapPhaseMod(phase + f * stepInvSr);
    if (pmActive) {
      modPhase = useFloor ? wrapPhaseFloor(modPhase + m * stepInvSr) : wrapPhaseMod(modPhase + m * stepInvSr);
    }
  }
  pp[0] = phase;
  pp[1] = modPhase;
}

class ConfigurablePmProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super(options);
    this.invSr = 1 / sampleRate;
    this.nyq = sampleRate * 0.5;
    this.smoothAlpha = 1 - Math.exp(-1 / (0.003 * sampleRate)); // 3 ms one-pole smoother
    this.reportFrames = sampleRate;
    this.idleSamples = Math.max(1, Math.round(SLIDER_IDLE_SEC * sampleRate));
    this.pasteXfadeSamples = Math.max(1, Math.round(PASTE_XFADE_SEC * sampleRate));
    this.syncXfadeSamples = Math.max(1, Math.round(SYNC_XFADE_SEC * sampleRate));

    // Split effective master sample clock (tracks global detune in exact lockstep)
    this.effSecInt = 0;
    this.effSampleRem = 0;
    this.curDetuneMul = 1;
    this.tgtDetuneMul = 1;
    this.capMode = TRI_OFF;
    this.lssbMode = TRI_OFF;

    this.voiceState = new Float64Array(VOICE_COUNT * VOICE_STRIDE);
    for (let v = 0; v < VOICE_COUNT; v++) {
      const off = v * VOICE_STRIDE;
      this.voiceState[off + S_CUR_FREQ] = 110;
      this.voiceState[off + S_TGT_FREQ] = 110;
      this.voiceState[off + S_CUR_VOL] = 0;
      this.voiceState[off + S_TGT_VOL] = 0;
    }

    this.oldState = new Float64Array(VOICE_COUNT * OLD_STRIDE);
    this.pendingBulk = new Float64Array(VOICE_COUNT * VOICE_PARAM_STRIDE);
    this.hasPendingBulk = new Uint8Array(VOICE_COUNT);
    this.outOfSync = new Uint8Array(VOICE_COUNT);
    this.needsSync = new Uint8Array(VOICE_COUNT);
    this.syncReady = new Uint8Array(VOICE_COUNT);
    this.xfadeVisited = new Uint8Array(VOICE_COUNT);
    this.idleCountdown = new Int32Array(VOICE_COUNT);
    this.xfadeRem = new Int32Array(VOICE_COUNT);
    this.xfadeLen = new Int32Array(VOICE_COUNT);

    this.mixBuf = new Float64Array(128);
    this.oldVoiceBuf = new Float64Array(128);
    this.newVoiceBuf = new Float64Array(128);
    this.detuneMulBuf = new Float64Array(128);
    this.detuneCumBuf = new Float64Array(129);
    this.phasePair = new Float64Array(2);
    this.sinCosPair = new Float64Array(2);
    this.effTri = new Float64Array(3);
    this.harmWeights = new Float64Array(11);

    this.memBytes = QUARTER_SINE.byteLength + EXP_NEG_LUT.byteLength + INV_HARM.byteLength +
      this.voiceState.byteLength + this.oldState.byteLength +
      this.pendingBulk.byteLength + this.hasPendingBulk.byteLength +
      this.outOfSync.byteLength + this.needsSync.byteLength +
      this.syncReady.byteLength + this.xfadeVisited.byteLength +
      this.idleCountdown.byteLength + this.xfadeRem.byteLength +
      this.xfadeLen.byteLength + this.mixBuf.byteLength +
      this.oldVoiceBuf.byteLength + this.newVoiceBuf.byteLength +
      this.detuneMulBuf.byteLength + this.detuneCumBuf.byteLength +
      this.harmWeights.byteLength;

    this.reportedError = false;
    this.stopped = false;
    this.paused = false;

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
    if (po && typeof po.detune === 'number' && Number.isFinite(po.detune)) {
      const mul = Math.pow(2, po.detune / 1200);
      this.curDetuneMul = mul;
      this.tgtDetuneMul = mul;
    }
    if (po && po.capMode !== undefined) this.capMode = parseTriMode(po.capMode);
    if (po && po.lssbMode !== undefined) this.lssbMode = parseTriMode(po.lssbMode);

    if (po && po.voices && po.voices.length >= VOICE_COUNT * VOICE_PARAM_STRIDE) {
      const src = po.voices;
      const vs = this.voiceState;
      const tri = this.effTri;
      for (let v = 0; v < VOICE_COUNT; v++) {
        const base = v * VOICE_PARAM_STRIDE;
        const off = v * VOICE_STRIDE;
        const f = src[base];
        const d = src[base + 1];
        const m = src[base + 2];
        const a = src[base + 3];
        computeEffectiveParams(d, a, f * this.curDetuneMul, m * this.curDetuneMul, this.nyq, this.capMode, this.lssbMode, tri);
        vs[off + S_CUR_FREQ] = vs[off + S_TGT_FREQ] = f;
        vs[off + S_TGT_PM_DEPTH] = d;
        vs[off + S_CUR_PM_DEPTH] = tri[0];
        vs[off + S_CUR_MOD_FREQ] = vs[off + S_TGT_MOD_FREQ] = m;
        vs[off + S_TGT_MOD_AMP] = a;
        vs[off + S_CUR_MOD_AMP] = tri[1];
        vs[off + S_CUR_LSSB] = tri[2];
        vs[off + S_CUR_VOL] = vs[off + S_TGT_VOL] = src[base + 4];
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
        if (d.length >= 6) {
          const v = d[0] | 0;
          if (v >= 0 && v < VOICE_COUNT) {
            const off = v * VOICE_STRIDE;
            const freq = d[1];
            const pmDepth = d[2];
            const modFreq = d[3];
            const modAmp = d[4];
            const vol = d[5];
            const freqChanged = freq !== vs[off + S_TGT_FREQ];
            const modFreqChanged = modFreq !== vs[off + S_TGT_MOD_FREQ];
            const pmTurnedOn = vs[off + S_TGT_PM_DEPTH] === 0 && pmDepth > 0 && modFreq > 0;

            this.hasPendingBulk[v] = 0;
            vs[off + S_TGT_FREQ] = freq;
            vs[off + S_TGT_PM_DEPTH] = pmDepth;
            vs[off + S_TGT_MOD_FREQ] = modFreq;
            vs[off + S_TGT_MOD_AMP] = modAmp;
            vs[off + S_TGT_VOL] = vol;

            // Never mutate an active fading-in branch mid-fade
            if (!this.useSmooth && this.xfadeRem[v] === 0) {
              const tri = this.effTri;
              computeEffectiveParams(
                pmDepth, modAmp, freq * this.curDetuneMul, modFreq * this.curDetuneMul,
                this.nyq, this.capMode, this.lssbMode, tri
              );
              vs[off + S_CUR_FREQ] = freq;
              vs[off + S_CUR_PM_DEPTH] = tri[0];
              vs[off + S_CUR_MOD_FREQ] = modFreq;
              vs[off + S_CUR_MOD_AMP] = tri[1];
              vs[off + S_CUR_LSSB] = tri[2];
              vs[off + S_CUR_VOL] = vol;
            }

            if (freqChanged || modFreqChanged || pmTurnedOn) {
              this.outOfSync[v] = 1;
              this.needsSync[v] = 1;
              this.idleCountdown[v] = this.idleSamples;
            } else if (this.needsSync[v]) {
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
      if ('paused' in d) {
        this.paused = Boolean(d.paused);
        if (this.paused) {
          this.statBusyMs = 0;
          this.statFrames = 0;
        }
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
      if (d.capMode !== undefined) this.capMode = parseTriMode(d.capMode);
      if (d.lssbMode !== undefined) this.lssbMode = parseTriMode(d.lssbMode);
      if (typeof d.detune === 'number' && Number.isFinite(d.detune)) {
        const mul = Math.pow(2, d.detune / 1200);
        this.tgtDetuneMul = mul;
        if (!this.useSmooth) this.curDetuneMul = mul;
      }
      if (d.voices instanceof Float64Array && d.voices.length >= VOICE_COUNT * VOICE_PARAM_STRIDE) {
        const src = d.voices;
        const pend = this.pendingBulk;
        for (let v = 0; v < VOICE_COUNT; v++) {
          const base = v * VOICE_PARAM_STRIDE;
          const freq = src[base];
          const pmDepth = src[base + 1];
          const modFreq = src[base + 2];
          const modAmp = src[base + 3];
          const vol = src[base + 4];

          this.needsSync[v] = 0;
          this.idleCountdown[v] = 0;

          if (this.xfadeRem[v] > 0) {
            pend[base] = freq;
            pend[base + 1] = pmDepth;
            pend[base + 2] = modFreq;
            pend[base + 3] = modAmp;
            pend[base + 4] = vol;
            this.hasPendingBulk[v] = 1;
          } else {
            this.hasPendingBulk[v] = 0;
            this.applyBulkVoice(
              v, freq, pmDepth, modFreq, modAmp, vol,
              this.effSecInt, this.effSampleRem
            );
          }
        }
      }
    };
  }

  applyBulkVoice(v, freq, pmDepth, modFreq, modAmp, vol, secInt, sampleRem) {
    const vs = this.voiceState;
    const old = this.oldState;
    const off = v * VOICE_STRIDE;
    const invSr = this.invSr;
    const tri = this.effTri;

    const curF = vs[off + S_CUR_FREQ];
    const curD = vs[off + S_CUR_PM_DEPTH];
    const curM = vs[off + S_CUR_MOD_FREQ];
    const curA = vs[off + S_CUR_MOD_AMP];
    const curV = vs[off + S_CUR_VOL];
    const curL = vs[off + S_CUR_LSSB];
    const curP = vs[off + S_PHASE];
    const curMP = vs[off + S_MOD_PHASE];

    computeEffectiveParams(
      pmDepth, modAmp, freq * this.curDetuneMul, modFreq * this.curDetuneMul,
      this.nyq, this.capMode, this.lssbMode, tri
    );
    const effD = tri[0];
    const effA = tri[1];
    const effL = tri[2];

    const syncPhase = calcSyncedPhase(secInt, sampleRem, invSr, freq);
    const syncModPhase = (pmDepth > 0 && modFreq > 0)
      ? calcSyncedPhase(secInt, sampleRem, invSr, modFreq)
      : 0;

    const paramChanged = freq !== curF || effD !== curD ||
      modFreq !== curM || effA !== curA || vol !== curV || effL !== curL;
    const phaseOff = curV > 0 && vol > 0 && circularPhaseDiff(curP, syncPhase) > PHASE_SYNC_EPS;
    const modPhaseOff = curV > 0 && vol > 0 && (effD > 0 && modFreq > 0) &&
      circularPhaseDiff(curMP, syncModPhase) > PHASE_SYNC_EPS;

    vs[off + S_TGT_FREQ] = freq;
    vs[off + S_TGT_PM_DEPTH] = pmDepth;
    vs[off + S_TGT_MOD_FREQ] = modFreq;
    vs[off + S_TGT_MOD_AMP] = modAmp;
    vs[off + S_TGT_VOL] = vol;
    this.outOfSync[v] = 0;

    if (!paramChanged && !phaseOff && !modPhaseOff) return;

    if ((curV <= 0 && vol <= 0) || !this.useSmooth) {
      vs[off + S_CUR_FREQ] = freq;
      vs[off + S_CUR_PM_DEPTH] = effD;
      vs[off + S_CUR_MOD_FREQ] = modFreq;
      vs[off + S_CUR_MOD_AMP] = effA;
      vs[off + S_CUR_LSSB] = effL;
      vs[off + S_CUR_VOL] = vol;
      vs[off + S_PHASE] = syncPhase;
      vs[off + S_MOD_PHASE] = syncModPhase;
      this.xfadeRem[v] = 0;
      this.xfadeLen[v] = 0;
      return;
    }

    const oOff = v * OLD_STRIDE;
    old[oOff + O_PHASE] = curP;
    old[oOff + O_MOD_PHASE] = curMP;
    old[oOff + O_FREQ] = curF;
    old[oOff + O_MOD_FREQ] = curM;
    old[oOff + O_MOD_AMP] = curA;
    old[oOff + O_PM_DEPTH] = curD;
    old[oOff + O_VOL] = curV;
    old[oOff + O_LSSB] = curL;

    vs[off + S_CUR_FREQ] = freq;
    vs[off + S_CUR_PM_DEPTH] = effD;
    vs[off + S_CUR_MOD_FREQ] = modFreq;
    vs[off + S_CUR_MOD_AMP] = effA;
    vs[off + S_CUR_LSSB] = effL;
    vs[off + S_CUR_VOL] = vol;
    vs[off + S_PHASE] = syncPhase;
    vs[off + S_MOD_PHASE] = syncModPhase;
    this.xfadeLen[v] = this.pasteXfadeSamples;
    this.xfadeRem[v] = this.pasteXfadeSamples;
  }

  checkHarmonicSyncNeeded(v) {
    const vs = this.voiceState;
    const off = v * VOICE_STRIDE;
    if (vs[off + S_TGT_VOL] <= 0) return false;

    const fv = vs[off + S_TGT_FREQ];
    const mv = vs[off + S_TGT_MOD_FREQ];
    const dv = vs[off + S_TGT_PM_DEPTH];
    const vPmOn = dv > 0 && mv > 0;

    let related = false;
    if (vPmOn && areHarmonicallyRelated(fv, mv)) {
      related = true;
    }

    for (let u = 0; u < VOICE_COUNT; u++) {
      if (u === v) continue;
      const uOff = u * VOICE_STRIDE;
      if (vs[uOff + S_TGT_VOL] <= 0) continue;
      const fu = vs[uOff + S_TGT_FREQ];
      const mu = vs[uOff + S_TGT_MOD_FREQ];
      const du = vs[uOff + S_TGT_PM_DEPTH];
      const uPmOn = du > 0 && mu > 0;

      const pairRelated = areHarmonicallyRelated(fv, fu) ||
        (uPmOn && areHarmonicallyRelated(fv, mu)) ||
        (vPmOn && areHarmonicallyRelated(mv, fu)) ||
        (vPmOn && uPmOn && areHarmonicallyRelated(mv, mu));

      if (pairRelated) {
        related = true;
        if (this.outOfSync[u] && this.xfadeRem[u] === 0) {
          this.needsSync[u] = 0;
          this.idleCountdown[u] = 0;
          this.syncReady[u] = 1;
        }
      }
    }
    return related;
  }

  processNormalVoice(v, mix, pos, segLen, curDetune, effInvSr, detuneVary) {
    const vs = this.voiceState;
    const off = v * VOICE_STRIDE;
    const invSr = this.invSr;
    const nyq = this.nyq;
    const capMode = this.capMode;
    const lssbMode = this.lssbMode;
    const alpha = this.smoothAlpha;
    const useSmooth = this.useSmooth;
    const useHoist = this.useHoist;
    const useLut = this.useLut;
    const useFloor = this.useFloor;
    const useInvHarm = this.useInvHarm;
    const useEarlyStop = this.useEarlyStop;
    const allFastOpts = this.allFastOpts;
    const detuneMulBuf = this.detuneMulBuf;
    const sc = this.sinCosPair;
    const pp = this.phasePair;
    const tri = this.effTri;
    const harmWeights = this.harmWeights;

    let f = vs[off + S_CUR_FREQ];
    let m = vs[off + S_CUR_MOD_FREQ];
    let a = vs[off + S_CUR_MOD_AMP];
    let d = vs[off + S_CUR_PM_DEPTH];
    let vol = vs[off + S_CUR_VOL];
    let lssb = vs[off + S_CUR_LSSB];
    const tf = vs[off + S_TGT_FREQ];
    const tm = vs[off + S_TGT_MOD_FREQ];
    const rawTa = vs[off + S_TGT_MOD_AMP];
    const rawTd = vs[off + S_TGT_PM_DEPTH];
    const tv = vs[off + S_TGT_VOL];

    computeEffectiveParams(rawTd, rawTa, tf * curDetune, tm * curDetune, nyq, capMode, lssbMode, tri);
    const effTd = tri[0];
    const effTa = tri[1];
    const effTl = tri[2];

    if (!useSmooth) {
      f = tf; m = tm; a = effTa; d = effTd; vol = tv; lssb = effTl;
      vs[off + S_CUR_FREQ] = f;
      vs[off + S_CUR_MOD_FREQ] = m;
      vs[off + S_CUR_MOD_AMP] = a;
      vs[off + S_CUR_PM_DEPTH] = d;
      vs[off + S_CUR_VOL] = vol;
      vs[off + S_CUR_LSSB] = lssb;
    } else {
      if (Math.abs(tf - f) < SMOOTH_EPS) { f = tf; vs[off + S_CUR_FREQ] = f; }
      if (Math.abs(tm - m) < SMOOTH_EPS) { m = tm; vs[off + S_CUR_MOD_FREQ] = m; }
      if (!detuneVary && Math.abs(effTa - a) < SMOOTH_EPS) { a = effTa; vs[off + S_CUR_MOD_AMP] = a; }
      if (!detuneVary && Math.abs(effTd - d) < SMOOTH_EPS) { d = effTd; vs[off + S_CUR_PM_DEPTH] = d; }
      if (!detuneVary && Math.abs(effTl - lssb) < SMOOTH_EPS) { lssb = effTl; vs[off + S_CUR_LSSB] = lssb; }
      if (Math.abs(tv - vol) < SMOOTH_EPS) { vol = tv; vs[off + S_CUR_VOL] = vol; }
    }

    const fVary = useSmooth && f !== tf;
    const mVary = useSmooth && m !== tm;
    const dynamicAntiFold = (capMode !== TRI_OFF || lssbMode === TRI_NEEDED) && (detuneVary || fVary || mVary);
    const aVary = useSmooth && (a !== effTa || (capMode !== TRI_OFF && rawTa > 0 && (detuneVary || fVary)));
    const dVary = useSmooth && (d !== effTd || (capMode !== TRI_OFF && rawTd > 0 && dynamicAntiFold));
    const lVary = useSmooth && (lssb !== effTl || (lssbMode === TRI_NEEDED && rawTd > 0 && dynamicAntiFold));
    const vVary = useSmooth && vol !== tv;

    if (vol <= 0 && !vVary) return;

    let phase = vs[off + S_PHASE];
    let modPhase = vs[off + S_MOD_PHASE];

    if (allFastOpts && !detuneVary && !fVary && !mVary && !aVary && !dVary && !lVary && !vVary) {
      const pInc = f * effInvSr;
      const mInc = m * effInvSr;
      const hasHarm = (1 + a) > 1;
      const lssbActive = lssb > 0 && d > 0;
      const betaEnv = lssbActive ? (TWO_PI * d * lssb) : 0;
      const dst = pos === 0 ? mix : this.newVoiceBuf;
      if (pos > 0) this.newVoiceBuf.fill(0, 0, segLen);

      if (d === 0 && !hasHarm) {
        phase = kernelPureSine(dst, segLen, phase, pInc, vol);
      } else if (!hasHarm) {
        if (lssbActive) {
          kernelLssbPmOnly(dst, segLen, phase, pInc, modPhase, mInc, d, betaEnv, vol, pp);
        } else {
          kernelPmOnly(dst, segLen, phase, pInc, modPhase, mInc, d, vol, pp);
        }
        phase = pp[0];
        modPhase = pp[1];
      } else if (d === 0) {
        const rawLevel = 1 + a;
        const level = rawLevel > 6 ? 6 : rawLevel;
        const maxH = Math.ceil(level) | 0;
        const rem = level - (maxH - 1);
        const lastScale = (rem < 1 ? rem : 1) * INV_HARM[maxH];
        phase = kernelHarmOnly(dst, segLen, phase, pInc, maxH, lastScale, vol);
      } else {
        const rawLevel = 1 + a;
        const level = rawLevel > 6 ? 6 : rawLevel;
        const maxH = Math.ceil(level) | 0;
        const rem = level - (maxH - 1);
        const lastScale = (rem < 1 ? rem : 1) * INV_HARM[maxH];
        if (lssbActive) {
          kernelLssbPmHarm(dst, segLen, phase, pInc, modPhase, mInc, d, betaEnv, maxH, lastScale, vol, pp);
        } else {
          kernelPmHarm(dst, segLen, phase, pInc, modPhase, mInc, d, maxH, lastScale, vol, pp);
        }
        phase = pp[0];
        modPhase = pp[1];
      }

      if (pos > 0) {
        const buf = this.newVoiceBuf;
        for (let i = 0; i < segLen; i++) mix[pos + i] += buf[i];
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

      const needPerSampleTri = (dVary || aVary || lVary) && (capMode !== TRI_OFF || lssbMode !== TRI_OFF);

      for (let i = 0; i < segLen; i++) {
        const stepDetune = detuneVary ? detuneMulBuf[pos + i] : curDetune;
        if (fVary) f += (tf - f) * alpha;
        if (mVary) m += (tm - m) * alpha;

        if (needPerSampleTri) {
          computeEffectiveParams(rawTd, rawTa, f * stepDetune, m * stepDetune, nyq, capMode, lssbMode, tri);
          if (dVary) d += (tri[0] - d) * alpha;
          if (aVary) a += (tri[1] - a) * alpha;
          if (lVary) lssb += (tri[2] - lssb) * alpha;
        } else {
          if (aVary) a += (effTa - a) * alpha;
          if (dVary) d += (effTd - d) * alpha;
          if (lVary) lssb += (effTl - lssb) * alpha;
        }
        if (vVary) vol += (tv - vol) * alpha;

        let fundPhase;
        let env = 1;
        if (pmActive) {
          let modVal;
          if (lssb > 0 && d > 0) {
            const bEnv = TWO_PI * d * lssb;
            if (useLut) {
              lutSinCos(modPhase, sc);
              modVal = sc[0];
              env = fastExpNeg(bEnv * (1 + sc[1]));
            } else {
              const mRad = modPhase * TWO_PI;
              modVal = Math.sin(mRad);
              env = Math.exp(-bEnv * (1 + Math.cos(mRad)));
            }
          } else {
            modVal = useLut ? lutSine(modPhase) : Math.sin(modPhase * TWO_PI);
          }
          const rawPm = phase + modVal * d;
          fundPhase = useFloor ? wrapPhaseFloor(rawPm) : wrapPhaseMod(rawPm);
        } else {
          fundPhase = phase;
        }

        if (env > 0) {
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

          mix[pos + i] += sample * env * vol;
        }

        const stepInvSr = detuneVary ? (invSr * stepDetune) : effInvSr;
        phase = useFloor ? wrapPhaseFloor(phase + f * stepInvSr) : wrapPhaseMod(phase + f * stepInvSr);
        if (pmActive) {
          modPhase = useFloor ? wrapPhaseFloor(modPhase + m * stepInvSr) : wrapPhaseMod(modPhase + m * stepInvSr);
        }
      }

      vs[off + S_CUR_FREQ] = f;
      vs[off + S_CUR_MOD_FREQ] = m;
      vs[off + S_CUR_MOD_AMP] = a;
      vs[off + S_CUR_PM_DEPTH] = d;
      vs[off + S_CUR_VOL] = vol;
      vs[off + S_CUR_LSSB] = lssb;
    }

    vs[off + S_PHASE] = phase;
    vs[off + S_MOD_PHASE] = modPhase;
  }

  process(inputs, outputs) {
    if (this.stopped) return false;
    if (this.paused) return false;

    try {
      const out = outputs[0] && outputs[0][0];
      if (!out || out.length === 0) return true;

      const len = out.length;
      if (this.mixBuf.length < len) {
        this.mixBuf = new Float64Array(len);
        this.oldVoiceBuf = new Float64Array(len);
        this.newVoiceBuf = new Float64Array(len);
        this.detuneMulBuf = new Float64Array(len);
        this.detuneCumBuf = new Float64Array(len + 1);
      }
      const mix = this.mixBuf;
      const oldVoiceBuf = this.oldVoiceBuf;
      const newVoiceBuf = this.newVoiceBuf;
      const detuneMulBuf = this.detuneMulBuf;
      const detuneCumBuf = this.detuneCumBuf;

      const t0 = HAS_PERF ? performance.now() : Date.now();
      mix.fill(0, 0, len);

      const invSr = this.invSr;
      const nyq = this.nyq;
      const capMode = this.capMode;
      const lssbMode = this.lssbMode;
      const alpha = this.smoothAlpha;
      const useSmooth = this.useSmooth;
      const useLut = this.useLut;
      const useFloor = this.useFloor;
      const useInvHarm = this.useInvHarm;
      const useEarlyStop = this.useEarlyStop;
      const allFastOpts = this.allFastOpts;
      const blockSecInt = this.effSecInt;
      const blockSampleRem = this.effSampleRem;

      // Global pitch multiplier: 1 float multiply per block when steady, smooth per-sample while sweeping
      let curDetune = this.curDetuneMul;
      const tgtDetune = this.tgtDetuneMul;
      if (!useSmooth || Math.abs(tgtDetune - curDetune) < SMOOTH_EPS) {
        curDetune = tgtDetune;
        this.curDetuneMul = curDetune;
      }
      const detuneVary = useSmooth && curDetune !== tgtDetune;
      let totalBlockEff;
      if (detuneVary) {
        let acc = 0;
        detuneCumBuf[0] = 0;
        for (let i = 0; i < len; i++) {
          curDetune += (tgtDetune - curDetune) * alpha;
          detuneMulBuf[i] = curDetune;
          acc += curDetune;
          detuneCumBuf[i + 1] = acc;
        }
        this.curDetuneMul = curDetune;
        totalBlockEff = acc;
      } else {
        totalBlockEff = len * curDetune;
      }
      const effInvSr = invSr * curDetune;

      const vs = this.voiceState;
      const oldState = this.oldState;
      const pendingBulk = this.pendingBulk;
      const hasPendingBulk = this.hasPendingBulk;
      const outOfSync = this.outOfSync;
      const needsSync = this.needsSync;
      const syncReady = this.syncReady;
      const xfadeVisited = this.xfadeVisited;
      const idleCountdown = this.idleCountdown;
      const xfadeRem = this.xfadeRem;
      const xfadeLen = this.xfadeLen;
      const sc = this.sinCosPair;
      const pp = this.phasePair;
      const tri = this.effTri;
      const harmWeights = this.harmWeights;

      // Pre-pass 1: flush any pending bulk update, unmute-from-silence snap, and slider-stop sync check
      let anySyncReady = false;
      let anyFading = false;
      for (let v = 0; v < VOICE_COUNT; v++) {
        const off = v * VOICE_STRIDE;
        let xRem = xfadeRem[v];
        if (xRem === 0 && hasPendingBulk[v]) {
          hasPendingBulk[v] = 0;
          const base = v * VOICE_PARAM_STRIDE;
          this.applyBulkVoice(
            v,
            pendingBulk[base],
            pendingBulk[base + 1],
            pendingBulk[base + 2],
            pendingBulk[base + 3],
            pendingBulk[base + 4],
            blockSecInt,
            blockSampleRem
          );
          xRem = xfadeRem[v];
        }
        if (xRem > 0) {
          anyFading = true;
          continue;
        }
        if (vs[off + S_CUR_VOL] <= 0 && vs[off + S_TGT_VOL] > 0) {
          const tf = vs[off + S_TGT_FREQ];
          const tm = vs[off + S_TGT_MOD_FREQ];
          const ta = vs[off + S_TGT_MOD_AMP];
          const td = vs[off + S_TGT_PM_DEPTH];
          computeEffectiveParams(td, ta, tf * curDetune, tm * curDetune, nyq, capMode, lssbMode, tri);
          vs[off + S_CUR_FREQ] = tf;
          vs[off + S_CUR_MOD_FREQ] = tm;
          vs[off + S_CUR_PM_DEPTH] = tri[0];
          vs[off + S_CUR_MOD_AMP] = tri[1];
          vs[off + S_CUR_LSSB] = tri[2];
          vs[off + S_PHASE] = calcSyncedPhase(blockSecInt, blockSampleRem, invSr, tf);
          vs[off + S_MOD_PHASE] = (td > 0 && tm > 0)
            ? calcSyncedPhase(blockSecInt, blockSampleRem, invSr, tm)
            : 0;
          outOfSync[v] = 0;
          needsSync[v] = 0;
          idleCountdown[v] = 0;
        } else if (needsSync[v]) {
          idleCountdown[v] -= len;
          if (idleCountdown[v] <= 0) {
            needsSync[v] = 0;
            idleCountdown[v] = 0;
            if (this.checkHarmonicSyncNeeded(v)) {
              syncReady[v] = 1;
              anySyncReady = true;
            }
          }
        }
      }

      // Pre-pass 2: launch any harmonically ready resyncs together on blockStart
      if (anySyncReady) {
        for (let v = 0; v < VOICE_COUNT; v++) {
          if (!syncReady[v]) continue;
          syncReady[v] = 0;
          const off = v * VOICE_STRIDE;
          const tf = vs[off + S_TGT_FREQ];
          const tm = vs[off + S_TGT_MOD_FREQ];
          const ta = vs[off + S_TGT_MOD_AMP];
          const td = vs[off + S_TGT_PM_DEPTH];
          const tv = vs[off + S_TGT_VOL];
          const curP = vs[off + S_PHASE];
          const curMP = vs[off + S_MOD_PHASE];

          computeEffectiveParams(td, ta, tf * curDetune, tm * curDetune, nyq, capMode, lssbMode, tri);
          const effD = tri[0];
          const effA = tri[1];
          const effL = tri[2];

          const syncPhase = calcSyncedPhase(blockSecInt, blockSampleRem, invSr, tf);
          const syncModPhase = (td > 0 && tm > 0)
            ? calcSyncedPhase(blockSecInt, blockSampleRem, invSr, tm)
            : 0;
          const phaseOff = circularPhaseDiff(curP, syncPhase) > PHASE_SYNC_EPS;
          const modPhaseOff = (effD > 0 && tm > 0) &&
            circularPhaseDiff(curMP, syncModPhase) > PHASE_SYNC_EPS;

          outOfSync[v] = 0;
          if (phaseOff || modPhaseOff) {
            const oOff = v * OLD_STRIDE;
            oldState[oOff + O_PHASE] = curP;
            oldState[oOff + O_MOD_PHASE] = curMP;
            oldState[oOff + O_FREQ] = vs[off + S_CUR_FREQ];
            oldState[oOff + O_MOD_FREQ] = vs[off + S_CUR_MOD_FREQ];
            oldState[oOff + O_MOD_AMP] = vs[off + S_CUR_MOD_AMP];
            oldState[oOff + O_PM_DEPTH] = vs[off + S_CUR_PM_DEPTH];
            oldState[oOff + O_VOL] = vs[off + S_CUR_VOL];
            oldState[oOff + O_LSSB] = vs[off + S_CUR_LSSB];

            vs[off + S_CUR_FREQ] = tf;
            vs[off + S_CUR_MOD_FREQ] = tm;
            vs[off + S_CUR_PM_DEPTH] = effD;
            vs[off + S_CUR_MOD_AMP] = effA;
            vs[off + S_CUR_LSSB] = effL;
            vs[off + S_CUR_VOL] = tv;
            vs[off + S_PHASE] = syncPhase;
            vs[off + S_MOD_PHASE] = syncModPhase;
            xfadeLen[v] = this.syncXfadeSamples;
            xfadeRem[v] = this.syncXfadeSamples;
            anyFading = true;
          }
        }
      }

      if (!anyFading) {
        for (let v = 0; v < VOICE_COUNT; v++) {
          const off = v * VOICE_STRIDE;
          if (vs[off + S_CUR_VOL] <= 0 && vs[off + S_TGT_VOL] <= 0) continue;
          this.processNormalVoice(v, mix, 0, len, curDetune, effInvSr, detuneVary);
        }
      } else {
        let pos = 0;
        while (pos < len) {
          let stepLen = len - pos;
          for (let v = 0; v < VOICE_COUNT; v++) {
            const rem = xfadeRem[v];
            if (rem > 0 && rem < stepLen) stepLen = rem;
          }

          xfadeVisited.fill(0);

          for (let v = 0; v < VOICE_COUNT; v++) {
            const rem = xfadeRem[v];
            if (rem === 0) {
              const off = v * VOICE_STRIDE;
              if (vs[off + S_CUR_VOL] > 0 || vs[off + S_TGT_VOL] > 0) {
                this.processNormalVoice(v, mix, pos, stepLen, curDetune, effInvSr, detuneVary);
              }
              continue;
            }
            if (xfadeVisited[v]) continue;

            const gRem = rem;
            const gLen = xfadeLen[v];
            oldVoiceBuf.fill(0, 0, stepLen);
            newVoiceBuf.fill(0, 0, stepLen);

            for (let u = v; u < VOICE_COUNT; u++) {
              if (xfadeVisited[u] || xfadeRem[u] !== gRem || xfadeLen[u] !== gLen) continue;
              xfadeVisited[u] = 1;

              const oOff = u * OLD_STRIDE;
              addConstantVoice(
                oldVoiceBuf, stepLen, pos,
                oldState[oOff + O_PHASE], oldState[oOff + O_MOD_PHASE],
                oldState[oOff + O_FREQ], oldState[oOff + O_MOD_FREQ],
                oldState[oOff + O_MOD_AMP], oldState[oOff + O_PM_DEPTH],
                oldState[oOff + O_VOL], oldState[oOff + O_LSSB],
                invSr, effInvSr, detuneVary, detuneMulBuf, detuneCumBuf,
                useLut, useFloor, useInvHarm, useEarlyStop, allFastOpts,
                sc, pp, harmWeights
              );
              oldState[oOff + O_PHASE] = pp[0];
              oldState[oOff + O_MOD_PHASE] = pp[1];

              const uOff = u * VOICE_STRIDE;
              addConstantVoice(
                newVoiceBuf, stepLen, pos,
                vs[uOff + S_PHASE], vs[uOff + S_MOD_PHASE],
                vs[uOff + S_CUR_FREQ], vs[uOff + S_CUR_MOD_FREQ],
                vs[uOff + S_CUR_MOD_AMP], vs[uOff + S_CUR_PM_DEPTH],
                vs[uOff + S_CUR_VOL], vs[uOff + S_CUR_LSSB],
                invSr, effInvSr, detuneVary, detuneMulBuf, detuneCumBuf,
                useLut, useFloor, useInvHarm, useEarlyStop, allFastOpts,
                sc, pp, harmWeights
              );
              vs[uOff + S_PHASE] = pp[0];
              vs[uOff + S_MOD_PHASE] = pp[1];

              xfadeRem[u] = gRem - stepLen;
            }

            const invFade = 1 / gLen;
            let curRem = gRem;
            for (let i = 0; i < stepLen; i++) {
              const t = (gLen - curRem) * invFade;
              const t2 = t * t;
              const g = t2 * t * (t * (t * 6 - 15) + 10);
              mix[pos + i] += oldVoiceBuf[i] * (1 - g) + newVoiceBuf[i] * g;
              curRem--;
            }
          }

          pos += stepLen;

          const posEffDelta = detuneVary ? detuneCumBuf[pos] : (pos * curDetune);
          const posRem = blockSampleRem + posEffDelta;
          for (let v = 0; v < VOICE_COUNT; v++) {
            if (xfadeRem[v] === 0 && hasPendingBulk[v]) {
              hasPendingBulk[v] = 0;
              const base = v * VOICE_PARAM_STRIDE;
              this.applyBulkVoice(
                v,
                pendingBulk[base],
                pendingBulk[base + 1],
                pendingBulk[base + 2],
                pendingBulk[base + 3],
                pendingBulk[base + 4],
                blockSecInt,
                posRem
              );
            }
          }
        }
      }

      for (let i = 0; i < len; i++) {
        out[i] = mix[i] * VOICE_GAIN;
      }

      this.effSampleRem += totalBlockEff;
      if (this.effSampleRem >= sampleRate) {
        const whole = Math.floor(this.effSampleRem * invSr);
        this.effSecInt += whole;
        this.effSampleRem -= whole * sampleRate;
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
