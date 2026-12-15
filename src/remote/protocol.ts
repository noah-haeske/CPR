/**
 * Instructor remote: the messages sent between the trainee's device (which runs the
 * simulation) and the instructor's phone (which only shows a control panel).
 *
 * Pure code with no networking, so it can be unit tested. The transport is in link.ts.
 */
import type { CprCue } from '../engine/cpr'
import { RHYTHMS } from '../engine/rhythms'
import { findScenario, scenariosFor } from '../engine/scenarios'
import { scoreRun } from '../engine/score'
import type { Difficulty, Simulator } from '../engine/simulator'
import type { AedPhase, LogEntry, MonitorMode, RhythmId } from '../engine/types'

export const PROTOCOL_VERSION = 2

/** Vitals the instructor can set directly. */
export const REMOTE_VITALS = ['systolic', 'diastolic', 'spo2', 'respRate', 'etco2'] as const
export type RemoteVital = (typeof REMOTE_VITALS)[number]

const VITAL_RANGE: Record<RemoteVital, [number, number]> = {
  systolic: [0, 250],
  diastolic: [0, 150],
  spo2: [50, 100],
  respRate: [0, 40],
  etco2: [0, 80],
}

/** Instructor phone -> trainee device. */
export type RemoteCommand =
  | { t: 'load'; scenarioId: string | null }
  | { t: 'start' }
  | { t: 'pause' }
  | { t: 'speed'; x: number }
  | { t: 'rhythm'; rhythm: RhythmId; pulse: boolean; rate?: number }
  | { t: 'vitals'; vitals: Partial<Record<RemoteVital, number>> }
  | { t: 'rosc' }
  | { t: 'difficulty'; d: Difficulty }
  | { t: 'debrief' }

/** Trainee device -> instructor phone, a few times per second. */
export interface RemoteStatus {
  t: 'status'
  v: number
  time: number
  running: boolean
  speed: number
  difficulty: Difficulty
  scenarioId: string | null
  scenarioTitle: string | null
  scenarioDescription: string | null
  /** Scenarios the instructor can load (includes ones built on the trainee device). */
  scenarios: { id: string; title: string; custom: boolean }[]
  /** What is really going on with the patient (hidden from the trainee). */
  truth: {
    rhythm: RhythmId
    rhythmLabel: string
    hasPulse: boolean
    rate: number
    systolic: number
    diastolic: number
    spo2: number
    respRate: number
    etco2: number
    perfusion: number
    oxygenation: number
  }
  /** What the trainee's monitor is showing right now. */
  monitor: { hr: number | null; spo2: number | null; etco2: number | null }
  cpr: {
    active: boolean
    rate: number | null
    depthMm: number | null
    compressions: number
    ventilations: number
    ccf: number
    pauseSeconds: number
    pctDepthOk: number
    pctRateOk: number
    cue: CprCue
  }
  defib: { mode: MonitorMode; aedPhase: AedPhase; aedPrompt: string; shocks: number; padsOn: boolean }
  roscAt: number | null
  nextEvents: { at: number; label: string }[]
  score: { percent: number; passed: boolean }
  log: LogEntry[]
}

const LOG_LINES = 30

export function buildStatus(sim: Simulator): RemoteStatus {
  const s = sim.getSnapshot()
  const p = s.patient
  const score = scoreRun(sim)
  return {
    t: 'status',
    v: PROTOCOL_VERSION,
    time: s.time,
    running: s.running,
    speed: s.speed,
    difficulty: s.difficulty,
    scenarioId: s.scenarioId,
    scenarioTitle: s.scenarioTitle,
    scenarioDescription: (s.scenarioId && findScenario(s.scenarioId)?.patientDescription) || null,
    scenarios: scenariosFor(s.difficulty).map((sc) => ({ id: sc.id, title: sc.title, custom: !!sc.custom })),
    truth: {
      rhythm: p.rhythm,
      rhythmLabel: s.rhythmLabel,
      hasPulse: p.hasPulse,
      rate: p.rate,
      systolic: p.systolic,
      diastolic: p.diastolic,
      spo2: p.spo2,
      respRate: p.respRate,
      etco2: p.etco2,
      perfusion: sim.perfusionReserve,
      oxygenation: sim.oxygenation,
    },
    monitor: { hr: s.hr, spo2: s.spo2, etco2: s.etco2 },
    cpr: {
      active: s.cpr.active,
      rate: s.cpr.rate,
      depthMm: s.cpr.lastDepthMm,
      compressions: s.cpr.totalCompressions,
      ventilations: s.cpr.ventilations,
      ccf: s.cpr.ccf,
      pauseSeconds: s.cpr.currentPauseSeconds,
      pctDepthOk: s.cpr.pctDepthOk,
      pctRateOk: s.cpr.pctRateOk,
      cue: s.cpr.cue,
    },
    defib: {
      mode: s.defib.mode,
      aedPhase: s.defib.aedPhase,
      aedPrompt: s.defib.aedPrompt,
      shocks: s.defib.shockCount,
      padsOn: s.connections.pads,
    },
    roscAt: s.roscAt,
    nextEvents: s.nextScenarioEvents,
    score: { percent: score.percent, passed: score.passed },
    log: sim.log.slice(-LOG_LINES),
  }
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null
const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(x)))

