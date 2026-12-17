import { COACH_STAGES, coachAdvice } from '../engine/coach'
import { checkPulse, keyCpr } from './hotkeys'
import { manikin, sim, useSnapshot } from './store'

/** Step-by-step BLS coach shown beside the monitor in Simple mode. */
export function Coach({ onStart, onHide }: { onStart: () => void; onHide: () => void }) {
  useSnapshot() // re-render with the simulation
  const a = coachAdvice(sim)
  const idx = COACH_STAGES.findIndex((st) => st.id === a.stage)
  return (
    <div className={`coach tone-${a.tone}`} role="status" aria-live="polite">
      <div className="coach-head">
        <span className="coach-badge">Coach</span>
        <ol className="coach-steps">
          {COACH_STAGES.map((st, i) => (
            <li key={st.id} className={i === idx ? 'now' : idx > i ? 'done' : ''}>
              {st.label}
            </li>
          ))}
        </ol>
        <button className="coach-hide" onClick={onHide} aria-label="Hide coach" title="Hide coach">
          ×
        </button>
      </div>
      <div className="coach-title">{a.title}</div>
      <div className="coach-text">{a.text}</div>
      {a.action === 'start' && (
        <button className="btn primary" onClick={onStart}>
          Start
        </button>
      )}
      {a.action === 'pads' && (
        <button className="btn primary" onClick={() => manikin.setPads(true)}>
          Put AED pads on
        </button>
      )}
      {a.action === 'breath' && (
        <button className="btn primary" onClick={() => manikin.ventilate(keyCpr.breathMl)}>
          Give breath
        </button>
      )}
      {a.action === 'pulse' && (
        <button className="btn primary" onClick={checkPulse}>
          Check pulse
        </button>
      )}
      {a.action === 'naloxone' && (
        <button className="btn primary" onClick={() => sim.giveDrug('naloxone')}>
          Give naloxone
        </button>
      )}
    </div>
  )
}
