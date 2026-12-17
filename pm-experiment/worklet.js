const Q_LEN = 1024;
const Q_SCALE = Q_LEN * 4; // 4096
const HALF_Q_SCALE = Q_LEN * 2; // 2048
const TWO_PI = Math.PI * 2;

const workletNow = (typeof performance !== 'undefined' && typeof performance.now === 'function')
  ? () => performance.now()
  : () => Date.now();
const workletClock = (typeof performance !== 'undefined' && typeof performance.now === 'function')
  ? 'perf'
  : 'Date.now';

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
    return [
      { name: 'freq', defaultValue: 110, minValue: 20, maxValue: 20000, automationRate: 'a-rate' },
      { name: 'pmDepth', defaultValue: 1, minValue: 0, maxValue: 50, automationRate: 'a-rate' },
      { name: 'pmRate', defaultValue: 55, minValue: 0.5, maxValue: 20000, automationRate: 'a-rate' },
      { name: 'pmRateModDepth', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'a-rate' },
      { name: 'pmRateMod', defaultValue: 2, minValue: 0.5, maxValue: 20000, automationRate: 'a-rate' },
      { name: 'harmDepth', defaultValue: 0, minValue: 0, maxValue: 9, automationRate: 'a-rate' },
      { name: 'harmRate', defaultValue: 5, minValue: 0.5, maxValue: 20000, automationRate: 'a-rate' }
    ];
  }

  constructor() {
    super();
    this.invSr = 1 / sampleRate;
    this.reportFrames = sampleRate;
    this.memBytes = QUARTER_SINE.byteLength + INV_HARM.byteLength;

    this.phase = 0;
    this.pmPhase = 0;
    this.pmRateModPhase = 0;
    this.harmPhase = 0;

    this.curFreq = 110;
    this.curPmDepth = 1;
    this.curPmRate = 55;
    this.curPmRateModDepth = 0;
    this.curPmRateMod = 2;
    this.curHarmDepth = 0;
    this.curHarmRate = 5;

    this.reportedError = false;
    this.stopped = false;

    this.statBusyMs = 0;
    this.statFrames = 0;
    this.statsBuf = new Float64Array(2);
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
      if (e.data.stop) {
        this.stopped = true;
        return;
      }
      if (e.data.opts) {
        const o = e.data.opts;
        if ('audioParam' in o) this.useParam = Boolean(o.audioParam);
        if ('blockHoist' in o) this.useHoist = Boolean(o.blockHoist);
        if ('quarterLut' in o) this.useLut = Boolean(o.quarterLut);
        if ('floorWrap' in o) this.useFloor = Boolean(o.floorWrap);
        if ('singlePmWrap' in o) this.useSingleWrap = Boolean(o.singlePmWrap);
        if ('invHarm' in o) this.useInvHarm = Boolean(o.invHarm);
        if ('earlyStop' in o) this.useEarlyStop = Boolean(o.earlyStop);
      }
      if (typeof e.data.freq === 'number') this.curFreq = e.data.freq;
      if (typeof e.data.pmDepth === 'number') this.curPmDepth = e.data.pmDepth;
      if (typeof e.data.pmRate === 'number') this.curPmRate = e.data.pmRate;
      if (typeof e.data.pmRateModDepth === 'number') this.curPmRateModDepth = e.data.pmRateModDepth;
      if (typeof e.data.pmRateMod === 'number') this.curPmRateMod = e.data.pmRateMod;
      if (typeof e.data.harmDepth === 'number') this.curHarmDepth = e.data.harmDepth;
      if (typeof e.data.harmRate === 'number') this.curHarmRate = e.data.harmRate;
    };
  }

  process(inputs, outputs, parameters) {
    if (this.stopped) return false;
    const t0 = workletNow();

    try {
      const out = outputs[0] && outputs[0][0];
      if (!out || out.length === 0) return true;

      const len = out.length;
      const invSr = this.invSr;
      const useParam = this.useParam;
      const useHoist = this.useHoist;
      const useLut = this.useLut;
      const useFloor = this.useFloor;
      const useSingleWrap = this.useSingleWrap;
      const useInvHarm = this.useInvHarm;
      const useEarlyStop = this.useEarlyStop;

      const fArr = parameters.freq;
      const dArr = parameters.pmDepth;
      const prArr = parameters.pmRate;
      const prmdArr = parameters.pmRateModDepth;
      const prmArr = parameters.pmRateMod;
      const hdArr = parameters.harmDepth;
      const hrArr = parameters.harmRate;

      const fVary = useParam && fArr.length > 1;
      const dVary = useParam && dArr.length > 1;
      const prVary = useParam && prArr.length > 1;
      const prmdVary = useParam && prmdArr.length > 1;
      const prmVary = useParam && prmArr.length > 1;
      const hdVary = useParam && hdArr.length > 1;
      const hrVary = useParam && hrArr.length > 1;

      let phase = this.phase;
      let pmPhase = this.pmPhase;
      let pmRateModPhase = this.pmRateModPhase;
      let harmPhase = this.harmPhase;
      const sc = this.sinCosPair;

      if (useHoist && useLut && useFloor && useSingleWrap && useInvHarm && useEarlyStop &&
          !fVary && !dVary && !prVary && !prmdVary && !prmVary && !hdVary && !hrVary) {
        const f = useParam ? fArr[0] : this.curFreq;
        const d = useParam ? dArr[0] : this.curPmDepth;
        const pr = useParam ? prArr[0] : this.curPmRate;
        const prmd = useParam ? prmdArr[0] : this.curPmRateModDepth;
        const prm = useParam ? prmArr[0] : this.curPmRateMod;
        const hd = useParam ? hdArr[0] : this.curHarmDepth;
        const hr = useParam ? hrArr[0] : this.curHarmRate;

        const pInc = f * invSr;
        const pmBaseInc = pr * invSr;
        const pmRateModInc = prm * invSr;
        const harmInc = hr * invSr;

        if (d === 0 && hd === 0) {
          for (let i = 0; i < len; i++) {
            out[i] = lutSine(phase) * 0.5;
            phase += pInc;
            if (phase >= 1) phase -= 1;
          }
        } else if (hd === 0) {
          if (prmd === 0) {
            for (let i = 0; i < len; i++) {
              const pmVal = lutSine(pmPhase);
              let pmNorm = phase + pmVal * d;
              pmNorm -= Math.floor(pmNorm);
              out[i] = lutSine(pmNorm) * 0.5;

              phase += pInc;
              if (phase >= 1) phase -= 1;
              pmPhase += pmBaseInc;
              if (pmPhase >= 1) pmPhase -= 1;
            }
          } else {
            for (let i = 0; i < len; i++) {
              const pmRateModVal = lutSine(pmRateModPhase);
              const pmVal = lutSine(pmPhase);
              let pmNorm = phase + pmVal * d;
              pmNorm -= Math.floor(pmNorm);
              out[i] = lutSine(pmNorm) * 0.5;

              phase += pInc;
              if (phase >= 1) phase -= 1;
              pmPhase += pmBaseInc * (1 + prmd * pmRateModVal);
              if (pmPhase >= 1) pmPhase -= 1;
              pmRateModPhase += pmRateModInc;
              if (pmRateModPhase >= 1) pmRateModPhase -= 1;
            }
          }
        } else if (d === 0) {
          for (let i = 0; i < len; i++) {
            const harmVal = lutSine(harmPhase);
            const rawLevel = 1 + harmVal * hd;
            let sample;
            if (rawLevel <= 1) {
              sample = lutSine(phase);
            } else {
              const level = rawLevel > 10 ? 10 : rawLevel;
              const maxH = Math.ceil(level) | 0;
              lutSinCos(phase, sc);
              const s1 = sc[0];
              const twoC = 2 * sc[1];
              let prev2 = 0;
              let prev1 = s1;
              sample = s1;

              for (let h = 2; h < maxH; h++) {
                const sH = twoC * prev1 - prev2;
                prev2 = prev1;
                prev1 = sH;
                sample += sH * INV_HARM[h];
              }
              const sLast = twoC * prev1 - prev2;
              const rem = level - (maxH - 1);
              sample += (rem < 1 ? rem : 1) * sLast * INV_HARM[maxH];
            }

            out[i] = sample * 0.5;
            phase += pInc;
            if (phase >= 1) phase -= 1;
            harmPhase += harmInc;
            if (harmPhase >= 1) harmPhase -= 1;
          }
        } else {
          for (let i = 0; i < len; i++) {
            const pmVal = lutSine(pmPhase);
            let pmNorm = phase + pmVal * d;
            pmNorm -= Math.floor(pmNorm);

            const harmVal = lutSine(harmPhase);
            const rawLevel = 1 + harmVal * hd;
            let sample;
            if (rawLevel <= 1) {
              sample = lutSine(pmNorm);
            } else {
              const level = rawLevel > 10 ? 10 : rawLevel;
              const maxH = Math.ceil(level) | 0;
              lutSinCos(pmNorm, sc);
              const s1 = sc[0];
              const twoC = 2 * sc[1];
              let prev2 = 0;
              let prev1 = s1;
              sample = s1;

              for (let h = 2; h < maxH; h++) {
                const sH = twoC * prev1 - prev2;
                prev2 = prev1;
                prev1 = sH;
                sample += sH * INV_HARM[h];
              }
              const sLast = twoC * prev1 - prev2;
              const rem = level - (maxH - 1);
              sample += (rem < 1 ? rem : 1) * sLast * INV_HARM[maxH];
            }

            out[i] = sample * 0.5;
            phase += pInc;
            if (phase >= 1) phase -= 1;
            if (prmd > 0) {
              pmPhase += pmBaseInc * (1 + prmd * lutSine(pmRateModPhase));
              pmRateModPhase += pmRateModInc;
              if (pmRateModPhase >= 1) pmRateModPhase -= 1;
            } else {
              pmPhase += pmBaseInc;
            }
            if (pmPhase >= 1) pmPhase -= 1;
            harmPhase += harmInc;
            if (harmPhase >= 1) harmPhase -= 1;
          }
        }
      } else {
        let f = useParam ? fArr[0] : this.curFreq;
        let d = useParam ? dArr[0] : this.curPmDepth;
        let pr = useParam ? prArr[0] : this.curPmRate;
        let prmd = useParam ? prmdArr[0] : this.curPmRateModDepth;
        let prm = useParam ? prmArr[0] : this.curPmRateMod;
        let hd = useParam ? hdArr[0] : this.curHarmDepth;
        let hr = useParam ? hrArr[0] : this.curHarmRate;

        for (let i = 0; i < len; i++) {
          if (useParam) {
            if (!useHoist) {
              f = fArr.length > 1 ? fArr[i] : fArr[0];
              d = dArr.length > 1 ? dArr[i] : dArr[0];
              pr = prArr.length > 1 ? prArr[i] : prArr[0];
              prmd = prmdArr.length > 1 ? prmdArr[i] : prmdArr[0];
              prm = prmArr.length > 1 ? prmArr[i] : prmArr[0];
              hd = hdArr.length > 1 ? hdArr[i] : hdArr[0];
              hr = hrArr.length > 1 ? hrArr[i] : hrArr[0];
            } else {
              if (fVary) f = fArr[i];
              if (dVary) d = dArr[i];
              if (prVary) pr = prArr[i];
              if (prmdVary) prmd = prmdArr[i];
              if (prmVary) prm = prmArr[i];
              if (hdVary) hd = hdArr[i];
              if (hrVary) hr = hrArr[i];
            }
          }

          const pmRateModVal = prmd > 0
            ? (useLut ? lutSine(pmRateModPhase) : Math.sin(pmRateModPhase * TWO_PI))
            : 0;
          const pmVal = useLut ? lutSine(pmPhase) : Math.sin(pmPhase * TWO_PI);
          const rawPm = phase + pmVal * d;
          const fundPhase = wrapPhase(rawPm, useFloor);

          let sample;
          if (hd > 0 || !useEarlyStop) {
            const harmVal = useLut ? lutSine(harmPhase) : Math.sin(harmPhase * TWO_PI);
            const rawLevel = 1 + harmVal * hd;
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

          out[i] = sample * 0.5;
          phase = wrapPhase(phase + f * invSr, useFloor);
          pmPhase = wrapPhase(pmPhase + pr * (1 + prmd * pmRateModVal) * invSr, useFloor);
          pmRateModPhase = wrapPhase(pmRateModPhase + prm * invSr, useFloor);
          harmPhase = wrapPhase(harmPhase + hr * invSr, useFloor);
        }
      }

      this.phase = phase;
      this.pmPhase = pmPhase;
      this.pmRateModPhase = pmRateModPhase;
      this.harmPhase = harmPhase;

      const t1 = workletNow();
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
