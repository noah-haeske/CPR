import type { RhythmId } from './types'

export interface BeatMorphology {
  /** P wave amplitude (mV); 0 for no P wave. */
  p: number
  /** PR interval (s) – time from P peak to R peak. */
  pr: number
  /** QRS width scale: 1 = narrow, ~3-4 = wide ventricular complex. */
  qrsWidth: number
  r: number
  s: number
  /** T wave amplitude (mV); negative for inverted. */
  t: number
}

export interface RhythmDef {
  id: RhythmId
  label: string
  short: string
  defaultRate: number
  /** Organized rhythms generate discrete beats (and can carry a pulse). */
  organized: boolean
  /** RR irregularity, 0 = perfectly regular, 0.3 = very irregular. */
  irregularity: number
  morphology: BeatMorphology
  /** Rhythms an AED would advise a shock for. */
  aedShockable: (rate: number) => boolean
}

const NARROW: BeatMorphology = { p: 0.15, pr: 0.16, qrsWidth: 1, r: 1.2, s: -0.25, t: 0.3 }
const NARROW_NO_P: BeatMorphology = { ...NARROW, p: 0 }
const WIDE_VENTRICULAR: BeatMorphology = { p: 0, pr: 0, qrsWidth: 3.6, r: 1.5, s: -0.6, t: -0.55 }
const ESCAPE_WIDE: BeatMorphology = { p: 0, pr: 0, qrsWidth: 2.6, r: 1.0, s: -0.35, t: -0.3 }

const never = () => false

export const RHYTHMS: Record<RhythmId, RhythmDef> = {
  NSR: { id: 'NSR', label: 'Normal sinus rhythm', short: 'NSR', defaultRate: 80, organized: true, irregularity: 0.02, morphology: NARROW, aedShockable: never },
  SINUS_BRADY: { id: 'SINUS_BRADY', label: 'Sinus bradycardia', short: 'SB', defaultRate: 45, organized: true, irregularity: 0.02, morphology: NARROW, aedShockable: never },
  SINUS_TACH: { id: 'SINUS_TACH', label: 'Sinus tachycardia', short: 'ST', defaultRate: 120, organized: true, irregularity: 0.015, morphology: { ...NARROW, pr: 0.13 }, aedShockable: never },
  AFIB: { id: 'AFIB', label: 'Atrial fibrillation', short: 'AF', defaultRate: 110, organized: true, irregularity: 0.3, morphology: NARROW_NO_P, aedShockable: never },
  SVT: { id: 'SVT', label: 'Supraventricular tachycardia', short: 'SVT', defaultRate: 190, organized: true, irregularity: 0.005, morphology: { ...NARROW_NO_P, t: 0.2 }, aedShockable: never },
  CHB: { id: 'CHB', label: '3rd degree AV block', short: 'CHB', defaultRate: 35, organized: true, irregularity: 0.02, morphology: ESCAPE_WIDE, aedShockable: never },
  VT: { id: 'VT', label: 'Ventricular tachycardia', short: 'VT', defaultRate: 180, organized: true, irregularity: 0.01, morphology: WIDE_VENTRICULAR, aedShockable: (rate) => rate >= 150 },
  VF_COARSE: { id: 'VF_COARSE', label: 'Ventricular fibrillation (coarse)', short: 'VF', defaultRate: 0, organized: false, irregularity: 0, morphology: NARROW, aedShockable: () => true },
  VF_FINE: { id: 'VF_FINE', label: 'Ventricular fibrillation (fine)', short: 'fine VF', defaultRate: 0, organized: false, irregularity: 0, morphology: NARROW, aedShockable: () => true },
  ASYSTOLE: { id: 'ASYSTOLE', label: 'Asystole', short: 'ASYS', defaultRate: 0, organized: false, irregularity: 0, morphology: NARROW, aedShockable: never },
}

export const RHYTHM_ORDER: RhythmId[] = [
  'NSR', 'SINUS_BRADY', 'SINUS_TACH', 'AFIB', 'SVT', 'CHB', 'VT', 'VF_COARSE', 'VF_FINE', 'ASYSTOLE',
]

