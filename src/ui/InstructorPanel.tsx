import { useState } from 'react'
import { causeLabel, type CauseId } from '../engine/causes'
import { RHYTHMS, RHYTHM_ORDER, isShockableArrest } from '../engine/rhythms'
import { findScenario, scenariosFor } from '../engine/scenarios'
import { fmtClock } from '../engine/simulator'
import type { RhythmId } from '../engine/types'
import { EventLog } from './EventLog'
import { classMember, room, sim, useRemoteControlled, useSnapshot } from './store'

export function InstructorPanel({ onDebrief, onBuilder }: { onDebrief: () => void; onBuilder: () => void }) {
  const s = useSnapshot()
  const [scenarioId, setScenarioId] = useState(s.scenarioId ?? '')
  const [rhythm, setRhythm] = useState<RhythmId>(s.patient.rhythm)
  const [pulse, setPulse] = useState(true)
  const [rate, setRate] = useState(RHYTHMS[s.patient.rhythm].defaultRate)
  const [causeChoice, setCauseChoice] = useState<CauseId | ''>('')
  const simple = s.difficulty === 'simple'
  // With an instructor on their phone, keep the patient's hidden state off the trainee's screen.
  const remote = useRemoteControlled()
  // Keep the picker in step when the scenario is reloaded elsewhere (e.g. mode switch).
  const [loadedId, setLoadedId] = useState(s.scenarioId)
  if (loadedId !== s.scenarioId) {
    setLoadedId(s.scenarioId)
    setScenarioId(s.scenarioId ?? '')
  }
  const scenario = findScenario(scenarioId)
  const p = s.patient

  const load = () => sim.loadScenario(findScenario(scenarioId) ?? null, { cause: causeChoice || undefined })
  const applyRhythm = () => sim.setRhythm(rhythm, pulse, RHYTHMS[rhythm].organized ? rate : undefined)

  return (
    <div className="panel instructor">
      {remote && (
        <section className="remote-banner">
          <b>The instructor is running this scenario from their phone.</b>
          <button
            className="btn tiny"
            onClick={() => {
              room.close()
              classMember.leave()
            }}
          >
            Disconnect
          </button>
        </section>
      )}
      <section>
        <h3>Scenario</h3>
        <div className="row">
          <select value={scenarioId} onChange={(e) => setScenarioId(e.target.value)} className="grow">
            {!simple && <option value="">Free play (instructor-driven)</option>}
            {scenariosFor(s.difficulty)
              .filter((sc) => !sc.custom)
              .map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {sc.title}
                </option>
              ))}
            {scenariosFor(s.difficulty).some((sc) => sc.custom) && (
              <optgroup label="My scenarios">
                {scenariosFor(s.difficulty)
                  .filter((sc) => sc.custom)
                  .map((sc) => (
                    <option key={sc.id} value={sc.id}>
                      {sc.title}
                    </option>
                  ))}
              </optgroup>
            )}
          </select>
          <button className="btn" onClick={load}>
            Load / reset
          </button>
        </div>
        {scenario?.causePool && (
          <label className="row small">
            Cause
            <select value={causeChoice} onChange={(e) => setCauseChoice(e.target.value as CauseId | '')} className="grow">
              <option value="">Random (hidden from the trainee)</option>
              {scenario.causePool.map((c) => (
                <option key={c.cause} value={c.cause}>
                  {causeLabel(c.cause)}
                </option>
              ))}
            </select>
          </label>
        )}
        {scenario && (
          <div className="scenario-card">
            <p>{scenario.patientDescription}</p>
            <ul>
              {scenario.objectives.map((o) => (
                <li key={o}>{o}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="row">
          {s.running ? (
            <button className="btn" onClick={() => sim.pause()}>
              Pause <kbd>Enter</kbd>
            </button>
          ) : (
            <button className="btn primary" onClick={() => sim.start()}>
              Start <kbd>Enter</kbd>
            </button>
          )}
          <span className="clock">{fmtClock(s.time)}</span>
          {!simple && <span className="small">Speed</span>}
          {(simple ? [] : [1, 2, 4]).map((x) => (
            <button key={x} className={`btn tiny ${s.speed === x ? 'on' : ''}`} onClick={() => sim.setSpeed(x)}>
              {x}x
            </button>
          ))}
          <button className="btn" onClick={onDebrief}>
            Debrief <kbd>D</kbd>
          </button>
          <button className="btn" onClick={onBuilder}>
            Scenario builder
          </button>
        </div>
        {s.nextScenarioEvents.length > 0 && (
          <div className="small muted">
            Next: {s.nextScenarioEvents.map((e) => `${fmtClock(e.at)} ${e.label}`).join(' · ')}
          </div>
        )}
      </section>

      {!simple && !remote && (
      <>
      <section>
        <h3>Patient truth (hidden from trainee)</h3>
        <div className="truth">
          <div>
            <b>{s.rhythmLabel}</b> {p.rate ? `${p.rate}/min` : ''} · {p.hasPulse ? 'pulse' : 'NO PULSE'}
          </div>
          {s.workup.cause && (
            <div className="small">
              Cause: <b>{causeLabel(s.workup.cause)}</b>
              {s.workup.treatedAt !== null ? ` · treated at ${fmtClock(s.workup.treatedAt)}` : ' · not treated yet'}
            </div>
          )}
          <div className="small">
            BP {p.hasPulse ? `${p.systolic}/${p.diastolic}` : '—'} · best SpO2 {p.spo2}% · RR {p.respRate} · EtCO2 {p.etco2}
          </div>
          <div className="meter-row">
            <span>Coronary perfusion from CPR</span>
            <span className="meter">
              <span style={{ width: `${sim.perfusionReserve * 100}%` }} />
            </span>
          </div>
          <div className="meter-row">
            <span>Blood oxygen (true SpO2 {Math.round(sim.saturation)}%)</span>
            <span className="meter">
              <span style={{ width: `${sim.oxygenation * 100}%`, background: '#38d9ff' }} />
            </span>
          </div>
          {isShockableArrest(p.rhythm, p.hasPulse) && (
            <div className="small">Shock success chance now (no scripted outcome): {Math.round(sim.shockSuccessProbability(200) * 100)}% at 200 J</div>
          )}
        </div>
      </section>

      <section>
        <details>
        <summary>Change rhythm and vitals</summary>
        <div className="rhythm-grid">
          {RHYTHM_ORDER.map((r) => (
            <button
              key={r}
              className={`btn tiny ${rhythm === r ? 'on' : ''}`}
              onClick={() => {
                setRhythm(r)
                setRate(RHYTHMS[r].defaultRate)
                if (!RHYTHMS[r].organized) setPulse(false)
              }}
            >
              {RHYTHMS[r].short}
            </button>
          ))}
        </div>
        <div className="row">
          <label className="check">
            <input type="checkbox" checked={pulse && RHYTHMS[rhythm].organized} disabled={!RHYTHMS[rhythm].organized} onChange={(e) => setPulse(e.target.checked)} /> Pulse
          </label>
          {RHYTHMS[rhythm].organized && (
            <label className="grow">
              Rate {rate}/min
              <input type="range" min={20} max={250} value={rate} onChange={(e) => setRate(+e.target.value)} />
            </label>
          )}
          <button className="btn primary" onClick={applyRhythm}>
            Apply
          </button>
        </div>
        <div className="row">
          <button className="btn danger" onClick={() => sim.setRhythm('VF_COARSE', false)}>
            Arrest: VF
          </button>
          <button className="btn danger" onClick={() => sim.setRhythm('ASYSTOLE', false)}>
            Arrest: asystole
          </button>
          <button className="btn good" onClick={() => sim.achieveRosc('Instructor triggered')}>
            ROSC
          </button>
        </div>
        <div className="vitals-grid">
          {(
            [
              ['systolic', 'Systolic', 0, 250],
              ['diastolic', 'Diastolic', 0, 150],
              ['spo2', 'Best SpO2', 50, 100],
              ['respRate', 'Resp rate', 0, 40],
              ['etco2', 'EtCO2', 0, 80],
            ] as const
          ).map(([k, label, min, max]) => (
            <label key={k}>
              {label}: {p[k]}
              <input type="range" min={min} max={max} value={p[k]} onChange={(e) => sim.setVitals({ [k]: +e.target.value })} />
            </label>
          ))}
        </div>
        </details>
      </section>
      </>
      )}

      <section>
        <h3>Event log</h3>
        <EventLog />
      </section>
    </div>
  )
}
