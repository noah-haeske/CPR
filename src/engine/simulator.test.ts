import { describe, expect, it } from 'vitest'
import { CprAnalyzer } from './cpr'
import { findScenario } from './scenarios'
import { Simulator } from './simulator'

function seeded(seed = 1) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

function makeSim(scenarioId?: string) {
  const sim = new Simulator({ random: seeded() })
  sim.loadScenario(scenarioId ? findScenario(scenarioId)! : null)
  sim.running = true
  return sim
}

/** Perform compressions for `seconds` at the given rate and depth. */
function doCpr(sim: Simulator, seconds: number, rate = 110, depthMm = 55, recoil = true) {
  const interval = 60 / rate
  for (let t = 0; t < seconds; t += interval) {
    sim.compress({ depthMm, recoilComplete: recoil })
    sim.step(interval)
  }
}

function chargeAndShock(sim: Simulator) {
  sim.charge()
  sim.step(8)
  sim.pressShock()
}

describe('CprAnalyzer', () => {
  it('measures rate, depth and recoil', () => {
    const a = new CprAnalyzer()
    for (let i = 0; i < 30; i++) a.addCompression(i * (60 / 110), { depthMm: i % 2 ? 55 : 40, recoilComplete: i % 3 !== 0 })
    const now = 29 * (60 / 110) + 0.1
    const snap = a.snapshot(now, true)
    expect(snap.rate).toBeCloseTo(110, 0)
    expect(snap.pctDepthOk).toBe(50)
    expect(snap.pctRecoilOk).toBe(67)
    expect(snap.totalCompressions).toBe(30)
  })

  it('records pauses and compression fraction', () => {
    const sim = makeSim('bls-aed')
    doCpr(sim, 30)
    sim.step(10)
    doCpr(sim, 30)
    const snap = sim.getSnapshot().cpr
    expect(sim.cpr.pauses.length).toBe(1)
    expect(sim.cpr.pauses[0].end - sim.cpr.pauses[0].start).toBeGreaterThan(9)
    expect(snap.ccf).toBeGreaterThan(0.8)
    expect(snap.ccf).toBeLessThan(0.95)
  })

  it('gives corrective cues', () => {
    const a = new CprAnalyzer()
    for (let i = 0; i < 6; i++) a.addCompression(i * 0.8, { depthMm: 55, recoilComplete: true })
    expect(a.cue(4.1, true)).toBe('push-faster')
    a.addCompression(4.2, { depthMm: 35, recoilComplete: true })
    expect(a.cue(4.3, true)).toBe('push-harder')
    a.addCompression(4.7, { depthMm: 55, recoilComplete: false })
    expect(a.cue(4.8, true)).toBe('release-fully')
    expect(a.cue(10, true)).toBe('resume')
  })
})

