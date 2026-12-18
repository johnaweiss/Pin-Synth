const VOICE_COUNT = 10;
const VOICE_GAIN = 0.5 / VOICE_COUNT;
const Q_LEN = 1024;
const Q_SCALE = Q_LEN * 4; // 4096
const HALF_Q_SCALE = Q_LEN * 2; // 2048
const TWO_PI = Math.PI * 2;
const FREQ_SCALE = 10;
const RENDER_DEBOUNCE_MS = 80;
const MONITOR_INTERVAL_MS = 1000;

const INV_HARM = new Float32Array(11);
for (let h = 1; h <= 10; h++) {
  INV_HARM[h] = 1 / h;
}

const MODE_LABELS = [
  ['pure', 'Math Pure'],
  ['wavetable-pure', 'Wavetable Pure'],
  ['streaming', 'Streaming']
];

let quarterSine = null;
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

// Cached period metadata (avoids re-running GCD every second)
let cachedPeriodKey = '';
let cachedPeriod = { samples: 0, periodMs: 0 };

// Cached monitor + compute-timer lines (refreshed only on 1-second monitor ticks & resets)
let cachedMonitorLines = '';

const modeAverages = {
  pure: null,
  'wavetable-pure': null,
  streaming: null
};

// Persistent compute-time running avg & max across buffer recomputations / streaming samples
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
const modeButtons = Array.from(document.querySelectorAll('#methodToggle button'));
const optPanel = document.getElementById('optPanel');
const optCheckboxes = Array.from(document.querySelectorAll('.opt-cb'));
const audioParamCb = optCheckboxes.find((cb) => cb.dataset.opt === 'audioParam') || null;
const volSlider = document.getElementById('vol');
const volValEl = document.getElementById('volVal');
const voicesRow = document.getElementById('voicesRow');
const statusEl = document.getElementById('status');

const sinCosPair = new Float32Array(2);
const voiceControls = [];

function buildVoiceControls() {
  const frag = document.createDocumentFragment();
  for (let i = 0; i < VOICE_COUNT; i++) {
    const n = i + 1;
    const col = document.createElement('div');
    col.className = 'voice-col';
    col.innerHTML =
      `<h4>Voice ${n}</h4>` +
      `<label>Voice Frequency: <span id="freqVal${n}">110</span> Hz` +
      `<input type="range" id="freq${n}" min="20" max="1000" step="1" value="110"></label>` +
      `<label>PM Depth: <span id="pmDepthVal${n}">0.00</span> cycles` +
      `<input type="range" id="pmDepth${n}" min="0" max="50" step="0.01" value="0"></label>` +
      `<label>PM Rate: <span id="modFreqVal${n}">0.0</span> Hz` +
      `<input type="range" id="modFreq${n}" min="0" max="1000" step="0.1" value="0"></label>` +
      `<label>Harmonics: <span id="modAmpVal${n}">0.00</span> harmonics` +
      `<input type="range" id="modAmp${n}" min="0" max="5" step="0.05" value="0"></label>`;
    frag.appendChild(col);
  }
  voicesRow.appendChild(frag);

  for (let i = 0; i < VOICE_COUNT; i++) {
    const n = i + 1;
    const vc = {
      index: i,
      num: n,
      freqSlider: document.getElementById(`freq${n}`),
      pmDepthSlider: document.getElementById(`pmDepth${n}`),
      modFreqSlider: document.getElementById(`modFreq${n}`),
      modAmpSlider: document.getElementById(`modAmp${n}`),
      freqValEl: document.getElementById(`freqVal${n}`),
      pmDepthValEl: document.getElementById(`pmDepthVal${n}`),
      modFreqValEl: document.getElementById(`modFreqVal${n}`),
      modAmpValEl: document.getElementById(`modAmpVal${n}`)
    };
    const handler = () => onVoiceInput(i);
    vc.freqSlider.addEventListener('input', handler);
    vc.pmDepthSlider.addEventListener('input', handler);
    vc.modFreqSlider.addEventListener('input', handler);
    vc.modAmpSlider.addEventListener('input', handler);
    voiceControls.push(vc);
  }
}

