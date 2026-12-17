// Core types shared by the simulation engine, the hardware layer and the UI.

export type RhythmId =
  | 'NSR'
  | 'SINUS_BRADY'
  | 'SINUS_TACH'
  | 'AFIB'
  | 'SVT'
  | 'CHB'
  | 'VT'
  | 'VF_COARSE'
  | 'VF_FINE'
  | 'ASYSTOLE'

export interface Vitals {
  /** Underlying rhythm rate (beats/min) for organized rhythms. */
  rate: number
  systolic: number
  diastolic: number
  spo2: number
  /** Spontaneous respiratory rate (breaths/min). 0 = apneic. */
  respRate: number
  /** End-tidal CO2 (mmHg) while the patient has a pulse. */
  etco2: number
  tempC: number
}

export interface PatientState extends Vitals {
  rhythm: RhythmId
  /** Whether the rhythm produces a palpable pulse / perfusion. */
  hasPulse: boolean
}

export interface Connections {
  ecgLeads: boolean
  pads: boolean
  spo2Probe: boolean
  capnoLine: boolean
  bpCuff: boolean
}

export type MonitorMode = 'monitor' | 'manual' | 'aed'

export type AedPhase =
  | 'attach-pads'
  | 'analyzing'
  | 'motion'
  | 'charging'
  | 'shock-ready'
  | 'cpr'

export interface DefibState {
  mode: MonitorMode
  energyJ: number
  charging: boolean
  chargeProgress: number
  charged: boolean
  sync: boolean
  pendingSyncShock: boolean
  shockCount: number
  aedPhase: AedPhase
  aedPrompt: string
  /** Seconds remaining in the current AED phase (analysis, CPR interval…). */
  aedTimer: number
}

export interface CompressionInput {
  /** Peak compression depth in millimetres. */
  depthMm: number
  /** True if the chest was allowed to fully recoil after the compression. */
  recoilComplete: boolean
  /** Optional: true if hand position was correct (if the manikin reports it). */
  handPositionOk?: boolean
}

export interface VentilationInput {
  volumeMl: number
}

export type DrugId =
  | 'epinephrine'
  | 'amiodarone300'
  | 'amiodarone150'
  | 'lidocaine'
  | 'adenosine6'
  | 'adenosine12'
  | 'atropine'
  | 'naloxone'

export type LogCategory =
  | 'scenario'
  | 'rhythm'
  | 'cpr'
  | 'ventilation'
  | 'defib'
  | 'drug'
  | 'airway'
  | 'connection'
  | 'safety'
  | 'instructor'
  | 'aed'
  | 'assessment'

export interface LogEntry {
  /** Simulation time in seconds. */
  t: number
  category: LogCategory
  message: string
  severity?: 'info' | 'good' | 'warn' | 'critical'
}

export interface Alarm {
  id: string
  label: string
  level: 'high' | 'medium' | 'low'
}

/** Patient size: sets compression depth, breath volume, ratio and doses. */
export type PatientSize = 'adult' | 'child' | 'infant'
