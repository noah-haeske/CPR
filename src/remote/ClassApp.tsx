import { useEffect, useState, useSyncExternalStore } from 'react'
import { RHYTHMS } from '../engine/rhythms'
import { fmtClock } from '../engine/simulator'
import { ClassHost, classJoinUrl, type ClassMemberInfo } from './link'
import type { RemoteStatus } from './protocol'
import { Controls } from './RemoteControls'

const host = new ClassHost()

function useQr(url: string | null) {
  const [qr, setQr] = useState<{ url: string; data: string } | null>(null)
  useEffect(() => {
    if (!url) return
    let live = true
    void import('qrcode').then((QR) =>
      QR.toDataURL(url, { margin: 1, width: 320 }).then((data) => {
        if (live) setQr({ url, data })
      }),
    )
    return () => {
      live = false
    }
  }, [url])
  return qr && qr.url === url ? qr.data : null
}

const score = (m: ClassMemberInfo) => m.status?.score.percent ?? -1

function stateText(s: RemoteStatus | null) {
  if (!s) return 'Connecting…'
  if (s.truth.hasPulse && s.roscAt !== null) return 'ROSC'
  if (!s.running) return s.time === 0 ? 'Ready' : 'Paused'
  if (!s.truth.hasPulse) return `Arrest · ${RHYTHMS[s.truth.rhythm].short}`
  return 'Running'
}