function readVoiceParams(i) {
  const vc = voiceControls[i];
  return {
    freq: parseFloat(vc.freqSlider.value),
    pmDepth: parseFloat(vc.pmDepthSlider.value),
    modFreq: parseFloat(vc.modFreqSlider.value),
    modAmp: parseFloat(vc.modAmpSlider.value)
  };
}

function readAllVoiceParams() {
  const list = new Array(VOICE_COUNT);
  for (let i = 0; i < VOICE_COUNT; i++) {
    list[i] = readVoiceParams(i);
  }
  return list;
}

function updateVoiceLabels(i, vp) {
  const vc = voiceControls[i];
  vc.freqValEl.textContent = vp.freq;
  vc.pmDepthValEl.textContent = vp.pmDepth.toFixed(2);
  vc.modFreqValEl.textContent = vp.modFreq.toFixed(1);
  vc.modAmpValEl.textContent = vp.modAmp.toFixed(2);
}

function ensureQuarterSine() {
  if (quarterSine) return;
  const t0 = performance.now();
  const tbl = new Float32Array(Q_LEN + 2);
  for (let j = 0; j < Q_LEN; j++) {
    tbl[j] = Math.sin((j / Q_LEN) * Math.PI * 0.5);
  }
  tbl[Q_LEN] = 1.0;
  tbl[Q_LEN + 1] = 1.0;
  quarterSine = tbl;
  monitor.mainCpuMsWindow += (performance.now() - t0);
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
  const v0 = quarterSine[idx];
  return sign * (v0 + (quarterSine[idx + 1] - v0) * (u - idx));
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
  const s0 = quarterSine[idx];
  const cIdx = Q_LEN - idx;
  const c0 = quarterSine[cIdx];
  outPair[0] = sinSign * (s0 + (quarterSine[idx + 1] - s0) * frac);
  outPair[1] = cIdx > 0 ? cosSign * (c0 + (quarterSine[cIdx - 1] - c0) * frac) : 0;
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

function computeRepeatingSampleCount(sr, voices) {
  let key = `${sr}`;
  for (let i = 0; i < VOICE_COUNT; i++) {
    const vp = voices[i];
    key += `|${vp.freq},${vp.pmDepth > 0 ? vp.modFreq : 0}`;
  }
  if (key === cachedPeriodKey) return cachedPeriod;

  const srScaled = Math.round(sr * FREQ_SCALE);
  let g = 0;
  for (let i = 0; i < VOICE_COUNT; i++) {
    const vp = voices[i];
    const fScaled = Math.round(vp.freq * FREQ_SCALE);
    g = g === 0 ? fScaled : gcdInt(g, fScaled);
    if (vp.pmDepth > 0 && vp.modFreq > 0) {
      g = gcdInt(g, Math.round(vp.modFreq * FREQ_SCALE));
    }
  }
  const samples = srScaled / gcdInt(srScaled, g || 1);
  cachedPeriodKey = key;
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
  const lutBytes = quarterSine ? quarterSine.byteLength : 0;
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
  cachedMonitorLines = formatMonitorLines();
}

function resetMetrics() {
  modeAverages.pure = null;
  modeAverages['wavetable-pure'] = null;
  modeAverages.streaming = null;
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

function formatMonitorLines() {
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

  const avgLines = MODE_LABELS.map(([key, label]) => {
    const avg = modeAverages[key];
    if (!avg) return `  ${label}: --`;
    return `  ${label}: ${formatBytes(avg.synthBytes)} synth | JS Heap: ${formatBytes(avg.heapBytes)} | CPU: ${avg.cpuPct.toFixed(2)}%`;
  });

  const cp = computeStats.pure;
  const cw = computeStats['wavetable-pure'];
  const cs = computeStats.streaming;
  const computeLines =
    '\nCompute Time:' +
    (cp.count > 0
      ? `\n  Math Pure (buffer): avg ${(cp.sumMs / cp.count).toFixed(2)} ms | max ${cp.maxMs.toFixed(2)} ms (n=${cp.count})`
      : '\n  Math Pure (buffer): --') +
    (cw.count > 0
      ? `\n  Wavetable Pure (buffer): avg ${(cw.sumMs / cw.count).toFixed(2)} ms | max ${cw.maxMs.toFixed(2)} ms (n=${cw.count})`
      : '\n  Wavetable Pure (buffer): --') +
    (cs.frames > 0
      ? `\n  Streaming (sample): avg ${((cs.sumMs / cs.frames) * 1000).toFixed(4)} us | max ${(cs.maxPerSampleMs * 1000).toFixed(4)} us (${cs.frames.toLocaleString()} samples)`
      : '\n  Streaming (sample): --');

  return `${ramLine}\n${cpuLine}\nRecent Averages:\n${avgLines.join('\n')}${computeLines}`;
}

// Only runs while playing (timer is stopped whenever playback stops)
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

  modeAverages[currentMode] = {
    synthBytes: monitor.sumSynthBytes / monitor.samples,
    heapBytes: monitor.curHeapBytes !== null ? (monitor.sumHeapBytes / monitor.samples) : null,
    cpuPct: monitor.sumCpuPct / monitor.samples
  };

  cachedMonitorLines = formatMonitorLines();
  updateStatusText();
}

function reportError(prefix, err) {
  const msg = err && err.message ? err.message : String(err);
  statusEl.textContent = `${prefix}: ${msg}`;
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
  if (renderTimer) {
    clearTimeout(renderTimer);
    renderTimer = null;
  }
  stopBufferSource();
  disconnectWorklet();
  audioBuffer = null;
  quarterSine = null;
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
    const voices = readAllVoiceParams();
    const t = ctx.currentTime;
    for (let i = 0; i < VOICE_COUNT; i++) {
      const n = i + 1;
      const vp = voices[i];
      node.parameters.get(`freq${n}`).setValueAtTime(vp.freq, t);
      node.parameters.get(`modFreq${n}`).setValueAtTime(vp.modFreq, t);
      node.parameters.get(`modAmp${n}`).setValueAtTime(vp.modAmp, t);
      node.parameters.get(`pmDepth${n}`).setValueAtTime(vp.pmDepth, t);
    }
    node.port.postMessage({ opts: getSelectedOpts(), voices });
    node.connect(gainNode);
    workletNode = node;
  } catch (err) {
    reportError('startWorklet failed', err);
  }
  monitor.mainCpuMsWindow += (performance.now() - t0);
}

