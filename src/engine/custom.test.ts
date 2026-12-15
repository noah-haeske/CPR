import { describe, expect, it } from 'vitest'
import { blankCustomScenario, compileCustom, decodeCustom, encodeCustom, parseCustom, type CustomScenarioDef } from './custom'
import { Simulator } from './simulator'

function compress(sim: Simulator, seconds: number) {
  const dt = 60 / 110
  for (let t = 0; t < seconds; t += dt) {
    sim.compress({ depthMm: 55, recoilComplete: true })
    sim.step(dt)
  }
}

function shock(sim: Simulator) {
  sim.setConnection('pads', true)
  sim.setMode('manual')
  sim.selectEnergy(200)
  sim.charge()
  sim.step(8)
  sim.pressShock()
}

function vfThenPea(): CustomScenarioDef {
  const d = blankCustomScenario('ALS')
  d.start = { ...d.start, rhythm: 'NSR', pulse: true, rate: 90, systolic: 130, diastolic: 80, respRate: 16, etco2: 36, mode: 'monitor', monitorAttached: true }
  d.steps = [
    { trigger: { kind: 'time', seconds: 10 }, action: { kind: 'rhythm', rhythm: 'VF_COARSE', pulse: false }, label: 'Patient collapses' },
    { trigger: { kind: 'shock', n: 2 }, action: { kind: 'rhythm', rhythm: 'SINUS_BRADY', pulse: false, rate: 40 }, label: '' },
    { trigger: { kind: 'drug', drug: 'epinephrine', n: 1 }, action: { kind: 'rosc' }, label: 'Pulse back after epi' },
  ]
  d.shockRule = 'script'
  return d
}

describe('Custom scenarios', () => {
  it('runs a scripted timeline: VF at 0:10, PEA after the 2nd shock, ROSC after epinephrine', () => {
    const sim = new Simulator({ random: () => 0 }) // random 0 would make any unscripted shock succeed
    sim.setDifficulty('advanced')
    sim.loadScenario(compileCustom(vfThenPea()))
    sim.start()
    expect(sim.patient.hasPulse).toBe(true)
    sim.step(11)
    expect(sim.patient.rhythm).toBe('VF_COARSE')
    expect(sim.log.some((l) => l.message === 'Patient collapses')).toBe(true)

    compress(sim, 20)
    shock(sim)
    sim.step(3)
    expect(sim.getSnapshot().shocks).toHaveLength(1)
    expect(sim.patient.rhythm).toBe('VF_COARSE') // shock 1 does nothing under 'script'
    compress(sim, 20)
    shock(sim)
    sim.step(3)
    expect(sim.patient.rhythm).toBe('SINUS_BRADY')
    expect(sim.patient.hasPulse).toBe(false) // PEA
    expect(sim.getSnapshot().rhythmLabel).toMatch(/PEA/)

    sim.giveDrug('epinephrine')
    sim.step(1)
    expect(sim.patient.hasPulse).toBe(true)
    expect(sim.roscAt).not.toBeNull()
  })

  it('fires CPR-time steps once per run, and again after a reload', () => {
    const d = blankCustomScenario('BLS')
    d.steps = [{ trigger: { kind: 'cpr', seconds: 30 }, action: { kind: 'note' }, label: 'Bystander arrives' }]
    const sc = compileCustom(d)
    const sim = new Simulator({ random: () => 0.5 })
    sim.setDifficulty('simple')
    for (let run = 0; run < 2; run++) {
      sim.loadScenario(sc)
      sim.start()
      compress(sim, 45)
      expect(sim.log.filter((l) => l.message === 'Bystander arrives')).toHaveLength(1)
    }
  })

  it('survives a share link round trip and rejects junk', () => {
    const d = vfThenPea()
    const back = decodeCustom(encodeCustom(d))
    expect(back).toEqual(parseCustom(d))
    expect(back?.steps).toHaveLength(3)
    expect(decodeCustom('not-a-scenario')).toBeNull()
    expect(parseCustom({ start: { rhythm: 'NOPE' }, steps: [] })).toBeNull()
  })

  it('cleans untrusted input', () => {
    const d = parseCustom({
      id: '../../evil',
      title: 'x'.repeat(500),
      start: { rhythm: 'NSR', pulse: true, rate: 9999, systolic: -5, oxygenation: 7 },
      steps: [
        { trigger: { kind: 'time', seconds: -1 }, action: { kind: 'rhythm', rhythm: 'constructor' } },
        { trigger: { kind: 'shock', n: 1 }, action: { kind: 'vitals', systolic: 999, hacked: 1 } },
        { trigger: { kind: 'drug', drug: 'fentanyl', n: 1 }, action: { kind: 'rosc' } },
      ],
    })!
    expect(d.id).toMatch(/^custom-[a-z0-9]+$/)
    expect(d.title).toHaveLength(80)
    expect(d.start.rate).toBe(250)
    expect(d.start.systolic).toBe(0)
    expect(d.start.oxygenation).toBe(1)
    expect(d.steps).toEqual([{ trigger: { kind: 'shock', n: 1 }, action: { kind: 'vitals', systolic: 250 }, label: '', hidden: false }])
  })
})
