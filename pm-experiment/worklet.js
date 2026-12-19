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
  outPair[0] = (1 - (quad & 2)) * (s0 + (QUARTER_SINE[sIdx + step