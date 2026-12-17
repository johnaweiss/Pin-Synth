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

const modeAverages = {
  pure: null,
  'wavetable-pure': null,
  streaming: null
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
const freqSlider = document.getElementById('freq');
const modFreqSlider = document.getElementById('modFreq');
const modAmpSlider = document.getElementById('modAmp');
const pmDepthSlider = document.getElementById('pmDepth');
const volValEl = document.getElementById('volVal');
const freqValEl = document.getElementById('freqVal');
const modFreqValEl = document.getElementById('modFreqVal');
const modAmpValEl = document.getElementById('modAmpVal');
const pmDepthValEl = document.getElementById('pmDepthVal');
const statusEl = document.getElementById('status');

const sinCosPair = new Float32Array(2);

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

function computeRepeatingSampleCount(sr, freq, modFreq, pmDepth) {
  const key = `${sr}|${freq}|${pmDepth > 0 ? modFreq : 0}`;
  if (key === cachedPeriodKey) return cachedPeriod;
  const srScaled = Math.round(sr * FREQ_SCALE);
  let samples;
  if (pmDepth === 0 || modFreq === 0) {
    const fScaled = Math.round(freq * FREQ_SCALE);
    samples = srScaled / gcdInt(srScaled, fScaled);
  } else {
    const fScaled = Math.round(freq * FREQ_SCALE);
    const mScaled = Math.round(modFreq * FREQ_SCALE);
    const g = gcdInt(fScaled, mScaled);
    samples = srScaled / gcdInt(srScaled, g);
  }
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
}

function resetMetrics() {
  modeAverages.pure = null;
  modeAverages['wavetable-pure'] = null;
  modeAverages.streaming = null;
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

  return `${ramLine}\n${cpuLine}\nRecent Averages:\n${avgLines.join('\n')}`;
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
    const f = parseFloat(freqSlider.value);
    const m = parseFloat(modFreqSlider.value);
    const a = parseFloat(modAmpSlider.value);
    const d = parseFloat(pmDepthSlider.value);
    node.parameters.get('freq').setValueAtTime(f, ctx.currentTime);
    node.parameters.get('modFreq').setValueAtTime(m, ctx.currentTime);
    node.parameters.get('modAmp').setValueAtTime(a, ctx.currentTime);
    node.parameters.get('pmDepth').setValueAtTime(d, ctx.currentTime);
    node.port.postMessage({ opts: getSelectedOpts(), freq: f, modFreq: m, modAmp: a, pmDepth: d });
    node.connect(gainNode);
    workletNode = node;
  } catch (err) {
    reportError('startWorklet failed', err);
  }
  monitor.mainCpuMsWindow += (performance.now() - t0);
}

