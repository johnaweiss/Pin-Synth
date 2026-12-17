const Q_SHIFT = 10;
const Q_LEN = 1 << Q_SHIFT;
const INV_MAX_16 = 1 / 32767;
const FREQ_SCALE = 10;
const RENDER_DEBOUNCE_MS = 80;
const MONITOR_INTERVAL_MS = 1000;

const MODE_LABELS = [
  ['pure', 'Pure'],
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
let modeEpoch = 0;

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
  curCpuPct: 0,
  curMainCpuPct: 0,
  curWorkletCpuPct: 0,
  sumCpuPct: 0,
  lastRenderMs: null
};

const playBtn = document.getElementById('playBtn');
const modeButtons = Array.from(document.querySelectorAll('#methodToggle button'));
const optPanel = document.getElementById('optPanel');
const optCheckboxes = Array.from(document.querySelectorAll('.opt-cb'));
const volSlider = document.getElementById('vol');
const freqSlider = document.getElementById('freq');
const modFreqSlider = document.getElementById('modFreq');
const modAmpSlider = document.getElementById('modAmp');
const pmDepthSlider = document.getElementById('pmDepth');
const statusEl = document.getElementById('status');
let selectingStatus = false;
statusEl.addEventListener('pointerdown', () => { selectingStatus = true; });
window.addEventListener('pointerup', () => { selectingStatus = false; });

function ensureQuarterSine() {
  if (quarterSine) return;
  const t0 = performance.now();
  const tbl = new Int16Array(Q_LEN);
  for (let j = 0; j < Q_LEN; j++) {
    tbl[j] = Math.round(Math.sin((j / Q_LEN) * Math.PI * 0.5) * 32767);
  }
  quarterSine = tbl;
  monitor.mainCpuMsWindow += (performance.now() - t0);
}

