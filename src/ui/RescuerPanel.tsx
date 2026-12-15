import { useEffect, useRef, useState } from 'react'
import { CPR_TARGETS } from '../engine/cpr'
import { DRUGS } from '../engine/simulator'
import type { Connections, DrugId } from '../engine/types'
import { audio, autoCpr, manikin, sim, useSnapshot } from './store'

const MM_PER_PX = 0.5

/**
 * Virtual CPR manikin. Drag down on the chest to compress (depth follows the
 * pointer) and let it come back up to recoil; or press the space bar.
 */
function ChestPad() {
  const [depth, setDepth] = useState(0)
  const st = useRef({ active: false, y0: 0, peak: 0, phase: 'up' as 'up' | 'down', depth: 0 })

  const finishCompression = (recoilComplete: boolean) => {
    const s = st.current
    if (s.peak >= 10) manikin.compress(s.peak, recoilComplete)
    s.peak = 0
    s.phase = 'up'
  }

  const onDown = (e: React.PointerEvent) => {
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    st.current = { active: true, y0: e.clientY, peak: 0, phase: 'up', depth: 0 }
  }
  const onMove = (e: React.PointerEvent) => {
    const s = st.current
    if (!s.active) return
    const d = Math.max(0, Math.min(80, (e.clientY - s.y0) * MM_PER_PX))
    // Compression cycle detection: rising past 10 mm starts one, coming back
    // near 0 ends it with full recoil. Pushing again before that = leaning.
    if (s.phase === 'up' && d > 10) s.phase = 'down'
    if (s.phase === 'down') {
      s.peak = Math.max(s.peak, d)
      if (d < 3) finishCompression(true)
      else if (d < s.peak - 15 && d > 8 && s.depth < d) finishCompression(false)
    }
    s.depth = d
    setDepth(d)
  }
  const onUp = () => {
    const s = st.current
    if (s.phase === 'down') finishCompression(true)
    s.active = false
    setDepth(0)
  }

  const pct = (v: number) => `${(v / 80) * 100}%`
  return (
    <div className="chest-wrap">
      <div
        className="chest"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        style={{ ['--depth' as string]: `${depth / 80}` }}
      >
        <div className="chest-hands" />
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
  const [kbDepth, setKbDepth] = useState(55)
  const [lean, setLean] = useState(false)
  const [ventVol, setVentVol] = useState(500)
  const [auto, setAuto] = useState(false)
  const [autoRate, setAutoRate] = useState(110)
  const [autoDepth, setAutoDepth] = useState(55)
  const [pulseResult, setPulseResult] = useState<string | null>(null)
  const [metronome, setMetronome] = useState(audio.metronomeBpm > 0)
  const simple = s.difficulty === 'simple'

  // Keyboard: space = compression, V = ventilation.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
      if (e.code === 'Space') {
        e.preventDefault()
        if (e.repeat) return
        manikin.compress(Math.max(0, kbDepth + (Math.random() - 0.5) * 4), !lean)
      } else if (e.code === 'KeyV') {
        manikin.ventilate(ventVol)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [kbDepth, lean, ventVol])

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

  const checkPulse = () => {
    const present = sim.checkPulse()
    setPulseResult(present ? 'Pulse present' : 'No pulse')
    setTimeout(() => setPulseResult(null), 5000)
  }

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
        <ChestPad />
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
        <p className="hint">Drag down on the chest, or tap the space bar. Press V to give a breath.</p>
        {simple ? (
          <div className="row wrap">
            <label className="check">
              <input
                type="checkbox"
                checked={metronome}
                onChange={(e) => {
                  audio.setMetronome(e.target.checked ? 110 : 0)
                  setMetronome(e.target.checked)
                }}
              />{' '}
              Metronome (110/min)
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
            Give breath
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
            {simple ? 'AED pads on chest' : 'Defib pads'}
          </button>
          {!simple && CONNECTION_LABELS.map(([k, label]) => (
            <button key={k} className={`chip ${s.connections[k] ? 'on' : ''}`} onClick={() => sim.setConnection(k, !s.connections[k])}>
              {label}
            </button>
          ))}
        </div>
        <div className="row">
          <button className="btn" onClick={checkPulse} disabled={!s.running}>
            Check pulse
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
