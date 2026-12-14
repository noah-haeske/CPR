import type { Simulator } from '../engine/simulator'
import type { HardwareAdapter, HardwareEvent } from './types'

/**
 * Connects hardware adapters to the simulator: device events become rescuer
 * actions, and defibrillator prompts/state are sent back to devices.
 */
export class HardwareHub {
  readonly adapters: HardwareAdapter[] = []
  private readonly sim: Simulator
  private unsubs = new Map<string, () => void>()
  private lastStateKey = ''
  private listeners = new Set<() => void>()

  constructor(sim: Simulator) {
    this.sim = sim
    sim.onPrompt((text) => this.broadcast({ type: 'prompt', text }))
    sim.onShock((s) => this.broadcast({ type: 'shock', energyJ: s.energyJ }))
    sim.subscribe((snap) => {
      const d = snap.defib
      const key = `${d.mode}|${d.charged}|${d.charging}|${d.aedPhase}|${d.energyJ}`
      if (key === this.lastStateKey) return
      this.lastStateKey = key
      this.broadcast({ type: 'state', mode: d.mode, charged: d.charged, charging: d.charging, aedPhase: d.aedPhase, energyJ: d.energyJ })
    })
  }

  register(adapter: HardwareAdapter) {
    if (this.adapters.some((a) => a.id === adapter.id)) return
    this.adapters.push(adapter)
    const offEvent = adapter.onEvent((e) => this.handle(adapter, e))
    const offStatus = adapter.onStatus((s) => {
      if (s === 'connected') this.sim.addLog('connection', `Hardware connected: ${adapter.name}`)
      if (s === 'error') this.sim.addLog('connection', `Hardware error (${adapter.name}): ${adapter.statusMessage ?? ''}`, 'warn')
      this.listeners.forEach((l) => l())
    })
    this.unsubs.set(adapter.id, () => {
      offEvent()
      offStatus()
    })
  }

  onChange(cb: () => void) {
    this.listeners.add(cb)
    return () => {
      this.listeners.delete(cb)
    }
  }

  private broadcast(cmd: Parameters<NonNullable<HardwareAdapter['send']>>[0]) {
    for (const a of this.adapters) if (a.status === 'connected') a.send?.(cmd)
  }

  handle(source: HardwareAdapter, e: HardwareEvent) {
    const sim = this.sim
    // Rescuer actions only count while the scenario clock is running.
    if (!sim.running && (e.type === 'compression' || e.type === 'ventilation')) return
    switch (e.type) {
      case 'compression':
        sim.compress({ depthMm: e.depthMm, recoilComplete: e.recoilComplete, handPositionOk: e.handPositionOk })
        break
      case 'ventilation':
        sim.ventilate({ volumeMl: e.volumeMl })
        break
      case 'pads':
        sim.setConnection('pads', e.attached)
        break
      case 'button':
        if (e.button === 'shock') sim.pressShock()
        else if (e.button === 'analyze') sim.startAedAnalysis()
        else if (e.button === 'charge') sim.charge()
        else sim.disarm('Disarm pressed')
        break
      case 'log':
        sim.addLog('connection', `${source.name}: ${e.message}`)
        break
    }
  }
}