export function isVF(r: RhythmId): boolean {
  return r === 'VF_COARSE' || r === 'VF_FINE'
}

/** Clinically shockable arrest rhythm: VF, or VT without a pulse. */
export function isShockableArrest(r: RhythmId, hasPulse: boolean): boolean {
  return isVF(r) || (r === 'VT' && !hasPulse)
}

/** Human-readable rhythm name, including pulse status (PEA / pulseless VT). */
export function describeRhythm(r: RhythmId, hasPulse: boolean): string {
  const def = RHYTHMS[r]
  if (!def.organized || hasPulse) return def.label
  if (r === 'VT') return 'Pulseless ventricular tachycardia'
  return `PEA (${def.short} without pulse)`
}

const gauss = (x: number, mu: number, sigma: number) => Math.exp(-((x - mu) ** 2) / (2 * sigma * sigma))

/**
 * ECG voltage (mV) contributed by one beat, `dt` seconds after its R peak.
 * Built from Gaussian P, Q, R, S and T components.
 */
export function beatWaveform(dt: number, m: BeatMorphology, rate: number): number {
  if (dt < -0.35 || dt > 0.7) return 0
  const w = m.qrsWidth
  // QT shortens as the rate rises (Bazett-like scaling, clamped).
  const rr = 60 / Math.max(rate, 30)
  const qt = Math.min(0.42, Math.max(0.2, 0.4 * Math.sqrt(rr)))
  let v = 0
  if (m.p) v += m.p * gauss(dt, -m.pr, 0.025)
  v += -0.08 * gauss(dt, -0.022 * w, 0.008 * w)
  v += m.r * gauss(dt, 0, 0.011 * w)
  v += m.s * gauss(dt, 0.026 * w, 0.011 * w)
  v += m.t * gauss(dt, qt * 0.72 + 0.02 * (w - 1), 0.045 + 0.012 * (w - 1))
  return v
}

/** P wave alone (used for the independent atrial activity in complete heart block). */
export function pWave(dt: number): number {
  if (dt < -0.1 || dt > 0.1) return 0
  return 0.15 * gauss(dt, 0, 0.025)
}

/** Continuous (non-beat) ECG activity for fibrillation and baseline. */
export function continuousEcg(rhythm: RhythmId, t: number, amplitudeScale = 1): number {
  switch (rhythm) {
    case 'VF_COARSE':
    case 'VF_FINE': {
      const amp = (rhythm === 'VF_COARSE' ? 0.55 : 0.14) * amplitudeScale
      const env = 0.65 + 0.35 * Math.sin(2 * Math.PI * 0.23 * t) * Math.sin(2 * Math.PI * 0.07 * t + 1)
      const f1 = 4.6 + 0.6 * Math.sin(2 * Math.PI * 0.11 * t)
      return amp * env * (
        Math.sin(2 * Math.PI * f1 * t) +
        0.55 * Math.sin(2 * Math.PI * 6.3 * t + 1.7 * Math.sin(0.9 * t)) +
        0.3 * Math.sin(2 * Math.PI * 3.1 * t + 0.4)
      )
    }
    case 'AFIB':
      return 0.045 * (Math.sin(2 * Math.PI * 6.2 * t) + 0.7 * Math.sin(2 * Math.PI * 7.9 * t + 1.3) + 0.5 * Math.sin(2 * Math.PI * 4.7 * t + 0.6))
    case 'ASYSTOLE':
      return 0.03 * Math.sin(2 * Math.PI * 0.18 * t) + 0.015 * Math.sin(2 * Math.PI * 0.53 * t + 1)
    default:
      return 0
  }
}

/** Pulse-oximeter plethysmograph shape for one perfusing beat, dt after onset. */
export function plethPulse(dt: number): number {
  if (dt < 0 || dt > 0.9) return 0
  return 1.0 * gauss(dt, 0.13, 0.06) + 0.38 * gauss(dt, 0.36, 0.08)
}

/** Shape of one chest compression (0..1 of its depth), dt after it started. */
export function compressionShape(dt: number, duration = 0.28): number {
  if (dt < 0 || dt > duration) return 0
  return Math.sin((Math.PI * dt) / duration)
}