/** Instructor's phone in class mode: many trainee tablets, one leaderboard. */
export function ClassApp({ onExit }: { onExit: () => void }) {
  const st = useSyncExternalStore(host.subscribe, host.getState)
  const [selected, setSelected] = useState<string | null>(null)
  const [scenarioId, setScenarioId] = useState('')
  const [showCode, setShowCode] = useState(false)
  const url = st.code && st.phase === 'open' ? classJoinUrl(st.code) : null
  const qr = useQr(url)

  useEffect(() => {
    if (host.getState().phase === 'off') void host.open()
  }, [])

  // Best score first; ties go to the higher compression fraction.
  const members = [...st.members].sort((a, b) => score(b) - score(a) || (b.status?.cpr.ccf ?? 0) - (a.status?.cpr.ccf ?? 0))
  const statuses = members.map((m) => m.status).filter((s): s is RemoteStatus => s !== null)
  // Scenarios every tablet has (custom ones may exist on some tablets only).
  const common = statuses.length
    ? statuses[0].scenarios.filter((sc) => statuses.every((s) => s.scenarios.some((x) => x.id === sc.id)))
    : []
  const difficulty = statuses.filter((s) => s.difficulty === 'advanced').length > statuses.length / 2 ? 'advanced' : 'simple'
  const anyRunning = statuses.some((s) => s.running)
  const sel = st.members.find((m) => m.id === selected)
  const codeText = st.code ? `${st.code.slice(0, 3)} ${st.code.slice(3)}` : '…'

  const leave = () => {
    host.close()
    onExit()
  }

  if (sel?.status) {
    return (
      <div className="remote-app">
        <header className="remote-head">
          <button className="btn tiny" onClick={() => setSelected(null)}>
            ‹ Class
          </button>
          <b>{sel.name}</b>
          <span className="remote-conn connected">● Live</span>
        </header>
        <Controls s={sel.status} live send={(c) => host.send(c, sel.id)} />
      </div>
    )
  }

  const joinBox = (
    <div className="class-code-box">
      <div className="room-qr small-qr">{qr ? <img src={qr} alt="QR code for tablets to join the class" /> : <span className="muted">Opening…</span>}</div>
      <div>
        <div className="small muted">Class code</div>
        <div className="room-code">{codeText}</div>
        <div className="small muted">
          On each tablet: scan the QR code, or press <b>Instructor remote → Join a class</b> and type the code.
        </div>
      </div>
    </div>
  )

  return (
    <div className="remote-app">
      <header className="remote-head">
        <div>
          <b>Class</b> <span className="small">{codeText}</span>
        </div>
        <span className={`remote-conn ${st.phase === 'open' ? 'connected' : st.phase}`}>
          {st.phase === 'open' ? `● ${st.members.length} tablet${st.members.length === 1 ? '' : 's'}` : st.phase === 'opening' ? 'Opening…' : 'Error'}
        </span>
        <button className="btn tiny" onClick={leave}>
          End class
        </button>
      </header>

      {st.phase === 'error' && (
        <div className="remote-error">
          <p>{st.error}</p>
          <button className="btn primary" onClick={() => void host.open()}>
            Try again
          </button>
        </div>
      )}

      <div className="remote-body">
        {st.members.length === 0 ? (
          <section className="rcard">
            <h3>Add tablets</h3>
            {joinBox}
          </section>
        ) : (
          <>
            <section className="rcard">
              <h3>Whole class</h3>
              <div className="row">
                <select className="grow" value={scenarioId} onChange={(e) => setScenarioId(e.target.value)}>
                  <option value="">Choose a scenario…</option>
                  {common.map((sc) => (
                    <option key={sc.id} value={sc.id}>
                      {sc.custom ? `★ ${sc.title}` : sc.title}
                    </option>
                  ))}
                </select>
                <button className="btn" disabled={!scenarioId} onClick={() => host.send({ t: 'load', scenarioId })}>
                  Load on all
                </button>
              </div>
              <div className="row wrap">
                <button className="btn primary" onClick={() => host.send({ t: 'start' })}>
                  Start all
                </button>
                <button className="btn" disabled={!anyRunning} onClick={() => host.send({ t: 'pause' })}>
                  Pause all
                </button>
                <button className="btn" onClick={() => host.send({ t: 'debrief' })}>
                  Show debriefs
                </button>
                <div className="seg">
                  {(['simple', 'advanced'] as const).map((d) => (
                    <button key={d} className={difficulty === d ? 'on' : ''} onClick={() => host.send({ t: 'difficulty', d })}>
                      {d === 'simple' ? 'BLS' : 'ALS'}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            <section className="rcard">
              <h3>Leaderboard</h3>
              <table className="board">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Trainee</th>
                    <th>Rate</th>
                    <th>Depth</th>
                    <th>CCF</th>
                    <th>Score</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((m, i) => {
                    const s = m.status
                    const c = s?.cpr
                    return (
                      <tr key={m.id} className={i === 0 && s && s.cpr.compressions > 0 ? 'leader' : ''} onClick={() => setSelected(m.id)}>
                        <td>{s && s.cpr.compressions > 0 ? i + 1 : '–'}</td>
                        <td>
                          <div className="board-name">{m.name}</div>
                          <div className={`small ${s?.roscAt !== null && s?.truth.hasPulse ? 'ok' : 'muted'}`}>
                            {stateText(s)}
                            {s ? ` · ${fmtClock(s.time)}` : ''}
                          </div>
                        </td>
                        <td className={c?.rate && (c.rate < 100 || c.rate > 120) ? 'bad' : ''}>{c?.rate ? Math.round(c.rate) : '--'}</td>
                        <td className={c?.depthMm && (c.depthMm < 50 || c.depthMm > 60) ? 'bad' : ''}>{c?.depthMm ? (c.depthMm / 10).toFixed(1) : '--'}</td>
                        <td>{c ? `${Math.round(c.ccf * 100)}%` : '--'}</td>
                        <td>
                          <b className={s?.score.passed ? 'ok' : ''}>{s && s.cpr.compressions > 0 ? `${Math.round(s.score.percent)}%` : '--'}</b>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <div className="small muted">Tap a trainee to see their patient and control their screen.</div>
            </section>

            <section className="rcard">
              <button className="btn" onClick={() => setShowCode(!showCode)}>
                {showCode ? 'Hide class code' : 'Add more tablets'}
              </button>
              {showCode && joinBox}
            </section>
          </>
        )}
      </div>
    </div>
  )
}
