import { describe, expect, it } from 'vitest'
import { Simulator } from '../engine/simulator'
import { HardwareHub } from './hub'
import { encodeCommand, parseDeviceLine } from './protocol'
import { VirtualManikin } from './virtual'

describe('serial protocol', () => {
  it('parses long and short forms', () => {
    expect(parseDeviceLine('{"type":"compression","depthMm":54,"recoil":false}')).toEqual({
      type: 'compression', depthMm: 54, recoilComplete: false, handPositionOk: undefined,
    })
    expect(parseDeviceLine('{"t":"c","d":51,"r":1}')).toMatchObject({ type: 'compression', depthMm: 51, recoilComplete: true })
    expect(parseDeviceLine('{"t":"v","v":480}')).toEqual({ type: 'ventilation', volumeMl: 480 })
    expect(parseDeviceLine('{"t":"p","a":0}')).toEqual({ type: 'pads', attached: false })
    expect(parseDeviceLine('{"t":"b","b":"shock"}')).toEqual({ type: 'button', button: 'shock' })
    expect(parseDeviceLine('{"t":"b","b":"explode"}')).toBeNull()
    expect(parseDeviceLine('# comment')).toBeNull()
    expect(parseDeviceLine('garbage')).toMatchObject({ type: 'log' })
  })

  it('encodes commands as JSON lines', () => {
    expect(encodeCommand({ type: 'prompt', text: 'Hi' })).toBe('{"type":"prompt","text":"Hi"}\n')
  })
})

describe('HardwareHub', () => {
  it('routes manikin events into the simulator', async () => {
    const sim = new Simulator()
    sim.loadScenario(null)
    sim.running = true
    const hub = new HardwareHub(sim)
    const m = new VirtualManikin()
    hub.register(m)
    await m.connect()
    m.compress(55)
    m.ventilate(500)
    m.setPads(true)
    expect(sim.cpr.compressions).toHaveLength(1)
    expect(sim.cpr.ventilations).toHaveLength(1)
    expect(sim.connections.pads).toBe(true)
  })
})
