import { useEffect, useState } from 'react'
import { CPR_TARGETS } from '../engine/cpr'
import { DRUGS } from '../engine/simulator'
import type { Connections, DrugId } from '../engine/types'
import { checkPulse, keyCpr, toggleMetronome, useKeyState } from './hotkeys'
import { audio, autoCpr, manikin, sim, useSnapshot } from './store'

/**
 * Picture of the chest. It goes down while Space is held and comes back up when
 * it is released; compressions from the partner (auto-CPR) or a real manikin
 * make it bob too. There is no mouse control: the keyboard is the way to compress.
 */
function Chest() {
  const s = useSnapshot()
  const { chestDown } = useKeyState()
  const total = s.cpr.totalCompressions
  // Brief dip for compressions that don't come from the Space bar.
  const [dipFor, setDipFor] = useState(total)
  const [seen, setSeen] = useState(total)
  if (seen !== total) {
    setSeen(total)
    if (!chestDown && total > seen) setDipFor(total)
  }
  useEffect(() => {
    if (dipFor !== total) return
    const t = setTimeout(() => setDipFor(-1), 180)
    return () => clearTimeout(t)
  }, [dipFor, total])
  const down = chestDown || (dipFor === total && total > 0)
  const depth = down ? s.cpr.lastDepthMm ?? keyCpr.depthMm : 0
  const pct = (v: number) => `${(v / 80) * 100}%`
  return (
    <div className="chest-wrap">
      <div className={`chest ${down ? 'down' : ''}`} style={{ ['--depth' as string]: `${depth / 80}` }} aria-label="Chest: press Space to compress">
        <div className="chest-hands" />
        <div className="chest-hint">
          <kbd>Space</kbd> compress · <kbd>V</kbd> breath
        </div>
      </div>
      <div className="depth-gauge" aria-label="Compression depth">
        <div className="depth-target" style={{ top: pct(CPR_TARGETS.depthMinMm), height: pct(CPR_TARGETS.depthMaxMm - CPR_TARGETS.depthMinMm) }} />
        <div className="depth-fill" style={{ height: pct(depth) }} />
        <span className="depth-num">{Math.round(depth)} mm</span>
      </div>
    </div>
  )
}

const CONNECTION_LABELS: [keyof Connections, string][] = [
  ['ecgLeads', 'ECG leads'],
  ['spo2Probe', 'SpO2 probe'],
  ['capnoLine', 'EtCO2'],
  ['bpCuff', 'BP cuff'],
]

const DRUG_ORDER: DrugId[] = ['epinephrine', 'amiodarone300', 'amiodarone150', 'lidocaine', 'atropine', 'adenosine6', 'adenosine12']

