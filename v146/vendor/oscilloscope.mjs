import { scopePixelRatio } from '../scope-canvas.mjs'

export default class Oscilloscope {
  constructor (source, options = {}) {
    if (!(source instanceof window.AudioNode)) {
      throw new Error('Oscilloscope source must be an AudioNode')
    }

    if (source instanceof window.AnalyserNode) {
      this.analyser = source
    } else {
      this.analyser = source.context.createAnalyser()
      source.connect(this.analyser)
    }

    if (options.fftSize) { this.analyser.fftSize = options.fftSize }
    this.timeDomain = options.timeDomain ?? new Uint8Array(this.analyser.fftSize)
    this.drawRequest = 0
  }

  // begin default signal animation
  animate (ctx, x0, y0, width, height) {
    if (this.drawRequest) {
      throw new Error('Oscilloscope animation is already running')
    }
    this.ctx = ctx
    const drawLoop = () => {
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
      this.draw(ctx, x0, y0, width, height)
      this.drawRequest = window.requestAnimationFrame(drawLoop)
    }
    drawLoop()
  }

  // stop default signal animation
  stop () {
    if (this.drawRequest) {
      window.cancelAnimationFrame(this.drawRequest)
      this.drawRequest = 0
      this.ctx.clearRect(0, 0, this.ctx.canvas.width, this.ctx.canvas.height)
    }
  }

  // draw signal
  draw (ctx, x0 = 0, y0 = 0, width = ctx.canvas.width - x0, height = ctx.canvas.height - y0) {
    this.read()
    this.drawWindow(ctx, x0, y0, width, height, 0, this.timeDomain.length, 1)
  }

  // Pin Synth extension: retain the original drawing loop with an optional Float32 buffer,
  // trigger window and display gain. The upstream draw/animate API is retained.
  read () {
    if (this.timeDomain instanceof Float32Array) this.analyser.getFloatTimeDomainData(this.timeDomain)
    else this.analyser.getByteTimeDomainData(this.timeDomain)
  }

