import { BaseAdapter, type HardwareCapability, type HardwareCommand } from './types'

/**
 * On-screen CPR manikin. The UI calls `compress` / `ventilate`, exactly as a
 * real feedback manikin's firmware would report them.
 */
export class VirtualManikin extends BaseAdapter {
  readonly id = 'virtual-manikin'
  readonly name = 'Virtual CPR manikin'
  readonly description = 'On-screen manikin: drag down on the chest, tap the space bar, or use auto-CPR.'
  readonly capabilities: HardwareCapability[] = ['compressions', 'ventilations', 'pads']

  async connect() {
    this.setStatus('connected')
  }
  async disconnect() {
    this.setStatus('disconnected')
  }

  compress(depthMm: number, recoilComplete = true) {
    if (this.status !== 'connected') return
    this.emit({ type: 'compression', depthMm, recoilComplete, handPositionOk: true })
  }

  ventilate(volumeMl: number) {
    if (this.status !== 'connected') return
    this.emit({ type: 'ventilation', volumeMl })
  }

  setPads(attached: boolean) {
    if (this.status !== 'connected') return
    this.emit({ type: 'pads', attached })
  }
}

/**
 * Simulated compression source: performs CPR at a configurable rate and depth,
 * e.g. to stand in for a partner rescuer or a mechanical CPR device.
 */
export class AutoCpr {
  private timer: ReturnType<typeof setTimeout> | null = null
  rate = 110
  depthMm = 55
  recoil = true
  /** Random variation in depth (mm), to mimic a human. */
  variation = 4
  private readonly manikin: VirtualManikin
  private readonly speed: () => number

  constructor(manikin: VirtualManikin, speed: () => number = () => 1) {
    this.manikin = manikin
    this.speed = speed
  }

  get running() {
    return this.timer !== null
  }

  start() {
    if (this.timer) return
    const tick = () => {
      const d = this.depthMm + (Math.random() - 0.5) * 2 * this.variation
      this.manikin.compress(Math.max(0, d), this.recoil)
      this.timer = setTimeout(tick, (60000 / this.rate) / Math.max(0.25, this.speed()))
    }
    tick()
  }

  stop() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }
}

/** On-screen stand-in for an external AED trainer's buttons. */
export class VirtualAedTrainer extends BaseAdapter {
  readonly id = 'virtual-aed'
  readonly name = 'Virtual AED trainer'
  readonly description = 'Uses the on-screen Shock / Analyze buttons and voice prompts.'
  readonly capabilities: HardwareCapability[] = ['buttons', 'prompts', 'pads']
  lastPrompt = ''

  async connect() {
    this.setStatus('connected')
  }
  async disconnect() {
    this.setStatus('disconnected')
  }

  press(button: 'shock' | 'analyze' | 'charge' | 'disarm') {
    this.emit({ type: 'button', button })
  }

  send(cmd: HardwareCommand) {
    if (cmd.type === 'prompt') this.lastPrompt = cmd.text
  }
}
