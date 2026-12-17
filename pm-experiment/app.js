const Q_LEN = 1024;
const Q_SCALE = Q_LEN * 4; // 4096
const HALF_Q_SCALE = Q_LEN * 2; // 2048
const TWO_PI = Math.PI * 2;
const FREQ_SCALE = 10;
const RENDER_DEBOUNCE_MS = 80;
const MONITOR_INTERVAL_MS = 1000;
const PM_DEPTH_RAMP_SEC = 0.015;

const VOICE_MIN_HZ = 20;
const VOICE_MULT = 1000; // 20 * 1000^t -> 20 Hz to 20,000 Hz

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
let lastRenderedPmDepth = 0;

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
const modeButtons = Array.from(document.querySelectorAll('#methodToggle button'));
const optPanel = document.getElementById('optPanel');
const optCheckboxes = Array.from(document.querySelectorAll('.opt-cb'));
const audioParamCb = optCheckboxes.find((cb) => cb.dataset.opt === 'audioParam') || null;

const volSlider = document.getElementById('vol');
const freqSlider = document.getElementById('freq');
const pmDepthSlider = document.getElementById('pmDepth');
const pmRateSlider = document.getElementById('pmRate');
const pmDepthModDepthSlider = document.getElementById('pmDepthModDepth');
const pmDepthModRateSlider = document.getElementById('pmDepthModRate');
const harmDepthSlider = document.getElementById('harmDepth');
const harmRateSlider = document.getElementById('harmRate');

const volValEl = document.getElementById('volVal');
const freqValEl = document.getElementById('freqVal');
const pmDepthValEl = document.getElementById('pmDepthVal');
const pmRateValEl = document.getElementById('pmRateVal');
const pmDepthModDepthValEl = document.getElementById('pmDepthModDepthVal');
const pmDepthModRateValEl = document.getElementById('pmDepthModRateVal');
const harmDepthValEl = document.getElementById('harmDepthVal');
const harmRateValEl = document.getElementById('harmRateVal');
const statusEl = document.getElementById('status');

const sinCosPair = new Float32Array(2);

function voiceSliderToHz() {
  const t = Math.min(1, Math.max(0, parseFloat(freqSlider.value) * 0.001));
  const hz = VOICE_MIN_HZ * Math.pow(VOICE_MULT, t);
  return Math.round(hz * FREQ_SCALE) / FREQ_SCALE;
}

function setVoiceSliderHz(hz) {
  const clamped = Math.min(VOICE_MIN_HZ * VOICE_MULT, Math.max(VOICE_MIN_HZ, hz));
  const t = Math.log(clamped / VOICE_MIN_HZ) / Math.log(VOICE_MULT);
  freqSlider.value = String(Math.round(t * 1000));
}

function formatHz(hz) {
  return hz >= 1000 ? `${(hz / 1000).toFixed(2)} kHz` : `${hz.toFixed(1)} Hz`;
}

function readParams() {
  return {
    vol: parseFloat(volSlider.value),
    freq: voiceSliderToHz(),
    pmDepth: parseFloat(pmDepthSlider.value),
    pmRate: parseFloat(pmRateSlider.value),
    pmDepthModDepth: parseFloat(pmDepthModDepthSlider.value),
    pmDepthModRate: parseFloat(pmDepthModRateSlider.value),
    harmDepth: parseFloat(harmDepthSlider.value),
    harmRate: parseFloat(harmRateSlider.value)
  };
}

function updateParamLabels(p) {
  volValEl.textContent = p.vol.toFixed(2);
  freqValEl.textContent = formatHz(p.freq);
  pmDepthValEl.textContent = `${p.pmDepth.toFixed(2)} cyc`;
  pmRateValEl.textContent = formatHz(p.pmRate);
  pmDepthModDepthValEl.textContent = `${p.pmDepthModDepth.toFixed(2)} cyc`;
  pmDepthModRateValEl.textContent = formatHz(p.pmDepthModRate);
  harmDepthValEl.textContent = p.harmDepth.toFixed(2);
  harmRateValEl.textContent = formatHz(p.harmRate);
}

