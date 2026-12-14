import { useEffect, useState } from 'react'
import { hub } from './store'

export function HardwarePanel() {
  const [, force] = useState(0)
  useEffect(() => hub.onChange(() => force((n) => n + 1)), [])

  return (
    <div className="panel hardware">
      <section>
        <h3>Training devices</h3>
        <p className="small muted">
          Every device talks to the simulator through the same adapter interface. The on-screen manikin and AED buttons are
          virtual devices; a real feedback manikin or AED trainer plugs in the same way.
        </p>
        {hub.adapters.map((a) => (
          <div key={a.id} className="device-row">
            <div>
              <b>{a.name}</b> <span className={`status st-${a.status}`}>{a.status}</span>
              <div className="small muted">{a.description}</div>
              <div className="small muted">Reports: {a.capabilities.join(', ')}</div>
              {a.statusMessage && <div className="small warn">{a.statusMessage}</div>}
            </div>
            {a.status === 'connected' ? (
              <button className="btn" onClick={() => void a.disconnect()}>
                Disconnect
              </button>
            ) : (
              <button className="btn primary" disabled={!a.isSupported()} onClick={() => void a.connect()} title={a.isSupported() ? '' : 'Not supported in this browser'}>
                Connect
              </button>
            )}
          </div>
        ))}
      </section>
      <section>
        <h3>Serial protocol (v1)</h3>
        <p className="small">Newline-delimited JSON at 115200 baud. Device to app:</p>
        <pre>{`{"type":"compression","depthMm":54,"recoil":true}
{"type":"ventilation","volumeMl":480}
{"type":"pads","attached":true}
{"type":"button","button":"shock"}   // shock | analyze | charge | disarm`}</pre>
        <p className="small">App to device:</p>
        <pre>{`{"type":"prompt","text":"Analyzing heart rhythm..."}
{"type":"state","mode":"aed","charged":true,...}
{"type":"shock","energyJ":200}`}</pre>
        <p className="small muted">Full details and an Arduino example are in docs/HARDWARE.md in the repository.</p>
      </section>
    </div>
  )
}
