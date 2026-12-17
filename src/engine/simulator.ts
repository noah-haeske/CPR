import { CprAnalyzer, targetsFor, type CprSnapshot, type CprTargets } from './cpr'
import {
  NORMAL_FINDINGS,
  causeLabel,
  treatmentLabel,
  type AssessmentId,
  type CauseCase,
  type CauseId,
  type TreatmentId,
} from './causes'
import { WaveChannel } from './channel'
import {
  RHYTHMS,
  beatWaveform,
  compressionShape,
  continuousEcg,
  describeRhythm,
  isShockableArrest,
  isVF,
  plethPulse,
  pWave,
  type BeatMorphology,
} from './rhythms'
import type { Scenario } from './scenarios'
import type {
  AedPhase,
  Alarm,
  CompressionInput,
  Connections,
  DefibState,
  DrugId,
  LogCategory,
  LogEntry,
  MonitorMode,
  PatientSize,
  PatientState,
  RhythmId,
  VentilationInput,
} from './types'

export const ENERGY_LEVELS = [2, 5, 10, 15, 20, 30, 50, 70, 100, 120, 150, 200, 300, 360]
export const AED_ENERGY_SEQUENCE = [150, 150, 200]
export const AED_ANALYSIS_SECONDS = 5
export const AED_CPR_SECONDS = 120
export const CHARGE_TIMEOUT_SECONDS = 60
/** Seconds of apnea to go from fully oxygenated to fully depleted. */
export const OXYGEN_DEPLETION_SECONDS = 180
/** Oxygenation added by one 500 mL breath. */
export const OXYGEN_PER_BREATH = 0.07
/** Time constant (s) for coronary perfusion draining during a pause. */
export const PERFUSION_DRAIN_TAU = 12

export const DRUGS: Record<DrugId, { label: string; dose: string }> = {
  epinephrine: { label: 'Epinephrine', dose: '1 mg IV/IO' },
  amiodarone300: { label: 'Amiodarone', dose: '300 mg IV/IO' },
  amiodarone150: { label: 'Amiodarone', dose: '150 mg IV/IO' },
  lidocaine: { label: 'Lidocaine', dose: '1.5 mg/kg IV/IO' },
  adenosine6: { label: 'Adenosine', dose: '6 mg rapid IV' },
  adenosine12: { label: 'Adenosine', dose: '12 mg rapid IV' },
  atropine: { label: 'Atropine', dose: '1 mg IV' },
  naloxone: { label: 'Naloxone', dose: '4 mg nasal or 0.4–2 mg IV' },
}

/** PALS weight-based doses (per kg, max) for children and infants. */
const PEDS_DOSES: Record<DrugId, { perKg: number; max: number; unit: string; route: string }> = {
  epinephrine: { perKg: 0.01, max: 1, unit: 'mg', route: 'IV/IO' },
  amiodarone300: { perKg: 5, max: 300, unit: 'mg', route: 'IV/IO' },
  amiodarone150: { perKg: 5, max: 300, unit: 'mg', route: 'IV/IO' },
  lidocaine: { perKg: 1, max: 100, unit: 'mg', route: 'IV/IO' },
  adenosine6: { perKg: 0.1, max: 6, unit: 'mg', route: 'rapid IV' },
  adenosine12: { perKg: 0.2, max: 12, unit: 'mg', route: 'rapid IV' },
  atropine: { perKg: 0.02, max: 0.5, unit: 'mg', route: 'IV' },
  naloxone: { perKg: 0.1, max: 2, unit: 'mg', route: 'IV/IN' },
}

/** Dose text for a drug: adult dose, or weight-based for a child or infant. */
export function drugDose(drug: DrugId, size: PatientSize = 'adult', weightKg = 80): string {
  if (size === 'adult') return DRUGS[drug].dose
  const d = PEDS_DOSES[drug]
  const mg = Math.min(d.max, d.perKg * weightKg)
  const amount = mg < 1 ? mg.toFixed(2).replace(/0$/, '') : String(Math.round(mg * 10) / 10)
  return `${d.perKg} ${d.unit}/kg = ${amount} ${d.unit} ${d.route}`
}

interface Beat {
  t: number
  morph: BeatMorphology
  rate: number
  perfused: boolean
  fired: boolean
}

interface Breath {
  t: number
  peak: number
  /** Inspiratory time (s). */
  ti: number
}

interface ShockRecord {
  t: number
  energyJ: number
  synchronized: boolean
  rhythm: RhythmId
  hasPulse: boolean
  preShockPause: number | null
  postShockPause: number | null
  success: boolean
}

export interface NibpReading {
  t: number
  systolic: number | null
  diastolic: number | null
  map: number | null
}

export interface ShockContext {
  shockNumber: number
  energyJ: number
  synchronized: boolean
  rhythm: RhythmId
  hasPulse: boolean
}

export interface CauseWorkup {
  /** The cause, for the instructor's eyes (null if the scenario has none). */
  cause: CauseId | null
  assessed: { id: AssessmentId; finding: string }[]
  suspected: CauseId[]
  treatments: TreatmentId[]
  treatedAt: number | null
}

export interface MonitorSnapshot {
  time: number
  running: boolean
  speed: number
  patient: PatientState
  rhythmLabel: string
  connections: Connections
  defib: DefibState
  cpr: CprSnapshot
  hr: number | null
  spo2: number | null
  pulseRate: number | null
  etco2: number | null
  respRate: number | null
  nibp: NibpReading | null
  nibpMeasuring: boolean
  nibpAutoMinutes: number
  alarms: Alarm[]
  alarmsSilencedFor: number
  advancedAirway: boolean
  difficulty: Difficulty
  scenarioId: string | null
  scenarioTitle: string | null
  nextScenarioEvents: { at: number; label: string }[]
  shocks: ShockRecord[]
  arrestOnset: number | null
  firstCompressionAfterArrest: number | null
  firstShockAfterArrest: number | null
  roscAt: number | null
  drugsGiven: { t: number; drug: DrugId }[]
  logVersion: number
  patientSize: PatientSize
  weightKg: number
  targets: CprTargets
  workup: CauseWorkup
  /** Pulse present but not breathing adequately: rescue breaths needed. */
  needsRescueBreaths: boolean
  pulseChecks: number
  /** Two or more too-fast breaths in the last 30 s. */
  hyperventilating: boolean
}

type Listener<T> = (v: T) => void

const DEFAULT_PATIENT: PatientState = {
  rhythm: 'NSR',
  hasPulse: true,
  rate: 80,
  systolic: 124,
  diastolic: 78,
  spo2: 98,
  respRate: 14,
  etco2: 38,
  tempC: 37,
}

const DEFAULT_CONNECTIONS: Connections = {
  ecgLeads: true,
  pads: false,
  spo2Probe: true,
  capnoLine: false,
  bpCuff: true,
}

/**
 * simple = BLS course mode: forgiving physiology (no probe lag, no VF decay,
 * shocks convert easily). advanced = full ALS model.
 */
export type Difficulty = 'simple' | 'advanced'

export interface SimulatorOptions {
  random?: () => number
}

/**
 * The patient + monitor/defibrillator simulation. Everything runs in simulated
 * seconds; the UI calls `advance(realDt)` from requestAnimationFrame.
 */
export class Simulator {
  time = 0
  running = false
  speed = 1
  patient: PatientState = { ...DEFAULT_PATIENT }
  connections: Connections = { ...DEFAULT_CONNECTIONS }
  defib: DefibState = Simulator.initialDefib()
  cpr = new CprAnalyzer()
  log: LogEntry[] = []
  logVersion = 0
  advancedAirway = false
  difficulty: Difficulty = 'advanced'

  readonly ecg = new WaveChannel(250, 6)
  readonly pleth = new WaveChannel(125, 6)
  readonly co2 = new WaveChannel(50, 12)
  readonly cprWave = new WaveChannel(125, 6)