/**
 * Check a message from the instructor's phone. Anything malformed is dropped,
 * so a bad or hostile peer can't put the simulation into an impossible state.
 */
export function parseCommand(raw: unknown): RemoteCommand | null {
  if (!isObj(raw) || typeof raw.t !== 'string') return null
  switch (raw.t) {
    case 'start':
    case 'pause':
    case 'rosc':
    case 'debrief':
      return { t: raw.t }
    case 'load':
      if (raw.scenarioId === null) return { t: 'load', scenarioId: null }
      return typeof raw.scenarioId === 'string' && findScenario(raw.scenarioId) ? { t: 'load', scenarioId: raw.scenarioId } : null
    case 'speed':
      return num(raw.x) && [1, 2, 4].includes(raw.x) ? { t: 'speed', x: raw.x } : null
    case 'difficulty':
      return raw.d === 'simple' || raw.d === 'advanced' ? { t: 'difficulty', d: raw.d } : null
    case 'rhythm': {
      if (typeof raw.rhythm !== 'string' || !Object.hasOwn(RHYTHMS, raw.rhythm)) return null
      const rhythm = raw.rhythm as RhythmId
      const cmd: RemoteCommand = { t: 'rhythm', rhythm, pulse: raw.pulse === true }
      if (num(raw.rate)) cmd.rate = clamp(raw.rate, 20, 250)
      return cmd
    }
    case 'vitals': {
      if (!isObj(raw.vitals)) return null
      const vitals: Partial<Record<RemoteVital, number>> = {}
      for (const k of REMOTE_VITALS) {
        const v = raw.vitals[k]
        if (num(v)) vitals[k] = clamp(v, ...VITAL_RANGE[k])
      }
      return Object.keys(vitals).length ? { t: 'vitals', vitals } : null
    }
    default:
      return null
  }
}

export interface CommandContext {
  setDifficulty: (d: Difficulty) => void
  openDebrief: () => void
}

/** Carry out an instructor command on the trainee's simulation. */
export function applyCommand(sim: Simulator, cmd: RemoteCommand, ctx: CommandContext) {
  const simple = sim.getSnapshot().difficulty === 'simple'
  switch (cmd.t) {
    case 'load': {
      const sc = cmd.scenarioId ? findScenario(cmd.scenarioId) : null
      // Simple (BLS) mode only offers BLS scenarios and no free play.
      if (simple && (!sc || sc.audience !== 'BLS')) return
      sim.loadScenario(sc ?? null)
      break
    }
    case 'start':
      sim.start()
      break
    case 'pause':
      sim.pause()
      break
    case 'speed':
      if (!simple) sim.setSpeed(cmd.x)
      break
    case 'rhythm':
      if (!simple) sim.setRhythm(cmd.rhythm, cmd.pulse, RHYTHMS[cmd.rhythm].organized ? cmd.rate : undefined)
      break
    case 'vitals':
      if (!simple) sim.setVitals(cmd.vitals)
      break
    case 'rosc':
      sim.achieveRosc('Instructor triggered')
      break
    case 'difficulty':
      ctx.setDifficulty(cmd.d)
      break
    case 'debrief':
      ctx.openDebrief()
      break
  }
}

/** Room codes are 6 digits so they are easy to read out across a room. */
export function newRoomCode(random: () => number = Math.random): string {
  return String(Math.floor(random() * 1_000_000)).padStart(6, '0')
}

export function normalizeRoomCode(input: string): string | null {
  const digits = input.replace(/\D/g, '')
  return digits.length === 6 ? digits : null
}

export const peerIdForRoom = (code: string) => `cpr-trainer-room-${code}`

export const classPeerId = (code: string) => `cpr-trainer-class-${code}`
