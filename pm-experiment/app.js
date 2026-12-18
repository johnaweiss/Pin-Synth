const VOICE_COUNT = 10;
const VOICE_GAIN = 0.5 / VOICE_COUNT;
const Q_LEN = 1024;
const LUT_BYTES = (Q_LEN + 3) * 4;
const FREQ_SCALE = 10;
const RENDER_DEBOUNCE_MS = 80;
const MONITOR_INTERVAL_MS = 1000;
const WORKER_IDLE_MS = 120000;

const P_FREQ = 0;
const P_PM_DEPTH = 1;
const P_MOD_FREQ = 2;
const P_MOD_AMP = 3;

const MODE_LABELS = [
  ['pure', 'Math Pure'],
  ['wavetable-pure', 'Wavetable Pure'],
  ['streaming', 'Streaming']
];

const WORKER_SRC = `
const VOICE_COUNT = 10;
const VOICE_GAIN = 0.5 / VOICE_COUNT;
const Q_LEN = 1024;
const Q_SCALE = Q_LEN * 4;
const HALF_Q_SCALE = Q_LEN * 2;
const TWO_PI = Math.PI * 2;

let quarterSine = null;
function ensureQuarterSine() {
  if (quarterSine) return quarterSine;
  const tbl = new Float32Array(Q_LEN + 3);
  tbl[0] = 0.0;
  for (let j = 0; j < Q_LEN; j++) {
    tbl[j + 1] = Math.sin((j / Q_LEN) * Math.PI * 0.5);
  }
  tbl[Q_LEN + 1] = 1.0;
  tbl[Q_LEN + 2] = 1.0;
  quarterSine = tbl;
  return tbl;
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

self.onmessage = (e) => {
  const { id, mode, sr, count, voices, buf } = e.data;
  const neededBytes = count * 4;
  const data = (buf && buf.byteLength >= neededBytes)
    ? new Float32Array(buf, 0, count)
    : new Float32Array(count);
  const invSr = 1 / sr;

  // Timer wraps strictly whole-waveform computation
  const t0 = performance.now();

  if (mode === 'wavetable-pure') {
    const q = ensureQuarterSine();

    for (let v = 0; v < VOICE_COUNT; v++) {
      const base = v * 4;
      const pInc = voices[base] * invSr;
      const pmDepth = voices[base + 1];
      const mInc = voices[base + 2] * invSr;
      const modAmp = voices[base + 3];
      const first = v === 0;
      let phase = 0;
      let modPhase = 0;

      if (pmDepth === 0 && modAmp === 0) {
        for (let i = 0; i < count; i++) {
          let u = phase * Q_SCALE;
          let sign = 1;
          if (u >= HALF_Q_SCALE) { u -= HALF_Q_SCALE; sign = -1; }
          if (u > Q_LEN) u = HALF_Q_SCALE - u;
          const idx = u | 0;
          const sIdx = idx + 1;
          const v0 = q[sIdx];
          const val = sign * (v0 + (q[sIdx + 1] - v0) * (u - idx));
          if (first) data[i] = val; else data[i] += val;
          phase += pInc;
          if (phase >= 1) phase -= 1;
        }
      } else if (modAmp === 0) {
        for (let i = 0; i < count; i++) {
          let mu = modPhase * Q_SCALE;
          let mSign = 1;
          if (mu >= HALF_Q_SCALE) { mu -= HALF_Q_SCALE; mSign = -1; }
          if (mu > Q_LEN) mu = HALF_Q_SCALE - mu;
          const mIdx = mu | 0;
          const msIdx = mIdx + 1;
          const mv0 = q[msIdx];
          const modVal = mSign * (mv0 + (q[msIdx + 1] - mv0) * (mu - mIdx));

          let pmNorm = phase + modVal * pmDepth;
          pmNorm -= Math.floor(pmNorm);

          let u = pmNorm * Q_SCALE;
          let sign = 1;
          if (u >= HALF_Q_SCALE) { u -= HALF_Q_SCALE; sign = -1; }
          if (u > Q_LEN) u = HALF_Q_SCALE - u;
          const idx = u | 0;
          const sIdx = idx + 1;
          const v0 = q[sIdx];
          const val = sign * (v0 + (q[sIdx + 1] - v0) * (u - idx));
          if (first) data[i] = val; else data[i] += val;

          phase += pInc;
          if (phase >= 1) phase -= 1;
          modPhase += mInc;
          if (modPhase >= 1) modPhase -= 1;
        }
      } else if (pmDepth === 0) {
        const rawLevel = 1 + modAmp;
        const level = rawLevel > 6 ? 6 : rawLevel;
        const maxH = Math.ceil(level) | 0;
        const rem = level - (maxH - 1);
        const lastScale = (rem < 1 ? rem : 1) / maxH;

        for (let i = 0; i < count; i++) {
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
          const val = unrolledHarmonics(s1, twoC, maxH, lastScale);
          if (first) data[i] = val; else data[i] += val;

          phase += pInc;
          if (phase >= 1) phase -= 1;
        }
      } else {
        const rawLevel = 1 + modAmp;
        const level = rawLevel > 6 ? 6 : rawLevel;
        const maxH = Math.ceil(level) | 0;
        const rem = level - (maxH - 1);
        const lastScale = (rem < 1 ? rem : 1) / maxH;

        for (let i = 0; i < count; i++) {
          let mu = modPhase * Q_SCALE;
          let mSign = 1;
          if (mu >= HALF_Q_SCALE) { mu -= HALF_Q_SCALE; mSign = -1; }
          if (mu > Q_LEN) mu = HALF_Q_SCALE - mu;
          const mIdx = mu | 0;
          const msIdx = mIdx + 1;
          const mv0 = q[msIdx];
          const modVal = mSign * (mv0 + (q[msIdx + 1] - mv0) * (mu - mIdx));

          let pmNorm = phase + modVal * pmDepth;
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
          const val = unrolledHarmonics(s1, twoC, maxH, lastScale);
          if (first) data[i] = val; else data[i] += val;

          phase += pInc;
          if (phase >= 1) phase -= 1;
          modPhase += mInc;
          if (modPhase >= 1) modPhase -= 1;
        }
      }
    }
  } else {
    for (let v = 0; v < VOICE_COUNT; v++) {
      const base = v * 4;
      const pIncRad = voices[base] * invSr * TWO_PI;
      const pmDepth = voices[base + 1];
      const pmRad = pmDepth * TWO_PI;
      const mIncRad = voices[base + 2] * invSr * TWO_PI;
      const modAmp = voices[base + 3];
      const first = v === 0;
      let phaseRad = 0;
      let modRad = 0;

      if (pmDepth === 0 && modAmp === 0) {
        for (let i = 0; i < count; i++) {
          const val = Math.sin(phaseRad);
          if (first) data[i] = val; else data[i] += val;
          phaseRad += pIncRad;
          if (phaseRad >= TWO_PI) phaseRad -= TWO_PI;
        }
      } else if (modAmp === 0) {
        for (let i = 0; i < count; i++) {
          const val = Math.sin(phaseRad + Math.sin(modRad) * pmRad);
          if (first) data[i] = val; else data[i] += val;
          phaseRad += pIncRad;
          if (phaseRad >= TWO_PI) phaseRad -= TWO_PI;
          modRad += mIncRad;
          if (modRad >= TWO_PI) modRad -= TWO_PI;
        }
      } else if (pmDepth === 0) {
        const rawLevel = 1 + modAmp;
        const level = rawLevel > 6 ? 6 : rawLevel;
        const maxH = Math.ceil(level) | 0;
        const rem = level - (maxH - 1);
        const lastScale = (rem < 1 ? rem : 1) / maxH;

        for (let i = 0; i < count; i++) {
          const s1 = Math.sin(phaseRad);
          const twoC = 2 * Math.cos(phaseRad);
          const val = unrolledHarmonics(s1, twoC, maxH, lastScale);
          if (first) data[i] = val; else data[i] += val;
          phaseRad += pIncRad;
          if (phaseRad >= TWO_PI) phaseRad -= TWO_PI;
        }
      } else {
        const rawLevel = 1 + modAmp;
        const level = rawLevel > 6 ? 6 : rawLevel;
        const maxH = Math.ceil(level) | 0;
        const rem = level - (maxH - 1);
        const lastScale = (rem < 1 ? rem : 1) / maxH;

        for (let i = 0; i < count; i++) {
          const rad = phaseRad + Math.sin(modRad) * pmRad;
          const s1 = Math.sin(rad);
          const twoC = 2 * Math.cos(rad);
          const val = unrolledHarmonics(s1, twoC, maxH, lastScale);
          if (first) data[i] = val; else data[i] += val;
          phaseRad += pIncRad;
          if (phaseRad >= TWO_PI) phaseRad -= TWO_PI;
          modRad += mIncRad;
          if (modRad >= TWO_PI) modRad -= TWO_PI;
        }
      }
    }
  }

  for (let i = 0; i < count; i++) {
    data[i] *= VOICE_GAIN;
  }

  const elapsedMs = performance.now() - t0;
  self.postMessage({ id, sr, count, elapsedMs, buffer: data.buffer }, [data.buffer]);
};
`;