  scenario: Scenario | null = null

  setDifficulty(d: Difficulty) {
    this.difficulty = d
    this.notify()
  }
  private firedScenarioEvents = new Set<number>()

  private beats: Beat[] = []
  private nextBeatT = 0
  private nextPWaveT = 0
  private pWaves: number[] = []
  private breaths: Breath[] = []
  private nextSpontBreathT = 0
  private shockArtifactT = -Infinity
  private timers: { at: number; fn: () => void }[] = []
  private random: () => number

  /** Coronary perfusion reserve 0..1: builds with good CPR, drains in pauses. */
  perfusionReserve = 0
  /**
   * Blood oxygen content 0..1. Breaths raise it, apnea lowers it. Together
   * with the patient's baseline SpO2 it sets the true arterial saturation.
   */
  oxygenation = 1
  /** True arterial saturation (%), lagging behind its target like a real probe. */
  saturation = 98
  private vfNoFlowSeconds = 0
  private chargeStartedAt = 0
  private chargedAt = 0
  private aedPhaseStartedAt = 0
  private aedShockNumber = 0
  private lastPulseChange = 0
  private roscEtco2Boost = 0
  private drugBoostUntil = 0
  private antiarrhythmicGiven = false
  private awaitingPostShock: ShockRecord | null = null

  patientSize: PatientSize = 'adult'
  weightKg = 80
  /** Reversible cause for this run (H's and T's), if any. */
  cause: CauseCase | null = null
  assessed: { id: AssessmentId; finding: string }[] = []
  suspected: CauseId[] = []
  treatments: { t: number; id: TreatmentId }[] = []
  causeTreatedAt: number | null = null
  private causeTreatedCompSeconds = 0
  /** Free-form per-run state for scenario hooks. Cleared on load. */
  scenarioVars: Record<string, number> = {}
  /** Compressions given while the patient had a palpable pulse. */
  compressionsWithPulse = 0
  /** Seconds the patient had a pulse but was not breathing adequately. */
  rescueSeconds = 0
  rescueNeededAt: number | null = null
  /** Breaths given while rescue breathing was needed. */
  rescueBreaths = 0
  firstRescueBreathAt: number | null = null
  pulseChecks = 0
  private lastHypervWarn = -Infinity
  private warnedPulseCompressions = false

  shocks: ShockRecord[] = []
  drugsGiven: { t: number; drug: DrugId }[] = []
  arrestOnset: number | null = null
  firstCompressionAfterArrest: number | null = null
  firstShockAfterArrest: number | null = null
  roscAt: number | null = null

  nibp: NibpReading | null = null
  nibpMeasuringUntil: number | null = null
  nibpAutoMinutes = 0
  private nextAutoNibp = Infinity
  alarmsSilencedUntil = 0

  private stateListeners = new Set<Listener<MonitorSnapshot>>()
  private promptListeners = new Set<Listener<string>>()
  private beatListeners = new Set<Listener<{ perfused: boolean }>>()
  private shockListeners = new Set<Listener<ShockRecord>>()
  private snapshotCache: MonitorSnapshot | null = null
  private lastEmit = -Infinity

  constructor(opts: SimulatorOptions = {}) {
    this.random = opts.random ?? Math.random
  }

  static initialDefib(): DefibState {
    return {
      mode: 'monitor',
      energyJ: 200,
      charging: false,
      chargeProgress: 0,
      charged: false,
      sync: false,
      pendingSyncShock: false,
      shockCount: 0,
      aedPhase: 'attach-pads',
      aedPrompt: '',
      aedTimer: 0,
    }
  }

  // ---------------------------------------------------------------- events

  subscribe(fn: Listener<MonitorSnapshot>): () => void {
    this.stateListeners.add(fn)
    return () => this.stateListeners.delete(fn)
  }
  onPrompt(fn: Listener<string>): () => void {
    this.promptListeners.add(fn)
    return () => this.promptListeners.delete(fn)
  }
  onBeat(fn: Listener<{ perfused: boolean }>): () => void {
    this.beatListeners.add(fn)
    return () => this.beatListeners.delete(fn)
  }
  onShock(fn: Listener<ShockRecord>): () => void {
    this.shockListeners.add(fn)
    return () => this.shockListeners.delete(fn)
  }

  addLog(category: LogCategory, message: string, severity: LogEntry['severity'] = 'info') {
    this.log.push({ t: this.time, category, message, severity })
    this.logVersion++
    this.invalidate()
  }

  /** Run `fn` after `delay` simulated seconds. */
  schedule(delay: number, fn: () => void) {
    this.timers.push({ at: this.time + delay, fn })
  }

  private invalidate() {
    this.snapshotCache = null
  }

  private emit(force = false) {
    if (!force && this.time - this.lastEmit < 0.1 && this.running) return
    this.lastEmit = this.time
    this.invalidate()
    const snap = this.getSnapshot()
    this.stateListeners.forEach((l) => l(snap))
  }

  /** Notify listeners now (for UI actions while paused). */
  notify() {
    this.emit(true)
  }

  // ---------------------------------------------------------------- lifecycle

  /**
   * Load a scenario. For a scenario with a pool of causes, `opts.cause` picks
   * one (the instructor's choice); otherwise one is picked at random.
   */
  loadScenario(s: Scenario | null, opts: { cause?: CauseId } = {}) {
    this.resetState()
    this.scenario = s
    if (s) {
      this.patientSize = s.patientSize ?? 'adult'
      this.cpr.targets = targetsFor(this.patientSize)
      this.weightKg = s.weightKg ?? this.cpr.targets.weightKg
      const pool = s.causePool
      this.cause = pool?.length
        ? (opts.cause && pool.find((c) => c.cause === opts.cause)) || pool[Math.floor(this.random() * pool.length) % pool.length]
        : s.cause ?? null
      const fromPool = !!pool?.length
      this.patient = { ...DEFAULT_PATIENT, ...s.initial.patient, ...(fromPool ? this.cause!.patient : {}) }
      this.connections = { ...DEFAULT_CONNECTIONS, ...s.initial.connections }
      this.oxygenation = (fromPool ? this.cause!.oxygenation : undefined) ?? s.initial.oxygenation ?? 1
      this.addLog('scenario', `Scenario loaded: ${s.title}`)
      this.addLog('scenario', fromPool ? this.cause!.patientDescription : s.patientDescription)
    } else {
      this.addLog('scenario', 'Free play: instructor controls the patient')
    }
    this.saturation = this.saturationTarget()
    this.scheduleFirstBeat()
    if (!this.patient.hasPulse) this.markArrest()
    if (s?.initial.mode) this.setMode(s.initial.mode)
    this.notify()
  }

  private resetState() {
    this.time = 0
    this.running = false
    this.patient = { ...DEFAULT_PATIENT }
    this.connections = { ...DEFAULT_CONNECTIONS }
    this.defib = Simulator.initialDefib()
    this.cpr.reset()
    this.log = []
    this.logVersion++
    this.advancedAirway = false
    for (const ch of [this.ecg, this.pleth, this.co2, this.cprWave]) ch.reset(0)
    this.firedScenarioEvents.clear()
    this.beats = []
    this.pWaves = []
    this.breaths = []
    this.nextSpontBreathT = 1
    this.nextPWaveT = 0.3
    this.shockArtifactT = -Infinity
    this.timers = []
    this.perfusionReserve = 0
    this.oxygenation = 1
    this.saturation = 98
    this.vfNoFlowSeconds = 0
    this.aedShockNumber = 0
    this.lastPulseChange = 0
    this.roscEtco2Boost = 0
    this.drugBoostUntil = 0
    this.antiarrhythmicGiven = false
    this.awaitingPostShock = null
    this.shocks = []
    this.drugsGiven = []
    this.arrestOnset = null
    this.firstCompressionAfterArrest = null
    this.firstShockAfterArrest = null
    this.roscAt = null
    this.nibp = null
    this.nibpMeasuringUntil = null
    this.nibpAutoMinutes = 0
    this.nextAutoNibp = Infinity
    this.alarmsSilencedUntil = 0
    this.patientSize = 'adult'
    this.cpr.targets = targetsFor('adult')
    this.weightKg = 80
    this.cause = null
    this.assessed = []
    this.suspected = []
    this.treatments = []
    this.causeTreatedAt = null
    this.causeTreatedCompSeconds = 0
    this.scenarioVars = {}
    this.compressionsWithPulse = 0
    this.rescueSeconds = 0
    this.rescueNeededAt = null
    this.rescueBreaths = 0
    this.firstRescueBreathAt = null
    this.pulseChecks = 0
    this.lastHypervWarn = -Infinity
    this.warnedPulseCompressions = false
  }

