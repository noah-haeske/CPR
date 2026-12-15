import { describe, expect, it } from 'vitest'
import { coachAdvice } from './coach'
import { findScenario } from './scenarios'
import { Simulator } from './simulator'

function compress(sim: Simulator, n: number, depthMm = 55) {
  for (let i = 0; i < n; i++) {
    sim.compress({ depthMm, recoilComplete: true })
    sim.step(60 / 110)
  }
}

describe('Guided coach', () => {
  it('walks a first-timer through the BLS AED sequence to ROSC', () => {
    const sim = new Simulator({ random: () => 0.5 })
    sim.setDifficulty('simple')
    sim.loadScenario(findScenario('bls-aed')!)
    expect(coachAdvice(sim)).toMatchObject({ stage: 'start', action: 'start' })

    sim.start()
    expect(coachAdvice(sim)).toMatchObject({ stage: 'compress', title: 'Start compressions now' })

    compress(sim, 5)
    expect(coachAdvice(sim)).toMatchObject({ stage: 'pads', action: 'pads' })

    sim.setConnection('pads', true)
    sim.step(0.5)
    expect(coachAdvice(sim)).toMatchObject({ stage: 'analyze', tone: 'stop' })

    // Wait out analysis and charging.
    for (let i = 0; i < 40 && sim.defib.aedPhase !== 'shock-ready'; i++) sim.step(0.5)
    expect(coachAdvice(sim)).toMatchObject({ stage: 'shock', title: 'Shock advised' })

    sim.pressShock()
    sim.step(0.5)
    expect(coachAdvice(sim).title).toMatch(/compressions/i)

    // Simple mode: the first shock works and the pulse comes back.
    sim.step(3)
    expect(coachAdvice(sim)).toMatchObject({ stage: 'rosc', tone: 'good' })
  })

  it('coaches 30:2 cycles and pause length after "no shock advised"', () => {
    const sim = new Simulator({ random: () => 0.5 })
    sim.setDifficulty('simple')
    sim.loadScenario(findScenario('bls-no-shock-first')!)
    sim.start()
    compress(sim, 3)
    sim.setConnection('pads', true)
    for (let i = 0; i < 40 && sim.defib.aedPhase !== 'cpr'; i++) sim.step(0.5)
    expect(sim.defib.aedPhase).toBe('cpr')
    expect(coachAdvice(sim)).toMatchObject({ stage: 'cycle', title: 'Resume compressions' })
    expect(coachAdvice(sim).text).toMatch(/Next rhythm check in 0\d:\d\d/)

    compress(sim, 10)
    expect(coachAdvice(sim)).toMatchObject({ tone: 'good' })
    expect(coachAdvice(sim).text).toMatch(/^17 more/)
    compress(sim, 20)
    expect(coachAdvice(sim)).toMatchObject({ title: 'Give 2 breaths', action: 'breath' })
    sim.ventilate({ volumeMl: 500 })
    expect(coachAdvice(sim).title).toBe('One more breath')
    sim.ventilate({ volumeMl: 500 })
    sim.step(2.5)
    expect(coachAdvice(sim).title).toBe('Back to compressions')

    compress(sim, 12, 35)
    expect(coachAdvice(sim)).toMatchObject({ title: 'Adjust your compressions' })
    expect(coachAdvice(sim).text).toMatch(/harder/)
  })
})