let renderWorker = null;
let renderJobId = 0;
let renderBuf = null;
let workerLutBytes = 0;
let workerIdleTimer = null;

let ctx = null;
let workletReady = false;
let audioBuffer = null;
let bufferSource = null;
let workletNode = null;
let gainNode = null;
let isPlaying = false;
let currentMode = 'pure';
let renderTimer = null;
let monitorTimer = null;
let modeEpoch = 0;

const voiceMsgBuf = new Float64Array(5);

let periodDirty = true;
let cachedPeriodSr = 0;
let cachedPeriod = { samples: 0, periodMs: 0 };

let rafPending = false;
const dirtyVoices = new Uint8Array(VOICE_COUNT);

const modeAverages = {
  pure: { hasData: false, synthBytes: 0, heapBytes: null, cpuPct: 0 },
  'wavetable-pure': { hasData: false, synthBytes: 0, heapBytes: null, cpuPct: 0 },
  streaming: { hasData: false, synthBytes: 0, heapBytes: null, cpuPct: 0 }
};

// Persistent compute-time running avg & max across renders/samples
const computeStats = {
  pure: { count: 0, sumMs: 0, maxMs: 0 },
  'wavetable-pure': { count: 0, sumMs: 0, maxMs: 0 },
  streaming: { frames: 0, sumMs: 0, maxPerSampleMs: 0 }
};

const monitor = {
  mainCpuMsWindow: 0,
  workletBusyMsWindow: 0,
  workletAudioMsWindow: 0,
  lastWorkletCpuPct: 0,
  workletMemBytes: 0,
  workletClock: '',
  lastTickMs: performance.now(),
  samples: 0,
  curSynthBytes: 0,
  sumSynthBytes: 0,
  curHeapBytes: null,
  sumHeapBytes: 0,
  sumMainCpuPct: 0,
  sumWorkletCpuPct: 0,
  sumCpuPct: 0,
  lastRenderMs: null
};