  /** Pulse a rescuer could feel (a very low pressure is not palpable). */
  pulsePalpable(): boolean {
    return this.patient.hasPulse && this.patient.systolic >= 60
  }

  /**
   * Pulse present but breathing too slow to live on: the patient needs rescue
   * breaths. Not counted after ROSC, which has its own care.
   */
  needsRescueBreaths(): boolean {
    const slowest = this.patientSize === 'adult' ? 8 : 12
    return this.pulsePalpable() && this.patient.respRate < slowest && this.roscAt === null
  }

  start() {
    if (this.running) return
    this.running = true
    this.addLog('scenario', this.time === 0 ? 'Simulation started' : 'Simulation resumed')
    this.notify()
  }

  pause() {
    if (!this.running) return
    this.running = false
    this.addLog('scenario', 'Simulation paused')
    this.notify()
  }

  setSpeed(speed: number) {
    this.speed = speed
    this.notify()
  }

  /** Advance by real seconds (scaled by speed). Called every animation frame. */
  advance(realDt: number) {
    if (!this.running) return
    // Clamp to avoid huge jumps when the tab was in the background.
    const dt = Math.min(realDt, 0.25) * this.speed
    this.step(dt)
  }

  /** Advance the simulation by `dt` simulated seconds (in small sub-steps). */
  step(dt: number) {
    let remaining = dt
    while (remaining > 1e-9) {
      const h = Math.min(remaining, 0.02)
      this.tick(h)
      remaining -= h
    }
    this.emit()
  }

  // ---------------------------------------------------------------- core tick

  private tick(dt: number) {
    const now = this.time + dt
    this.time = now

    // Scenario timeline.
    if (this.scenario) {
      this.scenario.timeline.forEach((ev, i) => {
        if (!this.firedScenarioEvents.has(i) && now >= ev.at) {
          this.firedScenarioEvents.add(i)
          if (ev.log !== false) this.addLog('scenario', ev.label)
          ev.run(this)
        }
      })
      this.scenario.onTick?.(this, dt)
    }

    // Timers.
    if (this.timers.length) {
      const due = this.timers.filter((t) => t.at <= now)
      if (due.length) {
        this.timers = this.timers.filter((t) => t.at > now)
        due.forEach((t) => t.fn())
      }
    }

    const inArrest = !this.patient.hasPulse
    this.cpr.tick(now, dt, inArrest)
    if (this.needsRescueBreaths()) {
      this.rescueSeconds += dt
      this.rescueNeededAt ??= now
    }
    this.updateCause()
    this.updatePerfusion(now, dt)
    this.updateOxygenation(dt)
    this.updateVfDegradation(dt)
    this.updateCharge(now)
    this.updateAed(now)
    this.updateNibp(now)
    if (this.roscEtco2Boost > 0) this.roscEtco2Boost = Math.max(0, this.roscEtco2Boost - dt * 0.08)

    this.scheduleBeats(now + 0.5)
    this.fireBeats(now)
    this.scheduleSpontaneousBreaths(now)

    this.ecg.fill(now, (t) => this.ecgSample(t))
    this.pleth.fill(now, (t) => this.plethSample(t))
    this.co2.fill(now, (t) => this.co2Sample(t))
    this.cprWave.fill(now, (t) => this.cprSample(t))

    // Prune old history used for waveform synthesis.
    if (this.beats.length > 12) this.beats = this.beats.filter((b) => b.t > now - 4)
    if (this.pWaves.length > 12) this.pWaves = this.pWaves.filter((p) => p > now - 2)
    if (this.breaths.length > 20) this.breaths = this.breaths.slice(-10)
  }

  /**
   * True while breaths are coming too fast. Overventilation raises pressure in
   * the chest, cuts the blood returning to the heart and lowers EtCO2.
   */
  hyperventilating(now = this.time): boolean {
    const v = this.cpr.ventilations
    let n = 0
    for (let i = v.length - 1; i >= 0 && now - v[i].t < 30; i--) if (v[i].tooFast) n++
    return n >= 2
  }

  private updateCause() {
    const c = this.cause
    if (!c) return
    if (this.causeTreatedAt === null && c.treatments.includes('ventilate')) {
      const t = this.cpr.targets
      const from = this.arrestOnset ?? 0
      const good = this.cpr.ventilations.filter((v) => v.t >= from && v.volumeMl >= t.ventVolumeMinMl && v.volumeMl <= t.ventVolumeMaxMl).length
      if (good >= 10) this.markCauseTreated()
    }
    if (
      c.roscAfterTreatment !== false &&
      this.causeTreatedAt !== null &&
      !this.patient.hasPulse &&
      this.roscAt === null &&
      this.cpr.compressingSeconds - this.causeTreatedCompSeconds >= 30
    ) {
      this.achieveRosc(`${causeLabel(c.cause)} reversed`)
    }
  }

  private markCauseTreated() {
    this.causeTreatedAt = this.time
    this.causeTreatedCompSeconds = this.cpr.compressingSeconds
  }

  private updatePerfusion(now: number, dt: number) {
    if (this.patient.hasPulse) {
      this.perfusionReserve = Math.min(1, this.perfusionReserve + dt / 10)
      return
    }
    const flow = this.cpr.flowIndex(now, 5) * (this.hyperventilating(now) ? 0.8 : 1)
    const compressing = this.cpr.isCompressing(now)
    // Builds slowly with compressions and drains when hands are off the chest.
    // Drain is tuned so a normal AED analyze + charge pause (~10-12 s) after
    // good CPR still allows a successful shock, but pauses of ~20 s or more do not.
    const tau = compressing && flow > this.perfusionReserve ? 15 : PERFUSION_DRAIN_TAU
    this.perfusionReserve += ((compressing ? flow : 0) - this.perfusionReserve) * (dt / tau)
    this.perfusionReserve = Math.min(1, Math.max(0, this.perfusionReserve))
  }

  /** Saturation the patient would settle at with the current oxygenation. */
  saturationTarget(): number {
    const base = this.patient.spo2
    return base - (base - 45) * Math.pow(1 - this.oxygenation, 1.5)
  }

  private updateOxygenation(dt: number) {
    const p = this.patient
    const breathing = p.hasPulse ? Math.min(1, p.respRate / 12) : 0
    if (breathing > this.oxygenation) {
      // Spontaneous breathing restores oxygenation over ~30 s.
      this.oxygenation += (breathing - this.oxygenation) * (dt / 30)
    } else {
      // Apnea (or too-slow breathing): oxygen runs down over ~3 minutes.
      this.oxygenation -= (dt / OXYGEN_DEPLETION_SECONDS) * (1 - breathing)
    }
    this.oxygenation = Math.min(1, Math.max(0, this.oxygenation))
    // Pulse-oximeter style lag.
    if (this.difficulty === 'simple') this.saturation = this.saturationTarget()
    else this.saturation += (this.saturationTarget() - this.saturation) * Math.min(1, dt / 12)
  }