function formatPastableSettings(p) {
  const opts = optCheckboxes.map((cb) => `${cb.dataset.opt}=${cb.checked ? 1 : 0}`).join(', ');
  return [
    `mode=${currentMode}`,
    `vol=${p.vol.toFixed(2)}`,
    `freq=${p.freq.toFixed(1)}`,
    `pmDepth=${p.pmDepth.toFixed(2)}`,
    `pmRate=${p.pmRate.toFixed(1)}`,
    `pmDepthModDepth=${p.pmDepthModDepth.toFixed(2)}`,
    `pmDepthModRate=${p.pmDepthModRate.toFixed(1)}`,
    `harmDepth=${p.harmDepth.toFixed(2)}`,
    `harmRate=${p.harmRate.toFixed(1)}`,
    `opts=[${opts}]`
  ].join('\n');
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

function computeRepeatingSampleCount(sr, p) {
  const pmActive = p.pmDepth > 0 || p.pmDepthModDepth > 0;
  const dmActive = p.pmDepthModDepth > 0;
  const harmActive = p.harmDepth > 0;
  const key = `${sr}|${p.freq}|${pmActive ? p.pmRate : 0}|${dmActive ? p.pmDepthModRate : 0}|${harmActive ? p.harmRate : 0}`;
  if (key === cachedPeriodKey) return cachedPeriod;

  const srScaled = Math.round(sr * FREQ_SCALE);
  let g = Math.round(p.freq * FREQ_SCALE);
  if (pmActive) {
    g = gcdInt(g, Math.round(p.pmRate * FREQ_SCALE));
    if (dmActive) g = gcdInt(g, Math.round(p.pmDepthModRate * FREQ_SCALE));
  }
  if (harmActive) {
    g = gcdInt(g, Math.round(p.harmRate * FREQ_SCALE));
  }
  const samples = srScaled / gcdInt(srScaled, g);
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
    const p = readParams();
    const t = ctx.currentTime;
    node.parameters.get('freq').setValueAtTime(p.freq, t);
    node.parameters.get('pmDepth').setValueAtTime(p.pmDepth, t);
    node.parameters.get('pmRate').setValueAtTime(p.pmRate, t);
    node.parameters.get('pmDepthModDepth').setValueAtTime(p.pmDepthModDepth, t);
    node.parameters.get('pmDepthModRate').setValueAtTime(p.pmDepthModRate, t);
    node.parameters.get('harmDepth').setValueAtTime(p.harmDepth, t);
    node.parameters.get('harmRate').setValueAtTime(p.harmRate, t);
    node.port.postMessage({ opts: getSelectedOpts(), ...p });
    node.connect(gainNode);
    workletNode = node;
  } catch (err) {
    reportError('startWorklet failed', err);
  }
  monitor.mainCpuMsWindow += (performance.now() - t0);
}

