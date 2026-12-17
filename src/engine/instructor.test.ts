import { describe, expect, it } from 'vitest'
import { coachAdvice } from './coach'
import { findScenario } from './scenarios'
import { scoreRun } from './score'
import { Simulator, drugDose } from './simulator'
import type { CauseId } from './causes'

function seeded(seed = 1) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

function makeSim(scenarioId: string | null, opts: { cause?: CauseId; simple?: boolean } = {}) {
  const sim = new Simulator({ random: seeded() })
  if (opts.simple) sim.setDifficulty('simple')
  sim.loadScenario(scenarioId ? findScenario(scenarioId)! : null, { cause: opts.cause })
  sim.running = true
  return sim
}

function compress(sim: Simulator, n: number, depthMm = 55) {
  for (let i = 0; i < n; i++) {
    sim.compress({ depthMm, recoilComplete: true })
    sim.step(60 / 110)
  }
}

/** One 30:2 (or 15:2) cycle; `breaths` lets a test give too many. */
function cycle(sim: Simulator, compressions: number, breaths = 2, volumeMl = 500, depthMm = 55) {
  compress(sim, compressions, depthMm)
  for (let i = 0; i < breaths; i++) {
    sim.ventilate({ volumeMl })
    sim.step(1.5)
  }
}

const item = (sim: Simulator, id: string) => scoreRun(sim).items.find((i) => i.id === id)

describe('Bagging too fast (hyperventilation)', () => {
  it('passes correct 30:2 breathing', () => {
    const sim = makeSim('bls-aed')
    for (let i = 0; i < 5; i++) cycle(sim, 30)
    expect(sim.cpr.ventilations.every((v) => !v.tooFast)).toBe(true)
    expect(item(sim, 'breath-rate')?.status).toBe('pass')
  })

  it('counts off for extra breaths even when the volume is good', () => {
    const sim = makeSim('bls-aed')
    for (let i = 0; i < 5; i++) cycle(sim, 30, 5)
    expect(sim.getSnapshot().cpr.pctVentVolumeOk).toBe(100)
    expect(item(sim, 'breaths')?.status).toBe('pass')
    expect(item(sim, 'breath-rate')?.status).toBe('fail')
    expect(sim.log.some((l) => l.message.startsWith('Hyperventilation'))).toBe(true)
  })

  it('counts off for breaths after too few compressions', () => {
    const sim = makeSim('bls-aed')
    for (let i = 0; i < 8; i++) cycle(sim, 10)
    expect(item(sim, 'breath-rate')?.status).toBe('fail')
  })

  it('with an advanced airway, wants 1 breath every 6 s', () => {
    const fast = makeSim('pea-hypoxia')
    fast.setAdvancedAirway(true)
    for (let i = 0; i < 20; i++) {
      fast.compress({ depthMm: 55, recoilComplete: true })
      fast.ventilate({ volumeMl: 500 })
      fast.step(2)
    }
    expect(fast.cpr.ventilations.filter((v) => v.tooFast).length).toBeGreaterThan(15)
    expect(fast.getSnapshot().hyperventilating).toBe(true)

    const ok = makeSim('pea-hypoxia')
    ok.setAdvancedAirway(true)
    for (let i = 0; i < 10; i++) {
      ok.ventilate({ volumeMl: 500 })
      compress(ok, 11)
    }
    expect(ok.cpr.ventilations.some((v) => v.tooFast)).toBe(false)
  })
})

describe('Children and infants', () => {
  it('uses child targets and pediatric AED energy', () => {
    const sim = makeSim('bls-child-vf')
    expect(sim.cpr.targets).toMatchObject({ depthMinMm: 45, depthMaxMm: 55, ratio: 15 })
    sim.setConnection('pads', true)
    sim.step(6)
    expect(sim.defib.energyJ).toBe(50)
    sim.step(8)
    sim.pressShock()
    sim.step(3)
    expect(sim.roscAt).not.toBeNull()
  })

  it('scores infant depth and breath size against infant targets', () => {
    const sim = makeSim('bls-infant')
    // Adult-sized compressions and breaths are too much for an infant.
    for (let i = 0; i < 4; i++) cycle(sim, 15, 2, 500, 55)
    expect(item(sim, 'depth')?.status).toBe('fail')
    expect(sim.log.some((l) => l.message.includes('excessive volume'))).toBe(true)
  })

  it('brings an infant back with good CPR and small breaths at 15:2', () => {
    const sim = makeSim('bls-infant')
    for (let i = 0; i < 14 && sim.roscAt === null; i++) cycle(sim, 15, 2, 45, 40)
    expect(sim.roscAt).not.toBeNull()
    expect(item(sim, 'breath-rate')?.status).toBe('pass')
    expect(item(sim, 'depth')?.status).toBe('pass')
  })

  it('gives weight-based doses', () => {
    expect(drugDose('epinephrine', 'child', 25)).toBe('0.01 mg/kg = 0.25 mg IV/IO')
    expect(drugDose('amiodarone300', 'infant', 6)).toBe('5 mg/kg = 30 mg IV/IO')
    expect(drugDose('epinephrine')).toBe('1 mg IV/IO')
  })
})