  private updateVfDegradation(dt: number) {
    if (this.patient.rhythm !== 'VF_COARSE' || this.difficulty === 'simple') return
    if (!this.cpr.isCompressing(this.time)) this.vfNoFlowSeconds += dt
    if (this.vfNoFlowSeconds > 240 && !this.scenario?.noVfDegradation) {
      this.setRhythm('VF_FINE', false, undefined, 'VF has degraded to fine VF (prolonged no-flow time)')
    }
  }

  // ---------------------------------------------------------------- beats

  private scheduleFirstBeat() {
    this.nextBeatT = this.time + 0.4
    this.beats = []
  }

  private scheduleBeats(until: number) {
    const def = RHYTHMS[this.patient.rhythm]
    if (!def.organized || this.patient.rate <= 0) {
      this.nextBeatT = Math.max(this.nextBeatT, until)
      return
    }
    while (this.nextBeatT <= until) {
      this.beats.push({
        t: this.nextBeatT,
        morph: def.morphology,
        rate: this.patient.rate,
        perfused: this.patient.hasPulse,
        fired: false,
      })
      const mean = 60 / this.patient.rate
      const jitter = def.irregularity * (this.random() * 2 - 1)
      this.nextBeatT += mean * (1 + jitter)
    }
    if (this.patient.rhythm === 'CHB') {
      while (this.nextPWaveT <= until) {
        this.pWaves.push(this.nextPWaveT)
        this.nextPWaveT += 60 / 78
      }
    }
  }

  private fireBeats(now: number) {
    for (const b of this.beats) {
      if (b.fired || b.t > now) continue
      b.fired = true
      this.beatListeners.forEach((l) => l({ perfused: b.perfused }))
      if (this.defib.pendingSyncShock && this.defib.charged) {
        this.deliverShock(true)
      }
    }
  }

  // ---------------------------------------------------------------- waveforms

  private ecgSample(t: number): number {
    if (!this.connections.ecgLeads && !this.connections.pads) return Number.NaN
    let v = continuousEcg(this.patient.rhythm, t)
    for (const b of this.beats) {
      const dt = t - b.t
      if (dt > -0.35 && dt < 0.7) v += beatWaveform(dt, b.morph, b.rate)
    }
    for (const p of this.pWaves) v += pWave(t - p)
    // Compression artifact: chest compressions show up as large waves on the ECG.
    v += 0.9 * this.compressionDepthAt(t) / 55
    // Shock artifact: saturating spike, then baseline recovery.
    const sd = t - this.shockArtifactT
    if (sd >= 0 && sd < 1.2) v += sd < 0.04 ? 3 : 1.8 * Math.exp(-sd / 0.18) * (sd < 0.3 ? -1 : 0.2)
    // Small noise.
    v += (this.random() - 0.5) * 0.02
    return v
  }

  /** Current compression depth (mm) at time t, for waveform synthesis. */
  private compressionDepthAt(t: number): number {
    const list = this.cpr.compressions
    for (let i = list.length - 1; i >= Math.max(0, list.length - 3); i--) {
      const c = list[i]
      const dt = t - c.t
      if (dt >= 0 && dt < 0.3) return c.depthMm * compressionShape(dt)
    }
    return 0
  }

  private plethSample(t: number): number {
    if (!this.connections.spo2Probe) return Number.NaN
    let v = 0
    const amp = Math.min(1.2, Math.max(0.15, (this.patient.systolic - 40) / 80))
    for (const b of this.beats) {
      if (!b.perfused) continue
      const dt = t - b.t - 0.18
      v += amp * plethPulse(dt)
    }
    if (!this.patient.hasPulse) v += 0.35 * (this.compressionDepthAt(t - 0.1) / 55)
    return v + (this.random() - 0.5) * 0.01
  }

  private co2Sample(t: number): number {
    if (!this.connections.capnoLine) return Number.NaN
    let b: Breath | undefined
    for (let i = this.breaths.length - 1; i >= 0; i--) {
      if (this.breaths[i].t <= t) {
        b = this.breaths[i]
        break
      }
    }
    if (!b) return 0
    const phase = t - b.t
    if (phase < b.ti) return 0
    const te = phase - b.ti
    const maxExp = 3.5
    if (te < maxExp) {
      const rise = 1 - Math.exp(-te / 0.12)
      const slope = 0.9 + 0.1 * Math.min(1, te / 2)
      return b.peak * rise * slope
    }
    return b.peak * Math.exp(-(te - maxExp) / 0.15)
  }

  private cprSample(t: number): number {
    return this.compressionDepthAt(t)
  }

  // ---------------------------------------------------------------- breathing

  private scheduleSpontaneousBreaths(now: number) {
    if (!this.patient.hasPulse || this.patient.respRate <= 0) {
      this.nextSpontBreathT = Math.max(this.nextSpontBreathT, now + 1)
      return
    }
    if (now >= this.nextSpontBreathT) {
      const interval = 60 / this.patient.respRate
      this.breaths.push({ t: now, peak: this.currentEtco2Target(now), ti: Math.min(1.5, interval * 0.4) })
      this.nextSpontBreathT = now + interval * (1 + (this.random() - 0.5) * 0.1)
    }
  }

  /** EtCO2 an exhaled breath would show right now. */
  private currentEtco2Target(now: number): number {
    if (this.patient.hasPulse) {
      return this.patient.etco2 + this.roscEtco2Boost * 12 + (this.random() - 0.5) * 1.5
    }
    // During arrest EtCO2 reflects the blood flow CPR is generating.
    const flow = this.cpr.flowIndex(now, 15)
    const scale = (this.cause?.etco2Scale ?? 1) * (this.hyperventilating(now) ? 0.75 : 1)
    return Math.max(2, (4 + 18 * flow) * scale + (this.random() - 0.5) * 2)
  }

  // ---------------------------------------------------------------- rescuer actions

  compress(c: CompressionInput) {
    const now = this.time
    const wasCompressing = this.cpr.isCompressing(now)
    this.cpr.addCompression(now, c)
    if (!this.patient.hasPulse && this.arrestOnset !== null && this.firstCompressionAfterArrest === null) {
      this.firstCompressionAfterArrest = now
      this.addLog('cpr', `First compression ${fmtSec(now - this.arrestOnset)} after arrest`, 'good')
    }
    if (!wasCompressing) {
      this.addLog('cpr', 'Compressions started')
      if (this.awaitingPostShock) {
        const pause = now - this.awaitingPostShock.t
        this.awaitingPostShock.postShockPause = pause
        this.addLog('cpr', `Post-shock pause ${pause.toFixed(1)} s`, pause <= 10 ? 'good' : 'warn')
        this.awaitingPostShock = null
      }
    }
    // Compressions on someone with a pulse (a few seconds of grace right after ROSC).
    if (this.pulsePalpable() && !(this.roscAt !== null && now - this.roscAt < 20)) {
      this.compressionsWithPulse++
      if (!wasCompressing || !this.warnedPulseCompressions) {
        this.addLog('cpr', 'Compressions on a patient with a pulse', 'warn')
        this.warnedPulseCompressions = true
      }
    }
    // AED: motion during analysis.
    if (this.defib.mode === 'aed' && this.defib.aedPhase === 'analyzing') {
      this.setAedPhase('motion', 'Motion detected. Stop motion.')
    }
    if (this.defib.mode === 'aed' && this.defib.aedPhase === 'motion') {
      this.aedPhaseStartedAt = now
    }
    this.invalidate()
  }

