const VOICE_COUNT = 10;
const VOICE_PARAM_STRIDE = 5;
const VOICE_GAIN = 0.5 / VOICE_COUNT;
const Q_LEN = 1024;
const Q_MASK = Q_LEN - 1;
const Q_SCALE = Q_LEN * 4;
const TWO_PI = Math.PI * 2;
const ROLLOFF_MIN_HZ = 20;

const PM_ROLLOFF_NONE = 0;
const PM_ROLLOFF_GRADUAL = 1;
const PM_ROLLOFF_BRICK = 2;

const INV_HARM = new Float64Array(11);
for (let h = 1; h <= 10; h++) {
  INV_HARM[h] = 1 / h;
}

function parsePmRolloff(val) {
  if (val === 'gradual' || val === PM_ROLLOFF_GRADUAL) return PM_ROLLOFF_GRADUAL;
  if (val === 'brick' || val === PM_ROLLOFF_BRICK) return PM_ROLLOFF_BRICK;
  return PM_ROLLOFF_NONE;
}

function applyPmRolloff(depth, freq, modFreq, nyq, mode) {
  if (depth <= 0 || mode === PM_ROLLOFF_NONE) return depth;
  const fRef = freq >= modFreq ? freq : modFreq;
  if (fRef >= nyq) return 0;
  if (mode === PM_ROLLOFF_BRICK) return depth;
  if (fRef <= ROLLOFF_MIN_HZ) return depth;
  return depth * ((nyq - fRef) / (nyq - ROLLOFF_MIN_HZ));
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

// --- Wavetable Pure monomorphic voice kernels (branchless quadrant symmetry) ---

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

function renderWavetable(sr, count, voices, rolloffMode, data) {
  const invSr = 1 / sr;
  const nyq = sr * 0.5;
  const q = ensureQuarterSine();

  for (let v = 0; v < VOICE_COUNT; v++) {
    const base = v * VOICE_PARAM_STRIDE;
    const vol = voices[base + 4];
    if (vol <= 0) continue;

    const gain = vol * VOICE_GAIN;
    const freq = voices[base];
    const modFreq = voices[base + 2];
    const pInc = freq * invSr;
    const pmDepth = applyPmRolloff(voices[base + 1], freq, modFreq, nyq, rolloffMode);
    const mInc = modFreq * invSr;
    const modAmp = voices[base + 3];

    if (pmDepth === 0 && modAmp === 0) {
      wtPureSine(data, count, q, pInc, gain);
    } else if (modAmp === 0) {
      wtPmOnly(data, count, q, pInc, mInc, pmDepth, gain);
    } else {
      const rawLevel = 1 + modAmp;
      const level = rawLevel > 10 ? 10 : rawLevel;
      const maxH = Math.ceil(level) | 0;
      const rem = level - (maxH - 1);
      const lastScale = (rem < 1 ? rem : 1) * INV_HARM[maxH];
      if (pmDepth === 0) {
        wtHarmOnly(data, count, q, pInc, maxH, lastScale, gain);
      } else {
        wtPmHarm(data, count, q, pInc, mInc, pmDepth, maxH, lastScale, gain);
      }
    }
  }
}

function renderMath(sr, count, voices, rolloffMode, data) {
  const invSr = 1 / sr;
  const nyq = sr * 0.5;

  for (let v = 0; v < VOICE_COUNT; v++) {
    const base = v * VOICE_PARAM_STRIDE;
    const vol = voices[base + 4];
    if (vol <= 0) continue;

    const gain = vol * VOICE_GAIN;
    const freq = voices[base];
    const modFreq = voices[base + 2];
    const pIncRad = freq * invSr * TWO_PI;
    const pmDepth = applyPmRolloff(voices[base + 1], freq, modFreq, nyq, rolloffMode);
    const pmRad = pmDepth * TWO_PI;
    const mIncRad = modFreq * invSr * TWO_PI;
    const modAmp = voices[base + 3];

    if (pmDepth === 0 && modAmp === 0) {
      mathPureSine(data, count, pIncRad, gain);
    } else if (modAmp === 0) {
      mathPmOnly(data, count, pIncRad, mIncRad, pmRad, gain);
    } else {
      const rawLevel = 1 + modAmp;
      const level = rawLevel > 10 ? 10 : rawLevel;
      const maxH = Math.ceil(level) | 0;
      const rem = level - (maxH - 1);
      const lastScale = (rem < 1 ? rem : 1) * INV_HARM[maxH];
      if (pmDepth === 0) {
        mathHarmOnly(data, count, pIncRad, maxH, lastScale, gain);
      } else {
        mathPmHarm(data, count, pIncRad, mIncRad, pmRad, maxH, lastScale, gain);
      }
    }
  }
}

self.onmessage = (e) => {
  const { id, mode, sr, count, voices, pmRolloff, buf } = e.data;
  const rolloffMode = parsePmRolloff(pmRolloff);
  const neededBytes = count * 4;
  const data = (buf && buf.byteLength >= neededBytes)
    ? new Float32Array(buf, 0, count)
    : new Float32Array(count);

  const t0 = performance.now();
  data.fill(0);

  if (mode === 'wavetable-pure') {
    renderWavetable(sr, count, voices, rolloffMode, data);
  } else {
    renderMath(sr, count, voices, rolloffMode, data);
  }

  const elapsedMs = performance.now() - t0;
  self.postMessage({ id, sr, count, elapsedMs, buffer: data.buffer }, [data.buffer]);
};
