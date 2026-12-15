import { useEffect, useState, useSyncExternalStore } from 'react'
import { RoomRemote } from './link'
import { ClassApp } from './ClassApp'
import { Controls } from './RemoteControls'
import { normalizeRoomCode } from './protocol'

const remote = new RoomRemote()

function setJoinParam(code: string | null) {
  const u = new URL(location.href)
  u.searchParams.set('join', code ?? '')
  history.replaceState(null, '', u)
}

/** Instructor's phone: a remote control for the trainee's screen. */
export default function RemoteApp() {
  const st = useSyncExternalStore(remote.subscribe, remote.getState)
  const initial = normalizeRoomCode(new URLSearchParams(location.search).get('join') ?? '')
  const [classMode, setClassMode] = useState(() => new URLSearchParams(location.search).has('teach'))

  useEffect(() => {
    if (initial && remote.getState().phase === 'idle') void remote.connect(initial)
  }, [initial])

  if (classMode)
    return (
      <ClassApp
        onExit={() => {
          setClassMode(false)
          const u = new URL(location.href)
          u.searchParams.delete('teach')
          history.replaceState(null, '', u)
        }}
      />
    )
  if (st.phase === 'idle') return <JoinForm onJoin={(c) => (setJoinParam(c), void remote.connect(c))} onClass={() => setClassMode(true)} />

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
      {st.status ? <Controls s={st.status} live={st.phase === 'connected'} send={(c) => remote.send(c)} /> : st.phase === 'connecting' && <p className="muted remote-wait">Connecting to the trainee screen…</p>}
    </div>
  )
}

function JoinForm({ onJoin, onClass }: { onJoin: (code: string) => void; onClass: () => void }) {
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
        <hr />
        <p className="small">
          <b>Running several trainee screens?</b> Start a class: every tablet joins your class, and you see a live leaderboard and can control them all.
        </p>
        <button type="button" className="btn big" onClick={onClass}>
          Start a class
        </button>
      </form>
    </div>
  )
}