  /**
   * Why this breath would be too fast, or null if it is fine.
   * - CPR without an advanced airway: 2 breaths per cycle of compressions
   *   (30:2, or 15:2 for a child or infant with two rescuers).
   * - Advanced airway, or a pulse (rescue breathing): 1 breath every 6 s for
   *   an adult, every 2-3 s for a child or infant.
   */
  breathTooFast(now = this.time): string | null {
    const t = this.cpr.targets
    const vents = this.cpr.ventilations
    const last = vents[vents.length - 1]
    if (!last) return null
    const cycleCpr = !this.patient.hasPulse && !this.advancedAirway
    if (cycleCpr) {
      const comps = this.cpr.compressions
      let since = 0
      for (let i = comps.length - 1; i >= 0 && comps[i].t > last.t; i--) since++
      if (since === 0) {
        let inPause = 0
        const lastComp = comps[comps.length - 1]?.t ?? -Infinity
        for (let i = vents.length - 1; i >= 0 && vents[i].t > lastComp; i--) inPause++
        return inPause >= 2 ? `more than 2 breaths between compressions` : null
      }
      const min = Math.round(t.ratio * 0.6)
      return since < min ? `breaths after only ${since} compressions (aim for ${t.ratio}:2)` : null
    }
    const gap = now - last.t
    const minGap = t.breathIntervalMin * 0.9
    return gap < minGap ? `breaths ${gap.toFixed(1)} s apart (aim for 1 every ${t.size === 'adult' ? '6' : '2–3'} s)` : null
  }

  ventilate(v: VentilationInput) {
    const now = this.time
    const t = this.cpr.targets
    const tooFast = this.breathTooFast(now)
    if (this.needsRescueBreaths()) {
      this.rescueBreaths++
      this.firstRescueBreathAt ??= now
    }
    this.cpr.addVentilation(now, v, tooFast !== null)
    const peak = this.currentEtco2Target(now) * Math.min(1, v.volumeMl / (t.ventVolumeIdealMl * 0.7))
    this.breaths.push({ t: now, peak, ti: 1 })
    // Oxygen delivered; volumes above the target add nothing more.
    this.oxygenation = Math.min(1, this.oxygenation + OXYGEN_PER_BREATH * Math.min(1.2, v.volumeMl / t.ventVolumeIdealMl))
    let note = ''
    if (v.volumeMl > t.ventVolumeMaxMl) note = ' (excessive volume)'
    else if (v.volumeMl < t.ventVolumeMinMl) note = ' (inadequate volume)'
    this.addLog('ventilation', `Ventilation ${Math.round(v.volumeMl)} mL${note}`, note ? 'warn' : 'info')
    if (tooFast && now - this.lastHypervWarn > 10) {
      this.lastHypervWarn = now
      this.addLog('ventilation', `Hyperventilation: ${tooFast}`, 'warn')
    }
  }

  setAdvancedAirway(on: boolean) {
    this.advancedAirway = on
    this.addLog('airway', on ? 'Advanced airway placed (ventilate 1 breath every 6 s, continuous compressions)' : 'Advanced airway removed')
  }

  setConnection<K extends keyof Connections>(key: K, value: boolean) {
    if (this.connections[key] === value) return
    this.connections = { ...this.connections, [key]: value }
    const names: Record<keyof Connections, string> = {
      ecgLeads: 'ECG leads',
      pads: 'Defibrillation pads',
      spo2Probe: 'SpO2 probe',
      capnoLine: 'EtCO2 line',
      bpCuff: 'BP cuff',
    }
    this.addLog('connection', `${names[key]} ${value ? 'attached' : 'removed'}`)
    if (key === 'pads' && !value) this.disarm('Pads removed')
    if (key === 'pads' && value && this.defib.mode === 'aed') this.startAedAnalysis()
    this.notify()
  }

  giveDrug(drug: DrugId) {
    const d = DRUGS[drug]
    this.drugsGiven.push({ t: this.time, drug })
    this.addLog('drug', `${d.label} ${this.drugDose(drug)}`)
    if (this.scenario?.onDrug?.(this, drug)) {
      this.notify()
      return
    }
    this.defaultDrugEffect(drug)
    this.notify()
  }

  drugDose(drug: DrugId): string {
    return drugDose(drug, this.patientSize, this.weightKg)
  }

  private defaultDrugEffect(drug: DrugId) {
    const p = this.patient
    switch (drug) {
      case 'naloxone':
        this.addLog('drug', 'Naloxone: no obvious response')
        break
      case 'epinephrine':
        this.drugBoostUntil = this.time + 240
        if (p.hasPulse) this.setVitals({ rate: p.rate + 15, systolic: p.systolic + 25, diastolic: p.diastolic + 12 })
        break
      case 'amiodarone300':
      case 'amiodarone150':
      case 'lidocaine':
        this.antiarrhythmicGiven = true
        break
      case 'adenosine6':
      case 'adenosine12': {
        if (p.rhythm === 'SVT' && p.hasPulse) {
          const converts = this.random() < (drug === 'adenosine6' ? 0.6 : 0.85)
          this.schedule(8, () => {
            // Brief pause in ventricular activity (AV block), then the result.
            this.pauseBeats(4)
            this.addLog('rhythm', 'Transient pause after adenosine')
            this.schedule(4, () => {
              if (converts) this.setRhythm('NSR', true, 88, 'Converted to sinus rhythm after adenosine')
              else this.addLog('rhythm', 'SVT persists after adenosine', 'warn')
            })
          })
        }
        break
      }
      case 'atropine':
        if (p.hasPulse && p.rhythm === 'SINUS_BRADY') {
          this.schedule(30, () => this.setVitals({ rate: Math.max(p.rate, 72), systolic: p.systolic + 15 }))
        }
        break
    }
  }

  // ---------------------------------------------------------------- defibrillator

  setMode(mode: MonitorMode) {
    if (this.defib.mode === mode) return
    this.disarm()
    this.defib = { ...this.defib, mode, sync: false, pendingSyncShock: false }
    this.addLog('defib', `Mode: ${mode === 'aed' ? 'AED' : mode === 'manual' ? 'Manual defib' : 'Monitor'}`)
    if (mode === 'aed') {
      this.aedShockNumber = 0
      if (this.connections.pads) this.startAedAnalysis()
      else this.setAedPhase('attach-pads', 'Apply pads to patient\'s bare chest. Plug in connector.')
    } else {
      this.defib = { ...this.defib, aedPrompt: '' }
    }
    this.notify()
  }

  selectEnergy(energyJ: number) {
    if (this.defib.mode !== 'manual') return
    if (this.defib.charged || this.defib.charging) this.disarm('Energy changed')
    this.defib = { ...this.defib, energyJ }
    this.notify()
  }

  stepEnergy(direction: 1 | -1) {
    const i = ENERGY_LEVELS.indexOf(this.defib.energyJ)
    const next = ENERGY_LEVELS[Math.min(ENERGY_LEVELS.length - 1, Math.max(0, (i < 0 ? 11 : i) + direction))]
    this.selectEnergy(next)
  }

  toggleSync() {
    if (this.defib.mode !== 'manual') return
    this.defib = { ...this.defib, sync: !this.defib.sync, pendingSyncShock: false }
    this.addLog('defib', `Sync ${this.defib.sync ? 'ON' : 'OFF'}`)
    this.notify()
  }

  charge() {
    if (this.defib.mode !== 'manual') return
    if (!this.connections.pads) {
      this.addLog('defib', 'Cannot charge: connect pads', 'warn')
      this.notify()
      return
    }
    if (this.defib.charging || this.defib.charged) return
    this.chargeStartedAt = this.time
    this.defib = { ...this.defib, charging: true, chargeProgress: 0 }
    this.addLog('defib', `Charging to ${this.defib.energyJ} J`)
    this.cpr.notePauseReason('charge/shock')
    this.notify()
  }

  private chargeDuration() {
    return 1.5 + (this.defib.energyJ / 360) * 5
  }