  drawWindow (ctx, x0, y0, width, height, from, count, range = 1, data = this.timeDomain) {
    const float = data instanceof Float32Array
    const scale = scopePixelRatio(ctx), step = (width - 1) / Math.max(1, count - 1)
    const half = height / 2, gain = (half - 2 * scale) / range
    // Restore Mathiasvr's native alternate-record loop for dense data.
    // At sample-resolved zoom retain every Float32 sample, without invented
    // interpolation, clipping or byte quantization. The endpoint is real.
    const stride = float && count <= 2 * width ? 1 : 2
    const y = i => float ? y0 + half - data[from + i] * gain : y0 + height * (.5 + (data[from + i] / 256 - .5) / range)
    ctx.lineWidth = 1.5 * scale; ctx.lineCap = 'round'; ctx.lineJoin = count > 2 * width ? 'bevel' : 'round'
    ctx.beginPath()
    for (let i = 0; i < count; i += stride) {
      const x = x0 + i * step
      if (i === 0) ctx.moveTo(x, y(i)); else ctx.lineTo(x, y(i))
    }
    if ((count - 1) % stride) ctx.lineTo(x0 + width - 1, y(count - 1))
    ctx.stroke()
  }
  // Independent trigger and hold, using this instance's own sample history.
  window (rate, ms, edge) {
    return mathiasWindow(this.timeDomain, rate, ms, edge)
  }
  resize (length) {
    if (this.timeDomain.length === length) return
    this.analyser.fftSize = length
    this.timeDomain = new Float32Array(length)
    this.forget()
  }
  forget () { this.held = null; this.savedWindow = null }
  capture (window, edge) {
    if (edge === 'free') { if (this.held) this.forget(); return [this.timeDomain, window] }
    if (window.triggered || !this.savedWindow?.triggered || this.savedWindow.count !== window.count) {
      if (this.held?.length !== window.count) this.held = new Float32Array(window.count)
      this.held.set(this.timeDomain.subarray(window.from, window.from + window.count))
      this.savedWindow = { from: 0, count: window.count, triggered: window.triggered }
    }
    return [this.held, this.savedWindow]
  }
}
// Preserve the same bounded time window and adaptive trigger conditions,
// implemented here in the library, without a dependency on another scope.
export function mathiasWindow (data, rate, ms, edge) {
  const reserve = edge === 'free' ? 0 : Math.min(Math.floor(data.length / 4), Math.max(1, Math.round(rate * .03)))
  const count = Math.max(2, Math.min(data.length - reserve, Math.round(rate * ms / 1000)))
  const end = data.length - count
  if (edge === 'free') return { from: end, count, triggered: true }
  const begin = Math.max(1, end - Math.max(count, Math.round(rate * .03)))
  let low = Infinity, high = -Infinity, fallback = -1, strongest = 0
  for (let i = begin; i <= end; i++) {
    const a = data[i - 1], b = data[i]
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue
    if (a < low) low = a
    if (b < low) low = b
    if (a > high) high = a
    if (b > high) high = b
    const delta = edge === 'falling' ? a - b : b - a
    if (delta > 0 && delta >= strongest) { strongest = delta; fallback = i }
  }
  if (fallback < 0) return { from: end, count, triggered: false }
  const threshold = low + (high - low) / 2
  for (let i = end; i >= begin; i--) {
    const a = data[i - 1], b = data[i]
    if (edge === 'falling' ? a >= threshold && b < threshold : a <= threshold && b > threshold)
      return { from: i, count, triggered: true }
  }
  return { from: fallback, count, triggered: true }
}
export function mathiasRange (data, window, setting = 'auto') {
  if (setting !== 'auto') return Math.max(.001, Number(setting) || 1)
  let peak = 0
  for (let i = window.from; i < window.from + window.count; i++) {
    const amplitude = Math.abs(data[i]); if (amplitude > peak) peak = amplitude
  }
  return peak > 1e-12 ? peak : 1
}
// Stereo option integration of the restored library. Independent analysers,
// per-instance native read path, trigger state and library drawWindow calls.
export class MathiasScope {
  constructor (audio, source, output) {
    this.audio = audio; this.source = source; this.output = output
    this.splitter = audio.createChannelSplitter(2); this.libraries = []
    try {
      source.connect(this.splitter, output)
      for (let channel = 0; channel < 2; channel++) {
        const analyser = audio.createAnalyser()
        this.splitter.connect(analyser, channel)
        this.libraries.push(new Oscilloscope(analyser, { timeDomain: new Float32Array(analyser.fftSize) }))
      }
    } catch (error) { this.dispose(); throw error }
  }
  get analysers () { return this.libraries.map(l => l.analyser) }
  get buffers () { return this.libraries.map(l => l.timeDomain) }
  get heldBuffers () { return this.libraries.filter(l => l.held).map(l => l.held) }
  get heldWindows () { return this.libraries.filter(l => l.savedWindow).map(l => l.savedWindow) }
  resize (ms) {
    const rate = this.audio.sampleRate, n = Math.max(2, Math.ceil(rate * ms / 1000))
    const fft = Math.min(32768, 2 ** Math.ceil(Math.log2(Math.max(512, n + Math.max(n, Math.ceil(rate * .03))))))
    for (const library of this.libraries) library.resize(fft)
  }
  clearHold () { for (const library of this.libraries) library.forget() }
  clear (ctx) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height) }
  drawTrace (ctx, data, window, range) {
    this.libraries[0].drawWindow(ctx, 0, 0, ctx.canvas.width, ctx.canvas.height, window.from, window.count, range, data)
  }
  render (ctx, { ms, edge, independent, triggerChannel, range, colors }) {
    this.resize(ms)
    const rate = this.audio.sampleRate, libraries = this.libraries
    for (const library of libraries) library.read()
    const linked = independent || edge === 'free' ? null : (libraries[triggerChannel] || libraries[0]).window(rate, ms, edge)
    const windows = [], fresh = [], ranges = []
    this.clear(ctx)
    for (let c = 0; c < 2; c++) {
      const library = libraries[c], candidate = linked || library.window(rate, ms, edge)
      fresh[c] = candidate.triggered
      const [data, window] = library.capture(candidate, edge)
      const gain = mathiasRange(data, window, range)
      windows[c] = window; ranges[c] = gain; ctx.strokeStyle = colors[c]
      library.drawWindow(ctx, 0, 0, ctx.canvas.width, ctx.canvas.height, window.from, window.count, gain, data)
    }
    return { windows, fresh, ranges, fftSize: libraries[0].timeDomain.length, trace: windows[0].count>2*ctx.canvas.width?'Alternate samples':'All samples' }
  }
  dispose () {
    try { this.source.disconnect(this.splitter, this.output) } catch {}
    try { this.splitter.disconnect() } catch {}
    this.clearHold(); this.libraries = []; this.splitter = null
  }
}