function updateStatusText() {
  const sr = ctx ? ctx.sampleRate : 48000;
  const freq = parseFloat(freqSlider.value);
  const modFreq = parseFloat(modFreqSlider.value);
  const modAmp = parseFloat(modAmpSlider.value);
  const pmDepth = parseFloat(pmDepthSlider.value);
  const monLines = formatMonitorLines();

  if (currentMode === 'streaming') {
    let activeCount = 0;
    for (let i = 0; i < optCheckboxes.length; i++) {
      if (optCheckboxes[i].checked) activeCount++;
    }
    statusEl.textContent =
      `Per-Sample Mode (${activeCount}/${optCheckboxes.length} artifact-capable optimizations active)\n` +
      `Voice Frequency: ${freq} Hz | PM Depth: ${pmDepth.toFixed(2)} cycles | PM Rate: ${modFreq.toFixed(1)} Hz | Harmonics: ${modAmp.toFixed(2)}\n` +
      monLines;
    return;
  }

  const { samples: count, periodMs } = computeRepeatingSampleCount(sr, freq, modFreq, pmDepth);
  const label = currentMode === 'pure' ? 'Math Pure Repeating Buffer' : 'Wavetable Pure (1/4-Wave LUT)';
  const renderNote = monitor.lastRenderMs !== null ? `rendered in ${monitor.lastRenderMs} ms` : 'idle (renders on play)';
  statusEl.textContent =
    `${label}: ${count.toLocaleString()} samples (${periodMs.toFixed(2)} ms @ ${sr} Hz) ${renderNote}\n` +
    `Voice Frequency: ${freq} Hz | PM Depth: ${pmDepth.toFixed(2)} cycles | PM Rate: ${modFreq.toFixed(1)} Hz | Harmonics: ${modAmp.toFixed(2)}\n` +
    monLines;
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
  const t0 = performance.now();
  const sr = ctx.sampleRate;
  const freq = parseFloat(freqSlider.value);
  const modFreq = parseFloat(modFreqSlider.value);
  const modAmp = parseFloat(modAmpSlider.value);
  const pmDepth = parseFloat(pmDepthSlider.value);

  const { samples: count } = computeRepeatingSampleCount(sr, freq, modFreq, pmDepth);

  if (!audioBuffer || audioBuffer.sampleRate !== sr || audioBuffer.length !== count) {
    audioBuffer = ctx.createBuffer(1, count, sr);
  }

  const data = audioBuffer.getChannelData(0);
  const invSr = 1 / sr;

  if (currentMode === 'wavetable-pure') {
    ensureQuarterSine();
    const pInc = freq * invSr;
    const mInc = modFreq * invSr;
    let phase = 0;
    let modPhase = 0;

    if (pmDepth === 0 && modAmp === 0) {
      for (let i = 0; i < count; i++) {
        data[i] = lutSine(phase) * 0.5;
        phase += pInc;
        if (phase >= 1) phase -= 1;
      }
    } else if (modAmp === 0) {
      for (let i = 0; i < count; i++) {
        const modVal = lutSine(modPhase);
        let pmNorm = phase + modVal * pmDepth;
        pmNorm -= Math.floor(pmNorm);
        data[i] = lutSine(pmNorm) * 0.5;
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

        data[i] = sample * 0.5;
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

        data[i] = sample * 0.5;
        phase += pInc;
        if (phase >= 1) phase -= 1;
        modPhase += mInc;
        if (modPhase >= 1) modPhase -= 1;
      }
    }
  } else {
    // Math Pure mode: pre-multiply by 2*pi to eliminate per-sample wrapping and * TWO_PI
    const pIncRad = freq * invSr * TWO_PI;
    const mIncRad = modFreq * invSr * TWO_PI;
    const pmRad = pmDepth * TWO_PI;
    let phaseRad = 0;
    let modRad = 0;

    if (pmDepth === 0 && modAmp === 0) {
      for (let i = 0; i < count; i++) {
        data[i] = Math.sin(phaseRad) * 0.5;
        phaseRad += pIncRad;
      }
    } else if (modAmp === 0) {
      for (let i = 0; i < count; i++) {
        data[i] = Math.sin(phaseRad + Math.sin(modRad) * pmRad) * 0.5;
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

        data[i] = sample * 0.5;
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

        data[i] = sample * 0.5;
        phaseRad += pIncRad;
        modRad += mIncRad;
      }
    }
  }

  const elapsedMs = performance.now() - t0;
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
      await ctx.audioWorklet.addModule('./worklet.js?v=8');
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
    resetMetrics();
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
  const lines = [
    `mode = "${currentMode}"`,
    `vol = ${parseFloat(volSlider.value).toFixed(2)}`,
    `freq = ${parseFloat(freqSlider.value)}`,
    `pmDepth = ${parseFloat(pmDepthSlider.value).toFixed(2)}`,
    `pmRate = ${parseFloat(modFreqSlider.value).toFixed(1)}`,
    `harmonics = ${parseFloat(modAmpSlider.value).toFixed(2)}`,
    '',
    '[optimizations]'
  ];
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
  const result = { opts: {}, count: 0 };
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
    let rawVal = clean.slice(eqIdx + 1).trim();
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

    if (section === 'optimizations') {
      if (typeof val === 'boolean') {
        result.opts[key] = val;
        result.count++;
      }
    } else if (key === 'mode' && typeof val === 'string') {
      const norm = val.trim().toLowerCase();
      if (norm === 'pure' || norm === 'math pure') {
        result.mode = 'pure';
        result.count++;
      } else if (norm === 'wavetable-pure' || norm === 'wavetable pure') {
        result.mode = 'wavetable-pure';
        result.count++;
      } else if (norm === 'streaming') {
        result.mode = 'streaming';
        result.count++;
      }
    } else if (typeof val === 'number') {
      result[key] = val;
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

  if (typeof parsed.vol === 'number') {
    volSlider.value = String(clampSlider(volSlider, parsed.vol));
  }
  if (typeof parsed.freq === 'number') {
    freqSlider.value = String(clampSlider(freqSlider, parsed.freq));
  }
  if (typeof parsed.pmDepth === 'number') {
    pmDepthSlider.value = String(clampSlider(pmDepthSlider, parsed.pmDepth));
  }
  if (typeof parsed.pmRate === 'number') {
    modFreqSlider.value = String(clampSlider(modFreqSlider, parsed.pmRate));
  } else if (typeof parsed.modFreq === 'number') {
    modFreqSlider.value = String(clampSlider(modFreqSlider, parsed.modFreq));
  }
  if (typeof parsed.harmonics === 'number') {
    modAmpSlider.value = String(clampSlider(modAmpSlider, parsed.harmonics));
  } else if (typeof parsed.modAmp === 'number') {
    modAmpSlider.value = String(clampSlider(modAmpSlider, parsed.modAmp));
  }

  for (let i = 0; i < optCheckboxes.length; i++) {
    const cb = optCheckboxes[i];
    if (cb.dataset.opt in parsed.opts) {
      cb.checked = parsed.opts[cb.dataset.opt];
    }
  }

  const v = parseFloat(volSlider.value);
  const f = parseFloat(freqSlider.value);
  const m = parseFloat(modFreqSlider.value);
  const a = parseFloat(modAmpSlider.value);
  const d = parseFloat(pmDepthSlider.value);
  volValEl.textContent = v.toFixed(2);
  freqValEl.textContent = f;
  modFreqValEl.textContent = m.toFixed(1);
  modAmpValEl.textContent = a.toFixed(2);
  pmDepthValEl.textContent = d.toFixed(2);

  if (parsed.mode && parsed.mode !== currentMode) {
    await switchMode(parsed.mode);
  } else {
    if (gainNode && ctx) {
      gainNode.gain.setTargetAtTime(v, ctx.currentTime, 0.01);
    }
    if (workletNode && ctx) {
      workletNode.port.postMessage({ opts: getSelectedOpts(), freq: f, modFreq: m, modAmp: a, pmDepth: d });
      if (audioParamCb && audioParamCb.checked) {
        const t = ctx.currentTime;
        workletNode.parameters.get('freq').setTargetAtTime(f, t, 0.01);
        workletNode.parameters.get('modFreq').setTargetAtTime(m, t, 0.01);
        workletNode.parameters.get('modAmp').setTargetAtTime(a, t, 0.01);
        workletNode.parameters.get('pmDepth').setTargetAtTime(d, t, 0.01);
      }
    }
    updateStatusText();
    scheduleBufferRender();
  }

  flashButton(pasteBtn, 'Pasted', 'Paste');
}

function resetSliders() {
  volSlider.value = '0.3';
  freqSlider.value = '110';
  pmDepthSlider.value = '0';
  modFreqSlider.value = '0';
  modAmpSlider.value = '0';
  volValEl.textContent = '0.30';
  if (gainNode && ctx) {
    gainNode.gain.setTargetAtTime(0.3, ctx.currentTime, 0.01);
  }
  onParamInput();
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

function onParamInput() {
  const t0 = performance.now();
  const f = parseFloat(freqSlider.value);
  const m = parseFloat(modFreqSlider.value);
  const a = parseFloat(modAmpSlider.value);
  const d = parseFloat(pmDepthSlider.value);
  freqValEl.textContent = f;
  modFreqValEl.textContent = m.toFixed(1);
  modAmpValEl.textContent = a.toFixed(2);
  pmDepthValEl.textContent = d.toFixed(2);

  if (workletNode && ctx) {
    workletNode.port.postMessage({ freq: f, modFreq: m, modAmp: a, pmDepth: d });
    if (audioParamCb && audioParamCb.checked) {
      const t = ctx.currentTime;
      workletNode.parameters.get('freq').setTargetAtTime(f, t, 0.01);
      workletNode.parameters.get('modFreq').setTargetAtTime(m, t, 0.01);
      workletNode.parameters.get('modAmp').setTargetAtTime(a, t, 0.01);
      workletNode.parameters.get('pmDepth').setTargetAtTime(d, t, 0.01);
    }
  }
  monitor.mainCpuMsWindow += (performance.now() - t0);
  updateStatusText();
  scheduleBufferRender();
}

freqSlider.addEventListener('input', onParamInput);
modFreqSlider.addEventListener('input', onParamInput);
modAmpSlider.addEventListener('input', onParamInput);
pmDepthSlider.addEventListener('input', onParamInput);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((regs) => {
    for (const r of regs) r.unregister();
  });
}

syncCheckboxState();
resetMonitor();
updateStatusText();