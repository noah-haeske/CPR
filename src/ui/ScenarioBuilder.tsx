import { useState } from 'react'
import {
  blankCustomScenario,
  CUSTOM_DRUGS,
  decodeCustom,
  describeAction,
  describeTrigger,
  newCustomId,
  parseCustom,
  type CustomAction,
  type CustomScenarioDef,
  type CustomStep,
  type CustomTrigger,
} from '../engine/custom'
import { RHYTHMS, RHYTHM_ORDER, describeRhythm } from '../engine/rhythms'
import { DRUGS } from '../engine/simulator'
import type { PatientSize, RhythmId } from '../engine/types'
import { deleteCustom, findCustom, saveCustom, useCustomDefs } from './library'
import { download, loadCustom, shareLink } from './customActions'

export function ScenarioBuilder({ onClose }: { onClose: () => void }) {
  const defs = useCustomDefs()
  const [editing, setEditing] = useState<CustomScenarioDef | null>(null)
  const [shared, setShared] = useState<{ id: string; url: string; copied: boolean } | null>(null)
  const [importError, setImportError] = useState<string | null>(null)

  const share = (def: CustomScenarioDef) => {
    const url = shareLink(def)
    setShared({ id: def.id, url, copied: false })
    navigator.clipboard?.writeText(url).then(
      () => setShared({ id: def.id, url, copied: true }),
      () => {},
    )
  }

  const importFile = (file: File) => {
    void file.text().then((text) => {
      let parsed: CustomScenarioDef | null = null
      try {
        parsed = parseCustom(JSON.parse(text))
      } catch {
        parsed = null
      }
      if (!parsed) {
        setImportError('That file is not a scenario exported from this app.')
        return
      }
      setImportError(null)
      const id = parsed.id
      // Never overwrite a scenario of yours by accident.
      saveCustom(defs.some((d) => d.id === id) ? { ...parsed, id: newCustomId() } : parsed)
    })
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal builder" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{editing ? 'Edit scenario' : 'Scenario builder'}</h2>
          <button className="btn" onClick={editing ? () => setEditing(null) : onClose}>
            {editing ? 'Back' : 'Done'}
          </button>
        </div>
        {editing ? (
          <Editor
            def={editing}
            onChange={setEditing}
            onSave={(load) => {
              saveCustom(editing)
              if (load) {
                loadCustom(editing)
                onClose()
              } else setEditing(null)
            }}
          />
        ) : (
          <>
            <p className="small muted">
              Script your own case: a starting rhythm, then steps like “VF at 0:00” or “PEA after the 2nd shock”. Scenarios are saved in this browser.
              Share one with a link or a file.
            </p>
            <div className="row wrap">
              <button className="btn primary" onClick={() => setEditing(blankCustomScenario('BLS'))}>
                New BLS scenario
              </button>
              <button className="btn" onClick={() => setEditing(blankCustomScenario('ALS'))}>
                New ALS scenario
              </button>
              <label className="btn file-btn">
                Import file
                <input type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
              </label>
            </div>
            {importError && <p className="bad small">{importError}</p>}
            {defs.length === 0 ? (
              <p className="muted">No custom scenarios yet.</p>
            ) : (
              <ul className="lib">
                {defs.map((d) => (
                  <li key={d.id}>
                    <div className="lib-title">
                      <b>{d.title}</b> <span className="small muted">{d.audience} · {d.steps.length} steps</span>
                    </div>
                    <div className="row wrap">
                      <button
                        className="btn tiny primary"
                        onClick={() => {
                          loadCustom(d)
                          onClose()
                        }}
                      >
                        Load
                      </button>
                      <button className="btn tiny" onClick={() => setEditing(d)}>
                        Edit
                      </button>
                      <button className="btn tiny" onClick={() => setEditing({ ...d, id: newCustomId(), title: `${d.title} (copy)` })}>
                        Duplicate
                      </button>
                      <button className="btn tiny" onClick={() => share(d)}>
                        Share link
                      </button>
                      <button className="btn tiny" onClick={() => download(d)}>
                        Export
                      </button>
                      <button className="btn tiny danger" onClick={() => confirm(`Delete “${d.title}”?`) && deleteCustom(d.id)}>
                        Delete
                      </button>
                    </div>
                    {shared?.id === d.id && (
                      <div className="share-box">
                        <input readOnly value={shared.url} onFocus={(e) => e.target.select()} />
                        <span className="small">{shared.copied ? 'Copied. Anyone who opens it can add this scenario.' : 'Copy this link to share.'}</span>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- editor

function RhythmSelect({ value, onChange }: { value: RhythmId; onChange: (r: RhythmId) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as RhythmId)}>
      {RHYTHM_ORDER.map((r) => (
        <option key={r} value={r}>
          {RHYTHMS[r].label}
        </option>
      ))}
    </select>
  )
}

function Num({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <label className="num">
      <span>{label}</span>
      <input type="number" min={min} max={max} value={value} onChange={(e) => onChange(Math.min(max, Math.max(min, +e.target.value || 0)))} />
    </label>
  )
}

const TRIGGER_KINDS: { kind: CustomTrigger['kind']; label: string }[] = [
  { kind: 'time', label: 'At time' },
  { kind: 'shock', label: 'After shock #' },
  { kind: 'cpr', label: 'After CPR for' },
  { kind: 'drug', label: 'After drug dose' },
]

const ACTION_KINDS: { kind: CustomAction['kind']; label: string }[] = [
  { kind: 'rhythm', label: 'Change rhythm' },
  { kind: 'vitals', label: 'Change vitals' },
  { kind: 'rosc', label: 'ROSC' },
  { kind: 'note', label: 'Message only' },
]

function defaultTrigger(kind: CustomTrigger['kind']): CustomTrigger {
  switch (kind) {
    case 'time':
      return { kind, seconds: 30 }
    case 'shock':
      return { kind, n: 1 }
    case 'cpr':
      return { kind, seconds: 120 }
    case 'drug':
      return { kind, drug: 'epinephrine', n: 1 }
  }
}

function defaultAction(kind: CustomAction['kind']): CustomAction {
  switch (kind) {
    case 'rhythm':
      return { kind, rhythm: 'VF_COARSE', pulse: false }
    case 'vitals':
      return { kind, systolic: 90, diastolic: 60 }
    case 'rosc':
      return { kind }
    case 'note':
      return { kind }
  }
}

function mmss(sec: number) {
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
}

function parseMmss(text: string): number | null {
  const m = text.trim().match(/^(\d{1,2}):(\d{2})$/) ?? text.trim().match(/^()(\d+)$/)
  if (!m) return null
  return Math.min(3600, (Number(m[1]) || 0) * 60 + Number(m[2]))
}

function TimeInput({ value, onChange }: { value: number; onChange: (s: number) => void }) {
  const [text, setText] = useState(mmss(value))
  return (
    <input
      className="time-in"
      value={text}
      placeholder="m:ss"
      onChange={(e) => {
        setText(e.target.value)
        const s = parseMmss(e.target.value)
        if (s !== null) onChange(s)
      }}
      onBlur={() => setText(mmss(value))}
    />
  )
}

function StepRow({ step, onChange, onDelete, als }: { step: CustomStep; onChange: (s: CustomStep) => void; onDelete: () => void; als: boolean }) {
  const t = step.trigger
  const a = step.action
  const setT = (nt: CustomTrigger) => onChange({ ...step, trigger: nt })
  const setA = (na: CustomAction) => onChange({ ...step, action: na })
  return (
    <div className="step">
      <div className="row wrap">
        <select value={t.kind} onChange={(e) => setT(defaultTrigger(e.target.value as CustomTrigger['kind']))}>
          {TRIGGER_KINDS.filter((k) => als || k.kind !== 'drug').map((k) => (
            <option key={k.kind} value={k.kind}>
              {k.label}
            </option>
          ))}
        </select>
        {t.kind === 'time' && <TimeInput value={t.seconds} onChange={(seconds) => setT({ ...t, seconds })} />}
        {t.kind === 'shock' && <input type="number" min={1} max={20} value={t.n} onChange={(e) => setT({ ...t, n: Math.max(1, +e.target.value || 1) })} />}
        {t.kind === 'cpr' && (
          <>
            <input type="number" min={1} max={3600} value={t.seconds} onChange={(e) => setT({ ...t, seconds: Math.max(1, +e.target.value || 1) })} />
            <span className="small">s of compressions</span>
          </>
        )}
        {t.kind === 'drug' && (
          <>
            <select value={t.drug} onChange={(e) => setT({ ...t, drug: e.target.value as typeof t.drug })}>
              {CUSTOM_DRUGS.map((d) => (
                <option key={d} value={d}>
                  {DRUGS[d].label} {DRUGS[d].dose}
                </option>
              ))}
            </select>
            <span className="small">dose #</span>
            <input type="number" min={1} max={10} value={t.n} onChange={(e) => setT({ ...t, n: Math.max(1, +e.target.value || 1) })} />
          </>
        )}
        <span className="arrow">then</span>
        <select value={a.kind} onChange={(e) => setA(defaultAction(e.target.value as CustomAction['kind']))}>
          {ACTION_KINDS.map((k) => (
            <option key={k.kind} value={k.kind}>
              {k.label}
            </option>
          ))}
        </select>
        <button className="btn tiny danger" onClick={onDelete} aria-label="Delete step">
          ✕
        </button>
      </div>
      {a.kind === 'rhythm' && (
        <div className="row wrap">
          <RhythmSelect value={a.rhythm} onChange={(r) => setA({ ...a, rhythm: r, pulse: RHYTHMS[r].organized ? a.pulse : false })} />
          {RHYTHMS[a.rhythm].organized && (
            <>
              <label className="check">
                <input type="checkbox" checked={a.pulse} onChange={(e) => setA({ ...a, pulse: e.target.checked })} /> Pulse
              </label>
              <Num label="Rate" value={a.rate ?? RHYTHMS[a.rhythm].defaultRate} min={20} max={250} onChange={(rate) => setA({ ...a, rate })} />
            </>
          )}
          <span className="small muted">{describeRhythm(a.rhythm, a.pulse)}</span>
        </div>
      )}
      {a.kind === 'vitals' && (
        <div className="row wrap">
          {(
            [
              ['systolic', 'Sys', 0, 250],
              ['diastolic', 'Dia', 0, 150],
              ['spo2', 'SpO2', 50, 100],
              ['respRate', 'RR', 0, 40],
              ['etco2', 'EtCO2', 0, 80],
            ] as const
          ).map(([k, label, min, max]) => (
            <label key={k} className="num">
              <span>{label}</span>
              <input
                type="number"
                min={min}
                max={max}
                value={a[k] ?? ''}
                placeholder="–"
                onChange={(e) => setA({ ...a, [k]: e.target.value === '' ? undefined : Math.min(max, Math.max(min, +e.target.value)) })}
              />
            </label>
          ))}
        </div>
      )}
      <div className="row">
        <input
          className="grow"
          value={step.label}
          placeholder={`Log message (default: ${describeAction(a)})`}
          onChange={(e) => onChange({ ...step, label: e.target.value })}
        />
        <label className="check small">
          <input type="checkbox" checked={!!step.hidden} onChange={(e) => onChange({ ...step, hidden: e.target.checked })} /> Hide from trainee
        </label>
      </div>
    </div>
  )
}

function Editor({ def, onChange, onSave }: { def: CustomScenarioDef; onChange: (d: CustomScenarioDef) => void; onSave: (load: boolean) => void }) {
  const st = def.start
  const als = def.audience === 'ALS'
  const setStart = (patch: Partial<CustomScenarioDef['start']>) => onChange({ ...def, start: { ...st, ...patch } })
  const organized = RHYTHMS[st.rhythm].organized
  const steps = def.steps
  const setStep = (i: number, s: CustomStep) => onChange({ ...def, steps: steps.map((x, j) => (j === i ? s : x)) })

  return (
    <div className="editor">
      <section>
        <div className="row wrap">
          <label className="grow">
            Title
            <input value={def.title} maxLength={80} onChange={(e) => onChange({ ...def, title: e.target.value })} />
          </label>
          <label>
            Course
            <select value={def.audience} onChange={(e) => onChange({ ...def, audience: e.target.value as 'BLS' | 'ALS', start: { ...st, mode: e.target.value === 'BLS' ? 'aed' : st.mode } })}>
              <option value="BLS">BLS (Simple mode)</option>
              <option value="ALS">ALS (Advanced mode)</option>
            </select>
          </label>
          <label>
            Patient
            <select value={def.patientSize ?? 'adult'} onChange={(e) => onChange({ ...def, patientSize: e.target.value as PatientSize })}>
              <option value="adult">Adult</option>
              <option value="child">Child (25 kg)</option>
              <option value="infant">Infant (6 kg)</option>
            </select>
          </label>
        </div>
        <label>
          What the trainee is told
          <textarea rows={2} maxLength={600} value={def.patientDescription} onChange={(e) => onChange({ ...def, patientDescription: e.target.value })} />
        </label>
        <label>
          Objectives (one per line)
          <textarea rows={3} value={def.objectives.join('\n')} onChange={(e) => onChange({ ...def, objectives: e.target.value.split('\n').slice(0, 10) })} />
        </label>
      </section>

      <section>
        <h3>At the start</h3>
        <div className="row wrap">
          <RhythmSelect
            value={st.rhythm}
            onChange={(r) => setStart({ rhythm: r, pulse: RHYTHMS[r].organized ? st.pulse : false, rate: RHYTHMS[r].organized ? RHYTHMS[r].defaultRate : 0 })}
          />
          {organized && (
            <label className="check">
              <input type="checkbox" checked={st.pulse} onChange={(e) => setStart({ pulse: e.target.checked })} /> Pulse
            </label>
          )}
          <span className="small muted">{describeRhythm(st.rhythm, st.pulse)}</span>
        </div>
        <div className="row wrap">
          {organized && <Num label="Rate" value={st.rate} min={20} max={250} onChange={(rate) => setStart({ rate })} />}
          {st.pulse && organized && (
            <>
              <Num label="Sys" value={st.systolic} min={0} max={250} onChange={(systolic) => setStart({ systolic })} />
              <Num label="Dia" value={st.diastolic} min={0} max={150} onChange={(diastolic) => setStart({ diastolic })} />
              <Num label="RR" value={st.respRate} min={0} max={40} onChange={(respRate) => setStart({ respRate })} />
              <Num label="EtCO2" value={st.etco2} min={0} max={80} onChange={(etco2) => setStart({ etco2 })} />
            </>
          )}
          <Num label="Best SpO2" value={st.spo2} min={50} max={100} onChange={(spo2) => setStart({ spo2 })} />
          <label className="num">
            <span>Blood oxygen</span>
            <select value={st.oxygenation} onChange={(e) => setStart({ oxygenation: +e.target.value })}>
              <option value={1}>Normal</option>
              <option value={0.6}>Low (arrest a few minutes ago)</option>
              <option value={0.1}>Very low (hypoxic arrest)</option>
            </select>
          </label>
        </div>
        <div className="row wrap">
          {als && (
            <label>
              Device
              <select value={st.mode} onChange={(e) => setStart({ mode: e.target.value as typeof st.mode })}>
                <option value="aed">AED</option>
                <option value="monitor">Monitor</option>
                <option value="manual">Manual defib</option>
              </select>
            </label>
          )}
          <label className="check">
            <input type="checkbox" checked={st.monitorAttached} onChange={(e) => setStart({ monitorAttached: e.target.checked })} /> Monitor cables already on (ECG, SpO2, BP)
          </label>
        </div>
      </section>

      <section>
        <h3>Script</h3>
        {steps.length === 0 && <p className="small muted">No steps: the patient stays as above until a shock or the instructor changes something.</p>}
        {steps.map((s, i) => (
          <StepRow key={i} step={s} als={als} onChange={(ns) => setStep(i, ns)} onDelete={() => onChange({ ...def, steps: steps.filter((_, j) => j !== i) })} />
        ))}
        <button className="btn" onClick={() => onChange({ ...def, steps: [...steps, { trigger: { kind: 'shock', n: 1 }, action: { kind: 'rhythm', rhythm: 'SINUS_BRADY', pulse: false, rate: 40 }, label: '' }] })}>
          + Add step
        </button>
      </section>

      <section>
        <h3>Shocks and ROSC</h3>
        <label className="check">
          <input type="checkbox" checked={def.shockRule === 'normal'} onChange={(e) => onChange({ ...def, shockRule: e.target.checked ? 'normal' : 'script' })} /> A shock into VF/pulseless VT can
          restore a pulse on its own (usual rules). Untick to let only the script decide.
        </label>
        <div className="row wrap">
          <span className="small">After ROSC:</span>
          <RhythmSelect value={def.rosc.rhythm} onChange={(r) => onChange({ ...def, rosc: { ...def.rosc, rhythm: r } })} />
          <Num label="Rate" value={def.rosc.rate} min={20} max={250} onChange={(rate) => onChange({ ...def, rosc: { ...def.rosc, rate } })} />
          <Num label="Sys" value={def.rosc.systolic ?? 96} min={0} max={250} onChange={(systolic) => onChange({ ...def, rosc: { ...def.rosc, systolic } })} />
          <Num label="Dia" value={def.rosc.diastolic ?? 60} min={0} max={150} onChange={(diastolic) => onChange({ ...def, rosc: { ...def.rosc, diastolic } })} />
        </div>
      </section>

      <section>
        <h3>Preview</h3>
        <ol className="small preview">
          <li>Start: {describeRhythm(st.rhythm, st.pulse)}</li>
          {[...steps]
            .sort((x, y) => (x.trigger.kind === 'time' ? x.trigger.seconds : 1e6) - (y.trigger.kind === 'time' ? y.trigger.seconds : 1e6))
            .map((s, i) => (
              <li key={i}>
                {describeTrigger(s.trigger)}: {describeAction(s.action)}
                {s.hidden ? ' (hidden)' : ''}
              </li>
            ))}
        </ol>
      </section>

      <div className="row">
        <button className="btn primary" onClick={() => onSave(true)} disabled={!def.title.trim()}>
          Save and load
        </button>
        <button className="btn" onClick={() => onSave(false)} disabled={!def.title.trim()}>
          Save
        </button>
      </div>
    </div>
  )
}

/** Shown when the app is opened from a scenario share link. */
export function ImportPrompt({ code, onDone }: { code: string; onDone: () => void }) {
  const [def] = useState(() => decodeCustom(code))
  const exists = def ? findCustom(def.id) : undefined
  return (
    <div className="modal-backdrop">
      <div className="modal import-modal">
        <div className="modal-head">
          <h2>Shared scenario</h2>
        </div>
        {!def ? (
          <>
            <p>This scenario link is damaged or incomplete. Ask for the link again.</p>
            <button className="btn" onClick={onDone}>
              Close
            </button>
          </>
        ) : (
          <>
            <p>
              <b>{def.title}</b> <span className="muted small">({def.audience}, {def.steps.length} steps)</span>
            </p>
            <p className="small">{def.patientDescription}</p>
            {exists && <p className="small muted">You already have a scenario from this link. Adding it again replaces your copy.</p>}
            <div className="row">
              <button
                className="btn primary"
                onClick={() => {
                  saveCustom(def)
                  loadCustom(def)
                  onDone()
                }}
              >
                Add and load
              </button>
              <button className="btn" onClick={onDone}>
                Not now
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
