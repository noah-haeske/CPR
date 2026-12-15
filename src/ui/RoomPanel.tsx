import { useEffect, useState } from 'react'
import { joinUrl } from '../remote/link'
import { normalizeRoomCode } from '../remote/protocol'
import { classMember, room, useClassMember, useRoom } from './store'

/** Trainee side: shows the room code and QR code an instructor scans to take control. */
const NAME_KEY = 'cpr-trainer-name'

function savedName() {
  try {
    return localStorage.getItem(NAME_KEY) ?? ''
  } catch {
    return ''
  }
}

/** Trainee side of class mode: join the instructor's class with its code. */
function ClassJoin({ initialCode }: { initialCode: string }) {
  const c = useClassMember()
  const [code, setCode] = useState(initialCode)
  const [name, setName] = useState(savedName)
  const valid = normalizeRoomCode(code)
  if (c.phase !== 'off') {
    return (
      <div className="class-join">
        <div className={`room-status ${c.phase === 'connected' ? 'on' : ''}`}>
          {c.phase === 'connected' ? `● In class ${c.code} as ${c.name}` : c.phase === 'connecting' ? 'Joining class…' : c.phase === 'lost' ? 'Reconnecting to the class…' : c.error}
        </div>
        <button className="btn" onClick={() => classMember.leave()}>
          Leave class
        </button>
      </div>
    )
  }
  return (
    <form
      className="class-join"
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid) return
        try {
          localStorage.setItem(NAME_KEY, name)
        } catch {
          // not remembered
        }
        void classMember.join(valid, name)
      }}
    >
      <label>
        Class code
        <input inputMode="numeric" placeholder="123 456" value={code} onChange={(e) => setCode(e.target.value)} />
      </label>
      <label>
        Your name
        <input maxLength={24} placeholder="Name on the leaderboard" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <button className="btn primary" disabled={!valid || !name.trim()}>
        Join class
      </button>
    </form>
  )
}

export function RoomPanel({ onClose, classCode }: { onClose: () => void; classCode?: string | null }) {
  const [tab, setTab] = useState<'one' | 'class'>(classCode || classMember.getState().phase !== 'off' ? 'class' : 'one')
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal room-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Instructor remote</h2>
          <button className="btn" onClick={onClose}>
            Done
          </button>
        </div>
        <nav className="tabs room-tabs">
          <button className={tab === 'one' ? 'on' : ''} onClick={() => setTab('one')}>
            Show a code for the instructor
          </button>
          <button className={tab === 'class' ? 'on' : ''} onClick={() => setTab('class')}>
            Join a class
          </button>
        </nav>
        {tab === 'one' ? (
          <SingleRoom />
        ) : (
          <>
            <p className="small muted">
              In class mode the instructor’s phone runs several trainee screens at once and shows a live leaderboard. Type the class code shown on the
              instructor’s phone, or scan its QR code with this tablet.
            </p>
            <ClassJoin initialCode={classCode ?? ''} />
          </>
        )}
      </div>
    </div>
  )
}

function SingleRoom() {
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
    <>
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
    </>
  )
}