const playBtn = document.getElementById('playBtn');
const resetBtn = document.getElementById('resetBtn');
const copyBtn = document.getElementById('copyBtn');
const pasteBtn = document.getElementById('pasteBtn');
const modeButtons = document.querySelectorAll('#methodToggle button');
const optPanel = document.getElementById('optPanel');
const optCheckboxes = document.querySelectorAll('.opt-cb');
const volSlider = document.getElementById('vol');
const volValEl = document.getElementById('volVal');
const voicesRow = document.getElementById('voicesRow');
const stHeaderEl = document.getElementById('stHeader');
const stSummaryEl = document.getElementById('stSummary');
const stMonitorEl = document.getElementById('stMonitor');

const voiceControls = [];
const voiceParams = new Float64Array(VOICE_COUNT * 4);

function clearWorkerIdleTimer() {
  if (workerIdleTimer !== null) {
    clearTimeout(workerIdleTimer);
    workerIdleTimer = null;
  }
}

function terminateRenderWorker() {
  clearWorkerIdleTimer();
  if (renderWorker) {
    renderWorker.onmessage = null;
    renderWorker.terminate();
    renderWorker = null;
  }
  renderBuf = null;
  workerLutBytes = 0;
}

function scheduleWorkerIdleRelease() {
  clearWorkerIdleTimer();
  if (!isPlaying || currentMode === 'streaming') return;
  workerIdleTimer = setTimeout(() => {
    workerIdleTimer = null;
    if (isPlaying && currentMode !== 'streaming' && !renderTimer) {
      terminateRenderWorker();
    }
  }, WORKER_IDLE_MS);
}

function ensureRenderWorker() {
  if (renderWorker) return renderWorker;
  const blob = new Blob([WORKER_SRC], { type: 'application/javascript' });
  const url = URL.createObjectURL(blob);
  renderWorker = new Worker(url);
  URL.revokeObjectURL(url);
  renderWorker.onmessage = (e) => {
    const { id, sr, count, elapsedMs, buffer } = e.data;
    if (id !== renderJobId || !isPlaying || currentMode === 'streaming' || !ctx) {
      if (isPlaying && currentMode !== 'streaming' && buffer && (!renderBuf || buffer.byteLength > renderBuf.byteLength)) {
        renderBuf = buffer;
      }
      return;
    }
    const cs = computeStats[currentMode];
    cs.count += 1;
    cs.sumMs += elapsedMs;
    if (elapsedMs > cs.maxMs) cs.maxMs = elapsedMs;

    workerLutBytes = currentMode === 'wavetable-pure' ? LUT_BYTES : 0;
    if (!audioBuffer || audioBuffer.sampleRate !== sr || audioBuffer.length !== count) {
      audioBuffer = ctx.createBuffer(1, count, sr);
    }
    audioBuffer.copyToChannel(new Float32Array(buffer, 0, count), 0);
    renderBuf = buffer;
    monitor.mainCpuMsWindow += elapsedMs;
    monitor.lastRenderMs = elapsedMs.toFixed(2);
    monitor.curSynthBytes = getTrackedSynthBytes();
    updateStatusText();
    if (ctx.state === 'running') {
      startBufferLoop();
    }
    scheduleWorkerIdleRelease();
  };
  return renderWorker;
}

function buildVoiceControls() {
  const frag = document.createDocumentFragment();
  for (let i = 0; i < VOICE_COUNT; i++) {
    const n = i + 1;
    const col = document.createElement('div');
    col.className = 'voice-col';
    col.innerHTML =
      `<h4>Voice ${n}</h4>` +
      `<label>Voice Frequency: <span id="freqVal${n}">110</span> Hz` +
      `<input type="range" id="freq${n}" data-voice="${i}" data-param="${P_FREQ}" min="20" max="1000" step="1" value="110"></label>` +
      `<label>PM Depth: <span id="pmDepthVal${n}">0.00</span> cycles` +
      `<input type="range" id="pmDepth${n}" data-voice="${i}" data-param="${P_PM_DEPTH}" min="0" max="50" step="0.01" value="0"></label>` +
      `<label>PM Rate: <span id="modFreqVal${n}">0.0</span> Hz` +
      `<input type="range" id="modFreq${n}" data-voice="${i}" data-param="${P_MOD_FREQ}" min="0" max="1000" step="0.1" value="0"></label>` +
      `<label>Harmonics: <span id="modAmpVal${n}">0.00</span> harmonics` +
      `<input type="range" id="modAmp${n}" data-voice="${i}" data-param="${P_MOD_AMP}" min="0" max="5" step="0.05" value="0"></label>`;
    frag.appendChild(col);
  }
  voicesRow.appendChild(frag);

  for (let i = 0; i < VOICE_COUNT; i++) {
    const n = i + 1;
    const base = i * 4;
    voiceControls.push({
      freqSlider: document.getElementById(`freq${n}`),
      pmDepthSlider: document.getElementById(`pmDepth${n}`),
      modFreqSlider: document.getElementById(`modFreq${n}`),
      modAmpSlider: document.getElementById(`modAmp${n}`),
      freqValEl: document.getElementById(`freqVal${n}`),
      pmDepthValEl: document.getElementById(`pmDepthVal${n}`),
      modFreqValEl: document.getElementById(`modFreqVal${n}`),
      modAmpValEl: document.getElementById(`modAmpVal${n}`)
    });
    voiceParams[base + P_FREQ] = 110;
    voiceParams[base + P_PM_DEPTH] = 0;
    voiceParams[base + P_MOD_FREQ] = 0;
    voiceParams[base + P_MOD_AMP] = 0;
  }

  voicesRow.addEventListener('input', (e) => {
    const el = e.target;
    if (!el || el.tagName !== 'INPUT') return;
    const v = parseInt(el.dataset.voice, 10);
    const pOff = parseInt(el.dataset.param, 10);
    if (Number.isNaN(v) || Number.isNaN(pOff)) return;
    voiceParams[v * 4 + pOff] = parseFloat(el.value);
    if (pOff !== P_MOD_AMP) periodDirty = true;
    dirtyVoices[v] = 1;
    if (!rafPending) {
      rafPending = true;
      requestAnimationFrame(flushDirtyVoices);
    }
  });
}

