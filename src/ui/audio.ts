import type { Simulator } from '../engine/simulator'

/**
 * Monitor sounds: QRS beep, alarm tones, CPR metronome and AED voice prompts.
 * Browsers only allow audio after a user gesture, so `unlock()` is called on
 * the first click.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null
  enabled = true
  qrsBeep = true
  voice = true
  metronomeBpm = 0
  private metronomeTimer: ReturnType<typeof setInterval> | null = null
  private alarmTimer: ReturnType<typeof setInterval> | null = null
  private listeners = new Set<() => void>()
  private readonly sim: Simulator

  constructor(sim: Simulator) {
    this.sim = sim
    sim.onBeat(({ perfused }) => {
      if (this.qrsBeep && sim.running) this.tone(perfused ? 880 : 660, 0.05, 0.08)
    })
    sim.onPrompt((text) => this.say(text))
    sim.onShock(() => this.tone(140, 0.25, 0.3, 'square'))
    this.alarmTimer = setInterval(() => this.alarmTick(), 1500)
  }

  onChange(cb: () => void) {
    this.listeners.add(cb)
    return () => {
      this.listeners.delete(cb)
    }
  }
  private changed() {
    this.listeners.forEach((l) => l())
  }

  unlock() {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext()
      } catch {
        return
      }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
  }

  setEnabled(on: boolean) {
    this.enabled = on
    if (!on) window.speechSynthesis?.cancel()
    this.changed()
  }
  setQrsBeep(on: boolean) {
    this.qrsBeep = on
    this.changed()
  }
  setVoice(on: boolean) {
    this.voice = on
    this.changed()
  }

  setMetronome(bpm: number) {
    this.metronomeBpm = bpm
    if (this.metronomeTimer) clearInterval(this.metronomeTimer)
    this.metronomeTimer = null
    if (bpm > 0) {
      this.metronomeTimer = setInterval(() => {
        if (this.sim.running) this.tone(1200, 0.02, 0.12, 'square')
      }, 60000 / bpm)
    }
    this.changed()
  }

  tone(freq: number, dur: number, gain = 0.1, type: OscillatorType = 'sine') {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return
    const t = this.ctx.currentTime
    const osc = this.ctx.createOscillator()
    const g = this.ctx.createGain()
    osc.type = type
    osc.frequency.value = freq
    g.gain.setValueAtTime(gain, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    osc.connect(g).connect(this.ctx.destination)
    osc.start(t)
    osc.stop(t + dur + 0.02)
  }

  say(text: string) {
    if (!this.enabled || !this.voice || typeof window === 'undefined' || !window.speechSynthesis) return
    window.speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(text)
    u.rate = 1.05
    window.speechSynthesis.speak(u)
  }

  private alarmTick() {
    if (!this.sim.running) return
    const snap = this.sim.getSnapshot()
    if (snap.alarmsSilencedFor > 0) return
    const high = snap.alarms.some((a) => a.level === 'high')
    const medium = snap.alarms.some((a) => a.level === 'medium')
    if (high) {
      ;[0, 0.18, 0.36].forEach((d) => setTimeout(() => this.tone(988, 0.12, 0.07, 'triangle'), d * 1000))
    } else if (medium) {
      this.tone(740, 0.2, 0.05, 'triangle')
    }
  }

  dispose() {
    if (this.alarmTimer) clearInterval(this.alarmTimer)
    if (this.metronomeTimer) clearInterval(this.metronomeTimer)
  }
}