  private updateCharge(now: number) {
    const d = this.defib
    if (d.charging) {
      const p = Math.min(1, (now - this.chargeStartedAt) / this.chargeDuration())
      this.defib = { ...d, chargeProgress: p }
      if (p >= 1) {
        this.defib = { ...this.defib, charging: false, charged: true }
        this.chargedAt = now
        this.addLog('defib', `Charged to ${d.energyJ} J`)
        if (d.mode === 'aed') this.setAedPhase('shock-ready', 'Stand clear. Press the flashing shock button now.')
      }
    } else if (d.charged && now - this.chargedAt > CHARGE_TIMEOUT_SECONDS) {
      this.disarm('Charge timed out')
      if (d.mode === 'aed') this.setAedPhase('cpr', 'Shock cancelled. Start CPR.', AED_CPR_SECONDS)
    }
  }

  disarm(reason?: string) {
    if (!this.defib.charged && !this.defib.charging) return
    this.defib = { ...this.defib, charged: false, charging: false, chargeProgress: 0, pendingSyncShock: false }
    this.addLog('defib', `Disarmed${reason ? `: ${reason}` : ''}`)
    this.notify()
  }

  /** Shock button pressed. With sync on, the shock waits for the next R wave. */
  pressShock() {
    if (!this.defib.charged) return
    if (this.defib.mode === 'manual' && this.defib.sync) {
      this.defib = { ...this.defib, pendingSyncShock: true }
      this.addLog('defib', 'Shock button held: waiting for R wave (sync)')
      this.notify()
      return
    }
    this.deliverShock(false)
  }

  private deliverShock(synchronized: boolean) {
    const now = this.time
    const energyJ = this.defib.energyJ
    const p = this.patient
    const shockNumber = this.defib.shockCount + 1
    this.defib = { ...this.defib, charged: false, chargeProgress: 0, pendingSyncShock: false, shockCount: shockNumber }
    this.shockArtifactT = now

    const sinceComp = this.cpr.sinceLastCompression(now)
    const preShockPause = Number.isFinite(sinceComp) ? sinceComp : null
    const record: ShockRecord = {
      t: now,
      energyJ,
      synchronized,
      rhythm: p.rhythm,
      hasPulse: p.hasPulse,
      preShockPause,
      postShockPause: null,
      success: false,
    }
    this.shocks.push(record)
    this.addLog(
      'defib',
      `Shock #${shockNumber} delivered: ${energyJ} J${synchronized ? ' (synchronized)' : ''} into ${describeRhythm(p.rhythm, p.hasPulse)}`,
    )
    if (sinceComp < 0.4) {
      this.addLog('safety', 'SAFETY: shock delivered while a rescuer was touching the patient', 'critical')
    }
    if (this.patientSize !== 'adult' && this.defib.mode === 'manual' && !synchronized) {
      const perKg = energyJ / this.weightKg
      const want = this.shocks.length === 1 ? 2 : 4
      const ok = perKg >= want * 0.75 && perKg <= Math.max(want * 1.5, 4.5) && perKg <= 10
      this.addLog(
        'defib',
        `Energy ${perKg.toFixed(1)} J/kg (PALS: 2 J/kg first, then 4 J/kg, max 10 J/kg)`,
        ok ? 'info' : 'warn',
      )
    }
    if (preShockPause !== null && !p.hasPulse) {
      this.addLog('cpr', `Pre-shock pause ${preShockPause.toFixed(1)} s`, preShockPause <= 10 ? 'good' : 'warn')
    }
    if (!p.hasPulse && this.arrestOnset !== null && this.firstShockAfterArrest === null) {
      this.firstShockAfterArrest = now
    }
    this.cpr.notePauseReason('post-shock')
    this.awaitingPostShock = p.hasPulse ? null : record

    const ctx: ShockContext = { shockNumber, energyJ, synchronized, rhythm: p.rhythm, hasPulse: p.hasPulse }
    const handled = this.scenario?.onShock?.(this, ctx)
    if (handled === undefined || handled === 'default') record.success = this.defaultShockResponse(ctx)
    else record.success = handled === 'success'

    this.shockListeners.forEach((l) => l(record))
    if (this.defib.mode === 'aed') {
      this.aedShockNumber++
      this.setAedPhase('cpr', 'Shock delivered. Begin CPR.', AED_CPR_SECONDS)
    }
    this.notify()
  }

  /** Probability that a shock terminates VF / pulseless VT right now. */
  shockSuccessProbability(energyJ: number): number {
    const base = energyJ >= 150 ? 0.6 : energyJ >= 100 ? 0.4 : energyJ >= 50 ? 0.15 : 0.03
    const sinceArrest = this.arrestOnset !== null ? this.time - this.arrestOnset : 0
    // Early defibrillation works; after ~1 min perfusion from CPR matters.
    const early = sinceArrest < 60 ? 1 : 0
    const quality = Math.max(early, 0.3 + 0.7 * this.perfusionReserve)
    const fine = this.patient.rhythm === 'VF_FINE' ? 0.6 : 1
    const drug = (this.time < this.drugBoostUntil ? 1.15 : 1) * (this.antiarrhythmicGiven ? 1.2 : 1)
    return Math.min(0.9, base * quality * fine * drug)
  }

  private defaultShockResponse(ctx: ShockContext): boolean {
    const { rhythm, hasPulse, synchronized } = ctx
    // A child needs far less energy: compare doses per kg with an 80 kg adult.
    const energyJ = this.patientSize === 'adult' ? ctx.energyJ : Math.min(360, (ctx.energyJ / this.weightKg) * 80)
    if (isShockableArrest(rhythm, hasPulse)) {
      const policy = this.scenario?.shockPolicy
      let success: boolean
      if (this.difficulty === 'simple') {
        // BLS mode: any shock into a shockable rhythm works, so early AED use is rewarded.
        success = true
      } else if (policy?.convertOnShock !== undefined) {
        const enoughCpr = this.perfusionReserve >= (policy.minPerfusion ?? 0.25) ||
          (this.arrestOnset !== null && this.time - this.arrestOnset < 60)
        success = ctx.shockNumber >= policy.convertOnShock && enoughCpr && energyJ >= 100
        if (ctx.shockNumber >= policy.convertOnShock && !enoughCpr) {
          this.addLog('defib', 'Shock unsuccessful: coronary perfusion was low (more CPR needed before the shock)', 'warn')
        }
      } else {
        success = this.random() < this.shockSuccessProbability(energyJ)
      }
      if (success) {
        this.schedule(2, () => this.achieveRosc('Defibrillation successful'))
        // Brief post-shock pause in electrical activity.
        this.setRhythm('ASYSTOLE', false, 0, undefined, false)
      } else if (rhythm === 'VT') {
        this.setRhythm('VF_COARSE', false, undefined, 'Pulseless VT degenerated to VF after shock')
      }
      return success
    }
    if (!hasPulse) {
      this.addLog('defib', 'Shock delivered for a non-shockable rhythm (no benefit)', 'critical')
      return false
    }
    // Patient has a pulse.
    if (!synchronized) {
      if (RHYTHMS[rhythm].organized) {
        this.addLog('safety', 'Unsynchronized shock on a perfusing rhythm: R-on-T caused VF', 'critical')
        this.setRhythm('VF_COARSE', false, undefined)
      }
      return false
    }
    const threshold = rhythm === 'VT' ? 100 : rhythm === 'AFIB' ? 120 : 50
    if (energyJ >= threshold && (rhythm === 'SVT' || rhythm === 'VT' || rhythm === 'AFIB')) {
      this.setRhythm('NSR', true, 88, 'Synchronized cardioversion successful')
      this.setVitals({ systolic: Math.max(this.patient.systolic, 112), diastolic: Math.max(this.patient.diastolic, 70) })
      return true
    }
    this.addLog('defib', 'Cardioversion did not convert the rhythm (consider higher energy)', 'warn')
    return false
  }

  // ---------------------------------------------------------------- AED

