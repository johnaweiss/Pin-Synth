const VOICE_COUNT = 10;
const VOICE_PARAM_STRIDE = 5;
const VOICE_GAIN = 0.5 / VOICE_COUNT;
const Q_LEN = 1024;
const Q_MASK = Q_LEN - 1;
const Q_SCALE = Q_LEN * 4;
const TWO_PI = Math.PI * 2;
const INV_TWO_PI = 1 / TWO_PI;

const TRI_OFF = 0;
const TRI_NEEDED = 1;
const TRI_ALWAYS = 2;

const EXP_LEN = 512;
const EXP_MAX = 16;
const EXP_SCALE = EXP_LEN / EXP_MAX;

const INV_HARM = new Float64Array(11);
for (let h = 1; h <= 10; h++) {
  INV_HARM[h] = 1 / h;
}

const effTri = new Float64Array(3);

function parseTriMode(val) {
  if (val === 'needed' || val === TRI_NEEDED) return TRI_NEEDED;
  if (val === 'always' || val === TRI_ALWAYS) return TRI_ALWAYS;
  return TRI_OFF;
}

function computeEffectiveParams(rawD, rawA, freq, modFreq, nyq, capMode, lssbMode, outTri) {
  let useLssb = 0;
  if (rawD > 0 && modFreq > 0) {
    if (lssbMode === TRI_ALWAYS) {
      useLssb = 1;
    } else if (lssbMode === TRI_NEEDED) {
      if (freq + (TWO_PI * rawD + 1) * modFreq > nyq) {
        useLssb = 1;
      }
    }
  }

  let effD = rawD;
  if (rawD > 0 && modFreq > 0 && capMode !== TRI_OFF) {
    if (capMode === TRI_NEEDED) {
      const headroom = useLssb ? (nyq + freq) : (nyq - freq);
      const dMax = ((headroom / modFreq) - 1) * INV_TWO_PI;
      if (dMax <= 0) {
        effD = 0;
      } else if (rawD > dMax) {
        effD = dMax;
      }
    } else {
      const strictCeil = nyq * 0.85;
      const headroom = useLssb ? (strictCeil + freq) : (strictCeil - freq);
      const dMax = ((headroom / modFreq) - 1.5) * INV_TWO_PI;
      effD = dMax <= 0 ? 0 : (dMax * Math.tanh(rawD / dMax));
    }
  }

  let effA = rawA;
  if (rawA > 0 && freq > 0 && capMode !== TRI_OFF) {
    const harmCeil = capMode === TRI_ALWAYS ? (nyq * 0.85) : nyq;
    const maxSafeA = Math.max(0, Math.floor(harmCeil / freq) - 1);
    if (effA > maxSafeA) effA = maxSafeA;
  }

  outTri[0] = effD;
  outTri[1] = effA;
  outTri[2] = effD > 0 ? useLssb : 0;
}

let quarterSine = null;
function ensureQuarterSine() {
  if (quarterSine) return quarterSine;
  const tbl = new Float32Array(Q_LEN + 1);
  for (let j = 0; j < Q_LEN; j++) {
    tbl[j] = Math.sin((j / Q_LEN) * Math.PI * 0.5);
  }
  tbl[Q_LEN] = 1.0;
  quarterSine = tbl;
  return tbl;
}

let expNegLut = null;
function ensureExpNegLut() {
  if (expNegLut) return expNegLut;
  const tbl = new Float32Array(EXP_LEN + 1);
  for (let j = 0; j <= EXP_LEN; j++) {
    tbl[j] = Math.exp(-j / EXP_SCALE);
  }
  expNegLut = tbl;
  return tbl;
}

// --- Wavetable Pure monomorphic voice kernels ---

function wtPureSine(data, count, q, pInc, gain) {
  let phase = 0;
  for (let i = 0; i < count; i++) {
    const u = phase * Q_SCALE;
    const qi = u | 0;
    const quad = qi >>> 10;
    const odd = quad & 1;
    const step = 1 - (odd << 1);
    const idx = ((qi ^ -odd) & Q_MASK) + odd;
    const v0 = q[idx];
    data[i] += (1 - (quad & 2)) * (v0 + (q[idx + step] - v0) * (u - qi)) * gain;
    phase += pInc;
    if (phase >= 1) phase -= 1;
  }
}