describe('Overdose with a pulse but not breathing', () => {
  it('arrests without breaths', () => {
    const sim = makeSim('bls-overdose', { simple: true })
    sim.step(120)
    expect(sim.patient.hasPulse).toBe(false)
  })

  it('keeps the pulse with rescue breaths and recovers with naloxone', () => {
    const sim = makeSim('bls-overdose', { simple: true })
    sim.step(5)
    sim.checkPulse()
    sim.step(3)
    for (let i = 0; i < 30; i++) {
      sim.ventilate({ volumeMl: 500 })
      if (i === 3) sim.giveDrug('naloxone')
      sim.step(6)
    }
    expect(sim.patient.hasPulse).toBe(true)
    expect(sim.patient.respRate).toBeGreaterThanOrEqual(12)
    const ids = Object.fromEntries(scoreRun(sim).items.map((i) => [i.id, i.status]))
    expect(ids).toMatchObject({
      'rescue-start': 'pass',
      'rescue-rate': 'pass',
      'pulse-compressions': 'pass',
      naloxone: 'pass',
      'breath-rate': 'pass',
    })
    expect(coachAdvice(sim).title).toBe('Breathing on their own')
  })

  it('counts off for going straight to compressions', () => {
    const sim = makeSim('bls-overdose', { simple: true })
    sim.step(3)
    compress(sim, 60)
    expect(sim.compressionsWithPulse).toBeGreaterThan(30)
    expect(item(sim, 'pulse-compressions')?.status).toBe('fail')
    expect(item(sim, 'rescue-start')?.status).toBe('fail')
  })

  it('coaches a pulse check, then breaths, not compressions', () => {
    const sim = makeSim('bls-overdose', { simple: true })
    sim.step(2)
    expect(coachAdvice(sim).action).toBe('pulse')
    compress(sim, 3)
    expect(coachAdvice(sim).title).toMatch(/Stop compressions/)
    sim.step(3)
    sim.checkPulse()
    expect(coachAdvice(sim).action).toBe('breath')
  })
})

describe("H's and T's", () => {
  it('does not get a pulse back until the cause is treated', () => {
    const sim = makeSim('ht-mystery', { cause: 'tension' })
    expect(sim.cause?.cause).toBe('tension')
    expect(sim.assess('lungs')).toMatch(/No breath sounds on the left/)
    for (let i = 0; i < 6; i++) cycle(sim, 30)
    sim.giveDrug('epinephrine')
    sim.treat('fluids')
    for (let i = 0; i < 4; i++) cycle(sim, 30)
    expect(sim.roscAt).toBeNull()

    sim.toggleSuspect('tension')
    sim.treat('needle')
    for (let i = 0; i < 3 && sim.roscAt === null; i++) cycle(sim, 30)
    expect(sim.roscAt).not.toBeNull()
    expect(item(sim, 'cause-found')?.status).toBe('pass')
    expect(item(sim, 'cause-treated')?.status).toBe('pass')
  })

  it('treats hypoxia with good breaths', () => {
    const sim = makeSim('ht-mystery', { cause: 'hypoxia' })
    for (let i = 0; i < 8 && sim.roscAt === null; i++) cycle(sim, 30)
    expect(sim.causeTreatedAt).not.toBeNull()
    expect(sim.roscAt).not.toBeNull()
  })

  it('scores a missed cause', () => {
    const sim = makeSim('ht-mystery', { cause: 'potassium' })
    sim.toggleSuspect('hypovolemia')
    for (let i = 0; i < 3; i++) cycle(sim, 30)
    expect(item(sim, 'cause-found')?.status).toBe('fail')
    expect(item(sim, 'cause-treated')?.status).toBe('fail')
    expect(sim.assess('ecg')).toMatch(/peaked T/)
  })

  it('gives normal findings when nothing points to a cause', () => {
    const sim = makeSim('witnessed-vf')
    expect(sim.assess('lungs')).toMatch(/equal on both sides/)
    expect(item(sim, 'cause-found')).toBeUndefined()
  })
})
