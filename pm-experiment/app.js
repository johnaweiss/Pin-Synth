const Q_SHIFT = 10;
const Q_LEN = 1 << Q_SHIFT;
const INV_MAX_16 = 1 / 32767;
const FREQ_SCALE = 10;

const quarterSine = new Int16Array(Q_LEN);
for (let j = 0; j < Q_LEN; j++) {
  quarterSine[j] = Math.round(Math.sin((j / Q_LEN) * Math.PI * 0.5) * 32767);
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

let ctx = null;
let workletReady = false;
let audioBuffer = null;
let bufferSource = null;
let workletNode = null;
let gainNode = null;
let isPlaying = false;
let currentMode = 'pure';
let renderTimer = null;
const RENDER_DEBOUNCE_MS = 80;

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
    try { workletNode.disconnect(); } catch (_) {}
    workletNode = null;
  }
}

function startBufferLoop() {
  if (!ctx || !audioBuffer || !gainNode) return;
  stopBufferSource();
  const src = ctx.createBufferSource();
  src.buffer = audioBuffer;
  src.loop = true;
  src.connect(gainNode);
  src.start();
  bufferSource = src;
}

function startWorklet() {
  if (!ctx || !workletReady || !gainNode) return;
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
      if (e && e.data && e.data.error) {
        reportError('Worklet process() error', e.data.error);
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
}

function updateStatusText(elapsedMs = null) {
  const sr = ctx ? ctx.sampleRate : 48000;
  const freq = parseFloat(freqSlider.value);
  const modFreq = parseFloat(modFreqSlider.value);
  const modAmp = parseFloat(modAmpSlider.value);
  const pmDepth = parseFloat(pmDepthSlider.value);
  const activeCount = optCheckboxes.filter((c) => c.checked).length;

  if (currentMode === 'streaming') {
    statusEl.textContent = `Per-Sample Mode (${activeCount}/${optCheckboxes.length} artifact-capable optimizations active)\nCarrier: ${freq} Hz | Modulator: ${modFreq.toFixed(1)} Hz | Harmonics: ${modAmp.toFixed(2)} | PM Depth: ${pmDepth.toFixed(2)} cycles`;
    return;
  }

  const { samples: count, periodMs } = computeRepeatingSampleCount(sr, freq, modFreq, pmDepth, modAmp);
  const label = currentMode === 'pure' ? 'Pure Repeating Buffer' : 'Wavetable Pure (1/4-Wave LUT)';
  const renderNote = elapsedMs !== null ? `rendered in ${elapsedMs} ms` : 'idle (renders on play)';
  statusEl.textContent = `${label}: ${count.toLocaleString()} samples (${periodMs.toFixed(2)} ms @ ${sr} Hz) ${renderNote}\nCarrier: ${freq} Hz | Modulator: ${modFreq.toFixed(1)} Hz | Harmonics: ${modAmp.toFixed(2)} | PM Depth: ${pmDepth.toFixed(2)} cycles`;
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

  const t0 = performance.now();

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

  const elapsed = (performance.now() - t0).toFixed(2);
  updateStatusText(elapsed);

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
      if (!ctx.audioWorklet || typeof ctx.audioWorklet.addModule !== 'function') {
        throw new Error('AudioWorklet requires a secure context (http://localhost or https://).');
      }
      await ctx.audioWorklet.addModule('./worklet.js?v=3');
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
    applyActiveAudioState();
  } else {
    isPlaying = false;
    playBtn.textContent = 'Play Loop';
    stopBufferSource();
    disconnectWorklet();
    updateStatusText();
  }
}

for (const btn of modeButtons) {
  btn.addEventListener('click', async () => {
    const nextMode = btn.dataset.mode;
    if (nextMode === currentMode) return;
    currentMode = nextMode;
    syncCheckboxState();
    if (currentMode === 'streaming') {
      const ok = await ensureAudio();
      if (!ok) return;
    }
    applyActiveAudioState();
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
  updateStatusText();
  scheduleBufferRender();
}

freqSlider.addEventListener('input', onParamInput);
modFreqSlider.addEventListener('input', onParamInput);
modAmpSlider.addEventListener('input', onParamInput);
pmDepthSlider.addEventListener('input', onParamInput);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

syncCheckboxState();
updateStatusText();