function updateVoiceLabels(i) {
  const vc = voiceControls[i];
  const base = i * 4;
  vc.freqValEl.textContent = voiceParams[base + P_FREQ];
  vc.pmDepthValEl.textContent = voiceParams[base + P_PM_DEPTH].toFixed(2);
  vc.modFreqValEl.textContent = voiceParams[base + P_MOD_FREQ].toFixed(1);
  vc.modAmpValEl.textContent = voiceParams[base + P_MOD_AMP].toFixed(2);
}

function flushDirtyVoices() {
  rafPending = false;
  const t0 = performance.now();
  for (let i = 0; i < VOICE_COUNT; i++) {
    if (!dirtyVoices[i]) continue;
    dirtyVoices[i] = 0;
    updateVoiceLabels(i);
    if (workletNode) {
      const base = i * 4;
      voiceMsgBuf[0] = i;
      voiceMsgBuf[1] = voiceParams[base + P_FREQ];
      voiceMsgBuf[2] = voiceParams[base + P_PM_DEPTH];
      voiceMsgBuf[3] = voiceParams[base + P_MOD_FREQ];
      voiceMsgBuf[4] = voiceParams[base + P_MOD_AMP];
      workletNode.port.postMessage(voiceMsgBuf);
    }
  }
  monitor.mainCpuMsWindow += (performance.now() - t0);
  updateStatusText();
  scheduleBufferRender();
}

function gcdInt(a, b) {
  a = Math.abs(Math.round(a));
  b = Math.abs(Math.round(b));
  while (b !== 0) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a || 1;
}

function computeRepeatingSampleCount(sr) {
  if (!periodDirty && sr === cachedPeriodSr) return cachedPeriod;
  const srScaled = Math.round(sr * FREQ_SCALE);
  let g = 0;
  for (let i = 0; i < VOICE_COUNT; i++) {
    const base = i * 4;
    const fScaled = Math.round(voiceParams[base + P_FREQ] * FREQ_SCALE);
    g = g === 0 ? fScaled : gcdInt(g, fScaled);
    if (voiceParams[base + P_PM_DEPTH] > 0 && voiceParams[base + P_MOD_FREQ] > 0) {
      g = gcdInt(g, Math.round(voiceParams[base + P_MOD_FREQ] * FREQ_SCALE));
    }
  }
  const samples = srScaled / gcdInt(srScaled, g || 1);
  cachedPeriodSr = sr;
  periodDirty = false;
  cachedPeriod = { samples, periodMs: (samples / sr) * 1000 };
  return cachedPeriod;
}

