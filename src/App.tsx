import { useCallback, useEffect, useState } from 'react'
import { Coach } from './ui/Coach'
import { Debrief } from './ui/Debrief'
import { setHelpOpen, useHotkeys } from './ui/hotkeys'
import { KeyHelp } from './ui/KeyHelp'
import { HardwarePanel } from './ui/HardwarePanel'
import { InstructorPanel } from './ui/InstructorPanel'
import { Monitor } from './ui/Monitor'
import { RescuerPanel } from './ui/RescuerPanel'
import { RoomPanel } from './ui/RoomPanel'
import { ImportPrompt, ScenarioBuilder } from './ui/ScenarioBuilder'
import { Sources } from './ui/Sources'
import { audio, onDebriefRequest, setDifficulty, sim, useClassMember, useRoom, useSnapshot } from './ui/store'

type Tab = 'rescuer' | 'instructor' | 'hardware'

const COACH_KEY = 'cpr-trainer-coach'
function savedCoach(): boolean {
  try {
    return localStorage.getItem(COACH_KEY) !== 'off'
  } catch {
    return true
  }
}

export default function App() {
  const [tab, setTab] = useState<Tab>(() => (sim.getSnapshot().difficulty === 'simple' && savedCoach() ? 'rescuer' : 'instructor'))
  const [debrief, setDebrief] = useState(false)
  const [sound, setSound] = useState(audio.enabled)
  const [classCode] = useState(() => new URLSearchParams(location.search).get('class'))
  const openDebrief = useCallback(() => setDebrief(true), [])
  const [roomOpen, setRoomOpen] = useState(!!classCode)
  const [builder, setBuilder] = useState(false)
  const [sources, setSources] = useState(false)
  const [sharedScenario, setSharedScenario] = useState(() => new URLSearchParams(location.search).get('scenario'))
  const [coach, setCoachState] = useState(savedCoach)
  const setCoach = (on: boolean) => {
    setCoachState(on)
    try {
      localStorage.setItem(COACH_KEY, on ? 'on' : 'off')
    } catch {
      // not remembered
    }
  }
  const roomState = useRoom()
  const classState = useClassMember()
  const { difficulty } = useSnapshot()
  const simple = difficulty === 'simple'
  const tabs: Tab[] = simple ? ['rescuer', 'instructor'] : ['rescuer', 'instructor', 'hardware']
  const tabName = (t: Tab) => (t === 'rescuer' ? 'Rescuer' : t === 'instructor' ? (simple ? 'Scenario' : 'Instructor') : 'Hardware')

  // Simulation loop.
  useEffect(() => {
    let raf = 0
    let last = performance.now()
    const loop = (now: number) => {
      sim.advance((now - last) / 1000)
      last = now
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])

  useHotkeys({ onDebrief: openDebrief })

  // The instructor can open the debrief from their phone.
  useEffect(() => onDebriefRequest(() => setDebrief(true)), [])

  // Browsers require a gesture before audio can play.
  useEffect(() => {
    const unlock = () => audio.unlock()
    window.addEventListener('pointerdown', unlock)
    window.addEventListener('keydown', unlock)
    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [])

  return (
    <div className="app">
      <header className="app-header">
        <h1>CPR Trainer</h1>
        <span className="muted small">
          Simulated patient monitor for EMS training. Not a medical device. Based on AHA guidelines:{' '}
          <button className="link-btn" onClick={() => setSources(true)}>
            sources
          </button>
        </span>
        <div className="difficulty" role="radiogroup" aria-label="Difficulty">
          {(
            [
              ['simple', 'Simple (BLS)'],
              ['advanced', 'Advanced (ALS)'],
            ] as const
          ).map(([d, label]) => (
            <button
              key={d}
              role="radio"
              aria-checked={difficulty === d}
              className={difficulty === d ? 'on' : ''}
              onClick={() => {
                if (d !== difficulty) {
                  setDifficulty(d)
                  if (d === 'simple' && tab === 'hardware') setTab('instructor')
                }
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {simple && (
          <label className="check sound">
            <input type="checkbox" checked={coach} onChange={(e) => setCoach(e.target.checked)} /> Coach
          </label>
        )}
        <button className={`btn remote-btn ${roomState.instructors || classState.phase === 'connected' ? 'on' : ''}`} onClick={() => setRoomOpen(true)}>
          {classState.phase === 'connected'
            ? `● Class ${classState.code}`
            : classState.phase !== 'off'
              ? 'Class: reconnecting…'
              : roomState.instructors
                ? '● Instructor connected'
                : roomState.phase === 'open'
                  ? `Room ${roomState.code}`
                  : 'Instructor remote'}
        </button>
        <button className="btn keys-btn" onClick={() => setHelpOpen(true)} title="Keyboard controls">
          Keys <kbd>?</kbd>
        </button>
        <label className="check sound">
          <input
            type="checkbox"
            checked={sound}
            onChange={(e) => {
              audio.setEnabled(e.target.checked)
              setSound(e.target.checked)
            }}
          />{' '}
          Sound and voice prompts
        </label>
      </header>
      <main className="layout">
        <Monitor />
        <aside className="side">
          {simple && coach && (
            <Coach
              onStart={() => {
                sim.start()
                setTab('rescuer')
              }}
              onHide={() => setCoach(false)}
            />
          )}
          <nav className="tabs">
            {tabs.map((t) => (
              <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
                {tabName(t)}
              </button>
            ))}
          </nav>
          <div hidden={tab !== 'rescuer'}>
            <RescuerPanel />
          </div>
          <div hidden={tab !== 'instructor'}>
            <InstructorPanel onDebrief={() => setDebrief(true)} onBuilder={() => setBuilder(true)} />
          </div>
          <div hidden={tab !== 'hardware' || simple}>
            <HardwarePanel />
          </div>
        </aside>
      </main>
      {debrief && <Debrief onClose={() => setDebrief(false)} />}
      <KeyHelp />
      {roomOpen && <RoomPanel classCode={classCode} onClose={() => setRoomOpen(false)} />}
      {sources && <Sources onClose={() => setSources(false)} />}
      {builder && <ScenarioBuilder onClose={() => setBuilder(false)} />}
      {sharedScenario && (
        <ImportPrompt
          code={sharedScenario}
          onDone={() => {
            setSharedScenario(null)
            setTab('instructor')
            const u = new URL(location.href)
            u.searchParams.delete('scenario')
            history.replaceState(null, '', u)
          }}
        />
      )}
    </div>
  )
}
