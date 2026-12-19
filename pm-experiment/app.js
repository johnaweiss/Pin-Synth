const VOICE_COUNT = 10;
const VOICE_PARAM_STRIDE = 5;
const Q_LEN = 1024;
const LUT_BYTES = (Q_LEN + 1) * 4;
const FREQ_SCALE = 10;
const FREQ_MIN = 20;
const FREQ_MAX = 20000;
const SEMI_A2 = 45; // MIDI 45 = A2 = 110.0 Hz (A4 = MIDI 69 = 440.0 Hz)
const SEMI_MIN = 16; // MIDI 16 = E0 = 20.6 Hz
const SEMI_MAX = 135; // MIDI 135 = D#10 = 19912.1 Hz
const PM_RATE_OFF_SEMI = SEMI_MIN - 1; // 15 => 0.0 Hz (off)
const DEFAULT_FREQ = 110;
const RENDER_DEBOUNCE_MS = 80;
const MONITOR_INTERVAL_MS = 1000;
const WORKER_IDLE_MS = 120000;

const P_FREQ = 0;
const P_PM_DEPTH = 1;
const P_MOD_FREQ = 2;
const P_MOD_AMP = 3;
const P_VOL = 4;

const MODE_LABELS = [
  ['pure', 'Math Pure'],
  ['wavetable-pure', 'Wavetable Pure'],
  ['streaming', 'Streaming']
];

const VALID_PM_ROLLOFFS = ['none', 'gradual', 'brick'];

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
let wakeSource = null;
let workletPaused = false;
let gainNode = null;
let isPlaying = false;
let currentMode = 'pure';
let pmRolloff = 'none';
let renderTimer = null;
let monitorTimer = null;
let modeEpoch = 0;
let detuneCents = 0;
let snapPasteEnabled = false;

// [voiceIdx, freq, pmDepth, modFreq, modAmp, vol]
const voiceMsgBuf = new Float64Array(6);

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
const pauseWorkletBtn = document.getElementById('pauseWorkletBtn');
const resetBtn = document.getElementById('resetBtn');
const copyBtn = document.getElementById('copyBtn');
const pasteBtn = document.getElementById('pasteBtn');
const snapPasteBtn = document.getElementById('snapPasteBtn');
const modeButtons = document.querySelectorAll('#methodToggle button');
const rolloffButtons = document.querySelectorAll('#pmRolloffToggle button');
const optPanel = document.getElementById('optPanel');
const optCheckboxes = document.querySelectorAll('.opt-cb');
const volSlider = document.getElementById('vol');
const volValEl = document.getElementById('volVal');
const detuneSlider = document.getElementById('detune');
const detuneValEl = document.getElementById('detuneVal');
const detuneResetBtn = document.getElementById('detuneResetBtn');
const voicesRow = document.getElementById('voicesRow');
const stHeaderEl = document.getElementById('stHeader');
const stSummaryEl = document.getElementById('stSummary');
const stMonitorEl = document.getElementById('stMonitor');

const voiceControls = [];
const voiceParams = new Float64Array(VOICE_COUNT * VOICE_PARAM_STRIDE);

function freqFromSemitone(n) {
  const f = 110 * Math.pow(2, (n - SEMI_A2) / 12);
  return Math.min(FREQ_MAX, Math.max(FREQ_MIN, Math.round(f * FREQ_SCALE) / FREQ_SCALE));
}

function freqToSemitone(f) {
  const clamped = Math.min(FREQ_MAX, Math.max(FREQ_MIN, f));
  const n = Math.round(SEMI_A2 + 12 * Math.log2(clamped / 110));
  return Math.min(SEMI_MAX, Math.max(SEMI_MIN, n));
}

function pmRateFromSlider(n) {
  if (n <= PM_RATE_OFF_SEMI) return 0;
  return freqFromSemitone(n);
}

function pmRateToSlider(f) {
  if (f <= 0) return PM_RATE_OFF_SEMI;
  return freqToSemitone(f);
}

function formatFreq(f) {
  return f.toFixed(1);
}

