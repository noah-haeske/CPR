import { HOTKEYS, setHelpOpen, useKeyState } from './hotkeys'
import { useSnapshot } from './store'

/** List of keyboard controls, opened with "?". */
export function KeyHelp() {
  const { helpOpen } = useKeyState()
  const { difficulty } = useSnapshot()
  if (!helpOpen) return null
  return (
    <div className="modal-backdrop" onClick={() => setHelpOpen(false)}>
      <div className="modal key-help" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Keyboard controls</h2>
          <button className="btn" onClick={() => setHelpOpen(false)}>
            Close
          </button>
        </div>
        <table>
          <tbody>
            {HOTKEYS.filter((h) => difficulty === 'advanced' || !h.advanced).map((h) => (
              <tr key={h.key}>
                <td>
                  <kbd>{h.key}</kbd>
                </td>
                <td>{h.label}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="small muted">Hold Space to keep the chest down; let go to let it recoil. Keys don’t work while you are typing in a box.</p>
      </div>
    </div>
  )
}