function updateStatusText() {
  const sr = ctx ? ctx.sampleRate : 48000;
  const voices = readAllVoiceParams();
  let activePm = 0;
  let activeHarm = 0;
  for (let i = 0; i < VOICE_COUNT; i++) {
    if (voices[i].pmDepth > 0) activePm++;
    if (voices[i].modAmp > 0) activeHarm++;
  }
  const summaryLine = `Voices: ${VOICE_COUNT} | Active PM: ${activePm}/${VOICE_COUNT} | Active Harmonics: ${activeHarm}/${VOICE_COUNT}`;

  if (currentMode === 'streaming') {
    let activeCount = 0;
    for (let i = 0; i < optCheckboxes.length; i++) {
      if (optCheckboxes[i].checked) activeCount++;
    }
    statusEl.textContent =
      `Per-Sample Mode (${activeCount}/${optCheckboxes.length} artifact-capable optimizations active)\n` +
      `${summaryLine}\n` +
      cachedMonitorLines;
    return;
  }

  const { samples: count, periodMs } = computeRepeatingSampleCount(sr, voices);
  const label = currentMode === 'pure' ? 'Math Pure Repeating Buffer' : 'Wavetable Pure (1/4-Wave LUT)';
  const renderNote = monitor.lastRenderMs !== null ? `rendered in ${monitor.lastRenderMs} ms` : 'idle (renders on play)';
  statusEl.textContent =
    `${label}: ${count.toLocaleString()} samples (${periodMs.toFixed(2)} ms @ ${sr} Hz) ${renderNote}\n` +
    `${summaryLine}\n` +
    cachedMonitorLines;
}

