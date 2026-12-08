import { drawDenseScopeTrace } from '../output-scope.mjs'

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
    this.timeDomain = new Uint8Array(this.analyser.fftSize)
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

  drawWindow (ctx, x0, y0, width, height, from, count, range = 1) {
    const float = this.timeDomain instanceof Float32Array
    if (float && count > 2 * width) {
      drawDenseScopeTrace(ctx, this.timeDomain, from, count, range, x0, y0, width, height)
      return
    }
    const step = (width - 1) / Math.max(1, count - 1)

    ctx.beginPath()
    // Upstream skips alternate records; use every sample for short float windows.
    for (let i = 0; i < count; i += float ? 1 : 2) {
      const percent = float ? .5 - this.timeDomain[from + i] * (.5 - 2 / height) / range : .5 + (this.timeDomain[from + i] / 256 - .5) / range
      const x = x0 + (i * step)
      const y = y0 + (height * percent)
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y)
    }

    ctx.stroke()
  }
}