function formatBytes(bytes) {
  if (bytes === null || Number.isNaN(bytes)) return 'N/A';
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function getTrackedSynthBytes() {
  const bufBytes = audioBuffer
    ? audioBuffer.length * audioBuffer.numberOfChannels * 4
    : 0;
  const lutBytes = currentMode === 'wavetable-pure' ? workerLutBytes : 0;
  const workletBytes = (currentMode === 'streaming' && workletNode) ? monitor.workletMemBytes : 0;
  return bufBytes + lutBytes + workletBytes;
}

function stopMonitorTimer() {
  if (monitorTimer !== null) {
    clearInterval(monitorTimer);
    monitorTimer = null;
  }
}

function startMonitorTimer() {
  stopMonitorTimer();
  monitor.lastTickMs = performance.now();
  monitorTimer = setInterval(sampleMonitor, MONITOR_INTERVAL_MS);
}

function resetMonitor() {
  monitor.mainCpuMsWindow = 0;
  monitor.workletBusyMsWindow = 0;
  monitor.workletAudioMsWindow = 0;
  monitor.lastWorkletCpuPct = 0;
  monitor.workletMemBytes = 0;
  monitor.workletClock = '';
  monitor.lastTickMs = performance.now();
  monitor.samples = 0;
  monitor.curSynthBytes = getTrackedSynthBytes();
  monitor.sumSynthBytes = 0;
  monitor.curHeapBytes = performance.memory ? performance.memory.usedJSHeapSize : null;
  monitor.sumHeapBytes = 0;
  monitor.sumMainCpuPct = 0;
  monitor.sumWorkletCpuPct = 0;
  monitor.sumCpuPct = 0;
  monitor.lastRenderMs = null;
  refreshMonitorText();
}

function resetMetrics() {
  modeAverages.pure.hasData = false;
  modeAverages['wavetable-pure'].hasData = false;
  modeAverages.streaming.hasData = false;
  computeStats.pure.count = 0;
  computeStats.pure.sumMs = 0;
  computeStats.pure.maxMs = 0;
  computeStats['wavetable-pure'].count = 0;
  computeStats['wavetable-pure'].sumMs = 0;
  computeStats['wavetable-pure'].maxMs = 0;
  computeStats.streaming.frames = 0;
  computeStats.streaming.sumMs = 0;
  computeStats.streaming.maxPerSampleMs = 0;
  resetMonitor();
}

function refreshMonitorText() {
  if (document.hidden) return;
  const n = monitor.samples;
  const avgSynth = n > 0 ? monitor.sumSynthBytes / n : monitor.curSynthBytes;
  const avgCpu = n > 0 ? monitor.sumCpuPct / n : 0;
  const avgMainCpu = n > 0 ? monitor.sumMainCpuPct / n : 0;
  const avgWorkletCpu = n > 0 ? monitor.sumWorkletCpuPct / n : 0;

  let ramLine = `RAM: avg ${formatBytes(avgSynth)} synth`;
  if (monitor.curHeapBytes !== null) {
    const avgHeap = n > 0 ? monitor.sumHeapBytes / n : monitor.curHeapBytes;
    ramLine += ` | JS Heap: avg ${formatBytes(avgHeap)}`;
  } else {
    ramLine += ' | JS Heap: N/A';
  }

  const clockTag = (currentMode === 'streaming' && monitor.workletClock) ? ` [${monitor.workletClock}]` : '';
  const cpuLine = `CPU: avg ${avgCpu.toFixed(2)}% | Main: avg ${avgMainCpu.toFixed(2)}% | Worklet: avg ${avgWorkletCpu.toFixed(2)}%${clockTag}`;

  let text = `${ramLine}\n${cpuLine}\nRecent Averages:`;
  for (let i = 0; i < MODE_LABELS.length; i++) {
    const key = MODE_LABELS[i][0];
    const label = MODE_LABELS[i][1];
    const avg = modeAverages[key];
    if (!avg.hasData) {
      text += `\n  ${label}: --`;
    } else {
      text += `\n  ${label}: ${formatBytes(avg.synthBytes)} synth | JS Heap: ${formatBytes(avg.heapBytes)} | CPU: ${avg.cpuPct.toFixed(2)}%`;
    }
  }

  const cp = computeStats.pure;
  const cw = computeStats['wavetable-pure'];
  const cs = computeStats.streaming;
  text += '\nCompute Time:';
  text += cp.count > 0
    ? `\n  Math Pure (wave): avg ${(cp.sumMs / cp.count).toFixed(2)} ms | max ${cp.maxMs.toFixed(2)} ms (n=${cp.count})`
    : '\n  Math Pure (wave): --';
  text += cw.count > 0
    ? `\n  Wavetable Pure (wave): avg ${(cw.sumMs / cw.count).toFixed(2)} ms | max ${cw.maxMs.toFixed(2)} ms (n=${cw.count})`
    : '\n  Wavetable Pure (wave): --';
  text += cs.frames > 0
    ? `\n  Streaming (sample): avg ${((cs.sumMs / cs.frames) * 1000).toFixed(4)} us | max ${(cs.maxPerSampleMs * 1000).toFixed(4)} us (${cs.frames.toLocaleString()} samples)`
    : '\n  Streaming (sample): --';

  stMonitorEl.textContent = text;
}

function sampleMonitor() {
  const now = performance.now();
  const dtMs = Math.max(1, now - monitor.lastTickMs);
  monitor.lastTickMs = now;

  const mainCpuPct = (monitor.mainCpuMsWindow / dtMs) * 100;
  monitor.mainCpuMsWindow = 0;

  let workletCpuPct = 0;
  if (currentMode === 'streaming' && workletNode) {
    if (monitor.workletAudioMsWindow > 0) {
      workletCpuPct = (monitor.workletBusyMsWindow / monitor.workletAudioMsWindow) * 100;
      monitor.lastWorkletCpuPct = workletCpuPct;
      monitor.workletBusyMsWindow = 0;
      monitor.workletAudioMsWindow = 0;
    } else {
      workletCpuPct = monitor.lastWorkletCpuPct;
    }
  } else {
    monitor.workletBusyMsWindow = 0;
    monitor.workletAudioMsWindow = 0;
    monitor.lastWorkletCpuPct = 0;
  }

  monitor.curSynthBytes = getTrackedSynthBytes();
  monitor.curHeapBytes = performance.memory ? performance.memory.usedJSHeapSize : null;
  const totalCpuPct = mainCpuPct + workletCpuPct;

  monitor.samples += 1;
  monitor.sumSynthBytes += monitor.curSynthBytes;
  if (monitor.curHeapBytes !== null) monitor.sumHeapBytes += monitor.curHeapBytes;
  monitor.sumMainCpuPct += mainCpuPct;
  monitor.sumWorkletCpuPct += workletCpuPct;
  monitor.sumCpuPct += totalCpuPct;

  const avg = modeAverages[currentMode];
  avg.hasData = true;
  avg.synthBytes = monitor.sumSynthBytes / monitor.samples;
  avg.heapBytes = monitor.curHeapBytes !== null ? (monitor.sumHeapBytes / monitor.samples) : null;
  avg.cpuPct = monitor.sumCpuPct / monitor.samples;

  refreshMonitorText();
}

function reportError(prefix, err) {
  const msg = err && err.message ? err.message : String(err);
  stHeaderEl.textContent = `${prefix}: ${msg}`;
}

function getSelectedOpts() {
  const map = {};
  for (let i = 0; i < optCheckboxes.length; i++) {
    const cb = optCheckboxes[i];
    map[cb.dataset.opt] = cb.checked;
  }
  return map;
}

function syncCheckboxState() {
  const isBufferMode = currentMode !== 'streaming';
  optPanel.classList.toggle('disabled', isBufferMode);
  for (let i = 0; i < optCheckboxes.length; i++) {
    optCheckboxes[i].disabled = isBufferMode;
  }
  for (let i = 0; i < modeButtons.length; i++) {
    const btn = modeButtons[i];
    btn.classList.toggle('active', btn.dataset.mode === currentMode);
  }
}

function stopBufferSource() {
  if (bufferSource) {
    try { bufferSource.stop(); } catch (_) {}
    try { bufferSource.disconnect(); } catch (_) {}
    bufferSource = null;
  }
}

function disconnectWorklet() {
  if (workletNode) {
    try { workletNode.port.postMessage({ stop: true }); } catch (_) {}
    workletNode.port.onmessage = null;
    workletNode.onprocessorerror = null;
    try { workletNode.disconnect(); } catch (_) {}
    workletNode = null;
  }
}

async function resetModeResources() {
  stopMonitorTimer();
  clearWorkerIdleTimer();
  renderJobId++;
  if (renderTimer) {
    clearTimeout(renderTimer);
    renderTimer = null;
  }
  stopBufferSource();
  disconnectWorklet();
  audioBuffer = null;
  renderBuf = null;
  workerLutBytes = 0;
  if (currentMode === 'streaming') {
    terminateRenderWorker();
  }
  workletReady = false;
  gainNode = null;

  if (ctx) {
    const oldCtx = ctx;
    ctx = null;
    try { await oldCtx.close(); } catch (_) {}
  }

  resetMonitor();
}

function startBufferLoop() {
  const t0 = performance.now();
  stopBufferSource();
  const src = ctx.createBufferSource();
  src.buffer = audioBuffer;
  src.loop = true;
  src.connect(gainNode);
  src.start();
  bufferSource = src;
  monitor.mainCpuMsWindow += (performance.now() - t0);
}

function startWorklet() {
  const t0 = performance.now();
  disconnectWorklet();
  try {
    const node = new AudioWorkletNode(ctx, 'configurable-pm', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1]
    });
    node.onprocessorerror = (ev) => {
      reportError('Worklet processor error', ev && ev.message ? ev.message : ev);
    };
    node.port.onmessage = (e) => {
      const d = e && e.data;
      if (!d) return;
      if (d instanceof Float64Array) {
        monitor.workletBusyMsWindow += d[0];
        monitor.workletAudioMsWindow += d[1];
        if (d.length >= 4) {
          const cs = computeStats.streaming;
          cs.sumMs += d[0];
          cs.frames += d[2];
          if (d[3] > cs.maxPerSampleMs) cs.maxPerSampleMs = d[3];
        }
        return;
      }
      if (d.meta) {
        monitor.workletMemBytes = d.meta.memBytes;
        monitor.workletClock = d.meta.clock;
        return;
      }
      if (d.error) {
        reportError('Worklet process() error', d.error);
      }
    };
    node.port.postMessage({ opts: getSelectedOpts(), voices: voiceParams, snap: true });
    node.connect(gainNode);
    workletNode = node;
  } catch (err) {
    reportError('startWorklet failed', err);
  }
  monitor.mainCpuMsWindow += (performance.now() - t0);
}