export function RescuerPanel() {
  const s = useSnapshot()
  const [kbDepth, setKbDepth] = useState(keyCpr.depthMm)
  const [lean, setLean] = useState(keyCpr.lean)
  const [ventVol, setVentVol] = useState(500)
  const [auto, setAuto] = useState(false)
  const [autoRate, setAutoRate] = useState(110)
  const [autoDepth, setAutoDepth] = useState(55)
  const { pulse } = useKeyState()
  const pulseResult = pulse ? (pulse.present ? 'Pulse present' : 'No pulse') : null
  const metronome = audio.metronomeBpm > 0
  const simple = s.difficulty === 'simple'

  useEffect(() => {
    keyCpr.depthMm = kbDepth
    keyCpr.lean = lean
  }, [kbDepth, lean])

  useEffect(() => {
    autoCpr.rate = autoRate
    autoCpr.depthMm = autoDepth
    autoCpr.recoil = !lean
  }, [autoRate, autoDepth, lean])

  // A real partner stops when the AED says hands off, and resumes when it says to start CPR.
  const aedHandsOff = s.defib.mode === 'aed' && ['analyzing', 'motion', 'charging', 'shock-ready'].includes(s.defib.aedPhase)
  useEffect(() => {
    if (auto && s.running && !aedHandsOff) autoCpr.start()
    else autoCpr.stop()
  }, [auto, s.running, aedHandsOff])
  useEffect(() => () => autoCpr.stop(), [])

  const since30 = (() => {
    const lastVent = sim.cpr.ventilations[sim.cpr.ventilations.length - 1]
    const from = lastVent?.t ?? -Infinity
    return sim.cpr.compressions.filter((c) => c.t > from).length
  })()

  return (
    <div className="panel rescuer">
      {!s.running && <div className="notice">Press <b>Start</b> in the {simple ? 'Scenario' : 'Instructor'} tab to begin.</div>}
      <section>
        <h3>Chest compressions</h3>
        <Chest />
        <div className="stats">
          <div>
            <b>{since30}</b>
            <span>{s.advancedAirway ? 'since breath' : 'of 30'}</span>
          </div>
          <div>
            <b>{s.cpr.rate ? Math.round(s.cpr.rate) : '--'}</b>
            <span>rate</span>
          </div>
          <div>
            <b>{Math.round(s.cpr.ccf * 100)}%</b>
            <span>CCF</span>
          </div>
        </div>
        <p className="hint">
          Press <kbd>Space</kbd> for each compression and let go to let the chest recoil. Press <kbd>?</kbd> for all keys.
        </p>
        {simple ? (
          <div className="row wrap">
            <label className="check">
              <input
                type="checkbox"
                checked={metronome}
                onChange={toggleMetronome}
              />{' '}
              Metronome (110/min) <kbd>M</kbd>
            </label>
            <label className="check">
              <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Partner does compressions
            </label>
            {auto && aedHandsOff && <span className="small muted">Partner is standing clear for the AED</span>}
          </div>
        ) : (
        <details>
          <summary>CPR options</summary>
          <label className="check">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Auto-CPR (partner does compressions)
          </label>
          <div className="row wrap">
            <label className="grow">
              Rate {autoRate}/min
              <input type="range" min={60} max={160} value={autoRate} onChange={(e) => setAutoRate(+e.target.value)} />
            </label>
            <label className="grow">
              Depth {autoDepth} mm
              <input type="range" min={20} max={75} value={autoDepth} onChange={(e) => setAutoDepth(+e.target.value)} />
            </label>
          </div>
          <label className="grow">
            Space bar depth: {kbDepth} mm
            <input type="range" min={20} max={75} value={kbDepth} onChange={(e) => setKbDepth(+e.target.value)} />
          </label>
          <label className="check">
            <input type="checkbox" checked={lean} onChange={(e) => setLean(e.target.checked)} /> Leaning on chest (incomplete recoil)
          </label>
        </details>
        )}
      </section>

      <section>
        <h3>Airway and breathing</h3>
        <div className="row">
          <button className="btn big" onClick={() => manikin.ventilate(ventVol)} disabled={!s.running}>
            Give breath <kbd>V</kbd>
          </button>
          {!simple && (
          <label className="grow">
            Volume {ventVol} mL
            <input type="range" min={100} max={1000} step={25} value={ventVol} onChange={(e) => setVentVol(+e.target.value)} />
          </label>
          )}
        </div>
        {!simple && (
        <label className="check">
          <input type="checkbox" checked={s.advancedAirway} onChange={(e) => sim.setAdvancedAirway(e.target.checked)} /> Advanced airway placed
        </label>
        )}
      </section>

      <section>
        <h3>Patient</h3>
        <div className="chips">
          <button className={`chip pads ${s.connections.pads ? 'on' : ''}`} onClick={() => manikin.setPads(!s.connections.pads)}>
            {simple ? 'AED pads on chest' : 'Defib pads'} <kbd>P</kbd>
          </button>
          {!simple && CONNECTION_LABELS.map(([k, label]) => (
            <button key={k} className={`chip ${s.connections[k] ? 'on' : ''}`} onClick={() => sim.setConnection(k, !s.connections[k])}>
              {label}
            </button>
          ))}
        </div>
        <div className="row">
          <button className="btn" onClick={checkPulse} disabled={!s.running}>
            Check pulse <kbd>K</kbd>
          </button>
          {pulseResult && <span className={`pulse-result ${pulseResult === 'No pulse' ? 'bad' : 'ok'}`}>{pulseResult}</span>}
        </div>
      </section>

      {!simple && (
      <section>
        <details>
          <summary>Medications (ALS)</summary>
          <div className="drug-grid">
            {DRUG_ORDER.map((id) => (
              <button key={id} className="btn drug" onClick={() => sim.giveDrug(id)} disabled={!s.running}>
                {DRUGS[id].label}
                <small>{DRUGS[id].dose}</small>
              </button>
            ))}
          </div>
        </details>
      </section>
      )}
    </div>
  )
}
