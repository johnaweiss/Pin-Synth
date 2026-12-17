const workletNow = (typeof performance !== 'undefined' && typeof performance.now === 'function')
  ? () => performance.now()
  : () => Date.now();
const workletClock = (typeof performance !== 'undefined' && typeof performance.now === 'function')
  ? 'perf'
  : 'Date.now';

class ConfigurablePmProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'freq', defaultValue: 110, minValue: 1, maxValue: 20000, automationRate: 'a-rate' },
      { name: 'modFreq', defaultValue: 55, minValue: 0, maxValue: 20000, automationRate: 'a-rate' },
      { name: 'modAmp', defaultValue: 0, minValue: 0, maxValue: 5, automationRate: 'a-rate' },
      { name: 'pmDepth', defaultValue: 1, minValue: 0, maxValue: 50, automationRate: 'a-rate' }
    ];
  }

  constructor() {
    super();
    this.qLen = 1024;
    this.qMask = 1023;
    this.invMax16 = 1 / 32767;
    this.twoPi = Math.PI * 2;
    this.quarterSine = new Int16Array(this.qLen);
    for (let j = 0; j < this.qLen; j++) {
      this.quarterSine[j] = Math.round(Math.sin((j / this.qLen) * Math.PI * 0.5) * 32767);
    }
    this.invHarm = new Float32Array(11);
    for (let h = 1; h <= 10; h++) this.invHarm[h] = 1 / h;

    this.phase = 0;
    this.modPhase = 0;
    this.curFreq = 110;
    this.curModFreq = 55;
    this.curModAmp = 0;
    this.curPmDepth = 1;
    this.reportedError = false;
    this.stopped = false;
    this.statBusyMs = 0;
    this.statFrames = 0;
    this.memBytes = this.quarterSine.byteLength + this.invHarm.byteLength;

    this.opts = {
      quarterLut: true,
      floorWrap: true,
      singlePmWrap: true,
      invHarm: true,
      earlyStop: true,
      blockHoist: true,
      audioParam: true
    };

    this.port.onmessage = (e) => {
      if (!e || !e.data) return;
      if (e.data.stop) {
        this.stopped = true;
        return;
      }
      if (e.data.opts) Object.assign(this.opts, e.data.opts);
      if (typeof e.data.freq === 'number') this.curFreq = e.data.freq;
      if (typeof e.data.modFreq === 'number') this.curModFreq = e.data.modFreq;
      if (typeof e.data.modAmp === 'number') this.curModAmp = e.data.modAmp;
      if (typeof e.data.pmDepth === 'number') this.curPmDepth = e.data.pmDepth;
    };
  }

  wrapPhase(x, useFloor) {
    if (useFloor) {
      return x - Math.floor(x);
    }
    const wrapped = x % 1;
    return wrapped < 0 ? wrapped + 1 : wrapped;
  }

  evalSine(t, useLut, qSine, qLen, qMask, invMax16, twoPi) {
    if (useLut) {
      const scaled = t * 4;
      const quad = scaled | 0;
      const frac = scaled - quad;
      const pos = (quad & 1) ? (1 - frac) : frac;
      const fIdx = pos * qLen;
      const idx0 = fIdx | 0;
      const sign = (quad & 2) ? -1 : 1;
      if (idx0 >= qLen) return sign;
      const v0 = qSine[idx0];
      const v1 = (idx0 + 1 < qLen) ? qSine[idx0 + 1] : 32767;
      return sign * (v0 + (v1 - v0) * (fIdx - idx0)) * invMax16;
    }
    return Math.sin(t * twoPi);
  }

  process(inputs, outputs, parameters) {
    if (this.stopped) return false;
    const t0 = workletNow();

    try {
      const out = outputs[0] && outputs[0][0];
      if (!out || out.length === 0) return true;

      const o = this.opts;
      const invSr = 1 / sampleRate;
      const fArr = parameters.freq;
      const mArr = parameters.modFreq;
      const aArr = parameters.modAmp;
      const dArr = parameters.pmDepth;

      const useParam = Boolean(o.audioParam);
      const useHoist = Boolean(o.blockHoist);
      const useLut = Boolean(o.quarterLut);
      const useFloor = Boolean(o.floorWrap);
      const useSingleWrap = Boolean(o.singlePmWrap);
      const useInvHarm = Boolean(o.invHarm);
      const useEarlyStop = Boolean(o.earlyStop);

      const fVary = useParam && useHoist && fArr.length > 1;
      const mVary = useParam && useHoist && mArr.length > 1;
      const aVary = useParam && useHoist && aArr.length > 1;
      const dVary = useParam && useHoist && dArr.length > 1;

      let f = useParam ? fArr[0] : this.curFreq;
      let m = useParam ? mArr[0] : this.curModFreq;
      let a = useParam ? aArr[0] : this.curModAmp;
      let d = useParam ? dArr[0] : this.curPmDepth;

      let phase = this.phase;
      let modPhase = this.modPhase;
      const qSine = this.quarterSine;
      const qLen = this.qLen;
      const qMask = this.qMask;
      const invMax16 = this.invMax16;
      const twoPi = this.twoPi;
      const invHarm = this.invHarm;

      for (let i = 0; i < out.length; i++) {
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
        } else {
          f = this.curFreq;
          m = this.curModFreq;
          a = this.curModAmp;
          d = this.curPmDepth;
        }

        const modVal = this.evalSine(modPhase, useLut, qSine, qLen, qMask, invMax16, twoPi);
        const rawPm = phase + modVal * d;
        const basePhase = useSingleWrap ? this.wrapPhase(rawPm, useFloor) : rawPm;
        const fundPhase = useSingleWrap ? basePhase : this.wrapPhase(rawPm, useFloor);
        let sample = this.evalSine(fundPhase, useLut, qSine, qLen, qMask, invMax16, twoPi);

        if (a > 0 || !useEarlyStop) {
          const rawLevel = 1 + modVal * a;
          const level = rawLevel < 1 ? 1 : (rawLevel > 10 ? 10 : rawLevel);
          const maxH = useEarlyStop ? (Math.ceil(level) | 0) : 10;

          for (let h = 2; h <= maxH; h++) {
            const rem = level - (h - 1);
            const weight = rem <= 0 ? 0 : (rem < 1 ? rem : 1);
            const hPhase = this.wrapPhase(basePhase * h, useFloor);
            const hVal = this.evalSine(hPhase, useLut, qSine, qLen, qMask, invMax16, twoPi);
            const scale = useInvHarm ? invHarm[h] : (1 / h);
            sample += weight * hVal * scale;
          }
        }

        out[i] = sample * 0.5;

        phase = this.wrapPhase(phase + f * invSr, useFloor);
        modPhase = this.wrapPhase(modPhase + m * invSr, useFloor);
      }

      this.phase = phase;
      this.modPhase = modPhase;

      const t1 = workletNow();
      this.statBusyMs += (t1 - t0);
      this.statFrames += out.length;
      if (this.statFrames >= sampleRate * 0.25) {
        this.port.postMessage({
          stats: {
            busyMs: this.statBusyMs,
            audioMs: (this.statFrames / sampleRate) * 1000,
            memBytes: this.memBytes,
            clock: workletClock
          }
        });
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