function updateStatusText() {
  const sr = ctx ? ctx.sampleRate : 48000;
  const p = readParams();
  const monLines = formatMonitorLines();
  const paramLine =
    `Voice: ${formatHz(p.freq)} | PM: ${p.pmDepth.toFixed(2)} cyc @ ${formatHz(p.pmRate)} | PM-Depth Mod: ${p.pmDepthModDepth.toFixed(2)} cyc @ ${formatHz(p.pmDepthModRate)} | Harm: ${p.harmDepth.toFixed(2)} @ ${formatHz(p.harmRate)}`;

  if (currentMode === 'streaming') {
    let activeCount = 0;
    for (let i = 0; i < optCheckboxes.length; i++) {
      if (optCheckboxes[i].checked) activeCount++;
    }
    statusEl.textContent =
      `Streaming Mode (${activeCount}/${optCheckboxes.length} optimizations active)\n` +
      `${paramLine}\n` +
      monLines;
    return;
  }

  const { samples: count, periodMs } = computeRepeatingSampleCount(sr, p);
  const label = currentMode === 'pure' ? 'Math Pure Repeating Buffer' : 'Wavetable Pure (1/4-Wave LUT)';
  const renderNote = monitor.lastRenderMs !== null ? `rendered in ${monitor.lastRenderMs} ms` : 'idle (renders on play)';
  statusEl.textContent =
    `${label}: ${count.toLocaleString()} samples (${periodMs.toFixed(2)} ms @ ${sr} Hz) ${renderNote}\n` +
    `${paramLine}\n` +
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
  const p = readParams();
  const { samples: count } = computeRepeatingSampleCount(sr, p);

  if (!audioBuffer || audioBuffer.sampleRate !== sr || audioBuffer.length !== count) {
    audioBuffer = ctx.createBuffer(1, count, sr);
  }

  const data = audioBuffer.getChannelData(0);
  const invSr = 1 / sr;
  const startD = lastRenderedPmDepth;
  const endD = p.pmDepth;
  const dStep = count > 1 ? (endD - startD) / (count - 1) : 0;
  const dmd = p.pmDepthModDepth;
  const hd = p.harmDepth;

  if (currentMode === 'wavetable-pure') {
    ensureQuarterSine();
    const pInc = p.freq * invSr;
    const pmInc = p.pmRate * invSr;
    const dmrInc = p.pmDepthModRate * invSr;
    const harmInc = p.harmRate * invSr;
    let phase = 0;
    let pmPhase = 0;
    let dmrPhase = 0;
    let harmPhase = 0;
    let curD = startD;

    for (let i = 0; i < count; i++) {
      const dmVal = dmd > 0 ? lutSine(dmrPhase) : 0;
      const effD = curD + dmVal * dmd;
      let pmNorm = phase;
      if (effD !== 0) {
        const pmVal = lutSine(pmPhase);
        pmNorm = phase + pmVal * effD;
        pmNorm -= Math.floor(pmNorm);
      }

      let sample;
      if (hd > 0) {
        const harm01 = 0.5 * (1 + lutSine(harmPhase));
        const rawLevel = 1 + harm01 * hd;
        if (rawLevel <= 1) {
          sample = lutSine(pmNorm);
        } else {
          const level = rawLevel > 10 ? 10 : rawLevel;
          const maxH = Math.ceil(level) | 0;
          lutSinCos(pmNorm, sinCosPair);
          const s1 = sinCosPair[0];
          const twoC = 2 * sinCosPair[1];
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
      } else {
        sample = lutSine(pmNorm);
      }

      data[i] = sample * 0.5;
      curD += dStep;
      phase += pInc;
      if (phase >= 1) phase -= 1;
      pmPhase += pmInc;
      if (pmPhase >= 1) pmPhase -= 1;
      dmrPhase += dmrInc;
      if (dmrPhase >= 1) dmrPhase -= 1;
      harmPhase += harmInc;
      if (harmPhase >= 1) harmPhase -= 1;
    }
  } else {
    const pIncRad = p.freq * invSr * TWO_PI;
    const pmIncRad = p.pmRate * invSr * TWO_PI;
    const dmrIncRad = p.pmDepthModRate * invSr * TWO_PI;
    const harmIncRad = p.harmRate * invSr * TWO_PI;
    const dmdRad = dmd * TWO_PI;
    let phaseRad = 0;
    let pmRadPhase = 0;
    let dmrRad = 0;
    let harmRad = 0;
    let curD = startD;

    for (let i = 0; i < count; i++) {
      const dmVal = dmd > 0 ? Math.sin(dmrRad) : 0;
      const effRad = (curD * TWO_PI) + dmVal * dmdRad;
      const rad = effRad !== 0 ? (phaseRad + Math.sin(pmRadPhase) * effRad) : phaseRad;

      let sample;
      if (hd > 0) {
        const harm01 = 0.5 * (1 + Math.sin(harmRad));
        const rawLevel = 1 + harm01 * hd;
        if (rawLevel <= 1) {
          sample = Math.sin(rad);
        } else {
          const level = rawLevel > 10 ? 10 : rawLevel;
          const maxH = Math.ceil(level) | 0;
          const s1 = Math.sin(rad);
          const twoC = 2 * Math.cos(rad);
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
      } else {
        sample = Math.sin(rad);
      }

      data[i] = sample * 0.5;
      curD += dStep;
      phaseRad += pIncRad;
      pmRadPhase += pmIncRad;
      dmrRad += dmrIncRad;
      harmRad += harmIncRad;
    }
  }

  lastRenderedPmDepth = endD;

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
      await ctx.audioWorklet.addModule('./worklet.js?v=11');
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
    startMonitorTimer();
  } else {
    isPlaying = false;
    stopMonitorTimer();
    playBtn.textContent = 'Play Loop';
    stopBufferSource();
    disconnectWorklet();
    monitor.lastRenderMs = null;
    updateStatusText();
  }
}

function applyDefaultsToControls() {
  volSlider.value = '0.5';
  setVoiceSliderHz(110);
  pmDepthSlider.value = '0';
  pmRateSlider.value = '0.5';
  pmDepthModDepthSlider.value = '0';
  pmDepthModRateSlider.value = '0.5';
  harmDepthSlider.value = '0';
  harmRateSlider.value = '0.5';
  lastRenderedPmDepth = 0;
}

function resetAll() {
  const t0 = performance.now();
  applyDefaultsToControls();
  const p = readParams();
  updateParamLabels(p);

  modeAverages.pure = null;
  modeAverages['wavetable-pure'] = null;
  modeAverages.streaming = null;
  resetMonitor();

  if (gainNode && ctx) {
    gainNode.gain.setTargetAtTime(0.5, ctx.currentTime, 0.01);
  }
  if (workletNode && ctx) {
    workletNode.port.postMessage(p);
    if (audioParamCb && audioParamCb.checked) {
      const t = ctx.currentTime;
      const endT = t + PM_DEPTH_RAMP_SEC;
      workletNode.parameters.get('freq').setValueAtTime(p.freq, t);
      const dParam = workletNode.parameters.get('pmDepth');
      dParam.cancelScheduledValues(t);
      dParam.setValueAtTime(dParam.value, t);
      dParam.linearRampToValueAtTime(p.pmDepth, endT);
      workletNode.parameters.get('pmRate').setValueAtTime(p.pmRate, t);
      workletNode.parameters.get('pmDepthModDepth').setValueAtTime(p.pmDepthModDepth, t);
      workletNode.parameters.get('pmDepthModRate').setValueAtTime(p.pmDepthModRate, t);
      workletNode.parameters.get('harmDepth').setValueAtTime(p.harmDepth, t);
      workletNode.parameters.get('harmRate').setValueAtTime(p.harmRate, t);
    }
  }

  monitor.mainCpuMsWindow += (performance.now() - t0);
  updateStatusText();
  scheduleBufferRender();
}

async function copySettings() {
  const text = formatPastableSettings(readParams());
  try {
    await navigator.clipboard.writeText(text);
    copyBtn.textContent = 'Copied';
  } catch (_) {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    copyBtn.textContent = 'Copied';
  }
  setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1000);
}

