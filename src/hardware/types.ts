/**
 * Hardware abstraction layer.
 *
 * Every physical (or virtual) training device talks to the simulator through
 * a HardwareAdapter. A feedback CPR manikin reports compressions and
 * ventilations; an AED trainer reports pads and button presses and receives
 * voice prompts. The simulator never knows whether an event came from the
 * on-screen virtual device, a USB/serial device or (later) Bluetooth.
 */

export type HardwareEvent =
  /** One chest compression, reported when the chest is released. */
  | { type: 'compression'; depthMm: number; recoilComplete: boolean; handPositionOk?: boolean }
  /** One ventilation (bag-valve-mask or mouth-to-mouth). */
  | { type: 'ventilation'; volumeMl: number }
  /** Defibrillation pads placed on / removed from the manikin. */
  | { type: 'pads'; attached: boolean }
  /** Buttons on an AED/defibrillator trainer. */
  | { type: 'button'; button: 'shock' | 'analyze' | 'charge' | 'disarm' }
  /** Free-text diagnostic message from the device. */
  | { type: 'log'; message: string }

export type HardwareCommand =
  /** Spoken / displayed prompt (AED voice prompts). */
  | { type: 'prompt'; text: string }
  /** Current defibrillator state so a trainer can light its buttons. */
  | { type: 'state'; mode: string; charged: boolean; charging: boolean; aedPhase: string; energyJ: number }
  /** A shock was delivered (the trainer can click / flash). */
  | { type: 'shock'; energyJ: number }

export type HardwareCapability = 'compressions' | 'ventilations' | 'pads' | 'buttons' | 'prompts'

export type AdapterStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

export interface HardwareAdapter {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly capabilities: HardwareCapability[]
  readonly status: AdapterStatus
  readonly statusMessage?: string
  /** False if the browser cannot use this transport (e.g. no Web Serial). */
  isSupported(): boolean
  connect(): Promise<void>
  disconnect(): Promise<void>
  onEvent(cb: (e: HardwareEvent) => void): () => void
  onStatus(cb: (s: AdapterStatus) => void): () => void
  /** Send a command to the device, if it accepts any. */
  send?(cmd: HardwareCommand): void
}

/** Shared listener plumbing for adapters. */
export abstract class BaseAdapter implements HardwareAdapter {
  abstract readonly id: string
  abstract readonly name: string
  abstract readonly description: string
  abstract readonly capabilities: HardwareCapability[]
  status: AdapterStatus = 'disconnected'
  statusMessage?: string
  private eventListeners = new Set<(e: HardwareEvent) => void>()
  private statusListeners = new Set<(s: AdapterStatus) => void>()

  isSupported() {
    return true
  }
  abstract connect(): Promise<void>
  abstract disconnect(): Promise<void>

  onEvent(cb: (e: HardwareEvent) => void) {
    this.eventListeners.add(cb)
    return () => this.eventListeners.delete(cb)
  }
  onStatus(cb: (s: AdapterStatus) => void) {
    this.statusListeners.add(cb)
    return () => this.statusListeners.delete(cb)
  }
  protected emit(e: HardwareEvent) {
    this.eventListeners.forEach((l) => l(e))
  }
  protected setStatus(s: AdapterStatus, message?: string) {
    this.status = s
    this.statusMessage = message
    this.statusListeners.forEach((l) => l(s))
  }
}