function wtPmOnly(data, count, q, pInc, mInc, pmDepth, gain) {
  let phase = 0;
  let modPhase = 0;
  for (let i = 0; i < count; i++) {
    const mu = modPhase * Q_SCALE;
    const mqi = mu | 0;
    const mQuad = mqi >>> 10;
    const mOdd = mQuad & 1;
    const mStep = 1 - (mOdd << 1);
    const mIdx = ((mqi ^ -mOdd) & Q_MASK) + mOdd;
    const mv0 = q[mIdx];
    const modVal = (1 - (mQuad & 2)) * (mv0 + (q[mIdx + mStep] - mv0) * (mu - mqi));

    let pmNorm = phase + modVal * pmDepth;
    pmNorm -= Math.floor(pmNorm);

    const u = pmNorm * Q_SCALE;
    const qi = u | 0;
    const quad = qi >>> 10;
    const odd = quad & 1;
    const step = 1 - (odd << 1);
    const idx = ((qi ^ -odd) & Q_MASK) + odd;
    const v0 = q[idx];
    data[i] += (1 - (quad & 2)) * (v0 + (q[idx + step] - v0) * (u - qi)) * gain;

    phase += pInc;
    if (phase >= 1) phase -= 1;
    modPhase += mInc;
    if (modPhase >= 1) modPhase -= 1;
  }
}

function wtLssbPmOnly(data, count, q, expTbl, pInc, mInc, pmDepth, beta, gain) {
  let phase = 0;
  let modPhase = 0;
  for (let i = 0; i < count; i++) {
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

    const ex = beta * (1 + modCos);
    if (ex < EXP_MAX) {
      const eu = ex * EXP_SCALE;
      const ei = eu | 0;
      const e0 = expTbl[ei];
      const env = e0 + (expTbl[ei + 1] - e0) * (eu - ei);

      let pmNorm = phase + modSin * pmDepth;
      pmNorm -= Math.floor(pmNorm);

      const u = pmNorm * Q_SCALE;
      const qi = u | 0;
      const quad = qi >>> 10;
      const odd = quad & 1;
      const step = 1 - (odd << 1);
      const idx = ((qi ^ -odd) & Q_MASK) + odd;
      const v0 = q[idx];
      data[i] += (1 - (quad & 2)) * (v0 + (q[idx + step] - v0) * (u - qi)) * env * gain;
    }

    phase += pInc;
    if (phase >= 1) phase -= 1;
    modPhase += mInc;
    if (modPhase >= 1) modPhase -= 1;
  }
}

function wtHarmOnly(data, count, q, pInc, maxH, lastScale, gain) {
  const invH = INV_HARM;
  let phase = 0;
  for (let i = 0; i < count; i++) {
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

    let prev2 = 0;
    let prev1 = s1;
    let acc = s1;
    for (let h = 2; h < maxH; h++) {
      const sH = twoC * prev1 - prev2;
      prev2 = prev1;
      prev1 = sH;
      acc += sH * invH[h];
    }
    data[i] += (acc + (twoC * prev1 - prev2) * lastScale) * gain;

    phase += pInc;
    if (phase >= 1) phase -= 1;
  }
}

function wtPmHarm(data, count, q, pInc, mInc, pmDepth, maxH, lastScale, gain) {
  const invH = INV_HARM;
  let phase = 0;
  let modPhase = 0;
  for (let i = 0; i < count; i++) {
    const mu = modPhase * Q_SCALE;
    const mqi = mu | 0;
    const mQuad = mqi >>> 10;
    const mOdd = mQuad & 1;
    const mStep = 1 - (mOdd << 1);
    const mIdx = ((mqi ^ -mOdd) & Q_MASK) + mOdd;
    const mv0 = q[mIdx];
    const modVal = (1 - (mQuad & 2)) * (mv0 + (q[mIdx + mStep] - mv0) * (mu - mqi));

    let pmNorm = phase + modVal * pmDepth;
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

    let prev2 = 0;
    let prev1 = s1;
    let acc = s1;
    for (let h = 2; h < maxH; h++) {
      const sH = twoC * prev1 - prev2;
      prev2 = prev1;
      prev1 = sH;
      acc += sH * invH[h];
    }
    data[i] += (acc + (twoC * prev1 - prev2) * lastScale) * gain;

    phase += pInc;
    if (phase >= 1) phase -= 1;
    modPhase += mInc;
    if (modPhase >= 1) modPhase -= 1;
  }
}

function wtLssbPmHarm(data, count, q, expTbl, pInc, mInc, pmDepth, beta, maxH, lastScale, gain) {
  const invH = INV_HARM;
  let phase = 0;
  let modPhase = 0;
  for (let i = 0; i < count; i++) {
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

    const ex = beta * (1 + modCos);
    if (ex < EXP_MAX) {
      const eu = ex * EXP_SCALE;
      const ei = eu | 0;
      const e0 = expTbl[ei];
      const env = e0 + (expTbl[ei + 1] - e0) * (eu - ei);

      let pmNorm = phase + modSin * pmDepth;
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

      let prev2 = 0;
      let prev1 = s1;
      let acc = s1;
      for (let h = 2; h < maxH; h++) {
        const sH = twoC * prev1 - prev2;
        prev2 = prev1;
        prev1 = sH;
        acc += sH * invH[h];
      }
      data[i] += (acc + (twoC * prev1 - prev2) * lastScale) * env * gain;
    }

    phase += pInc;
    if (phase >= 1) phase -= 1;
    modPhase += mInc;
    if (modPhase >= 1) modPhase -= 1;
  }
}