function evalQuarterSine(t) {
  const scaled = t * 4;
  const quad = scaled | 0;
  const frac = scaled - quad;
  const pos = (quad & 1) ? (1 - frac) : frac;
  const fIdx = pos * Q_LEN;
  const idx0 = fIdx | 0;
  const sign = (quad & 2) ? -1 : 1;
  if (idx0 >= Q_LEN) return sign;
  const v0 = quarterSine[idx0];
  const v1 = (idx0 + 1 < Q_LEN) ? quarterSine[idx0 + 1] : 32767;
  return sign * (v0 + (v1 - v0) * (fIdx - idx0)) * INV_MAX_16;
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

function computeRepeatingSampleCount(sr, freq, modFreq, pmDepth, modAmp) {
  const srScaled = Math.round(sr * FREQ_SCALE);
  if ((pmDepth === 0 && modAmp === 0) || modFreq === 0) {
    const fScaled = Math.round(freq * FREQ_SCALE);
    const samples = srScaled / gcdInt(srScaled, fScaled);
    return { samples, periodMs: (samples / sr) * 1000 };
  }
  const fScaled = Math.round(freq * FREQ_SCALE);
  const mScaled = Math.round(modFreq * FREQ_SCALE);
  const g = gcdInt(fScaled, mScaled);
  const samples = srScaled / gcdInt(srScaled, g);
  return { samples, periodMs: (samples / sr) * 1000 };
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
  monitor.curCpuPct = 0;
  monitor.curMainCpuPct = 0;
  monitor.curWorkletCpuPct = 0;
  monitor.sumCpuPct = 0;
  monitor.lastRenderMs = null;
}

function formatMonitorLines() {
  const n = monitor.samples;
  const avgSynth = n > 0 ? monitor.sumSynthBytes / n : monitor.curSynthBytes;
  const avgCpu = n > 0 ? monitor.sumCpuPct / n : monitor.curCpuPct;

  let ramLine = `RAM: ${formatBytes(monitor.curSynthBytes)} synth (avg ${formatBytes(avgSynth)})`;
  if (monitor.curHeapBytes !== null) {
    const avgHeap = n > 0 ? monitor.sumHeapBytes / n : monitor.curHeapBytes;
    ramLine += ` | JS Heap: ${formatBytes(monitor.curHeapBytes)} (avg ${formatBytes(avgHeap)})`;
  } else {
    ramLine += ' | JS Heap: N/A';
  }

  const clockTag = (currentMode === 'streaming' && monitor.workletClock) ? ` [${monitor.workletClock}]` : '';
  const cpuLine = `CPU: ${monitor.curCpuPct.toFixed(2)}% (avg ${avgCpu.toFixed(2)}%) | Main: ${monitor.curMainCpuPct.toFixed(2)}% | Worklet: ${monitor.curWorkletCpuPct.toFixed(2)}%${clockTag}`;

  const avgLines = MODE_LABELS.map(([key, label]) => {
    const avg = modeAverages[key];
    if (!avg) return `  ${label}: --`;
    return `  ${label}: ${formatBytes(avg.synthBytes)} synth | JS Heap: ${formatBytes(avg.heapBytes)} | CPU: ${avg.cpuPct.toFixed(2)}%`;
  });

  return `${ramLine}\n${cpuLine}\nRecent Averages:\n${avgLines.join('\n')}`;
}

function sampleMonitor() {
  if (!isPlaying) return;
  const now = performance.now();
  const dtMs = Math.max(1, now - monitor.lastTickMs);
  monitor.lastTickMs = now;

  const mainCpuPct = (monitor.mainCpuMsWindow / dtMs) * 100;
  monitor.mainCpuMsWindow = 0;

  let workletCpuPct = 0;
  if (currentMode === 'streaming' && isPlaying && workletNode) {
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
  monitor.curMainCpuPct = mainCpuPct;
  monitor.curWorkletCpuPct = workletCpuPct;
  monitor.curCpuPct = mainCpuPct + workletCpuPct;

  if (isPlaying) {
    monitor.samples += 1;
    monitor.sumSynthBytes += monitor.curSynthBytes;
    if (monitor.curHeapBytes !== null) monitor.sumHeapBytes += monitor.curHeapBytes;
    monitor.sumCpuPct += monitor.curCpuPct;

    modeAverages[currentMode] = {
      synthBytes: monitor.sumSynthBytes / monitor.samples,
      heapBytes: monitor.curHeapBytes !== null ? (monitor.sumHeapBytes / monitor.samples) : null,
      cpuPct: monitor.sumCpuPct / monitor.samples
    };
  }

  const sel = window.getSelection();
  const hasSel = sel && !sel.isCollapsed && sel.containsNode(statusEl, true);
  if (!selectingStatus && !hasSel) updateStatusText();;
}

function reportError(prefix, err) {
  const msg = err && err.message ? err.message : String(err);
  statusEl.textContent = `${prefix}: ${msg}`;
}

function getSelectedOpts() {
  const map = {};
  for (const cb of optCheckboxes) {
    map[cb.dataset.opt] = cb.checked;
  }
  return map;
}

function syncCheckboxState() {
  const isBufferMode = currentMode !== 'streaming';
  optPanel.classList.toggle('disabled', isBufferMode);
  for (const cb of optCheckboxes) {
    cb.disabled = isBufferMode;
  }
  for (const btn of modeButtons) {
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
  if (!ctx || !audioBuffer || !gainNode) return;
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
  if (!ctx || !workletReady || !gainNode) return;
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
      if (!e || !e.data) return;
      if (e.data.error) {
        reportError('Worklet process() error', e.data.error);
        return;
      }
      if (e.data.stats) {
        monitor.workletBusyMsWindow += e.data.stats.busyMs;
        monitor.workletAudioMsWindow += e.data.stats.audioMs;
        monitor.workletMemBytes = e.data.stats.memBytes;
        monitor.workletClock = e.data.stats.clock;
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
  const activeCount = optCheckboxes.filter((c) => c.checked).length;
  const monLines = formatMonitorLines();

  if (currentMode === 'streaming') {
    statusEl.textContent =
      `Per-Sample Mode (${activeCount}/${optCheckboxes.length} artifact-capable optimizations active)\n` +
      `Carrier: ${freq} Hz | Modulator: ${modFreq.toFixed(1)} Hz | Harmonics: ${modAmp.toFixed(2)} | PM Depth: ${pmDepth.toFixed(2)} cycles\n` +
      monLines;
    return;
  }

  const { samples: count, periodMs } = computeRepeatingSampleCount(sr, freq, modFreq, pmDepth, modAmp);
  const label = currentMode === 'pure' ? 'Pure Repeating Buffer' : 'Wavetable Pure (1/4-Wave LUT)';
  const renderNote = monitor.lastRenderMs !== null ? `rendered in ${monitor.lastRenderMs} ms` : 'idle (renders on play)';
  statusEl.textContent =
    `${label}: ${count.toLocaleString()} samples (${periodMs.toFixed(2)} ms @ ${sr} Hz) ${renderNote}\n` +
    `Carrier: ${freq} Hz | Modulator: ${modFreq.toFixed(1)} Hz | Harmonics: ${modAmp.toFixed(2)} | PM Depth: ${pmDepth.toFixed(2)} cycles\n` +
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
  if (!isPlaying || currentMode === 'streaming') {
    updateStatusText();
    return;
  }

  const t0 = performance.now();
  const sr = ctx ? ctx.sampleRate : 48000;
  const freq = parseFloat(freqSlider.value);
  const modFreq = parseFloat(modFreqSlider.value);
  const modAmp = parseFloat(modAmpSlider.value);
  const pmDepth = parseFloat(pmDepthSlider.value);

  const { samples: count } = computeRepeatingSampleCount(sr, freq, modFreq, pmDepth, modAmp);

  if (!audioBuffer || audioBuffer.sampleRate !== sr || audioBuffer.length !== count) {
    audioBuffer = ctx
      ? ctx.createBuffer(1, count, sr)
      : new AudioBuffer({ length: count, numberOfChannels: 1, sampleRate: sr });
  }

  const data = audioBuffer.getChannelData(0);
  const invSr = 1 / sr;
  const twoPi = Math.PI * 2;
  const useWavetable = currentMode === 'wavetable-pure';
  if (useWavetable) ensureQuarterSine();

  for (let i = 0; i < count; i++) {
    const phase = ((i * freq) * invSr) % 1;
    const modPhase = ((i * modFreq) * invSr) % 1;
    const modVal = useWavetable
      ? evalQuarterSine(modPhase)
      : Math.sin(modPhase * twoPi);

    let pmNorm = phase + modVal * pmDepth;
    pmNorm -= Math.floor(pmNorm);

    let sample = useWavetable
      ? evalQuarterSine(pmNorm)
      : Math.sin(pmNorm * twoPi);

    if (modAmp > 0) {
      const rawLevel = 1 + modVal * modAmp;
      const level = rawLevel < 1 ? 1 : (rawLevel > 10 ? 10 : rawLevel);
      const maxH = Math.ceil(level) | 0;

      for (let h = 2; h <= maxH; h++) {
        const rem = level - (h - 1);
        const weight = rem < 1 ? rem : 1;
        let hPhase = pmNorm * h;
        hPhase -= Math.floor(hPhase);
        const hVal = useWavetable
          ? evalQuarterSine(hPhase)
          : Math.sin(hPhase * twoPi);
        sample += weight * hVal / h;
      }
    }

    data[i] = sample * 0.5;
  }

  const elapsedMs = performance.now() - t0;
  monitor.mainCpuMsWindow += elapsedMs;
  monitor.lastRenderMs = elapsedMs.toFixed(2);
  monitor.curSynthBytes = getTrackedSynthBytes();
  updateStatusText();

  if (ctx && ctx.state === 'running') {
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
      await ctx.audioWorklet.addModule('./worklet.js?v=4');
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
    resetMonitor();
    applyActiveAudioState();
  } else {
    isPlaying = false;
    playBtn.textContent = 'Play Loop';
    stopBufferSource();
    disconnectWorklet();
    monitor.lastRenderMs = null;
    updateStatusText();
  }
}

for (const btn of modeButtons) {
  btn.addEventListener('click', async () => {
    const nextMode = btn.dataset.mode;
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
    } else {
      updateStatusText();
    }
  });
}

for (const cb of optCheckboxes) {
  cb.addEventListener('change', () => {
    if (workletNode) {
      workletNode.port.postMessage({ opts: getSelectedOpts() });
    }
    updateStatusText();
  });
}

playBtn.addEventListener('click', togglePlay);

volSlider.addEventListener('input', () => {
  const v = parseFloat(volSlider.value);
  document.getElementById('volVal').textContent = v.toFixed(2);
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
  document.getElementById('freqVal').textContent = f;
  document.getElementById('modFreqVal').textContent = m.toFixed(1);
  document.getElementById('modAmpVal').textContent = a.toFixed(2);
  document.getElementById('pmDepthVal').textContent = d.toFixed(2);

  if (workletNode && ctx) {
    workletNode.port.postMessage({ freq: f, modFreq: m, modAmp: a, pmDepth: d });
    if (getSelectedOpts().audioParam) {
      workletNode.parameters.get('freq').setTargetAtTime(f, ctx.currentTime, 0.01);
      workletNode.parameters.get('modFreq').setTargetAtTime(m, ctx.currentTime, 0.01);
      workletNode.parameters.get('modAmp').setTargetAtTime(a, ctx.currentTime, 0.01);
      workletNode.parameters.get('pmDepth').setTargetAtTime(d, ctx.currentTime, 0.01);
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

setInterval(sampleMonitor, MONITOR_INTERVAL_MS);
syncCheckboxState();
resetMonitor();
updateStatusText();
