import { describe, expect, it, vi } from 'vitest'
import { findScenario } from '../engine/scenarios'
import { Simulator } from '../engine/simulator'
import { applyCommand, buildStatus, newRoomCode, normalizeRoomCode, parseCommand } from './protocol'

function makeSim(difficulty: 'simple' | 'advanced', scenarioId = 'bls-aed') {
  const sim = new Simulator({ random: () => 0.5 })
  sim.setDifficulty(difficulty)
  sim.loadScenario(findScenario(scenarioId)!)
  return sim
}

const ctx = () => ({ setDifficulty: vi.fn(), openDebrief: vi.fn() })

describe('Instructor remote protocol', () => {
  it('rejects malformed or hostile commands', () => {
    expect(parseCommand(null)).toBeNull()
    expect(parseCommand('start')).toBeNull()
    expect(parseCommand({ t: 'nope' })).toBeNull()
    expect(parseCommand({ t: 'rhythm', rhythm: '__proto__', pulse: true })).toBeNull()
    expect(parseCommand({ t: 'rhythm', rhythm: 'toString', pulse: true })).toBeNull()
    expect(parseCommand({ t: 'load', scenarioId: 'missing' })).toBeNull()
    expect(parseCommand({ t: 'speed', x: 100 })).toBeNull()
    expect(parseCommand({ t: 'vitals', vitals: { hacked: 5 } })).toBeNull()
    expect(parseCommand({ t: 'difficulty', d: 'expert' })).toBeNull()
  })

  it('clamps numbers into safe ranges', () => {
    expect(parseCommand({ t: 'rhythm', rhythm: 'NSR', pulse: true, rate: 9999 })).toEqual({ t: 'rhythm', rhythm: 'NSR', pulse: true, rate: 250 })
    expect(parseCommand({ t: 'vitals', vitals: { spo2: 10, systolic: 120.4, extra: 1 } })).toEqual({ t: 'vitals', vitals: { spo2: 50, systolic: 120 } })
  })

  it('drives the trainee simulation', () => {
    const sim = makeSim('advanced', 'witnessed-vf')
    const c = ctx()
    applyCommand(sim, parseCommand({ t: 'start' })!, c)
    expect(sim.running).toBe(true)
    applyCommand(sim, parseCommand({ t: 'rhythm', rhythm: 'VF_COARSE', pulse: true })!, c)
    expect(sim.patient.rhythm).toBe('VF_COARSE')
    expect(sim.patient.hasPulse).toBe(false)
    applyCommand(sim, parseCommand({ t: 'rosc' })!, c)
    expect(sim.patient.hasPulse).toBe(true)
    applyCommand(sim, parseCommand({ t: 'vitals', vitals: { systolic: 90 } })!, c)
    expect(sim.patient.systolic).toBe(90)
    applyCommand(sim, parseCommand({ t: 'debrief' })!, c)
    expect(c.openDebrief).toHaveBeenCalledOnce()
    applyCommand(sim, parseCommand({ t: 'difficulty', d: 'simple' })!, c)
    expect(c.setDifficulty).toHaveBeenCalledWith('simple')
    applyCommand(sim, parseCommand({ t: 'pause' })!, c)
    expect(sim.running).toBe(false)
  })

  it('keeps simple mode to BLS controls', () => {
    const sim = makeSim('simple')
    applyCommand(sim, { t: 'rhythm', rhythm: 'SVT', pulse: true }, ctx())
    expect(sim.patient.rhythm).not.toBe('SVT')
    applyCommand(sim, { t: 'load', scenarioId: 'unstable-svt' }, ctx())
    expect(sim.getSnapshot().scenarioId).toBe('bls-aed')
    applyCommand(sim, { t: 'load', scenarioId: null }, ctx())
    expect(sim.getSnapshot().scenarioId).toBe('bls-aed')
  })

  it('sends status the instructor can read, as plain JSON', () => {
    const sim = makeSim('simple')
    sim.start()
    sim.step(5)
    const st = buildStatus(sim)
    expect(JSON.parse(JSON.stringify(st))).toEqual(st)
    expect(st.truth.hasPulse).toBe(false)
    expect(st.scenarioId).toBe('bls-aed')
    expect(st.log.length).toBeGreaterThan(0)
    expect(st.log.length).toBeLessThanOrEqual(30)
  })

  it('makes 6 digit room codes and reads typed ones', () => {
    expect(newRoomCode(() => 0)).toBe('000000')
    expect(newRoomCode(() => 0.999999)).toMatch(/^\d{6}$/)
    expect(normalizeRoomCode(' 123 456 ')).toBe('123456')
    expect(normalizeRoomCode('12345')).toBeNull()
  })
})