// --- Math Pure monomorphic voice kernels ---

function mathPureSine(data, count, pIncRad, gain) {
  let phaseRad = 0;
  for (let i = 0; i < count; i++) {
    data[i] += Math.sin(phaseRad) * gain;
    phaseRad += pIncRad;
    if (phaseRad >= TWO_PI) phaseRad -= TWO_PI;
  }
}

function mathPmOnly(data, count, pIncRad, mIncRad, pmRad, gain) {
  let phaseRad = 0;
  let modRad = 0;
  for (let i = 0; i < count; i++) {
    data[i] += Math.sin(phaseRad + Math.sin(modRad) * pmRad) * gain;
    phaseRad += pIncRad;
    if (phaseRad >= TWO_PI) phaseRad -= TWO_PI;
    modRad += mIncRad;
    if (modRad >= TWO_PI) modRad -= TWO_PI;
  }
}

function mathLssbPmOnly(data, count, pIncRad, mIncRad, pmRad, gain) {
  let phaseRad = 0;
  let modRad = 0;
  for (let i = 0; i < count; i++) {
    const env = Math.exp(-pmRad * (1 + Math.cos(modRad)));
    data[i] += Math.sin(phaseRad + Math.sin(modRad) * pmRad) * env * gain;
    phaseRad += pIncRad;
    if (phaseRad >= TWO_PI) phaseRad -= TWO_PI;
    modRad += mIncRad;
    if (modRad >= TWO_PI) modRad -= TWO_PI;
  }
}

function mathHarmOnly(data, count, pIncRad, maxH, lastScale, gain) {
  const invH = INV_HARM;
  let phaseRad = 0;
  for (let i = 0; i < count; i++) {
    const s1 = Math.sin(phaseRad);
    const twoC = 2 * Math.cos(phaseRad);
    let prev2 = 0;
    let prev1 = s1;
    let acc = s1;
    for (let h = 2; h < maxH; h++) {
      const sH = twoC * prev1 - prev2;
      prev2 = prev1;
      prev1 = sH;
      acc += sH * invH[h];
    }
    data[i] += (acc + (twoC * prev1 - prev2) * lastScale) * gain;
    phaseRad += pIncRad;
    if (phaseRad >= TWO_PI) phaseRad -= TWO_PI;
  }
}

function mathPmHarm(data, count, pIncRad, mIncRad, pmRad, maxH, lastScale, gain) {
  const invH = INV_HARM;
  let phaseRad = 0;
  let modRad = 0;
  for (let i = 0; i < count; i++) {
    const rad = phaseRad + Math.sin(modRad) * pmRad;
    const s1 = Math.sin(rad);
    const twoC = 2 * Math.cos(rad);
    let prev2 = 0;
    let prev1 = s1;
    let acc = s1;
    for (let h = 2; h < maxH; h++) {
      const sH = twoC * prev1 - prev2;
      prev2 = prev1;
      prev1 = sH;
      acc += sH * invH[h];
    }
    data[i] += (acc + (twoC * prev1 - prev2) * lastScale) * gain;
    phaseRad += pIncRad;
    if (phaseRad >= TWO_PI) phaseRad -= TWO_PI;
    modRad += mIncRad;
    if (modRad >= TWO_PI) modRad -= TWO_PI;
  }
}

function mathLssbPmHarm(data, count, pIncRad, mIncRad, pmRad, maxH, lastScale, gain) {
  const invH = INV_HARM;
  let phaseRad = 0;
  let modRad = 0;
  for (let i = 0; i < count; i++) {
    const env = Math.exp(-pmRad * (1 + Math.cos(modRad)));
    const rad = phaseRad + Math.sin(modRad) * pmRad;
    const s1 = Math.sin(rad);
    const twoC = 2 * Math.cos(rad);
    let prev2 = 0;
    let prev1 = s1;
    let acc = s1;
    for (let h = 2; h < maxH; h++) {
      const sH = twoC * prev1 - prev2;
      prev2 = prev1;
      prev1 = sH;
      acc += sH * invH[h];
    }
    data[i] += (acc + (twoC * prev1 - prev2) * lastScale) * env * gain;
    phaseRad += pIncRad;
    if (phaseRad >= TWO_PI) phaseRad -= TWO_PI;
    modRad += mIncRad;
    if (modRad >= TWO_PI) modRad -= TWO_PI;
  }
}

