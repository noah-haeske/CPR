import { useEffect, useState } from 'react'
import { joinUrl } from '../remote/link'
import { room, useRoom } from './store'

/** Trainee side: shows the room code and QR code an instructor scans to take control. */
export function RoomPanel({ onClose }: { onClose: () => void }) {
  const r = useRoom()
  const url = r.code ? joinUrl(r.code) : null
  const [qr, setQr] = useState<{ url: string; data: string } | null>(null)

  useEffect(() => {
    if (room.getState().phase === 'off') void room.open()
  }, [])

  useEffect(() => {
    if (!url) return
    let live = true
    void import('qrcode').then((QR) =>
      QR.toDataURL(url, { margin: 1, width: 360, color: { dark: '#000000', light: '#ffffff' } }).then((data) => {
        if (live) setQr({ url, data })
      }),
    )
    return () => {
      live = false
    }
  }, [url])

  const codeText = r.code ? `${r.code.slice(0, 3)} ${r.code.slice(3)}` : '…'

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal room-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Instructor remote</h2>
          <button className="btn" onClick={onClose}>
            Done
          </button>
        </div>
        <p className="small muted">
          The instructor scans this code with their phone camera. Their phone becomes the instructor panel: they can start the scenario, change the
          rhythm and vitals, and watch CPR quality live. No login or app needed.
        </p>
        {r.phase === 'off' ? (
          <div className="room-error">
            <p>The room is closed. Instructor phones can no longer control this screen.</p>
            <button className="btn primary" onClick={() => void room.open()}>
              Open a new room
            </button>
          </div>
        ) : r.phase === 'error' ? (
          <div className="room-error">
            <p>{r.error}</p>
            <button className="btn primary" onClick={() => void room.open()}>
              Try again
            </button>
          </div>
        ) : (
          <div className="room-body">
            <div className="room-qr">{qr && qr.url === url && r.phase === 'open' ? <img src={qr.data} alt="QR code to join as instructor" /> : <span className="muted">Opening room…</span>}</div>
            <div className="room-info">
              <div className="small muted">Room code</div>
              <div className="room-code">{codeText}</div>
              <div className={`room-status ${r.instructors ? 'on' : ''}`}>
                {r.phase !== 'open' ? 'Opening room…' : r.instructors ? `● Instructor connected${r.instructors > 1 ? ` (${r.instructors})` : ''}` : 'Waiting for the instructor…'}
              </div>
              {url && r.phase === 'open' && (
                <div className="small muted">
                  No camera? Open <b>{url.split('?')[0]}?join</b> on the phone and type the code.
                </div>
              )}
              <button className="btn" onClick={() => room.close()}>
                Close room
              </button>
            </div>
          </div>
        )}
        <p className="small muted">Both devices need internet to pair. After that they talk to each other directly.</p>
      </div>
    </div>
  )
}