function updateStatusText() {
  const sr = ctx ? ctx.sampleRate : 48000;
  let activePm = 0;
  let activeHarm = 0;
  for (let i = 0; i < VOICE_COUNT; i++) {
    const base = i * 4;
    if (voiceParams[base + P_PM_DEPTH] > 0) activePm++;
    if (voiceParams[base + P_MOD_AMP] > 0) activeHarm++;
  }
  stSummaryEl.textContent = `Voices: ${VOICE_COUNT} | Active PM: ${activePm}/${VOICE_COUNT} | Active Harmonics: ${activeHarm}/${VOICE_COUNT}`;

  if (currentMode === 'streaming') {
    let activeCount = 0;
    for (let i = 0; i < optCheckboxes.length; i++) {
      if (optCheckboxes[i].checked) activeCount++;
    }
    stHeaderEl.textContent = `Per-Sample Mode (${activeCount}/${optCheckboxes.length} artifact-capable optimizations active)`;
    return;
  }

  const { samples: count, periodMs } = computeRepeatingSampleCount(sr);
  const label = currentMode === 'pure' ? 'Math Pure Repeating Buffer' : 'Wavetable Pure (1/4-Wave LUT)';
  const renderNote = monitor.lastRenderMs !== null ? `rendered in ${monitor.lastRenderMs} ms` : 'idle (renders on play)';
  stHeaderEl.textContent = `${label}: ${count.toLocaleString()} samples (${periodMs.toFixed(2)} ms @ ${sr} Hz) ${renderNote}`;
}

function scheduleBufferRender() {
  if (renderTimer) clearTimeout(renderTimer);
  if (!isPlaying || currentMode === 'streaming') return;
  clearWorkerIdleTimer();
  renderTimer = setTimeout(() => {
    renderTimer = null;
    renderRepeatingBuffer();
  }, RENDER_DEBOUNCE_MS);
}

function renderRepeatingBuffer() {
  clearWorkerIdleTimer();
  const sr = ctx.sampleRate;
  const { samples: count } = computeRepeatingSampleCount(sr);
  const worker = ensureRenderWorker();
  const id = ++renderJobId;
  const buf = renderBuf;
  if (buf) {
    renderBuf = null;
    worker.postMessage({
      id,
      mode: currentMode,
      sr,
      count,
      voices: voiceParams,
      buf
    }, [buf]);
  } else {
    worker.postMessage({
      id,
      mode: currentMode,
      sr,
      count,
      voices: voiceParams,
      buf: null
    });
  }
}