describe('Simulator', () => {
  it('produces waveform samples while running', () => {
    const sim = makeSim()
    sim.step(3)
    expect(sim.ecg.total).toBeGreaterThan(700)
    const max = Math.max(...Array.from(sim.ecg.buffer).filter((v) => !Number.isNaN(v)))
    expect(max).toBeGreaterThan(0.8) // R waves present
    expect(sim.getSnapshot().hr).toBeGreaterThan(70)
  })

  it('witnessed VF: arrest, failed first shock, ROSC after CPR and second shock', () => {
    const sim = makeSim('witnessed-vf')
    sim.step(36)
    let snap = sim.getSnapshot()
    expect(snap.patient.rhythm).toBe('VF_COARSE')
    expect(snap.arrestOnset).not.toBeNull()
    expect(snap.alarms.some((a) => a.id === 'vf')).toBe(true)

    sim.setConnection('pads', true)
    sim.setMode('manual')
    chargeAndShock(sim)
    sim.step(3)
    expect(sim.patient.rhythm).toBe('VF_COARSE')
    expect(sim.shocks).toHaveLength(1)

    doCpr(sim, 120)
    sim.charge()
    doCpr(sim, 8) // charge while compressing
    sim.step(1)
    sim.pressShock()
    sim.step(3)
    snap = sim.getSnapshot()
    expect(snap.patient.hasPulse).toBe(true)
    expect(snap.roscAt).not.toBeNull()
    expect(sim.shocks[1].preShockPause).toBeLessThan(2)
  })

  it('flags a shock delivered while compressing', () => {
    const sim = makeSim('witnessed-vf')
    sim.step(36)
    sim.setConnection('pads', true)
    sim.setMode('manual')
    sim.charge()
    doCpr(sim, 8)
    sim.compress({ depthMm: 55, recoilComplete: true })
    sim.pressShock()
    expect(sim.log.some((l) => l.category === 'safety')).toBe(true)
  })

  it('unsynchronized shock on SVT causes VF; synchronized converts', () => {
    const a = makeSim('unstable-svt')
    a.setConnection('pads', true)
    a.setMode('manual')
    a.selectEnergy(100)
    chargeAndShock(a)
    expect(a.patient.rhythm).toBe('VF_COARSE')
    expect(a.patient.hasPulse).toBe(false)

    const b = makeSim('unstable-svt')
    b.setConnection('pads', true)
    b.setMode('manual')
    b.selectEnergy(100)
    b.toggleSync()
    b.charge()
    b.step(8)
    b.pressShock()
    expect(b.defib.pendingSyncShock).toBe(true)
    b.step(1) // next R wave delivers the shock
    expect(b.shocks[0].synchronized).toBe(true)
    expect(b.patient.rhythm).toBe('NSR')
    expect(b.patient.hasPulse).toBe(true)
  })

  it('does not convert asystole with a shock', () => {
    const sim = makeSim('asystole-to-vf')
    sim.setConnection('pads', true)
    sim.setMode('manual')
    chargeAndShock(sim)
    expect(sim.patient.rhythm).toBe('ASYSTOLE')
    expect(sim.log.some((l) => l.severity === 'critical' && l.message.includes('non-shockable'))).toBe(true)
  })

  it('AED: analyzes, detects motion, advises shock and returns to CPR', () => {
    const sim = makeSim('bls-aed')
    expect(sim.defib.mode).toBe('aed')
    expect(sim.defib.aedPhase).toBe('attach-pads')
    doCpr(sim, 20)
    sim.setConnection('pads', true)
    expect(sim.defib.aedPhase).toBe('analyzing')
    sim.compress({ depthMm: 55, recoilComplete: true })
    expect(sim.defib.aedPhase).toBe('motion')
    sim.step(2)
    expect(sim.defib.aedPhase).toBe('analyzing')
    sim.step(7)
    expect(sim.defib.aedPhase).toBe('charging')
    sim.step(6)
    expect(sim.defib.aedPhase).toBe('shock-ready')
    expect(sim.defib.charged).toBe(true)
    sim.pressShock()
    expect(sim.defib.aedPhase).toBe('cpr')
    expect(sim.shocks[0].energyJ).toBe(150)
  })

  it('AED advises no shock for asystole', () => {
    const sim = makeSim('asystole-to-vf')
    sim.setMode('aed')
    sim.setConnection('pads', true)
    sim.step(7)
    expect(sim.defib.aedPhase).toBe('cpr')
    expect(sim.defib.aedPrompt).toMatch(/No shock advised/)
  })

  it('EtCO2 during CPR reflects compression quality', () => {
    const good = makeSim('bls-aed')
    good.setConnection('capnoLine', true)
    for (let i = 0; i < 4; i++) {
      doCpr(good, 15)
      good.ventilate({ volumeMl: 500 })
    }
    good.step(1.5)
    const poor = makeSim('bls-aed')
    poor.setConnection('capnoLine', true)
    for (let i = 0; i < 4; i++) {
      doCpr(poor, 15, 80, 30)
      poor.ventilate({ volumeMl: 500 })
    }
    poor.step(1.5)
    expect(good.getSnapshot().etco2!).toBeGreaterThan(15)
    expect(poor.getSnapshot().etco2!).toBeLessThan(good.getSnapshot().etco2!)
  })

  it('PEA from hypoxia resolves with ventilation, epinephrine and CPR', () => {
    const sim = makeSim('pea-hypoxia')
    sim.giveDrug('epinephrine')
    for (let cycle = 0; cycle < 9; cycle++) {
      doCpr(sim, 16)
      sim.ventilate({ volumeMl: 500 })
      sim.ventilate({ volumeMl: 500 })
      sim.step(2)
    }
    expect(sim.patient.hasPulse).toBe(true)
  })
})

describe('AED pause tuning', () => {
  /** Follow the AED exactly, hands off from analysis until the shock. */
  function handsOffAedCycle(sim: Simulator) {
    while (sim.defib.aedPhase === 'analyzing' || sim.defib.aedPhase === 'motion' || sim.defib.aedPhase === 'charging') sim.step(0.1)
    if (sim.defib.aedPhase === 'shock-ready') {
      sim.step(1)
      sim.pressShock()
      sim.step(3)
    }
  }

  it('BLS: ROSC is reachable when staying hands-off for the whole AED sequence', () => {
    const sim = makeSim('bls-aed')
    doCpr(sim, 10)
    sim.setConnection('pads', true)
    handsOffAedCycle(sim) // shock 1 (never converts)
    expect(sim.shocks).toHaveLength(1)
    while (sim.defib.aedPhase === 'cpr') doCpr(sim, 5)
    handsOffAedCycle(sim) // shock 2
    expect(sim.shocks).toHaveLength(2)
    expect(sim.patient.hasPulse).toBe(true)
  })

  it('BLS: a long pause before the shock still fails', () => {
    const sim = makeSim('bls-aed')
    doCpr(sim, 10)
    sim.setConnection('pads', true)
    handsOffAedCycle(sim)
    while (sim.defib.aedPhase === 'cpr') doCpr(sim, 5)
    while (sim.defib.aedPhase !== 'shock-ready') sim.step(0.1)
    sim.step(15) // dawdle before pressing shock
    sim.pressShock()
    sim.step(3)
    expect(sim.patient.hasPulse).toBe(false)
  })
})