function formatDetune(cents) {
  const sign = cents > 0 ? '+' : '';
  return `${sign}${cents} cents (${sign}${(cents / 100).toFixed(2)} st)`;
}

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
    renderWorker.onerror = null;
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
  renderWorker = new Worker('./buffer-worker.js?v=19');
  renderWorker.onerror = (ev) => {
    reportError('Buffer worker error', ev && ev.message ? ev.message : 'Failed to load ./buffer-worker.js');
  };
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
      `<label>Volume: <span id="voiceVolVal${n}">0.00</span>` +
      `<input type="range" id="voiceVol${n}" data-voice="${i}" data-param="${P_VOL}" min="0" max="1" step="0.01" value="0"></label>` +
      `<label>Voice Frequency: <span id="freqVal${n}">${formatFreq(DEFAULT_FREQ)}</span> Hz` +
      `<input type="range" id="freq${n}" data-voice="${i}" data-param="${P_FREQ}" min="${SEMI_MIN}" max="${SEMI_MAX}" step="1" value="${SEMI_A2}"></label>` +
      `<label>PM Depth: <span id="pmDepthVal${n}">0.00</span> cycles` +
      `<input type="range" id="pmDepth${n}" data-voice="${i}" data-param="${P_PM_DEPTH}" min="0" max="5" step="0.01" value="0"></label>` +
      `<label>PM Rate: <span id="modFreqVal${n}">0.0</span> Hz` +
      `<input type="range" id="modFreq${n}" data-voice="${i}" data-param="${P_MOD_FREQ}" min="${PM_RATE_OFF_SEMI}" max="${SEMI_MAX}" step="1" value="${PM_RATE_OFF_SEMI}"></label>` +
      `<label>Harmonics: <span id="modAmpVal${n}">0.00</span> harmonics` +
      `<input type="range" id="modAmp${n}" data-voice="${i}" data-param="${P_MOD_AMP}" min="0" max="5" step="0.05" value="0"></label>`;
    frag.appendChild(col);
  }
  voicesRow.appendChild(frag);

  for (let i = 0; i < VOICE_COUNT; i++) {
    const n = i + 1;
    const base = i * VOICE_PARAM_STRIDE;
    voiceControls.push({
      volSlider: document.getElementById(`voiceVol${n}`),
      freqSlider: document.getElementById(`freq${n}`),
      pmDepthSlider: document.getElementById(`pmDepth${n}`),
      modFreqSlider: document.getElementById(`modFreq${n}`),
      modAmpSlider: document.getElementById(`modAmp${n}`),
      volValEl: document.getElementById(`voiceVolVal${n}`),
      freqValEl: document.getElementById(`freqVal${n}`),
      pmDepthValEl: document.getElementById(`pmDepthVal${n}`),
      modFreqValEl: document.getElementById(`modFreqVal${n}`),
      modAmpValEl: document.getElementById(`modAmpVal${n}`)
    });
    voiceParams[base + P_FREQ] = DEFAULT_FREQ;
    voiceParams[base + P_PM_DEPTH] = 0;
    voiceParams[base + P_MOD_FREQ] = 0;
    voiceParams[base + P_MOD_AMP] = 0;
    voiceParams[base + P_VOL] = 0;
  }

  voicesRow.addEventListener('input', (e) => {
    const el = e.target;
    if (!el || el.tagName !== 'INPUT') return;
    const v = parseInt(el.dataset.voice, 10);
    const pOff = parseInt(el.dataset.param, 10);
    if (Number.isNaN(v) || Number.isNaN(pOff)) return;
    const base = v * VOICE_PARAM_STRIDE;
    const rawVal = parseFloat(el.value);
    if (pOff === P_FREQ) {
      voiceParams[base + P_FREQ] = freqFromSemitone(rawVal);
    } else if (pOff === P_MOD_FREQ) {
      voiceParams[base + P_MOD_FREQ] = pmRateFromSlider(rawVal);
    } else {
      voiceParams[base + pOff] = rawVal;
    }
    if (pOff !== P_MOD_AMP) periodDirty = true;

    // Decoupled from rAF: push immediately to the AudioWorklet
    if (workletNode) {
      voiceMsgBuf[0] = v;
      voiceMsgBuf[1] = voiceParams[base + P_FREQ];
      voiceMsgBuf[2] = voiceParams[base + P_PM_DEPTH];
      voiceMsgBuf[3] = voiceParams[base + P_MOD_FREQ];
      voiceMsgBuf[4] = voiceParams[base + P_MOD_AMP];
      voiceMsgBuf[5] = voiceParams[base + P_VOL];
      workletNode.port.postMessage(voiceMsgBuf);
    }

    dirtyVoices[v] = 1;
    if (!rafPending) {
      rafPending = true;
      requestAnimationFrame(flushDirtyVoices);
    }
  });
}

function updateVoiceLabels(i) {
  const vc = voiceControls[i];
  const base = i * VOICE_PARAM_STRIDE;
  vc.volValEl.textContent = voiceParams[base + P_VOL].toFixed(2);
  vc.freqValEl.textContent = formatFreq(voiceParams[base + P_FREQ]);
  vc.pmDepthValEl.textContent = voiceParams[base + P_PM_DEPTH].toFixed(2);
  vc.modFreqValEl.textContent = formatFreq(voiceParams[base + P_MOD_FREQ]);
  vc.modAmpValEl.textContent = voiceParams[base + P_MOD_AMP].toFixed(2);
}

