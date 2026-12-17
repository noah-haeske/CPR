import { ASSESSMENTS, causeLabel, treatmentLabel } from '../engine/causes'
import { describeRhythm } from '../engine/rhythms'
import { findScenario } from '../engine/scenarios'
import { peakBreathRate, scoreRun, type ScoreStatus } from '../engine/score'
import { DRUGS, drugDose, fmtClock, fmtSec } from '../engine/simulator'
import { useState } from 'react'
import { EventLog } from './EventLog'
import { sim, useSnapshot } from './store'

function grade(ok: boolean | null) {
  return ok === null ? '' : ok ? 'ok' : 'bad'
}

const STATUS_TEXT: Record<ScoreStatus, string> = { pass: '✓ Pass', close: '~ Close', fail: '✗ Not met', na: '—' }

export function Debrief({ onClose }: { onClose: () => void }) {
  const [trainee, setTrainee] = useState('')
  const [today] = useState(() => new Date().toLocaleDateString())
  const s = useSnapshot()
  const score = scoreRun(sim)
  const c = s.cpr
  const scenario = s.scenarioId ? findScenario(s.scenarioId) : null
  const toFirstComp = s.arrestOnset !== null && s.firstCompressionAfterArrest !== null ? s.firstCompressionAfterArrest - s.arrestOnset : null
  const toFirstShock = s.arrestOnset !== null && s.firstShockAfterArrest !== null ? s.firstShockAfterArrest - s.arrestOnset : null
  const safety = sim.log.filter((l) => l.severity === 'critical')
  const pauses = sim.cpr.pauses.filter((p) => p.end - p.start >= 5)
  const t = s.targets
  const w = s.workup

  const exportJson = () => {
    const data = {
      scenario: s.scenarioTitle ?? 'Free play',
      durationSeconds: s.time,
      summary: {
        arrestSeconds: c.arrestSeconds,
        ccf: c.ccf,
        compressions: c.totalCompressions,
        pctDepthOk: c.pctDepthOk,
        pctRateOk: c.pctRateOk,
        pctRecoilOk: c.pctRecoilOk,
        longestPauseSeconds: c.longestPauseSeconds,
        timeToFirstCompression: toFirstComp,
        timeToFirstShock: toFirstShock,
        roscAt: s.roscAt,
      },
      shocks: s.shocks,
      drugs: s.drugsGiven,
      compressions: sim.cpr.compressions,
      ventilations: sim.cpr.ventilations,
      pauses: sim.cpr.pauses,
      log: sim.log,
    }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `cpr-debrief-${new Date().toISOString().slice(0, 16).replace(':', '')}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const metrics: [string, string, boolean | null][] = [
    ['Scenario time', fmtClock(s.time), null],
    ['Time in arrest', fmtSec(c.arrestSeconds), null],
    ['Time to first compression', toFirstComp !== null ? fmtSec(toFirstComp) : '—', toFirstComp !== null ? toFirstComp <= 10 : null],
    ['Time to first shock', toFirstShock !== null ? fmtSec(toFirstShock) : '—', toFirstShock !== null ? toFirstShock <= 120 : null],
    ['Chest compression fraction', `${Math.round(c.ccf * 100)}%`, c.arrestSeconds > 0 ? c.ccf >= t.ccfTarget : null],
    ['Compressions', String(c.totalCompressions), null],
    ['Rate in target (100-120)', `${c.pctRateOk}%`, c.totalCompressions ? c.pctRateOk >= 80 : null],
    [`Depth in target (${t.depthMinMm}-${t.depthMaxMm} mm)`, `${c.pctDepthOk}%`, c.totalCompressions ? c.pctDepthOk >= 80 : null],
    ['Full recoil', `${c.pctRecoilOk}%`, c.totalCompressions ? c.pctRecoilOk >= 80 : null],
    ['Longest pause', `${c.longestPauseSeconds.toFixed(1)} s`, c.totalCompressions ? c.longestPauseSeconds <= 10 : null],
    ['Ventilations (good volume)', `${c.ventilations} (${c.pctVentVolumeOk}%)`, c.ventilations ? c.pctVentVolumeOk >= 80 : null],
    ['Breaths too fast', `${c.ventTooFast} (peak ${peakBreathRate(sim)}/min)`, c.ventilations > 1 ? c.ventTooFast <= c.ventilations * 0.1 : null],
    ['ROSC', s.roscAt !== null ? `at ${fmtClock(s.roscAt)}` : 'No', s.arrestOnset !== null ? s.roscAt !== null : null],
  ]

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Debrief: {s.scenarioTitle ?? 'Free play'}</h2>
          <div>
            <button className="btn" onClick={exportJson}>
              Export JSON
            </button>
            <button className="btn" onClick={() => window.print()}>
              Print
            </button>
            <button className="btn" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
        <section className={`scorecard ${score.passed ? 'passed' : 'failed'}`}>
          <div className="score-top">
            <div className="score-big">
              <b>{score.percent}%</b>
              <span>{score.passed ? 'PASS' : 'NEEDS PRACTICE'}</span>
            </div>
            <div className="score-meta">
              <label>
                Trainee <input value={trainee} onChange={(e) => setTrainee(e.target.value)} placeholder="Name" />
              </label>
              <div>Date: {today}</div>
              <div>Scenario: {s.scenarioTitle ?? 'Free play'}</div>
              <div>Mode: {s.difficulty === 'simple' ? 'Simple (BLS)' : 'Advanced (ALS)'}</div>
              {t.size !== 'adult' && (
                <div>
                  Patient: {t.size}, {s.weightKg} kg
                </div>
              )}
              <div className="score-summary">{score.summary}</div>
            </div>
          </div>
          <table className="metrics score-table">
            <thead>
              <tr>
                <th>Skill</th>
                <th>Target (AHA{t.size === 'adult' ? ' adult' : ` ${t.size}`})</th>
                <th>Result</th>
                <th>Score</th>
              </tr>
            </thead>
            <tbody>
              {score.items.map((i) => (
                <tr key={i.id} className={`st-${i.status}`}>
                  <td>{i.label}</td>
                  <td>{i.target}</td>
                  <td>{i.result}</td>
                  <td className="st">{STATUS_TEXT[i.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="score-sign">Instructor signature: ______________________</div>
        </section>
        <h2 className="detail-head">Details</h2>
        <div className="debrief-grid">
          <div>
            <h3>CPR quality</h3>
            <table className="metrics">
              <tbody>
                {metrics.map(([k, v, ok]) => (
                  <tr key={k} className={grade(ok)}>
                    <td>{k}</td>
                    <td>{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {scenario && (
              <>
                <h3>Objectives</h3>
                <ul>
                  {scenario.objectives.map((o) => (
                    <li key={o}>{o}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
          <div>
            <h3>Shocks</h3>
            {s.shocks.length ? (
              <table className="metrics">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Energy</th>
                    <th>Rhythm</th>
                    <th>Pre-pause</th>
                    <th>Post-pause</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {s.shocks.map((sh, i) => (
                    <tr key={i}>
                      <td>{fmtClock(sh.t)}</td>
                      <td>
                        {sh.energyJ} J{sh.synchronized ? ' sync' : ''}
                      </td>
                      <td>{describeRhythm(sh.rhythm, sh.hasPulse)}</td>
                      <td className={sh.preShockPause !== null && sh.preShockPause > 10 ? 'bad' : ''}>{sh.preShockPause !== null ? `${sh.preShockPause.toFixed(1)} s` : '—'}</td>
                      <td className={sh.postShockPause !== null && sh.postShockPause > 10 ? 'bad' : ''}>{sh.postShockPause !== null ? `${sh.postShockPause.toFixed(1)} s` : '—'}</td>
                      <td>{sh.success ? 'Converted' : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="muted">No shocks delivered.</p>
            )}
            {s.difficulty === 'advanced' && <h3>Medications</h3>}
            {s.difficulty === 'simple' ? null : s.drugsGiven.length ? (
              <ul>
                {s.drugsGiven.map((d, i) => (
                  <li key={i}>
                    {fmtClock(d.t)} {DRUGS[d.drug].label} {drugDose(d.drug, s.patientSize, s.weightKg)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">None.</p>
            )}
            {w.cause && (
              <>
                <h3>Cause of the arrest</h3>
                <p>
                  <b>{causeLabel(w.cause)}</b>
                  {w.treatedAt !== null ? `, treated at ${fmtClock(w.treatedAt)}` : ', not treated'}
                </p>
                <ul>
                  <li>
                    Assessed: {w.assessed.length ? w.assessed.map((a) => ASSESSMENTS.find((x) => x.id === a.id)?.label).join(', ') : 'nothing'}
                  </li>
                  <li>Suspected: {w.suspected.length ? w.suspected.map(causeLabel).join(', ') : 'nothing'}</li>
                  <li>Treatments: {w.treatments.length ? w.treatments.map(treatmentLabel).join(', ') : 'none'}</li>
                </ul>
              </>
            )}
            <h3>Pauses of 5 s or more</h3>
            {pauses.length ? (
              <ul>
                {pauses.map((p, i) => (
                  <li key={i} className={p.end - p.start > 10 ? 'bad' : ''}>
                    {fmtClock(p.start)}: {(p.end - p.start).toFixed(1)} s {p.reason ? `(${p.reason})` : ''}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">None.</p>
            )}
            {safety.length > 0 && (
              <>
                <h3>Critical events</h3>
                <ul>
                  {safety.map((l, i) => (
                    <li key={i} className="bad">
                      {fmtClock(l.t)} {l.message}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
        <h3>Full event log</h3>
        <EventLog maxHeight={400} />
      </div>
    </div>
  )
}