function renderWavetable(sr, count, voices, capMode, lssbMode, data) {
  const invSr = 1 / sr;
  const nyq = sr * 0.5;
  const q = ensureQuarterSine();
  const expTbl = ensureExpNegLut();

  for (let v = 0; v < VOICE_COUNT; v++) {
    const base = v * VOICE_PARAM_STRIDE;
    const vol = voices[base + 4];
    if (vol <= 0) continue;

    const gain = vol * VOICE_GAIN;
    const freq = voices[base];
    const modFreq = voices[base + 2];
    computeEffectiveParams(voices[base + 1], voices[base + 3], freq, modFreq, nyq, capMode, lssbMode, effTri);
    const pmDepth = effTri[0];
    const modAmp = effTri[1];
    const useLssb = effTri[2] > 0;
    const pInc = freq * invSr;
    const mInc = modFreq * invSr;

    if (pmDepth === 0 && modAmp === 0) {
      wtPureSine(data, count, q, pInc, gain);
    } else if (modAmp === 0) {
      if (useLssb) {
        wtLssbPmOnly(data, count, q, expTbl, pInc, mInc, pmDepth, pmDepth * TWO_PI, gain);
      } else {
        wtPmOnly(data, count, q, pInc, mInc, pmDepth, gain);
      }
    } else {
      const rawLevel = 1 + modAmp;
      const level = rawLevel > 10 ? 10 : rawLevel;
      const maxH = Math.ceil(level) | 0;
      const rem = level - (maxH - 1);
      const lastScale = (rem < 1 ? rem : 1) * INV_HARM[maxH];
      if (pmDepth === 0) {
        wtHarmOnly(data, count, q, pInc, maxH, lastScale, gain);
      } else if (useLssb) {
        wtLssbPmHarm(data, count, q, expTbl, pInc, mInc, pmDepth, pmDepth * TWO_PI, maxH, lastScale, gain);
      } else {
        wtPmHarm(data, count, q, pInc, mInc, pmDepth, maxH, lastScale, gain);
      }
    }
  }
}

function renderMath(sr, count, voices, capMode, lssbMode, data) {
  const invSr = 1 / sr;
  const nyq = sr * 0.5;

  for (let v = 0; v < VOICE_COUNT; v++) {
    const base = v * VOICE_PARAM_STRIDE;
    const vol = voices[base + 4];
    if (vol <= 0) continue;

    const gain = vol * VOICE_GAIN;
    const freq = voices[base];
    const modFreq = voices[base + 2];
    computeEffectiveParams(voices[base + 1], voices[base + 3], freq, modFreq, nyq, capMode, lssbMode, effTri);
    const pmDepth = effTri[0];
    const modAmp = effTri[1];
    const useLssb = effTri[2] > 0;
    const pIncRad = freq * invSr * TWO_PI;
    const pmRad = pmDepth * TWO_PI;
    const mIncRad = modFreq * invSr * TWO_PI;

    if (pmDepth === 0 && modAmp === 0) {
      mathPureSine(data, count, pIncRad, gain);
    } else if (modAmp === 0) {
      if (useLssb) {
        mathLssbPmOnly(data, count, pIncRad, mIncRad, pmRad, gain);
      } else {
        mathPmOnly(data, count, pIncRad, mIncRad, pmRad, gain);
      }
    } else {
      const rawLevel = 1 + modAmp;
      const level = rawLevel > 10 ? 10 : rawLevel;
      const maxH = Math.ceil(level) | 0;
      const rem = level - (maxH - 1);
      const lastScale = (rem < 1 ? rem : 1) * INV_HARM[maxH];
      if (pmDepth === 0) {
        mathHarmOnly(data, count, pIncRad, maxH, lastScale, gain);
      } else if (useLssb) {
        mathLssbPmHarm(data, count, pIncRad, mIncRad, pmRad, maxH, lastScale, gain);
      } else {
        mathPmHarm(data, count, pIncRad, mIncRad, pmRad, maxH, lastScale, gain);
      }
    }
  }
}

self.onmessage = (e) => {
  const { id, mode, sr, count, voices, capMode, lssbMode, buf } = e.data;
  const cMode = parseTriMode(capMode);
  const lMode = parseTriMode(lssbMode);
  const neededBytes = count * 4;
  const data = (buf && buf.byteLength >= neededBytes)
    ? new Float32Array(buf, 0, count)
    : new Float32Array(count);

  const t0 = performance.now();
  data.fill(0);

  if (mode === 'wavetable-pure') {
    renderWavetable(sr, count, voices, cMode, lMode, data);
  } else {
    renderMath(sr, count, voices, cMode, lMode, data);
  }

  const elapsedMs = performance.now() - t0;
  self.postMessage({ id, sr, count, elapsedMs, buffer: data.buffer }, [data.buffer]);
};
