import { useEffect, useState, useSyncExternalStore } from 'react'
import type { CprCue } from '../engine/cpr'
import { RHYTHMS, RHYTHM_ORDER } from '../engine/rhythms'
import { findScenario, scenariosFor } from '../engine/scenarios'
import { fmtClock } from '../engine/simulator'
import type { RhythmId } from '../engine/types'
import { RoomRemote } from './link'
import { normalizeRoomCode, REMOTE_VITALS, type RemoteStatus, type RemoteVital } from './protocol'

const remote = new RoomRemote()

const VITAL_LABEL: Record<RemoteVital, [string, number, number]> = {
  systolic: ['Systolic', 0, 250],
  diastolic: ['Diastolic', 0, 150],
  spo2: ['Best SpO2', 50, 100],
  respRate: ['Resp rate', 0, 40],
  etco2: ['EtCO2', 0, 80],
}

const CUE_TEXT: Record<CprCue, string> = {
  none: '',
  good: 'Good CPR',
  'push-faster': 'Push faster',
  'slow-down': 'Slow down',
  'push-harder': 'Push harder',
  'push-softer': 'Too deep',
  'release-fully': 'Let the chest recoil',
  resume: 'Resume compressions',
}

function setJoinParam(code: string | null) {
  const u = new URL(location.href)
  u.searchParams.set('join', code ?? '')
  history.replaceState(null, '', u)
}

/** Instructor's phone: a remote control for the trainee's screen. */
export default function RemoteApp() {
  const st = useSyncExternalStore(remote.subscribe, remote.getState)
  const initial = normalizeRoomCode(new URLSearchParams(location.search).get('join') ?? '')

  useEffect(() => {
    if (initial && remote.getState().phase === 'idle') void remote.connect(initial)
  }, [initial])

  if (st.phase === 'idle') return <JoinForm onJoin={(c) => (setJoinParam(c), void remote.connect(c))} />

  return (
    <div className="remote-app">
      <header className="remote-head">
        <div>
          <b>Instructor remote</b> <span className="small">Room {st.code}</span>
        </div>
        <span className={`remote-conn ${st.phase}`}>
          {st.phase === 'connected' ? '● Connected' : st.phase === 'connecting' ? 'Connecting…' : st.phase === 'lost' ? 'Reconnecting…' : 'Not connected'}
        </span>
        <button
          className="btn tiny"
          onClick={() => {
            remote.disconnect()
            setJoinParam(null)
          }}
        >
          Leave
        </button>
      </header>
      {st.error && st.phase !== 'connected' && (
        <div className="remote-error">
          <p>{st.error}</p>
          <button className="btn primary" onClick={() => st.code && void remote.connect(st.code)}>
            Try again
          </button>
        </div>
      )}
      {st.versionMismatch && <div className="remote-error">The trainee screen runs a different version of the app. Reload both pages.</div>}
      {st.status ? <Controls s={st.status} live={st.phase === 'connected'} /> : st.phase === 'connecting' && <p className="muted remote-wait">Connecting to the trainee screen…</p>}
    </div>
  )
}

function JoinForm({ onJoin }: { onJoin: (code: string) => void }) {
  const [text, setText] = useState('')
  const code = normalizeRoomCode(text)
  return (
    <div className="remote-app">
      <header className="remote-head">
        <b>Instructor remote</b>
      </header>
      <form
        className="remote-join"
        onSubmit={(e) => {
          e.preventDefault()
          if (code) onJoin(code)
        }}
      >
        <label>
          Room code shown on the trainee screen
          <input inputMode="numeric" autoComplete="off" placeholder="123 456" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        </label>
        <button className="btn primary big" disabled={!code}>
          Join
        </button>
        <p className="small muted">
          On the trainee screen, press <b>Instructor remote</b> to show the code.
        </p>
      </form>
    </div>
  )
}

