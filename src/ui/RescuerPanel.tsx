import { useEffect, useRef, useState } from 'react'
import { CPR_TARGETS } from '../engine/cpr'
import { DRUGS } from '../engine/simulator'
import type { Connections, DrugId } from '../engine/types'
import { autoCpr, manikin, sim, useSnapshot } from './store'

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
        <div className="chest-hint">Drag down to compress, release to recoil</div>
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
  ['capnoLine', 'EtCO2 (capnography)'],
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

  useEffect(() => {
    if (auto && s.running) autoCpr.start()
    else autoCpr.stop()
  }, [auto, s.running])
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
      {!s.running && <div className="notice">Press <b>Start</b> in the Instructor tab to begin the scenario.</div>}
      <section>
        <h3>CPR manikin</h3>
        <ChestPad />
        <div className="row small">
          <span>Since last breath: <b>{since30}</b> {s.advancedAirway ? '' : '/ 30'}</span>
          <span>Total: <b>{s.cpr.totalCompressions}</b></span>
          <span>CCF: <b>{Math.round(s.cpr.ccf * 100)}%</b></span>
        </div>
        <div className="row">
          <label className="grow">
            Space bar depth: {kbDepth} mm
            <input type="range" min={20} max={75} value={kbDepth} onChange={(e) => setKbDepth(+e.target.value)} />
          </label>
          <label className="check">
            <input type="checkbox" checked={lean} onChange={(e) => setLean(e.target.checked)} /> Leaning (no full recoil)
          </label>
        </div>
        <div className="row wrap">
          <label className="check">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Auto-CPR (partner)
          </label>
          <label className="grow">
            Rate {autoRate}/min
            <input type="range" min={60} max={160} value={autoRate} onChange={(e) => setAutoRate(+e.target.value)} />
          </label>
          <label className="grow">
            Depth {autoDepth} mm
            <input type="range" min={20} max={75} value={autoDepth} onChange={(e) => setAutoDepth(+e.target.value)} />
          </label>
        </div>
      </section>

      <section>
        <h3>Airway and breathing</h3>
        <div className="row">
          <button className="btn" onClick={() => manikin.ventilate(ventVol)} disabled={!s.running}>
            Ventilate (V)
          </button>
          <label className="grow">
            Volume {ventVol} mL
            <input type="range" min={100} max={1000} step={25} value={ventVol} onChange={(e) => setVentVol(+e.target.value)} />
          </label>
        </div>
        <div className="row">
          <label className="check">
            <input type="checkbox" checked={s.advancedAirway} onChange={(e) => sim.setAdvancedAirway(e.target.checked)} /> Advanced airway placed
          </label>
          <span className="small muted">Ventilations: {s.cpr.ventilations} ({s.cpr.pctVentVolumeOk}% good volume)</span>
        </div>
      </section>

      <section>
        <h3>Patient connections</h3>
        <div className="row wrap">
          <label className="check pads">
            <input type="checkbox" checked={s.connections.pads} onChange={(e) => manikin.setPads(e.target.checked)} /> Defib pads
          </label>
          {CONNECTION_LABELS.map(([k, label]) => (
            <label key={k} className="check">
              <input type="checkbox" checked={s.connections[k]} onChange={(e) => sim.setConnection(k, e.target.checked)} /> {label}
            </label>
          ))}
        </div>
        <div className="row">
          <button className="btn" onClick={checkPulse} disabled={!s.running}>
            Check pulse
          </button>
          {pulseResult && <span className={`pulse-result ${pulseResult === 'No pulse' ? 'bad' : 'ok'}`}>{pulseResult}</span>}
        </div>
      </section>

      <section>
        <h3>Medications</h3>
        <div className="drug-grid">
          {DRUG_ORDER.map((id) => (
            <button key={id} className="btn drug" onClick={() => sim.giveDrug(id)} disabled={!s.running}>
              {DRUGS[id].label}
              <small>{DRUGS[id].dose}</small>
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}
