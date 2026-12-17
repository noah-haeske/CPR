/**
 * Instructor-built scenarios.
 *
 * A custom scenario is plain JSON (so it can be saved, exported and shared in a
 * link) that compiles into a normal Scenario. It has a starting state and a list of
 * steps: "when <trigger>, do <action>". For example "VF at 0:00" and
 * "PEA after the 2nd shock".
 */
import { RHYTHMS, describeRhythm } from './rhythms'
import type { Scenario, ScenarioEvent } from './scenarios'
import type { Simulator } from './simulator'
import type { DrugId, MonitorMode, PatientSize, PatientState, RhythmId } from './types'

export const CUSTOM_VERSION = 1

export const CUSTOM_DRUGS: DrugId[] = ['epinephrine', 'amiodarone300', 'amiodarone150', 'lidocaine', 'atropine', 'adenosine6', 'adenosine12']

export type CustomTrigger =
  | { kind: 'time'; seconds: number }
  | { kind: 'shock'; n: number }
  | { kind: 'cpr'; seconds: number }
  | { kind: 'drug'; drug: DrugId; n: number }

export interface CustomVitals {
  systolic?: number
  diastolic?: number
  spo2?: number
  respRate?: number
  etco2?: number
}

export type CustomAction =
  | { kind: 'rhythm'; rhythm: RhythmId; pulse: boolean; rate?: number }
  | ({ kind: 'vitals' } & CustomVitals)
  | { kind: 'rosc' }
  | { kind: 'note' }

export interface CustomStep {
  trigger: CustomTrigger
  action: CustomAction
  /** Text for the event log (and the instructor's preview). */
  label: string
  /** Hide from the trainee-visible event log. */
  hidden?: boolean
}

export interface CustomScenarioDef {
  v: number
  id: string
  title: string
  audience: 'BLS' | 'ALS'
  /** Adult if missing (older saved scenarios). */
  patientSize?: PatientSize
  patientDescription: string
  objectives: string[]
  start: {
    rhythm: RhythmId
    pulse: boolean
    rate: number
    systolic: number
    diastolic: number
    spo2: number
    respRate: number
    etco2: number
    /** Blood oxygen 0..1 at the start (low = hypoxic arrest). */
    oxygenation: number
    mode: MonitorMode
    /** Monitor cables already on (ECG, SpO2, BP). Pads always start off. */
    monitorAttached: boolean
  }
  steps: CustomStep[]
  /**
   * 'normal': shocks into VF/pVT can convert on their own (usual rules for the mode).
   * 'script': only the steps decide what a shock does.
   */
  shockRule: 'normal' | 'script'
  rosc: CustomVitals & { rhythm: RhythmId; rate: number }
}

export const VITAL_LIMITS: Record<keyof CustomVitals | 'rate', [number, number]> = {
  rate: [20, 250],
  systolic: [0, 250],
  diastolic: [0, 150],
  spo2: [50, 100],
  respRate: [0, 40],
  etco2: [0, 80],
}

export function newCustomId(random: () => number = Math.random): string {
  return `custom-${Math.floor(random() * 36 ** 6).toString(36).padStart(6, '0')}`
}

export function blankCustomScenario(audience: 'BLS' | 'ALS' = 'BLS'): CustomScenarioDef {
  return {
    v: CUSTOM_VERSION,
    id: newCustomId(),
    title: 'My scenario',
    audience,
    patientDescription: 'Adult found collapsed. Unresponsive, not breathing normally, no pulse.',
    objectives: ['High-quality compressions', 'Early AED use'],
    start: { rhythm: 'VF_COARSE', pulse: false, rate: 0, systolic: 0, diastolic: 0, spo2: 97, respRate: 0, etco2: 0, oxygenation: 0.6, mode: 'aed', monitorAttached: false },
    steps: [],
    shockRule: 'normal',
    rosc: { rhythm: 'SINUS_TACH', rate: 104, systolic: 96, diastolic: 60, spo2: 97, respRate: 8, etco2: 40 },
  }
}

export function describeTrigger(t: CustomTrigger): string {
  switch (t.kind) {
    case 'time':
      return `At ${Math.floor(t.seconds / 60)}:${String(Math.floor(t.seconds % 60)).padStart(2, '0')}`
    case 'shock':
      return `After shock ${t.n}`
    case 'cpr':
      return `After ${t.seconds} s of compressions`
    case 'drug':
      return `After ${t.drug} dose ${t.n}`
  }
}

export function describeAction(a: CustomAction): string {
  switch (a.kind) {
    case 'rhythm':
      return `Rhythm: ${describeRhythm(a.rhythm, a.pulse)}${RHYTHMS[a.rhythm].organized && a.rate ? ` ${a.rate}/min` : ''}`
    case 'vitals':
      return `Vitals: ${(['systolic', 'diastolic', 'spo2', 'respRate', 'etco2'] as const)
        .filter((k) => a[k] !== undefined)
        .map((k) => `${k} ${a[k]}`)
        .join(', ')}`
    case 'rosc':
      return 'ROSC (pulse returns)'
    case 'note':
      return 'Message only'
  }
}

