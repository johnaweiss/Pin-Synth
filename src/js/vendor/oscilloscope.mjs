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

  drawWindow (ctx, x0, y0, width, height, from, count, range = 1, data = this.timeDomain, offset = 0, span = count - 1, lineWidthMultiplier = 1) {
    const float = data instanceof Float32Array
    const scale = scopePixelRatio(ctx), step = (width - 1) / Math.max(1, span)
    const half = height / 2, lineWidth = 1.5 * scale * lineWidthMultiplier, gain = (half - Math.max(2 * scale, lineWidth / 2)) / range
    // Skip records at a fixed integer stride; retain the real final sample.
    // The stride accounts for that endpoint so the width cap is never exceeded.
    const limit = Math.max(1, Math.floor(width))
    const stride = Math.max(1, Math.ceil((count - 1) / Math.max(1, limit - 1)))
    const y = i => float ? y0 + half - data[from + i] * gain : y0 + height * (.5 + (data[from + i] / 256 - .5) / range)
    ctx.lineWidth = lineWidth; ctx.lineCap = 'round'; ctx.lineJoin = count > width ? 'bevel' : 'round'
    ctx.beginPath()
    ctx.moveTo(x0 - offset * step, y(0))
    if (limit > 1) {
      for (let i = stride; i < count - 1; i += stride) ctx.lineTo(x0 + (i - offset) * step, y(i))
      if (count > 1) ctx.lineTo(x0 + (count - 1 - offset) * step, y(count - 1))
    }
    ctx.stroke()
  }
  // Independent trigger, using this instance's own sample history.
  window (rate, ms, edge) {
    return mathiasWindow(this.timeDomain, rate, ms, edge)
  }
  resize (length) {
    if (this.timeDomain.length === length) return
    this.analyser.fftSize = length
    this.timeDomain = new Float32Array(length)
  }
}
export function mathiasWindow (data, rate, ms, edge) {
  const reserve = edge === 'free' ? 0 : Math.min(Math.floor(data.length / 4), Math.max(1, Math.round(rate * .03)))
  const count = Math.max(2, Math.min(data.length - reserve, Math.round(rate * ms / 1000)))
  const end = data.length - count
  if (edge === 'free') return { from: end, count, triggered: true, method: 'free' }
  let flat = true
  for (let j = end + 1; j < data.length; j++) if (data[j] !== data[end]) { flat = false; break }
  if (flat) return { from: end, count, triggered: false, method: 'flat' }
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
  if (fallback < 0) return { from: end, count, triggered: false, method: 'unlocked' }
  const middle = low + (high - low) / 2, band = (high - low) * .35
  const sign = edge === 'falling' ? -1 : 1
  let midpoint = -1, chosen = -1, pending = -1, armed = false
  for (let j = begin; j < data.length; j++) {
    const a = sign * (data[j - 1] - middle), b = sign * (data[j] - middle)
    if (a <= -band) armed = true
    if (j <= end && a <= 0 && b > 0) {
      midpoint = j
      pending = armed ? j : -1
    }
    if (b <= 0) pending = -1
    if (pending >= 0 && b >= band) {
      chosen = pending
      pending = -1
      armed = false
    }
    if (j >= end && pending < 0) break
  }
  const i = chosen < 0 ? midpoint : chosen
  if (i < 0) return { from: fallback, count, triggered: true, method: 'slope' }
  const offset = Math.max(0, Math.min(1, (middle - data[i - 1]) / (data[i] - data[i - 1])))
  return { from: i - 1, count: count + 1, span: count - 1, offset, triggered: true, method: chosen < 0 ? 'midpoint' : 'qualified', level: middle }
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
  resize (ms) {
    const rate = this.audio.sampleRate, n = Math.max(2, Math.ceil(rate * ms / 1000))
    const fft = Math.min(32768, 2 ** Math.ceil(Math.log2(Math.max(512, n + Math.max(n, Math.ceil(rate * .03))))))
    for (const library of this.libraries) library.resize(fft)
  }
  clear (ctx) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height) }
  drawTrace (ctx, data, window, range, lineWidthMultiplier = 1) {
    this.libraries[0].drawWindow(ctx, 0, 0, ctx.canvas.width, ctx.canvas.height, window.from, window.count, range, data, window.offset, window.span, lineWidthMultiplier)
  }
  render (ctx, { ms, edge, independent, triggerChannel, range, colors, lineWidthMultiplier = 1, captured = false }) {
    this.resize(ms)
    const rate = this.audio.sampleRate, libraries = this.libraries
    if (!captured) for (const library of libraries) library.read()
    const linked = independent || edge === 'free' ? null : (libraries[triggerChannel] || libraries[0]).window(rate, ms, edge)
    const windows = [], fresh = [], ranges = []
    this.clear(ctx)
    for (let c = 0; c < 2; c++) {
      const library = libraries[c], window = linked || library.window(rate, ms, edge), data = library.timeDomain
      fresh[c] = window.triggered
      const gain = mathiasRange(data, window, range)
      windows[c] = window; ranges[c] = gain; ctx.strokeStyle = colors[c]
      library.drawWindow(ctx, 0, 0, ctx.canvas.width, ctx.canvas.height, window.from, window.count, gain, data, window.offset, window.span, lineWidthMultiplier)
    }
    return { windows, fresh, ranges, fftSize: libraries[0].timeDomain.length, trace: windows[0].count>ctx.canvas.width?'Reduced samples':'All samples' }
  }
  dispose () {
    try { this.source.disconnect(this.splitter, this.output) } catch {}
    try { this.splitter.disconnect() } catch {}
    this.libraries = []; this.splitter = null
  }
}
