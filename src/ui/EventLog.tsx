import { useEffect, useRef } from 'react'
import { fmtClock } from '../engine/simulator'
import { sim, useSnapshot } from './store'

export function EventLog({ maxHeight = 260 }: { maxHeight?: number }) {
  const s = useSnapshot()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (el) el.scrollTop = el.scrollHeight
  }, [s.logVersion])
  return (
    <div className="log" ref={ref} style={{ maxHeight }}>
      {sim.log.map((l, i) => (
        <div key={i} className={`log-row sev-${l.severity ?? 'info'}`}>
          <span className="log-t">{fmtClock(l.t)}</span>
          <span className="log-cat">{l.category}</span>
          <span className="log-msg">{l.message}</span>
        </div>
      ))}
    </div>
  )
}