  private setAedPhase(phase: AedPhase, prompt: string, timer = 0) {
    this.defib = { ...this.defib, aedPhase: phase, aedPrompt: prompt, aedTimer: timer }
    this.aedPhaseStartedAt = this.time
    this.addLog('aed', `AED: ${prompt}`)
    this.promptListeners.forEach((l) => l(prompt))
    if (phase === 'analyzing' || phase === 'motion') this.cpr.notePauseReason('rhythm analysis')
    this.notify()
  }

  /** "Analyze" button on the AED, or automatic after pads are attached. */
  startAedAnalysis() {
    if (this.defib.mode !== 'aed') return
    if (!this.connections.pads) {
      this.setAedPhase('attach-pads', 'Apply pads to patient\'s bare chest. Plug in connector.')
      return
    }
    this.disarm()
    this.setAedPhase('analyzing', 'Analyzing heart rhythm. Do not touch the patient.', AED_ANALYSIS_SECONDS)
  }

  private updateAed(now: number) {
    const d = this.defib
    if (d.mode !== 'aed') return
    const elapsed = now - this.aedPhaseStartedAt
    switch (d.aedPhase) {
      case 'attach-pads':
        if (elapsed > 12) this.setAedPhase('attach-pads', 'Apply pads to patient\'s bare chest. Plug in connector.')
        break
      case 'motion':
        if (this.cpr.sinceLastCompression(now) > 1.5) this.startAedAnalysis()
        else if (elapsed > 4) this.setAedPhase('motion', 'Motion detected. Stop motion.')
        break
      case 'analyzing': {
        this.defib = { ...this.defib, aedTimer: Math.max(0, AED_ANALYSIS_SECONDS - elapsed) }
        if (elapsed >= AED_ANALYSIS_SECONDS) {
          const r = this.patient.rhythm
          const shockable = RHYTHMS[r].aedShockable(this.patient.rate)
          if (shockable) {
            // Pediatric pads attenuate the dose to about 50 J.
            const energy = this.patientSize === 'adult' ? AED_ENERGY_SEQUENCE[Math.min(this.aedShockNumber, AED_ENERGY_SEQUENCE.length - 1)] : 50
            this.defib = { ...this.defib, energyJ: energy, charging: true, chargeProgress: 0 }
            this.chargeStartedAt = now
            this.setAedPhase('charging', 'Shock advised. Charging. Stay clear of patient.')
          } else {
            this.setAedPhase('cpr', 'No shock advised. Start CPR.', AED_CPR_SECONDS)
          }
        }
        break
      }
      case 'cpr': {
        const left = AED_CPR_SECONDS - elapsed
        this.defib = { ...this.defib, aedTimer: Math.max(0, left) }
        if (left <= 0) {
          this.setAedPhase('analyzing', 'Stop CPR. Analyzing heart rhythm. Do not touch the patient.', AED_ANALYSIS_SECONDS)
        }
        break
      }
      default:
        break
    }
  }

  // ---------------------------------------------------------------- instructor / scenario controls

  setRhythm(rhythm: RhythmId, hasPulse: boolean, rate?: number, message?: string, log = true) {
    const prev = this.patient
    const def = RHYTHMS[rhythm]
    const newRate = rate ?? (def.organized ? (prev.rhythm === rhythm ? prev.rate : def.defaultRate) : 0)
    this.patient = { ...prev, rhythm, hasPulse: def.organized ? hasPulse : false, rate: def.organized ? newRate : 0 }
    if (rhythm !== prev.rhythm && rhythm !== 'VF_COARSE') this.vfNoFlowSeconds = 0
    // Re-schedule beats that have not happened yet with the new rhythm.
    const future = this.beats.filter((b) => b.t > this.time + 0.05)
    this.beats = this.beats.filter((b) => b.t <= this.time + 0.05)
    if (future.length) this.nextBeatT = future[0].t
    if (def.organized && !RHYTHMS[prev.rhythm].organized) this.nextBeatT = this.time + 0.3
    if (log) {
      this.addLog('rhythm', message ?? `Rhythm: ${describeRhythm(rhythm, this.patient.hasPulse)}${this.patient.rate ? ` ${this.patient.rate}/min` : ''}`)
    }
    if (prev.hasPulse && !this.patient.hasPulse) this.markArrest()
    if (!prev.hasPulse && this.patient.hasPulse) this.lastPulseChange = this.time
    this.notify()
  }

  /** Times of QRS complexes already on screen (for sync markers). */
  recentBeatTimes(): number[] {
    return this.beats.filter((b) => b.fired).map((b) => b.t)
  }

  /** Rescuer checks for a carotid pulse. Returns what they would feel. */
  checkPulse(): boolean {
    const present = this.pulsePalpable()
    this.pulseChecks++
    this.cpr.notePauseReason('pulse check')
    this.addLog('cpr', `Pulse check: ${present ? 'pulse present' : 'no pulse'}`)
    return present
  }

  // ---------------------------------------------------------------- H's and T's

  /** Rescuer assesses the patient. Returns what they find. */
  assess(id: AssessmentId): string {
    const finding = this.cause?.findings[id] ?? NORMAL_FINDINGS[id]
    if (!this.assessed.some((a) => a.id === id)) this.assessed.push({ id, finding })
    this.addLog('assessment', finding)
    this.notify()
    return finding
  }

  /** Rescuer names (or un-names) a cause they suspect. */
  toggleSuspect(id: CauseId) {
    if (this.suspected.includes(id)) {
      this.suspected = this.suspected.filter((c) => c !== id)
      this.addLog('assessment', `No longer suspected: ${causeLabel(id)}`)
    } else {
      this.suspected = [...this.suspected, id]
      this.addLog('assessment', `Suspected cause: ${causeLabel(id)}`)
    }
    this.notify()
  }

  /** Rescuer treats a possible cause. */
  treat(id: TreatmentId) {
    this.treatments.push({ t: this.time, id })
    const c = this.cause
    const right = !!c && c.treatments.includes(id)
    this.addLog('drug', treatmentLabel(id))
    if (right && this.causeTreatedAt === null) {
      this.markCauseTreated()
      if (c.response) this.addLog('assessment', c.response)
    } else if (!right) {
      this.addLog('assessment', 'No change noted.')
    }
    this.notify()
  }

  /** Suppress ventricular beats for `seconds` (e.g. adenosine effect). */
  pauseBeats(seconds: number) {
    this.beats = this.beats.filter((b) => b.t <= this.time)
    this.nextBeatT = this.time + seconds
  }

  setVitals(v: Partial<PatientState>) {
    const { rhythm, hasPulse, ...rest } = v
    if (rhythm !== undefined || hasPulse !== undefined) {
      this.setRhythm(rhythm ?? this.patient.rhythm, hasPulse ?? this.patient.hasPulse, rest.rate)
    }
    this.patient = { ...this.patient, ...rest }
    if (rest.spo2 !== undefined) {
      // Instructor override: show the chosen value now.
      this.oxygenation = 1
      this.saturation = rest.spo2
    }
    this.notify()
  }

  private markArrest() {
    this.lastPulseChange = this.time
    if (this.arrestOnset === null) {
      this.arrestOnset = this.time
      this.addLog('rhythm', `CARDIAC ARREST: ${describeRhythm(this.patient.rhythm, false)}`, 'critical')
    } else {
      this.addLog('rhythm', `Re-arrest: ${describeRhythm(this.patient.rhythm, false)}`, 'critical')
    }
    // Patient stops breathing.
    this.nextSpontBreathT = Infinity
  }