function scheduleBufferRender() {
  if (renderTimer) clearTimeout(renderTimer);
  if (!isPlaying || currentMode === 'streaming') return;
  renderTimer = setTimeout(() => {
    renderTimer = null;
    renderRepeatingBuffer();
  }, RENDER_DEBOUNCE_MS);
}

function renderRepeatingBuffer() {
  const sr = ctx.sampleRate;
  const voices = readAllVoiceParams();
  const { samples: count } = computeRepeatingSampleCount(sr, voices);

  if (!audioBuffer || audioBuffer.sampleRate !== sr || audioBuffer.length !== count) {
    audioBuffer = ctx.createBuffer(1, count, sr);
  }

  const data = audioBuffer.getChannelData(0);
  const invSr = 1 / sr;

  // Timer wraps strictly whole-waveform buffer computation
  const t0 = performance.now();
  data.fill(0);

  if (currentMode === 'wavetable-pure') {
    ensureQuarterSine();

    for (let v = 0; v < VOICE_COUNT; v++) {
      const vp = voices[v];
      const freq = vp.freq;
      const modFreq = vp.modFreq;
      const modAmp = vp.modAmp;
      const pmDepth = vp.pmDepth;
      const pInc = freq * invSr;
      const mInc = modFreq * invSr;
      let phase = 0;
      let modPhase = 0;

      if (pmDepth === 0 && modAmp === 0) {
        for (let i = 0; i < count; i++) {
          data[i] += lutSine(phase) * VOICE_GAIN;
          phase += pInc;
          if (phase >= 1) phase -= 1;
        }
      } else if (modAmp === 0) {
        for (let i = 0; i < count; i++) {
          const modVal = lutSine(modPhase);
          let pmNorm = phase + modVal * pmDepth;
          pmNorm -= Math.floor(pmNorm);
          data[i] += lutSine(pmNorm) * VOICE_GAIN;
          phase += pInc;
          if (phase >= 1) phase -= 1;
          modPhase += mInc;
          if (modPhase >= 1) modPhase -= 1;
        }
      } else if (pmDepth === 0) {
        const rawLevel = 1 + modAmp;
        const level = rawLevel > 10 ? 10 : rawLevel;
        const maxH = Math.ceil(level) | 0;
        const rem = level - (maxH - 1);
        const lastW = rem < 1 ? rem : 1;

        for (let i = 0; i < count; i++) {
          lutSinCos(phase, sinCosPair);
          const s1 = sinCosPair[0];
          const twoC = 2 * sinCosPair[1];
          let prev2 = 0;
          let prev1 = s1;
          let sample = s1;

          for (let h = 2; h < maxH; h++) {
            const sH = twoC * prev1 - prev2;
            prev2 = prev1;
            prev1 = sH;
            sample += sH * INV_HARM[h];
          }
          const sLast = twoC * prev1 - prev2;
          sample += lastW * sLast * INV_HARM[maxH];

          data[i] += sample * VOICE_GAIN;
          phase += pInc;
          if (phase >= 1) phase -= 1;
        }
      } else {
        const rawLevel = 1 + modAmp;
        const level = rawLevel > 10 ? 10 : rawLevel;
        const maxH = Math.ceil(level) | 0;
        const rem = level - (maxH - 1);
        const lastW = rem < 1 ? rem : 1;

        for (let i = 0; i < count; i++) {
          const modVal = lutSine(modPhase);
          let pmNorm = phase + modVal * pmDepth;
          pmNorm -= Math.floor(pmNorm);

          lutSinCos(pmNorm, sinCosPair);
          const s1 = sinCosPair[0];
          const twoC = 2 * sinCosPair[1];
          let prev2 = 0;
          let prev1 = s1;
          let sample = s1;

          for (let h = 2; h < maxH; h++) {
            const sH = twoC * prev1 - prev2;
            prev2 = prev1;
            prev1 = sH;
            sample += sH * INV_HARM[h];
          }
          const sLast = twoC * prev1 - prev2;
          sample += lastW * sLast * INV_HARM[maxH];

          data[i] += sample * VOICE_GAIN;
          phase += pInc;
          if (phase >= 1) phase -= 1;
          modPhase += mInc;
          if (modPhase >= 1) modPhase -= 1;
        }
      }
    }
  } else {
    // Math Pure mode: pre-multiply by 2*pi to eliminate per-sample wrapping and * TWO_PI
    for (let v = 0; v < VOICE_COUNT; v++) {
      const vp = voices[v];
      const freq = vp.freq;
      const modFreq = vp.modFreq;
      const modAmp = vp.modAmp;
      const pmDepth = vp.pmDepth;
      const pIncRad = freq * invSr * TWO_PI;
      const mIncRad = modFreq * invSr * TWO_PI;
      const pmRad = pmDepth * TWO_PI;
      let phaseRad = 0;
      let modRad = 0;

      if (pmDepth === 0 && modAmp === 0) {
        for (let i = 0; i < count; i++) {
          data[i] += Math.sin(phaseRad) * VOICE_GAIN;
          phaseRad += pIncRad;
        }
      } else if (modAmp === 0) {
        for (let i = 0; i < count; i++) {
          data[i] += Math.sin(phaseRad + Math.sin(modRad) * pmRad) * VOICE_GAIN;
          phaseRad += pIncRad;
          modRad += mIncRad;
        }
      } else if (pmDepth === 0) {
        const rawLevel = 1 + modAmp;
        const level = rawLevel > 10 ? 10 : rawLevel;
        const maxH = Math.ceil(level) | 0;
        const rem = level - (maxH - 1);
        const lastW = rem < 1 ? rem : 1;

        for (let i = 0; i < count; i++) {
          const s1 = Math.sin(phaseRad);
          const twoC = 2 * Math.cos(phaseRad);
          let prev2 = 0;
          let prev1 = s1;
          let sample = s1;

          for (let h = 2; h < maxH; h++) {
            const sH = twoC * prev1 - prev2;
            prev2 = prev1;
            prev1 = sH;
            sample += sH * INV_HARM[h];
          }
          const sLast = twoC * prev1 - prev2;
          sample += lastW * sLast * INV_HARM[maxH];

          data[i] += sample * VOICE_GAIN;
          phaseRad += pIncRad;
        }
      } else {
        const rawLevel = 1 + modAmp;
        const level = rawLevel > 10 ? 10 : rawLevel;
        const maxH = Math.ceil(level) | 0;
        const rem = level - (maxH - 1);
        const lastW = rem < 1 ? rem : 1;

        for (let i = 0; i < count; i++) {
          const modVal = Math.sin(modRad);
          const rad = phaseRad + modVal * pmRad;
          const s1 = Math.sin(rad);
          const twoC = 2 * Math.cos(rad);
          let prev2 = 0;
          let prev1 = s1;
          let sample = s1;

          for (let h = 2; h < maxH; h++) {
            const sH = twoC * prev1 - prev2;
            prev2 = prev1;
            prev1 = sH;
            sample += sH * INV_HARM[h];
          }
          const sLast = twoC * prev1 - prev2;
          sample += lastW * sLast * INV_HARM[maxH];

          data[i] += sample * VOICE_GAIN;
          phaseRad += pIncRad;
          modRad += mIncRad;
        }
      }
    }
  }

  const elapsedMs = performance.now() - t0;
  const cs = computeStats[currentMode];
  cs.count += 1;
  cs.sumMs += elapsedMs;
  if (elapsedMs > cs.maxMs) cs.maxMs = elapsedMs;

  monitor.mainCpuMsWindow += elapsedMs;
  monitor.lastRenderMs = elapsedMs.toFixed(2);
  monitor.curSynthBytes = getTrackedSynthBytes();
  updateStatusText();

  if (ctx.state === 'running') {
    startBufferLoop();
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
      await ctx.audioWorklet.addModule('./worklet.js?v=9t');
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
    stopMonitorTimer();
    playBtn.textContent = 'Play Loop';
    stopBufferSource();
    disconnectWorklet();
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
    const vp = readVoiceParams(i);
    if (i > 0) lines.push('');
    lines.push(
      `[voice${i + 1}]`,
      `freq = ${vp.freq}`,
      `pmDepth = ${vp.pmDepth.toFixed(2)}`,
      `pmRate = ${vp.modFreq.toFixed(1)}`,
      `harmonics = ${vp.modAmp.toFixed(2)}`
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
  const voices = readAllVoiceParams();
  if (workletNode && ctx) {
    const msg = includeOpts ? { opts: getSelectedOpts(), voices } : { voices };
    workletNode.port.postMessage(msg);
    if (audioParamCb && audioParamCb.checked) {
      const t = ctx.currentTime;
      for (let i = 0; i < VOICE_COUNT; i++) {
        const n = i + 1;
        const vp = voices[i];
        workletNode.parameters.get(`freq${n}`).setTargetAtTime(vp.freq, t, 0.01);
        workletNode.parameters.get(`modFreq${n}`).setTargetAtTime(vp.modFreq, t, 0.01);
        workletNode.parameters.get(`modAmp${n}`).setTargetAtTime(vp.modAmp, t, 0.01);
        workletNode.parameters.get(`pmDepth${n}`).setTargetAtTime(vp.pmDepth, t, 0.01);
      }
    }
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
    if (typeof pv.freq === 'number') {
      vc.freqSlider.value = String(clampSlider(vc.freqSlider, pv.freq));
    }
    if (typeof pv.pmDepth === 'number') {
      vc.pmDepthSlider.value = String(clampSlider(vc.pmDepthSlider, pv.pmDepth));
    }
    if (typeof pv.pmRate === 'number') {
      vc.modFreqSlider.value = String(clampSlider(vc.modFreqSlider, pv.pmRate));
    } else if (typeof pv.modFreq === 'number') {
      vc.modFreqSlider.value = String(clampSlider(vc.modFreqSlider, pv.modFreq));
    }
    if (typeof pv.harmonics === 'number') {
      vc.modAmpSlider.value = String(clampSlider(vc.modAmpSlider, pv.harmonics));
    } else if (typeof pv.modAmp === 'number') {
      vc.modAmpSlider.value = String(clampSlider(vc.modAmpSlider, pv.modAmp));
    }
    updateVoiceLabels(i, readVoiceParams(i));
  }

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
    vc.freqSlider.value = '110';
    vc.pmDepthSlider.value = '0';
    vc.modFreqSlider.value = '0';
    vc.modAmpSlider.value = '0';
    updateVoiceLabels(i, readVoiceParams(i));
  }
  syncAllVoicesToAudio(false);
  monitor.mainCpuMsWindow += (performance.now() - t0);
}

function onVoiceInput(i) {
  const t0 = performance.now();
  const vp = readVoiceParams(i);
  updateVoiceLabels(i, vp);

  if (workletNode && ctx) {
    workletNode.port.postMessage({
      voice: i,
      freq: vp.freq,
      modFreq: vp.modFreq,
      modAmp: vp.modAmp,
      pmDepth: vp.pmDepth
    });
    if (audioParamCb && audioParamCb.checked) {
      const n = i + 1;
      const t = ctx.currentTime;
      workletNode.parameters.get(`freq${n}`).setTargetAtTime(vp.freq, t, 0.01);
      workletNode.parameters.get(`modFreq${n}`).setTargetAtTime(vp.modFreq, t, 0.01);
      workletNode.parameters.get(`modAmp${n}`).setTargetAtTime(vp.modAmp, t, 0.01);
      workletNode.parameters.get(`pmDepth${n}`).setTargetAtTime(vp.pmDepth, t, 0.01);
    }
  }
  monitor.mainCpuMsWindow += (performance.now() - t0);
  updateStatusText();
  scheduleBufferRender();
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

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((regs) => {
    for (const r of regs) r.unregister();
  });
}

buildVoiceControls();
syncCheckboxState();
resetMonitor();
updateStatusText();