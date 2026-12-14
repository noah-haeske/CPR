import type { HardwareCommand, HardwareEvent } from './types'

/**
 * CPR Trainer serial protocol v1: newline-delimited JSON, 115200 baud.
 * See docs/HARDWARE.md for the full description.
 *
 * Device → app (one object per line):
 *   {"type":"compression","depthMm":54,"recoil":true}
 *   {"type":"ventilation","volumeMl":480}
 *   {"type":"pads","attached":true}
 *   {"type":"button","button":"shock"}      // shock | analyze | charge | disarm
 *   {"type":"hello","device":"My manikin","protocol":1}
 *
 * Short keys are accepted for small microcontrollers:
 *   {"t":"c","d":54,"r":1}  {"t":"v","v":480}  {"t":"p","a":1}  {"t":"b","b":"shock"}
 *
 * App → device:
 *   {"type":"prompt","text":"Analyzing heart rhythm..."}
 *   {"type":"state","mode":"aed","charged":false,"charging":false,"aedPhase":"cpr","energyJ":150}
 *   {"type":"shock","energyJ":200}
 */

const BUTTONS = new Set(['shock', 'analyze', 'charge', 'disarm'])

export function parseDeviceLine(line: string): HardwareEvent | null {
  const trimmed = line.trim()
  if (!trimmed || trimmed.startsWith('#')) return null
  let o: Record<string, unknown>
  try {
    o = JSON.parse(trimmed)
  } catch {
    return { type: 'log', message: `Unparsed: ${trimmed.slice(0, 80)}` }
  }
  const type = (o.type ?? o.t) as string | undefined
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v))
  const bool = (v: unknown, dflt: boolean) => (v === undefined ? dflt : v === true || v === 1 || v === '1' || v === 'true')
  switch (type) {
    case 'compression':
    case 'c': {
      const depthMm = num(o.depthMm ?? o.d)
      if (!Number.isFinite(depthMm)) return null
      return { type: 'compression', depthMm, recoilComplete: bool(o.recoil ?? o.r, true), handPositionOk: o.hand === undefined && o.h === undefined ? undefined : bool(o.hand ?? o.h, true) }
    }
    case 'ventilation':
    case 'v': {
      const volumeMl = num(o.volumeMl ?? o.v)
      if (!Number.isFinite(volumeMl)) return null
      return { type: 'ventilation', volumeMl }
    }
    case 'pads':
    case 'p':
      return { type: 'pads', attached: bool(o.attached ?? o.a, true) }
    case 'button':
    case 'b': {
      const button = String(o.button ?? o.b)
      return BUTTONS.has(button) ? { type: 'button', button: button as 'shock' } : null
    }
    case 'hello':
      return { type: 'log', message: `Device: ${String(o.device ?? 'unknown')} (protocol ${String(o.protocol ?? '?')})` }
    case 'log':
      return { type: 'log', message: String(o.message ?? o.m ?? '') }
    default:
      return null
  }
}

export function encodeCommand(cmd: HardwareCommand): string {
  return JSON.stringify(cmd) + '\n'
}
