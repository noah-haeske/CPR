/**
 * Fixed-window sample buffer for one waveform. The monitor draws it as a
 * sweeping trace: samples are written left to right and wrap around, the way
 * a real monitor erases and redraws its screen.
 */
export class WaveChannel {
  readonly rate: number
  readonly windowSeconds: number
  readonly buffer: Float32Array
  /** Total samples ever written. The write head is total % buffer.length. */
  total = 0
  /** Simulation time of the next sample to generate. */
  nextT = 0

  constructor(rate: number, windowSeconds: number) {
    this.rate = rate
    this.windowSeconds = windowSeconds
    this.buffer = new Float32Array(Math.round(rate * windowSeconds)).fill(Number.NaN)
  }

  push(v: number) {
    this.buffer[this.total % this.buffer.length] = v
    this.total++
  }

  get writeIndex() {
    return this.total % this.buffer.length
  }

  reset(t = 0) {
    this.buffer.fill(Number.NaN)
    this.total = 0
    this.nextT = t
  }

  /** Generate samples up to time `until` using `sample(t)`. */
  fill(until: number, sample: (t: number) => number) {
    const step = 1 / this.rate
    while (this.nextT <= until) {
      this.push(sample(this.nextT))
      this.nextT += step
    }
  }
}