  achieveRosc(reason = 'Return of spontaneous circulation') {
    const r = this.scenario?.roscState ?? {}
    this.patient = {
      ...this.patient,
      rhythm: 'SINUS_TACH',
      hasPulse: true,
      rate: 108,
      systolic: 92,
      diastolic: 56,
      spo2: 97,
      respRate: 8,
      etco2: 38,
      ...r,
    }
    this.nextBeatT = this.time + 0.2
    this.nextSpontBreathT = this.time + 3
    this.roscEtco2Boost = 1
    // The probe picks up a low reading first, then it moves toward the target.
    this.saturation = Math.min(this.saturationTarget(), 86)
    this.lastPulseChange = this.time
    if (this.roscAt === null) this.roscAt = this.time
    this.awaitingPostShock = null
    this.addLog('rhythm', `ROSC: ${reason}. ${describeRhythm(this.patient.rhythm, true)} ${this.patient.rate}/min`, 'good')
    this.notify()
  }

  // ---------------------------------------------------------------- NIBP & alarms

  startNibp() {
    if (!this.connections.bpCuff) {
      this.addLog('connection', 'NIBP: no cuff attached', 'warn')
      return
    }
    if (this.nibpMeasuringUntil !== null) return
    this.nibpMeasuringUntil = this.time + 18
    this.addLog('defib', 'NIBP measurement started')
    this.notify()
  }

  setNibpAuto(minutes: number) {
    this.nibpAutoMinutes = minutes
    this.nextAutoNibp = minutes > 0 ? this.time + minutes * 60 : Infinity
    this.notify()
  }

  private updateNibp(now: number) {
    if (now >= this.nextAutoNibp) {
      this.startNibp()
      this.nextAutoNibp = now + this.nibpAutoMinutes * 60
    }
    if (this.nibpMeasuringUntil === null || now < this.nibpMeasuringUntil) return
    this.nibpMeasuringUntil = null
    const p = this.patient
    if (p.hasPulse && p.systolic > 40) {
      const sys = Math.round(p.systolic + (this.random() - 0.5) * 6)
      const dia = Math.round(p.diastolic + (this.random() - 0.5) * 4)
      this.nibp = { t: now, systolic: sys, diastolic: dia, map: Math.round(dia + (sys - dia) / 3) }
      this.addLog('defib', `NIBP ${sys}/${dia} (${this.nibp.map})`)
    } else {
      this.nibp = { t: now, systolic: null, diastolic: null, map: null }
      this.addLog('defib', 'NIBP: unable to measure (no pulse detected)', 'warn')
    }
  }

  silenceAlarms(seconds = 120) {
    this.alarmsSilencedUntil = this.time + seconds
    this.notify()
  }

  displayedHr(): number | null {
    if (!this.connections.ecgLeads && !this.connections.pads) return null
    const def = RHYTHMS[this.patient.rhythm]
    if (!def.organized) return isVF(this.patient.rhythm) ? null : 0
    const fired = this.beats.filter((b) => b.fired)
    if (fired.length < 3) return this.patient.rate
    const recent = fired.slice(-5)
    const span = recent[recent.length - 1].t - recent[0].t
    return span > 0 ? Math.round((60 * (recent.length - 1)) / span) : this.patient.rate
  }

  private displayedEtco2(): { etco2: number | null; rr: number | null } {
    if (!this.connections.capnoLine) return { etco2: null, rr: null }
    const last = this.breaths[this.breaths.length - 1]
    if (!last || this.time - last.t > 30) return { etco2: 0, rr: 0 }
    const recent = this.breaths.filter((b) => this.time - b.t < 60)
    let rr: number | null = null
    if (recent.length >= 2) {
      const span = recent[recent.length - 1].t - recent[0].t
      rr = span > 0 ? Math.round((60 * (recent.length - 1)) / span) : null
    }
    return { etco2: Math.round(last.peak), rr }
  }

  private computeAlarms(hr: number | null, spo2: number | null, etco2: number | null): Alarm[] {
    const a: Alarm[] = []
    const p = this.patient
    const ecgOn = this.connections.ecgLeads || this.connections.pads
    if (!ecgOn) a.push({ id: 'leads', label: 'ECG LEADS OFF', level: 'low' })
    else if (isVF(p.rhythm)) a.push({ id: 'vf', label: 'VFIB / VTACH', level: 'high' })
    else if (p.rhythm === 'VT') a.push({ id: 'vt', label: 'VTACH', level: 'high' })
    else if (p.rhythm === 'ASYSTOLE') a.push({ id: 'asys', label: 'ASYSTOLE', level: 'high' })
    else if (hr !== null && hr > 150) a.push({ id: 'hrhi', label: 'HR HIGH', level: 'medium' })
    else if (hr !== null && hr < 40) a.push({ id: 'hrlo', label: 'HR LOW', level: 'medium' })
    if (this.connections.spo2Probe) {
      if (spo2 === null) a.push({ id: 'spo2ns', label: 'SpO2 NO PULSE', level: 'medium' })
      else if (spo2 < 90) a.push({ id: 'spo2lo', label: 'SpO2 LOW', level: 'medium' })
    }
    if (this.connections.capnoLine && etco2 === 0) a.push({ id: 'apnea', label: 'APNEA', level: 'medium' })
    if (this.nibp?.systolic && this.nibp.systolic < 90) a.push({ id: 'bplo', label: 'NIBP LOW', level: 'medium' })
    return a
  }

  // ---------------------------------------------------------------- snapshot

  getSnapshot(): MonitorSnapshot {
    if (this.snapshotCache) return this.snapshotCache
    const p = this.patient
    const hr = this.displayedHr()
    const perfusing = p.hasPulse && (this.difficulty === 'simple' || this.time - this.lastPulseChange > 4)
    const spo2 = this.connections.spo2Probe && perfusing ? Math.round(this.saturation) : null
    const pulseRate = spo2 !== null ? p.rate : null
    const { etco2, rr } = this.displayedEtco2()
    const nextEvents = this.scenario
      ? this.scenario.timeline
          .map((e, i) => ({ at: e.at, label: e.label, i }))
          .filter((e) => !this.firedScenarioEvents.has(e.i))
          .slice(0, 3)
          .map(({ at, label }) => ({ at, label }))
      : []
    this.snapshotCache = {
      time: this.time,
      running: this.running,
      speed: this.speed,
      patient: { ...p },
      rhythmLabel: describeRhythm(p.rhythm, p.hasPulse),
      connections: { ...this.connections },
      defib: { ...this.defib },
      cpr: this.cpr.snapshot(this.time, !p.hasPulse),
      hr,
      spo2,
      pulseRate,
      etco2,
      respRate: rr,
      nibp: this.nibp,
      nibpMeasuring: this.nibpMeasuringUntil !== null,
      nibpAutoMinutes: this.nibpAutoMinutes,
      alarms: this.computeAlarms(hr, spo2, etco2),
      alarmsSilencedFor: Math.max(0, this.alarmsSilencedUntil - this.time),
      advancedAirway: this.advancedAirway,
      difficulty: this.difficulty,
      scenarioId: this.scenario?.id ?? null,
      scenarioTitle: this.scenario?.title ?? null,
      nextScenarioEvents: nextEvents,
      shocks: [...this.shocks],
      arrestOnset: this.arrestOnset,
      firstCompressionAfterArrest: this.firstCompressionAfterArrest,
      firstShockAfterArrest: this.firstShockAfterArrest,
      roscAt: this.roscAt,
      drugsGiven: [...this.drugsGiven],
      logVersion: this.logVersion,
      patientSize: this.patientSize,
      weightKg: this.weightKg,
      targets: this.cpr.targets,
      workup: {
        cause: this.cause?.cause ?? null,
        assessed: [...this.assessed],
        suspected: [...this.suspected],
        treatments: this.treatments.map((x) => x.id),
        treatedAt: this.causeTreatedAt,
      },
      needsRescueBreaths: this.needsRescueBreaths(),
      pulseChecks: this.pulseChecks,
      hyperventilating: this.hyperventilating(),
    }
    return this.snapshotCache
  }
}

export function fmtSec(s: number): string {
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return m ? `${m}m ${sec}s` : `${sec}s`
}

export function fmtClock(s: number): string {
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
}