describe('Oxygenation and SpO2', () => {
  function roscPatient(oxygenation: number) {
    const sim = makeSim()
    sim.setRhythm('VF_COARSE', false)
    sim.oxygenation = oxygenation
    sim.achieveRosc('test')
    sim.setVitals({ respRate: 0 }) // apneic after ROSC
    return sim
  }

  it('SpO2 falls without breaths', () => {
    const sim = roscPatient(0.9)
    sim.step(10)
    const early = sim.getSnapshot().spo2!
    sim.step(120)
    expect(sim.getSnapshot().spo2!).toBeLessThan(early - 5)
  })

  it('SpO2 climbs with good ventilation', () => {
    const sim = roscPatient(0.4)
    sim.step(10)
    const early = sim.getSnapshot().spo2!
    for (let i = 0; i < 12; i++) {
      sim.ventilate({ volumeMl: 500 })
      sim.step(6)
    }
    expect(sim.getSnapshot().spo2!).toBeGreaterThan(early + 5)
    expect(sim.getSnapshot().spo2!).toBeGreaterThanOrEqual(90)
  })

  it('30:2 CPR with breaths keeps oxygen up; compressions alone let it fall', () => {
    const sim = makeSim('bls-aed')
    const start = sim.oxygenation
    for (let i = 0; i < 6; i++) {
      doCpr(sim, 16)
      sim.ventilate({ volumeMl: 500 })
      sim.ventilate({ volumeMl: 500 })
      sim.step(3)
    }
    expect(sim.oxygenation).toBeGreaterThanOrEqual(start)
    const noBreaths = makeSim('bls-aed')
    doCpr(noBreaths, 114)
    expect(noBreaths.oxygenation).toBeLessThan(start - 0.3)
  })
})

describe('Simple (BLS) mode', () => {
  function simple(id: string) {
    const sim = new Simulator({ random: seeded() })
    sim.setDifficulty('simple')
    sim.loadScenario(findScenario(id)!)
    sim.running = true
    return sim
  }

  it('first shock converts even with pads on immediately and a long pause', () => {
    const sim = simple('bls-aed')
    sim.step(2)
    sim.setConnection('pads', true)
    while (sim.defib.aedPhase !== 'shock-ready') sim.step(0.2)
    sim.step(20)
    sim.pressShock()
    sim.step(3)
    expect(sim.patient.hasPulse).toBe(true)
  })

  it('no-shock-first scenario: no shock, CPR, then shock and ROSC', () => {
    const sim = simple('bls-no-shock-first')
    doCpr(sim, 10)
    sim.setConnection('pads', true)
    sim.step(7)
    expect(sim.defib.aedPrompt).toMatch(/No shock advised/)
    while (sim.defib.aedPhase === 'cpr') doCpr(sim, 5)
    expect(sim.patient.rhythm).toBe('VF_COARSE')
    while (sim.defib.aedPhase !== 'shock-ready') sim.step(0.2)
    sim.pressShock()
    sim.step(3)
    expect(sim.patient.hasPulse).toBe(true)
  })
})

describe('Scored debrief', () => {
  it('passes good BLS performance and fails poor CPR', async () => {
    const { scoreRun } = await import('./score')
    const good = makeSim('bls-aed')
    good.setDifficulty('simple')
    for (let i = 0; i < 5; i++) {
      doCpr(good, 16)
      good.ventilate({ volumeMl: 500 })
      good.ventilate({ volumeMl: 500 })
      good.step(1)
    }
    const g = scoreRun(good)
    expect(g.passed).toBe(true)
    expect(g.items.find((i) => i.id === 'rate')!.status).toBe('pass')

    const poor = makeSim('bls-aed')
    poor.step(25)
    doCpr(poor, 60, 80, 35)
    const p = scoreRun(poor)
    expect(p.passed).toBe(false)
    expect(p.items.find((i) => i.id === 'first-compression')!.status).toBe('fail')
    expect(p.items.find((i) => i.id === 'depth')!.status).toBe('fail')
    expect(p.items.find((i) => i.id === 'breaths')!.status).toBe('fail')
  })
})