function runAction(sim: Simulator, a: CustomAction) {
  switch (a.kind) {
    case 'rhythm':
      sim.setRhythm(a.rhythm, a.pulse, RHYTHMS[a.rhythm].organized ? a.rate : undefined)
      break
    case 'vitals': {
      const v: Partial<PatientState> = {}
      for (const k of ['systolic', 'diastolic', 'spo2', 'respRate', 'etco2'] as const) if (a[k] !== undefined) v[k] = a[k]
      sim.setVitals(v)
      break
    }
    case 'rosc':
      if (!sim.patient.hasPulse) sim.achieveRosc('Return of spontaneous circulation (scripted)')
      break
    case 'note':
      break
  }
}

/** Turn a saved definition into a runnable scenario. */
export function compileCustom(def: CustomScenarioDef): Scenario {
  const st = def.start
  const organized = RHYTHMS[st.rhythm].organized
  const pulse = organized && st.pulse
  const fire = (sim: Simulator, step: CustomStep) => {
    if (!step.hidden) sim.addLog('scenario', step.label || `${describeTrigger(step.trigger)}: ${describeAction(step.action)}`)
    runAction(sim, step.action)
  }

  const timeline: ScenarioEvent[] = def.steps
    .filter((s) => s.trigger.kind === 'time')
    .map((s) => ({
      at: (s.trigger as { seconds: number }).seconds,
      label: s.label || describeAction(s.action),
      log: false,
      run: (sim: Simulator) => fire(sim, s),
    }))

  // Steps with other triggers fire once per run. A reload resets the clock to 0,
  // which is how we know to forget what has fired.
  const others = def.steps.filter((s) => s.trigger.kind === 'cpr' || s.trigger.kind === 'drug')
  const shockSteps = def.steps.filter((s) => s.trigger.kind === 'shock')
  let fired = new Set<CustomStep>()
  let lastT = Infinity

  return {
    id: def.id,
    title: def.title,
    audience: def.audience,
    summary: def.patientDescription,
    patientDescription: def.patientDescription,
    objectives: def.objectives,
    custom: true,
    patientSize: def.patientSize ?? 'adult',
    initial: {
      patient: {
        rhythm: st.rhythm,
        hasPulse: pulse,
        rate: organized ? st.rate : 0,
        systolic: pulse ? st.systolic : 0,
        diastolic: pulse ? st.diastolic : 0,
        spo2: st.spo2,
        respRate: pulse ? st.respRate : 0,
        etco2: pulse ? st.etco2 : 0,
      },
      connections: { ecgLeads: st.monitorAttached, spo2Probe: st.monitorAttached, bpCuff: st.monitorAttached, capnoLine: false, pads: false },
      oxygenation: st.oxygenation,
      mode: st.mode,
    },
    timeline,
    roscState: { ...def.rosc, hasPulse: true },
    noVfDegradation: true,
    onTick: (sim) => {
      if (sim.time < lastT) fired = new Set()
      lastT = sim.time
      for (const s of others) {
        if (fired.has(s)) continue
        const t = s.trigger
        const due =
          t.kind === 'cpr' ? sim.cpr.compressingSeconds >= t.seconds : t.kind === 'drug' ? sim.drugsGiven.filter((d) => d.drug === t.drug).length >= t.n : false
        if (due) {
          fired.add(s)
          fire(sim, s)
        }
      }
    },
    onShock: (sim, ctx) => {
      const steps = shockSteps.filter((s) => (s.trigger as { n: number }).n === ctx.shockNumber)
      if (steps.length) {
        // Let the shock artifact pass, then show the scripted result.
        sim.schedule(2, () => steps.forEach((s) => fire(sim, s)))
        return steps.some((s) => s.action.kind === 'rosc') ? 'success' : 'fail'
      }
      return def.shockRule === 'script' ? 'fail' : 'default'
    },
  }
}

// ---------------------------------------------------------------- validation (imports and share links are untrusted)

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const num = (x: unknown, lo: number, hi: number, fallback: number) =>
  typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x))) : fallback
const str = (x: unknown, max: number, fallback = '') => (typeof x === 'string' ? x.slice(0, max) : fallback)
const rhythm = (x: unknown): RhythmId | null => (typeof x === 'string' && Object.hasOwn(RHYTHMS, x) ? (x as RhythmId) : null)

function vitalsFrom(x: Record<string, unknown>): CustomVitals {
  const v: CustomVitals = {}
  for (const k of ['systolic', 'diastolic', 'spo2', 'respRate', 'etco2'] as const) {
    if (typeof x[k] === 'number') v[k] = num(x[k], ...VITAL_LIMITS[k], 0)
  }
  return v
}

