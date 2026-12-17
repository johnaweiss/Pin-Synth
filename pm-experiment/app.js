const FREQ_SCALE = 10;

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
  const srScaled = Math.round(sr * FREQ_SCALE);
  if (pmDepth === 0 || modFreq === 0) {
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
let usePureBuffer = true;

const playBtn = document.getElementById('playBtn');
const methodToggleBtn = document.getElementById('methodToggleBtn');
const optPanel = document.getElementById('optPanel');
const optCheckboxes = Array.from(document.querySelectorAll('.opt-cb'));
const volSlider = document.getElementById('vol');
const freqSlider = document.getElementById('freq');
const modFreqSlider = document.getElementById('modFreq');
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
  optPanel.classList.toggle('disabled', usePureBuffer);
  for (const cb of optCheckboxes) {
    cb.disabled = usePureBuffer;
  }
  methodToggleBtn.textContent = usePureBuffer
    ? 'Method: Pure Repeating Buffer'
    : 'Method: Per-Sample Optimized';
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
  const d = parseFloat(pmDepthSlider.value);
  node.parameters.get('freq').setValueAtTime(f, ctx.currentTime);
  node.parameters.get('modFreq').setValueAtTime(m, ctx.currentTime);
  node.parameters.get('pmDepth').setValueAtTime(d, ctx.currentTime);
  node.port.postMessage({ opts: getSelectedOpts(), freq: f, modFreq: m, pmDepth: d });
  node.connect(gainNode);
  workletNode = node;
}

function renderRepeatingBuffer() {
  const sr = ctx ? ctx.sampleRate : 48000;
  const freq = parseFloat(freqSlider.value);
  const modFreq = parseFloat(modFreqSlider.value);
  const pmDepth = parseFloat(pmDepthSlider.value);

  const { samples: count, periodMs } = computeRepeatingSampleCount(sr, freq, modFreq, pmDepth);

  if (!audioBuffer || audioBuffer.sampleRate !== sr || audioBuffer.length !== count) {
    audioBuffer = ctx
      ? ctx.createBuffer(1, count, sr)
      : new AudioBuffer({ length: count, numberOfChannels: 1, sampleRate: sr });
  }

  const data = audioBuffer.getChannelData(0);
  const invSr = 1 / sr;
  const twoPi = Math.PI * 2;

  const t0 = performance.now();

  for (let i = 0; i < count; i++) {
    const phase = ((i * freq) * invSr) % 1;
    const modPhase = ((i * modFreq) * invSr) % 1;
    const modVal = Math.sin(modPhase * twoPi);

    let pmNorm = phase + modVal * pmDepth;
    pmNorm -= Math.floor(pmNorm);

    data[i] = Math.sin(pmNorm * twoPi) * 0.5;
  }

  const elapsed = (performance.now() - t0).toFixed(2);
  const activeCount = optCheckboxes.filter((c) => c.checked).length;

  statusEl.textContent = usePureBuffer
    ? `Pure Repeating Buffer: ${count.toLocaleString()} samples (${periodMs.toFixed(2)} ms @ ${sr} Hz) rendered in ${elapsed} ms\nCarrier: ${freq} Hz | Modulator: ${modFreq.toFixed(1)} Hz | PM Depth: ${pmDepth.toFixed(2)} cycles`
    : `Per-Sample Mode (${activeCount}/${optCheckboxes.length} artifact-capable optimizations active)\nCarrier: ${freq} Hz | Modulator: ${modFreq.toFixed(1)} Hz | PM Depth: ${pmDepth.toFixed(2)} cycles`;

  if (isPlaying && usePureBuffer && ctx && ctx.state === 'running') {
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
      await ctx.audioWorklet.addModule('./worklet.js');
      workletReady = true;
      renderRepeatingBuffer();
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
  stopBufferSource();
  disconnectWorklet();
  if (!isPlaying || !ctx || ctx.state !== 'running') return;
  if (usePureBuffer) startBufferLoop();
  else startWorklet();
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
  }
}

methodToggleBtn.addEventListener('click', async () => {
  usePureBuffer = !usePureBuffer;
  syncCheckboxState();
  if (!usePureBuffer) {
    const ok = await ensureAudio();
    if (!ok) return;
  }
  renderRepeatingBuffer();
  applyActiveAudioState();
});

for (const cb of optCheckboxes) {
  cb.addEventListener('change', () => {
    if (workletNode) {
      workletNode.port.postMessage({ opts: getSelectedOpts() });
    }
    renderRepeatingBuffer();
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
  const d = parseFloat(pmDepthSlider.value);
  document.getElementById('freqVal').textContent = f;
  document.getElementById('modFreqVal').textContent = m.toFixed(1);
  document.getElementById('pmDepthVal').textContent = d.toFixed(2);

  if (workletNode && ctx) {
    workletNode.port.postMessage({ freq: f, modFreq: m, pmDepth: d });
    if (getSelectedOpts().audioParam) {
      workletNode.parameters.get('freq').setTargetAtTime(f, ctx.currentTime, 0.01);
      workletNode.parameters.get('modFreq').setTargetAtTime(m, ctx.currentTime, 0.01);
      workletNode.parameters.get('pmDepth').setTargetAtTime(d, ctx.currentTime, 0.01);
    }
  }
  renderRepeatingBuffer();
}

freqSlider.addEventListener('input', onParamInput);
modFreqSlider.addEventListener('input', onParamInput);
pmDepthSlider.addEventListener('input', onParamInput);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

syncCheckboxState();
renderRepeatingBuffer();