function flushDirtyVoices() {
  rafPending = false;
  const t0 = performance.now();
  for (let i = 0; i < VOICE_COUNT; i++) {
    if (!dirtyVoices[i]) continue;
    dirtyVoices[i] = 0;
    updateVoiceLabels(i);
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
    const base = i * VOICE_PARAM_STRIDE;
    if (voiceParams[base + P_VOL] <= 0) continue;
    const fScaled = Math.round(voiceParams[base + P_FREQ] * FREQ_SCALE);
    g = g === 0 ? fScaled : gcdInt(g, fScaled);
    if (voiceParams[base + P_PM_DEPTH] > 0 && voiceParams[base + P_MOD_FREQ] > 0) {
      g = gcdInt(g, Math.round(voiceParams[base + P_MOD_FREQ] * FREQ_SCALE));
    }
  }
  const samples = g === 0 ? 128 : (srScaled / gcdInt(srScaled, g));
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
  if (currentMode === 'streaming' && workletNode && !workletPaused) {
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

function syncPauseWorkletBtn() {
  const canPause = isPlaying && currentMode === 'streaming' && workletNode !== null;
  pauseWorkletBtn.disabled = !canPause;
  pauseWorkletBtn.textContent = workletPaused ? 'Resume Worklet' : 'Pause Worklet';
  pauseWorkletBtn.classList.toggle('active', canPause && workletPaused);
}

function syncRolloffButtons() {
  for (let i = 0; i < rolloffButtons.length; i++) {
    const btn = rolloffButtons[i];
    btn.classList.toggle('active', btn.dataset.rolloff === pmRolloff);
  }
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
  syncRolloffButtons();
  syncPauseWorkletBtn();
}

function stopBufferSource() {
  if (bufferSource) {
    try { bufferSource.stop(); } catch (_) {}
    try { bufferSource.disconnect(); } catch (_) {}
    bufferSource = null;
  }
}

function disconnectWorklet() {
  if (wakeSource) {
    try { wakeSource.stop(); } catch (_) {}
    try { wakeSource.disconnect(); } catch (_) {}
    wakeSource = null;
  }
  workletPaused = false;
  if (workletNode) {
    try { workletNode.port.postMessage({ stop: true }); } catch (_) {}
    workletNode.port.onmessage = null;
    workletNode.onprocessorerror = null;
    try { workletNode.disconnect(); } catch (_) {}
    workletNode = null;
  }
  syncPauseWorkletBtn();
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
  src.detune.setValueAtTime(detuneCents, ctx.currentTime);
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
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: {
        opts: getSelectedOpts(),
        voices: voiceParams,
        detune: detuneCents,
        pmRolloff
      }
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
    // Input-gated keepalive: disconnecting wakeSource lets process() pause without destroying the node
    const wake = ctx.createConstantSource();
    wake.offset.setValueAtTime(1e-20, ctx.currentTime);
    wake.connect(node);
    wake.start();
    wakeSource = wake;
    workletPaused = false;
    node.connect(gainNode);
    workletNode = node;
    syncPauseWorkletBtn();
  } catch (err) {
    reportError('startWorklet failed', err);
  }
  monitor.mainCpuMsWindow += (performance.now() - t0);
}

function togglePauseWorklet() {
  if (!isPlaying || currentMode !== 'streaming' || !workletNode || !wakeSource) return;
  if (!workletPaused) {
    workletPaused = true;
    workletNode.port.postMessage({ paused: true });
    try { wakeSource.disconnect(workletNode); } catch (_) {}
    monitor.workletBusyMsWindow = 0;
    monitor.workletAudioMsWindow = 0;
    monitor.lastWorkletCpuPct = 0;
  } else {
    workletPaused = false;
    workletNode.port.postMessage({ paused: false });
    wakeSource.connect(workletNode);
  }
  syncPauseWorkletBtn();
  updateStatusText();
}

function updateStatusText() {
  const sr = ctx ? ctx.sampleRate : 48000;
  let activeVoices = 0;
  let activePm = 0;
  let activeHarm = 0;
  for (let i = 0; i < VOICE_COUNT; i++) {
    const base = i * VOICE_PARAM_STRIDE;
    if (voiceParams[base + P_VOL] <= 0) continue;
    activeVoices++;
    if (voiceParams[base + P_PM_DEPTH] > 0) activePm++;
    if (voiceParams[base + P_MOD_AMP] > 0) activeHarm++;
  }
  stSummaryEl.textContent = `Active Voices: ${activeVoices}/${VOICE_COUNT} | Active PM: ${activePm}/${VOICE_COUNT} | Active Harmonics: ${activeHarm}/${VOICE_COUNT} | PM Roll-off: ${pmRolloff}`;

  if (currentMode === 'streaming') {
    let activeCount = 0;
    for (let i = 0; i < optCheckboxes.length; i++) {
      if (optCheckboxes[i].checked) activeCount++;
    }
    const pauseTag = workletPaused ? ' [WORKLET PAUSED]' : '';
    stHeaderEl.textContent = `Per-Sample Mode (${activeCount}/${optCheckboxes.length} artifact-capable optimizations active)${pauseTag}`;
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
      pmRolloff,
      buf
    }, [buf]);
  } else {
    worker.postMessage({
      id,
      mode: currentMode,
      sr,
      count,
      voices: voiceParams,
      pmRolloff,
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
      await ctx.audioWorklet.addModule('./worklet.js?v=19');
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
  const epoch = ++modeEpoch;
  if (!isPlaying) {
    const ok = await ensureAudio();
    if (!ok || epoch !== modeEpoch) return;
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
    workletReady = false;
    gainNode = null;
    if (ctx) {
      const oldCtx = ctx;
      ctx = null;
      try { await oldCtx.close(); } catch (_) {}
    }
    syncPauseWorkletBtn();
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

function setPmRolloff(nextRolloff) {
  if (nextRolloff === pmRolloff || !VALID_PM_ROLLOFFS.includes(nextRolloff)) return;
  pmRolloff = nextRolloff;
  syncRolloffButtons();
  if (workletNode) {
    workletNode.port.postMessage({ pmRolloff });
  }
  updateStatusText();
  scheduleBufferRender();
}

function formatTomlSettings() {
  const lines = [
    `vol = ${parseFloat(volSlider.value).toFixed(2)}`,
    `detune = ${detuneCents}`,
    `pmRolloff = "${pmRolloff}"`
  ];
  for (let i = 0; i < VOICE_COUNT; i++) {
    const base = i * VOICE_PARAM_STRIDE;
    lines.push(
      '',
      `[voice${i + 1}]`,
      `vol = ${voiceParams[base + P_VOL].toFixed(2)}`,
      `freq = ${Number(voiceParams[base + P_FREQ].toFixed(1))}`,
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
  const result = { masterVol: null, detune: null, pmRolloff: null, voices: {}, opts: {}, count: 0 };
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
      if (key === 'vol' || key === 'volume') {
        result.masterVol = val;
        result.count++;
      } else if (key === 'detune') {
        result.detune = val;
        result.count++;
      } else {
        if (!result.voices[0]) result.voices[0] = {};
        result.voices[0][key] = val;
        result.count++;
      }
    } else if (typeof val === 'boolean') {
      result.opts[key] = val;
      result.count++;
    } else if (typeof val === 'string' && key === 'pmRolloff') {
      const norm = val.toLowerCase();
      if (VALID_PM_ROLLOFFS.includes(norm)) {
        result.pmRolloff = norm;
        result.count++;
      }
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
      ? { opts: getSelectedOpts(), voices: voiceParams, detune: detuneCents, pmRolloff }
      : { voices: voiceParams, detune: detuneCents, pmRolloff };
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

  if (parsed.masterVol !== null) {
    const mVol = clampSlider(volSlider, parsed.masterVol);
    volSlider.value = String(mVol);
    volValEl.textContent = mVol.toFixed(2);
    if (gainNode && ctx) {
      gainNode.gain.setTargetAtTime(mVol, ctx.currentTime, 0.01);
    }
  }

  if (parsed.detune !== null) {
    const dVal = Math.round(clampSlider(detuneSlider, parsed.detune));
    detuneCents = dVal;
    detuneSlider.value = String(dVal);
    detuneValEl.textContent = formatDetune(dVal);
    if (bufferSource && ctx) {
      bufferSource.detune.setTargetAtTime(dVal, ctx.currentTime, 0.01);
    }
  }

  if (parsed.pmRolloff !== null) {
    pmRolloff = parsed.pmRolloff;
    syncRolloffButtons();
  }

  for (let i = 0; i < VOICE_COUNT; i++) {
    const pv = parsed.voices[i];
    if (!pv) continue;
    const vc = voiceControls[i];
    const base = i * VOICE_PARAM_STRIDE;
    if (typeof pv.vol === 'number') {
      const vVol = clampSlider(vc.volSlider, pv.vol);
      voiceParams[base + P_VOL] = vVol;
      vc.volSlider.value = String(vVol);
    } else if (typeof pv.volume === 'number') {
      const vVol = clampSlider(vc.volSlider, pv.volume);
      voiceParams[base + P_VOL] = vVol;
      vc.volSlider.value = String(vVol);
    }
    if (typeof pv.freq === 'number') {
      let vFreq = Math.min(FREQ_MAX, Math.max(FREQ_MIN, Math.round(pv.freq * FREQ_SCALE) / FREQ_SCALE));
      const semi = freqToSemitone(vFreq);
      if (snapPasteEnabled) vFreq = freqFromSemitone(semi);
      voiceParams[base + P_FREQ] = vFreq;
      vc.freqSlider.value = String(semi);
    }
    if (typeof pv.pmDepth === 'number') {
      const vPmDepth = clampSlider(vc.pmDepthSlider, pv.pmDepth);
      voiceParams[base + P_PM_DEPTH] = vPmDepth;
      vc.pmDepthSlider.value = String(vPmDepth);
    }
    if (typeof pv.pmRate === 'number' || typeof pv.modFreq === 'number') {
      const rawRate = typeof pv.pmRate === 'number' ? pv.pmRate : pv.modFreq;
      let vModFreq = Math.min(FREQ_MAX, Math.max(0, Math.round(rawRate * FREQ_SCALE) / FREQ_SCALE));
      const semi = pmRateToSlider(vModFreq);
      if (snapPasteEnabled && vModFreq > 0) vModFreq = freqFromSemitone(semi);
      voiceParams[base + P_MOD_FREQ] = vModFreq;
      vc.modFreqSlider.value = String(semi);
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
  detuneCents = 0;
  detuneSlider.value = '0';
  detuneValEl.textContent = formatDetune(0);
  if (bufferSource && ctx) {
    bufferSource.detune.setTargetAtTime(0, ctx.currentTime, 0.01);
  }
  for (let i = 0; i < VOICE_COUNT; i++) {
    const vc = voiceControls[i];
    const base = i * VOICE_PARAM_STRIDE;
    voiceParams[base + P_VOL] = 0;
    voiceParams[base + P_FREQ] = DEFAULT_FREQ;
    voiceParams[base + P_PM_DEPTH] = 0;
    voiceParams[base + P_MOD_FREQ] = 0;
    voiceParams[base + P_MOD_AMP] = 0;
    vc.volSlider.value = '0';
    vc.freqSlider.value = String(SEMI_A2);
    vc.pmDepthSlider.value = '0';
    vc.modFreqSlider.value = String(PM_RATE_OFF_SEMI);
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

for (let i = 0; i < rolloffButtons.length; i++) {
  const btn = rolloffButtons[i];
  btn.addEventListener('click', () => setPmRolloff(btn.dataset.rolloff));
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
pauseWorkletBtn.addEventListener('click', togglePauseWorklet);
resetBtn.addEventListener('click', resetSliders);
copyBtn.addEventListener('click', copySettings);
pasteBtn.addEventListener('click', pasteSettings);

snapPasteBtn.addEventListener('click', () => {
  snapPasteEnabled = !snapPasteEnabled;
  snapPasteBtn.textContent = snapPasteEnabled ? 'Snap Paste: On' : 'Snap Paste: Off';
  snapPasteBtn.classList.toggle('active', snapPasteEnabled);
  snapPasteBtn.setAttribute('aria-pressed', snapPasteEnabled ? 'true' : 'false');
});

volSlider.addEventListener('input', () => {
  const v = parseFloat(volSlider.value);
  volValEl.textContent = v.toFixed(2);
  if (gainNode && ctx) {
    gainNode.gain.setTargetAtTime(v, ctx.currentTime, 0.01);
  }
});

detuneSlider.addEventListener('input', () => {
  detuneCents = parseInt(detuneSlider.value, 10) || 0;
  detuneValEl.textContent = formatDetune(detuneCents);
  if (workletNode) {
    workletNode.port.postMessage({ detune: detuneCents });
  }
  if (bufferSource && ctx) {
    bufferSource.detune.setTargetAtTime(detuneCents, ctx.currentTime, 0.01);
  }
});

detuneResetBtn.addEventListener('click', () => {
  detuneCents = 0;
  detuneSlider.value = '0';
  detuneValEl.textContent = formatDetune(0);
  if (workletNode) {
    workletNode.port.postMessage({ detune: 0 });
  }
  if (bufferSource && ctx) {
    bufferSource.detune.setTargetAtTime(0, ctx.currentTime, 0.01);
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