function triggerFrom(x: unknown): CustomTrigger | null {
  if (!isObj(x)) return null
  switch (x.kind) {
    case 'time':
      return { kind: 'time', seconds: num(x.seconds, 0, 3600, 0) }
    case 'shock':
      return { kind: 'shock', n: num(x.n, 1, 20, 1) }
    case 'cpr':
      return { kind: 'cpr', seconds: num(x.seconds, 1, 3600, 60) }
    case 'drug':
      return typeof x.drug === 'string' && CUSTOM_DRUGS.includes(x.drug as DrugId) ? { kind: 'drug', drug: x.drug as DrugId, n: num(x.n, 1, 10, 1) } : null
    default:
      return null
  }
}

function actionFrom(x: unknown): CustomAction | null {
  if (!isObj(x)) return null
  switch (x.kind) {
    case 'rhythm': {
      const r = rhythm(x.rhythm)
      if (!r) return null
      const a: CustomAction = { kind: 'rhythm', rhythm: r, pulse: x.pulse === true }
      if (typeof x.rate === 'number') a.rate = num(x.rate, ...VITAL_LIMITS.rate, 80)
      return a
    }
    case 'vitals':
      return { kind: 'vitals', ...vitalsFrom(x) }
    case 'rosc':
      return { kind: 'rosc' }
    case 'note':
      return { kind: 'note' }
    default:
      return null
  }
}

/** Check a definition from storage, a file or a share link. Returns null if unusable. */
export function parseCustom(raw: unknown): CustomScenarioDef | null {
  if (!isObj(raw) || !isObj(raw.start) || !Array.isArray(raw.steps)) return null
  const s = raw.start
  const startRhythm = rhythm(s.rhythm)
  if (!startRhythm) return null
  const base = blankCustomScenario()
  const roscRaw = isObj(raw.rosc) ? raw.rosc : {}
  const steps: CustomStep[] = []
  for (const st of raw.steps.slice(0, 50)) {
    if (!isObj(st)) continue
    const trigger = triggerFrom(st.trigger)
    const action = actionFrom(st.action)
    if (trigger && action) steps.push({ trigger, action, label: str(st.label, 200), hidden: st.hidden === true })
  }
  const mode: MonitorMode = s.mode === 'manual' || s.mode === 'monitor' ? s.mode : 'aed'
  const id = typeof raw.id === 'string' && /^custom-[a-z0-9]{1,12}$/.test(raw.id) ? raw.id : newCustomId()
  return {
    v: CUSTOM_VERSION,
    id,
    title: str(raw.title, 80, base.title).trim() || base.title,
    audience: raw.audience === 'ALS' ? 'ALS' : 'BLS',
    patientSize: raw.patientSize === 'child' || raw.patientSize === 'infant' ? raw.patientSize : 'adult',
    patientDescription: str(raw.patientDescription, 600),
    objectives: Array.isArray(raw.objectives) ? raw.objectives.filter((o): o is string => typeof o === 'string').map((o) => o.slice(0, 200)).slice(0, 10) : [],
    start: {
      rhythm: startRhythm,
      pulse: s.pulse === true,
      rate: num(s.rate, 0, 250, 0),
      systolic: num(s.systolic, 0, 250, 0),
      diastolic: num(s.diastolic, 0, 150, 0),
      spo2: num(s.spo2, 50, 100, 97),
      respRate: num(s.respRate, 0, 40, 0),
      etco2: num(s.etco2, 0, 80, 0),
      oxygenation: typeof s.oxygenation === 'number' && Number.isFinite(s.oxygenation) ? Math.min(1, Math.max(0, s.oxygenation)) : 1,
      mode,
      monitorAttached: s.monitorAttached === true,
    },
    steps,
    shockRule: raw.shockRule === 'script' ? 'script' : 'normal',
    rosc: { ...base.rosc, ...vitalsFrom(roscRaw), rhythm: rhythm(roscRaw.rhythm) ?? base.rosc.rhythm, rate: num(roscRaw.rate, ...VITAL_LIMITS.rate, base.rosc.rate) },
  }
}

// ---------------------------------------------------------------- share links

function toBase64Url(bytes: Uint8Array): string {
  let bin = ''
  bytes.forEach((b) => (bin += String.fromCharCode(b)))
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)
  const bin = atob(b64)
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

/** Encode a scenario for a `?scenario=` share link. */
export function encodeCustom(def: CustomScenarioDef): string {
  return toBase64Url(new TextEncoder().encode(JSON.stringify(def)))
}

export function decodeCustom(code: string): CustomScenarioDef | null {
  if (code.length > 20000) return null
  try {
    return parseCustom(JSON.parse(new TextDecoder().decode(fromBase64Url(code))))
  } catch {
    return null
  }
}
