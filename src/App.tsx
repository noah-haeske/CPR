import { useEffect, useState } from 'react'
import { Debrief } from './ui/Debrief'
import { HardwarePanel } from './ui/HardwarePanel'
import { InstructorPanel } from './ui/InstructorPanel'
import { Monitor } from './ui/Monitor'
import { RescuerPanel } from './ui/RescuerPanel'
import { audio, sim } from './ui/store'

type Tab = 'rescuer' | 'instructor' | 'hardware'

export default function App() {
  const [tab, setTab] = useState<Tab>('instructor')
  const [debrief, setDebrief] = useState(false)
  const [sound, setSound] = useState(audio.enabled)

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
        <span className="muted small">Simulated patient monitor for EMS training. Not a medical device.</span>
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
          <nav className="tabs">
            {(['rescuer', 'instructor', 'hardware'] as Tab[]).map((t) => (
              <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
                {t === 'rescuer' ? 'Rescuer' : t === 'instructor' ? 'Instructor' : 'Hardware'}
              </button>
            ))}
          </nav>
          <div hidden={tab !== 'rescuer'}>
            <RescuerPanel />
          </div>
          <div hidden={tab !== 'instructor'}>
            <InstructorPanel onDebrief={() => setDebrief(true)} />
          </div>
          <div hidden={tab !== 'hardware'}>
            <HardwarePanel />
          </div>
        </aside>
      </main>
      {debrief && <Debrief onClose={() => setDebrief(false)} />}
    </div>
  )
}