async function ensureAudio() {
  try {
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) throw new Error('AudioContext is not supported in this browser.');
      ctx = new AudioCtx();
      gainNode = ctx.createGain();
      gainNode.gain.setValueAtTime(parseFloat(volSlider.value), ctx.currentTime);
      gainNode.connect(ctx.destination);
    }
    if (currentMode === 'streaming' && !workletReady) {
      if (!ctx.audioWorklet || typeof ctx.audioWorklet.addModule !== 'function') {
        throw new Error('AudioWorklet requires a secure context (http://localhost or https://).');
      }
      await ctx.audioWorklet.addModule('./worklet.js?v=14');
      workletReady = true;
    }
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    return true;
  } catch (err) {
    reportError('Audio initialization failed', err);
    return false;
  }
}

function applyActiveAudioState() {
  if (renderTimer) {
    clearTimeout(renderTimer);
    renderTimer = null;
  }
  stopBufferSource();
  disconnectWorklet();
  if (!isPlaying || !ctx || ctx.state !== 'running') {
    updateStatusText();
    return;
  }
  if (currentMode !== 'streaming') {
    renderRepeatingBuffer();
  } else {
    updateStatusText();
    startWorklet();
  }
}

async function togglePlay() {
  if (!isPlaying) {
    const ok = await ensureAudio();
    if (!ok) return;
    isPlaying = true;
    playBtn.textContent = 'Stop';
    resetMetrics();
    applyActiveAudioState();
    startMonitorTimer();
  } else {
    isPlaying = false;
    renderJobId++;
    if (renderTimer) {
      clearTimeout(renderTimer);
      renderTimer = null;
    }
    stopMonitorTimer();
    playBtn.textContent = 'Play Loop';
    stopBufferSource();
    disconnectWorklet();
    terminateRenderWorker();
    audioBuffer = null;
    updateStatusText();
  }
}

async function switchMode(nextMode) {
  if (nextMode === currentMode) return;
  const epoch = ++modeEpoch;
  currentMode = nextMode;
  syncCheckboxState();
  await resetModeResources();
  if (epoch !== modeEpoch) return;
  if (isPlaying) {
    const ok = await ensureAudio();
    if (!ok || epoch !== modeEpoch) return;
    applyActiveAudioState();
    startMonitorTimer();
  } else {
    updateStatusText();
  }
}

function formatTomlSettings() {
  const lines = [];
  for (let i = 0; i < VOICE_COUNT; i++) {
    const base = i * 4;
    if (i > 0) lines.push('');
    lines.push(
      `[voice${i + 1}]`,
      `freq = ${voiceParams[base + P_FREQ]}`,
      `pmDepth = ${voiceParams[base + P_PM_DEPTH].toFixed(2)}`,
      `pmRate = ${voiceParams[base + P_MOD_FREQ].toFixed(1)}`,
      `harmonics = ${voiceParams[base + P_MOD_AMP].toFixed(2)}`
    );
  }
  lines.push('', '[streaming optimizations]');
  for (let i = 0; i < optCheckboxes.length; i++) {
    const cb = optCheckboxes[i];
    lines.push(`${cb.dataset.opt} = ${cb.checked ? 'true' : 'false'}`);
  }
  return lines.join('\n');
}

function stripTomlComment(line) {
  let inQuote = '';
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuote) {
      if (ch === inQuote) inQuote = '';
    } else if (ch === '"' || ch === "'") {
      inQuote = ch;
    } else if (ch === '#') {
      return line.slice(0, i);
    }
  }
  return line;
}

function parseTomlSettings(text) {
  const result = { voices: {}, opts: {}, count: 0 };
  const lines = String(text || '').split(/\r?\n/);
  let section = '';

  for (let i = 0; i < lines.length; i++) {
    const clean = stripTomlComment(lines[i]).trim();
    if (!clean) continue;

    if (clean.startsWith('[') && clean.endsWith(']')) {
      section = clean.slice(1, -1).trim().toLowerCase();
      continue;
    }

    const eqIdx = clean.indexOf('=');
    if (eqIdx === -1) continue;

    const key = clean.slice(0, eqIdx).trim();
    const rawVal = clean.slice(eqIdx + 1).trim();
    let val;

    if ((rawVal.startsWith('"') && rawVal.endsWith('"')) || (rawVal.startsWith("'") && rawVal.endsWith("'"))) {
      val = rawVal.slice(1, -1);
    } else if (rawVal === 'true') {
      val = true;
    } else if (rawVal === 'false') {
      val = false;
    } else {
      const num = parseFloat(rawVal);
      if (Number.isNaN(num)) continue;
      val = num;
    }

    if (section === 'streaming optimizations' || section === 'optimizations') {
      if (typeof val === 'boolean') {
        result.opts[key] = val;
        result.count++;
      }
      continue;
    }

    const voiceMatch = /^voice\s*(\d+)$/.exec(section);
    if (voiceMatch) {
      const idx = parseInt(voiceMatch[1], 10) - 1;
      if (idx >= 0 && idx < VOICE_COUNT && typeof val === 'number') {
        if (!result.voices[idx]) result.voices[idx] = {};
        result.voices[idx][key] = val;
        result.count++;
      }
      continue;
    }

    if (typeof val === 'number') {
      if (key === 'vol') continue;
      if (!result.voices[0]) result.voices[0] = {};
      result.voices[0][key] = val;
      result.count++;
    } else if (typeof val === 'boolean') {
      result.opts[key] = val;
      result.count++;
    }
  }

  return result;
}