for (let i = 0; i < modeButtons.length; i++) {
  const btn = modeButtons[i];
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
      startMonitorTimer();
    } else {
      updateStatusText();
    }
  });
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
resetBtn.addEventListener('click', resetAll);
copyBtn.addEventListener('click', copySettings);

volSlider.addEventListener('input', () => {
  const v = parseFloat(volSlider.value);
  volValEl.textContent = v.toFixed(2);
  if (gainNode && ctx) {
    gainNode.gain.setTargetAtTime(v, ctx.currentTime, 0.01);
  }
});

function onParamInput() {
  const t0 = performance.now();
  const p = readParams();
  updateParamLabels(p);

  if (workletNode && ctx) {
    workletNode.port.postMessage(p);
    if (audioParamCb && audioParamCb.checked) {
      const t = ctx.currentTime;
      const endT = t + PM_DEPTH_RAMP_SEC;
      workletNode.parameters.get('freq').setTargetAtTime(p.freq, t, 0.01);
      const dParam = workletNode.parameters.get('pmDepth');
      dParam.cancelScheduledValues(t);
      dParam.setValueAtTime(dParam.value, t);
      dParam.linearRampToValueAtTime(p.pmDepth, endT);
      workletNode.parameters.get('pmRate').setTargetAtTime(p.pmRate, t, 0.01);
      workletNode.parameters.get('pmDepthModDepth').setTargetAtTime(p.pmDepthModDepth, t, 0.01);
      workletNode.parameters.get('pmDepthModRate').setTargetAtTime(p.pmDepthModRate, t, 0.01);
      workletNode.parameters.get('harmDepth').setTargetAtTime(p.harmDepth, t, 0.01);
      workletNode.parameters.get('harmRate').setTargetAtTime(p.harmRate, t, 0.01);
    }
  }
  monitor.mainCpuMsWindow += (performance.now() - t0);
  updateStatusText();
  scheduleBufferRender();
}

freqSlider.addEventListener('input', onParamInput);
pmDepthSlider.addEventListener('input', onParamInput);
pmRateSlider.addEventListener('input', onParamInput);
pmDepthModDepthSlider.addEventListener('input', onParamInput);
pmDepthModRateSlider.addEventListener('input', onParamInput);
harmDepthSlider.addEventListener('input', onParamInput);
harmRateSlider.addEventListener('input', onParamInput);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((regs) => {
    for (const r of regs) r.unregister();
  });
}

applyDefaultsToControls();
updateParamLabels(readParams());
syncCheckboxState();
resetMonitor();
updateStatusText();