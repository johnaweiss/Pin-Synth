const VOICE_COUNT = 10;
const Q_LEN = 1024;
const LUT_BYTES = (Q_LEN + 1) * 4;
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
  renderWorker = new Worker('./buffer-worker.js?v=15');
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