function clampSlider(slider, val) {
  const min = parseFloat(slider.min);
  const max = parseFloat(slider.max);
  return Math.min(max, Math.max(min, val));
}

function flashButton(btn, tempLabel, origLabel) {
  btn.textContent = tempLabel;
  setTimeout(() => { btn.textContent = origLabel; }, 1000);
}

async function copySettings() {
  const text = formatTomlSettings();
  try {
    await navigator.clipboard.writeText(text);
    flashButton(copyBtn, 'Copied', 'Copy');
  } catch (_) {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    flashButton(copyBtn, 'Copied', 'Copy');
  }
}

function syncAllVoicesToAudio(includeOpts) {
  if (workletNode) {
    const msg = includeOpts
      ? { opts: getSelectedOpts(), voices: voiceParams }
      : { voices: voiceParams };
    workletNode.port.postMessage(msg);
  }
  updateStatusText();
  scheduleBufferRender();
}

async function pasteSettings() {
  let text = '';
  try {
    text = await navigator.clipboard.readText();
  } catch (_) {
    text = window.prompt('Paste TOML settings:') || '';
  }
  if (!text.trim()) return;

  const parsed = parseTomlSettings(text);
  if (parsed.count === 0) {
    flashButton(pasteBtn, 'Invalid', 'Paste');
    return;
  }

  for (let i = 0; i < VOICE_COUNT; i++) {
    const pv = parsed.voices[i];
    if (!pv) continue;
    const vc = voiceControls[i];
    const base = i * 4;
    if (typeof pv.freq === 'number') {
      const vFreq = clampSlider(vc.freqSlider, pv.freq);
      voiceParams[base + P_FREQ] = vFreq;
      vc.freqSlider.value = String(vFreq);
    }
    if (typeof pv.pmDepth === 'number') {
      const vPmDepth = clampSlider(vc.pmDepthSlider, pv.pmDepth);
      voiceParams[base + P_PM_DEPTH] = vPmDepth;
      vc.pmDepthSlider.value = String(vPmDepth);
    }
    if (typeof pv.pmRate === 'number') {
      const vModFreq = clampSlider(vc.modFreqSlider, pv.pmRate);
      voiceParams[base + P_MOD_FREQ] = vModFreq;
      vc.modFreqSlider.value = String(vModFreq);
    } else if (typeof pv.modFreq === 'number') {
      const vModFreq = clampSlider(vc.modFreqSlider, pv.modFreq);
      voiceParams[base + P_MOD_FREQ] = vModFreq;
      vc.modFreqSlider.value = String(vModFreq);
    }
    if (typeof pv.harmonics === 'number') {
      const vModAmp = clampSlider(vc.modAmpSlider, pv.harmonics);
      voiceParams[base + P_MOD_AMP] = vModAmp;
      vc.modAmpSlider.value = String(vModAmp);
    } else if (typeof pv.modAmp === 'number') {
      const vModAmp = clampSlider(vc.modAmpSlider, pv.modAmp);
      voiceParams[base + P_MOD_AMP] = vModAmp;
      vc.modAmpSlider.value = String(vModAmp);
    }
    updateVoiceLabels(i);
  }
  periodDirty = true;

  for (let i = 0; i < optCheckboxes.length; i++) {
    const cb = optCheckboxes[i];
    if (cb.dataset.opt in parsed.opts) {
      cb.checked = parsed.opts[cb.dataset.opt];
    }
  }

  syncAllVoicesToAudio(true);
  flashButton(pasteBtn, 'Pasted', 'Paste');
}

function resetSliders() {
  const t0 = performance.now();
  volSlider.value = '0.3';
  volValEl.textContent = '0.30';
  if (gainNode && ctx) {
    gainNode.gain.setTargetAtTime(0.3, ctx.currentTime, 0.01);
  }
  for (let i = 0; i < VOICE_COUNT; i++) {
    const vc = voiceControls[i];
    const base = i * 4;
    voiceParams[base + P_FREQ] = 110;
    voiceParams[base + P_PM_DEPTH] = 0;
    voiceParams[base + P_MOD_FREQ] = 0;
    voiceParams[base + P_MOD_AMP] = 0;
    vc.freqSlider.value = '110';
    vc.pmDepthSlider.value = '0';
    vc.modFreqSlider.value = '0';
    vc.modAmpSlider.value = '0';
    updateVoiceLabels(i);
  }
  periodDirty = true;
  syncAllVoicesToAudio(false);
  monitor.mainCpuMsWindow += (performance.now() - t0);
}

for (let i = 0; i < modeButtons.length; i++) {
  const btn = modeButtons[i];
  btn.addEventListener('click', () => switchMode(btn.dataset.mode));
}

for (let i = 0; i < optCheckboxes.length; i++) {
  optCheckboxes[i].addEventListener('change', () => {
    if (workletNode) {
      workletNode.port.postMessage({ opts: getSelectedOpts() });
    }
    updateStatusText();
  });
}

playBtn.addEventListener('click', togglePlay);
resetBtn.addEventListener('click', resetSliders);
copyBtn.addEventListener('click', copySettings);
pasteBtn.addEventListener('click', pasteSettings);

volSlider.addEventListener('input', () => {
  const v = parseFloat(volSlider.value);
  volValEl.textContent = v.toFixed(2);
  if (gainNode && ctx) {
    gainNode.gain.setTargetAtTime(v, ctx.currentTime, 0.01);
  }
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshMonitorText();
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((regs) => {
    for (const r of regs) r.unregister();
  });
}

buildVoiceControls();
syncCheckboxState();
resetMonitor();
updateStatusText();