function Controls({ s, live }: { s: RemoteStatus; live: boolean }) {
  const simple = s.difficulty === 'simple'
  const send = remote.send.bind(remote)
  const t = s.truth
  const [scenarioId, setScenarioId] = useState(s.scenarioId ?? '')
  const [loadedId, setLoadedId] = useState(s.scenarioId)
  if (loadedId !== s.scenarioId) {
    setLoadedId(s.scenarioId)
    setScenarioId(s.scenarioId ?? '')
  }
  const [rhythm, setRhythm] = useState<RhythmId>(t.rhythm)
  const [pulse, setPulse] = useState(t.hasPulse)
  const [rate, setRate] = useState(t.rate || RHYTHMS[t.rhythm].defaultRate)
  const [vitals, setVitals] = useState<Record<RemoteVital, number> | null>(null)
  const shownVitals = vitals ?? { systolic: t.systolic, diastolic: t.diastolic, spo2: t.spo2, respRate: t.respRate, etco2: t.etco2 }
  const scenario = findScenario(scenarioId)
  const c = s.cpr

  return (
    <div className={`remote-body ${live ? '' : 'stale'}`}>
      <section className="rcard">
        <div className="row">
          <span className="clock">{fmtClock(s.time)}</span>
          <span className="grow small">{s.scenarioTitle ?? 'Free play'}</span>
          {s.running ? (
            <button className="btn" onClick={() => send({ t: 'pause' })}>
              Pause
            </button>
          ) : (
            <button className="btn primary" onClick={() => send({ t: 'start' })}>
              Start
            </button>
          )}
        </div>
        <div className="row">
          <div className="seg">
            {(['simple', 'advanced'] as const).map((d) => (
              <button key={d} className={s.difficulty === d ? 'on' : ''} onClick={() => d !== s.difficulty && send({ t: 'difficulty', d })}>
                {d === 'simple' ? 'Simple (BLS)' : 'Advanced (ALS)'}
              </button>
            ))}
          </div>
          {!simple &&
            [1, 2, 4].map((x) => (
              <button key={x} className={`btn tiny ${s.speed === x ? 'on' : ''}`} onClick={() => send({ t: 'speed', x })}>
                {x}x
              </button>
            ))}
        </div>
        {s.nextEvents.length > 0 && <div className="small muted">Next: {s.nextEvents.map((e) => `${fmtClock(e.at)} ${e.label}`).join(' · ')}</div>}
      </section>

      <section className="rcard">
        <h3>Patient (hidden from trainee)</h3>
        <div className="rbig">
          {t.rhythmLabel} <span className={t.hasPulse ? 'ok' : 'bad'}>{t.hasPulse ? 'pulse' : 'NO PULSE'}</span>
        </div>
        <div className="small">
          {t.rate ? `HR ${t.rate} · ` : ''}BP {t.hasPulse ? `${t.systolic}/${t.diastolic}` : '—'} · RR {t.respRate}
          {s.roscAt !== null && <b className="ok"> · ROSC at {fmtClock(s.roscAt)}</b>}
        </div>
        <div className="meter-row">
          <span>Coronary perfusion from CPR</span>
          <span className="meter">
            <span style={{ width: `${t.perfusion * 100}%` }} />
          </span>
        </div>
        <div className="meter-row">
          <span>Blood oxygen</span>
          <span className="meter">
            <span style={{ width: `${t.oxygenation * 100}%`, background: '#38d9ff' }} />
          </span>
        </div>
        <div className="small muted">
          Trainee monitor: HR {s.monitor.hr ?? '--'} · SpO2 {s.monitor.spo2 ?? '--'} · EtCO2 {s.monitor.etco2 ?? '--'}
          {s.defib.mode === 'aed' && ` · AED: ${s.defib.padsOn ? s.defib.aedPrompt || s.defib.aedPhase : 'pads off'}`} · shocks {s.defib.shocks}
        </div>
      </section>

      <section className="rcard">
        <h3>CPR quality</h3>
        <div className="rstats">
          <Stat label="Rate" value={c.rate ? `${Math.round(c.rate)}` : '--'} unit="/min" />
          <Stat label="Depth" value={c.depthMm ? `${(c.depthMm / 10).toFixed(1)}` : '--'} unit="cm" />
          <Stat label="CCF" value={`${Math.round(c.ccf * 100)}`} unit="%" />
          <Stat label="Score" value={`${Math.round(s.score.percent)}`} unit="%" />
        </div>
        <div className="small">
          {c.compressions} compressions · {c.ventilations} breaths · depth OK {Math.round(c.pctDepthOk)}% · rate OK {Math.round(c.pctRateOk)}%
        </div>
        <div className="small">{c.active ? CUE_TEXT[c.cue] : c.pauseSeconds >= 2 && s.running ? <b className="bad">Hands off {Math.round(c.pauseSeconds)} s</b> : ''}</div>
      </section>

      <section className="rcard">
        <h3>Scenario</h3>
        <div className="row">
          <select value={scenarioId} onChange={(e) => setScenarioId(e.target.value)} className="grow">
            {!simple && <option value="">Free play (instructor-driven)</option>}
            {scenariosFor(s.difficulty).map((sc) => (
              <option key={sc.id} value={sc.id}>
                {sc.title}
              </option>
            ))}
          </select>
          <button className="btn" onClick={() => send({ t: 'load', scenarioId: scenarioId || null })}>
            Load / reset
          </button>
        </div>
        {scenario && <p className="small muted">{scenario.patientDescription}</p>}
        <div className="row">
          <button className="btn good" onClick={() => send({ t: 'rosc' })}>
            Give ROSC now
          </button>
          <button className="btn" onClick={() => send({ t: 'debrief' })}>
            Show debrief on trainee screen
          </button>
        </div>
      </section>

      {!simple && (
        <section className="rcard">
          <h3>Rhythm</h3>
          <div className="rhythm-grid">
            {RHYTHM_ORDER.map((r) => (
              <button
                key={r}
                className={`btn tiny ${rhythm === r ? 'on' : ''}`}
                onClick={() => {
                  setRhythm(r)
                  setRate(RHYTHMS[r].defaultRate)
                  setPulse(RHYTHMS[r].organized)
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
            <button className="btn primary" onClick={() => send({ t: 'rhythm', rhythm, pulse, rate })}>
              Apply
            </button>
          </div>
          <div className="row">
            <button className="btn danger" onClick={() => send({ t: 'rhythm', rhythm: 'VF_COARSE', pulse: false })}>
              Arrest: VF
            </button>
            <button className="btn danger" onClick={() => send({ t: 'rhythm', rhythm: 'ASYSTOLE', pulse: false })}>
              Arrest: asystole
            </button>
          </div>
          <details>
            <summary>Vitals</summary>
            <div className="vitals-grid">
              {REMOTE_VITALS.map((k) => {
                const [label, min, max] = VITAL_LABEL[k]
                return (
                  <label key={k}>
                    {label}: {shownVitals[k]}
                    <input type="range" min={min} max={max} value={shownVitals[k]} onChange={(e) => setVitals({ ...shownVitals, [k]: +e.target.value })} />
                  </label>
                )
              })}
            </div>
            <div className="row">
              <button
                className="btn primary"
                disabled={!vitals}
                onClick={() => {
                  if (vitals) send({ t: 'vitals', vitals })
                  setVitals(null)
                }}
              >
                Apply vitals
              </button>
              {vitals && (
                <button className="btn" onClick={() => setVitals(null)}>
                  Cancel
                </button>
              )}
            </div>
          </details>
        </section>
      )}

      <section className="rcard">
        <h3>Event log</h3>
        <div className="log">
          {[...s.log].reverse().map((l, i) => (
            <div key={`${l.t}-${i}`} className={`log-row sev-${l.severity ?? 'info'}`}>
              <span className="log-t">{fmtClock(l.t)}</span>
              <span className="log-msg">{l.message}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

function Stat({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div className="rstat">
      <div className="small muted">{label}</div>
      <div>
        <b>{value}</b> <span className="small">{unit}</span>
      </div>
    </div>
  )
}
