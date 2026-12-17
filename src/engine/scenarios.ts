import { CAUSE_CASES, findCauseCase, type CauseCase } from './causes'
import type { ShockContext, Simulator } from './simulator'
import type { Connections, DrugId, MonitorMode, PatientSize, PatientState } from './types'

export interface ScenarioEvent {
  /** Simulation time (s) when the event fires. */
  at: number
  label: string
  run: (sim: Simulator) => void
  /** Set false to keep the event out of the trainee-visible log. */
  log?: boolean
}

export interface Scenario {
  id: string
  title: string
  /** BLS scenarios appear in simple mode; all scenarios appear in advanced mode. */
  audience: 'BLS' | 'ALS'
  summary: string
  patientDescription: string
  objectives: string[]
  initial: {
    patient: Partial<PatientState>
    connections?: Partial<Connections>
    mode?: MonitorMode
    /** Starting blood oxygen content 0..1 (default 1). */
    oxygenation?: number
  }
  timeline: ScenarioEvent[]
  /**
   * Deterministic defibrillation outcome. Without it, shocks into VF/pVT
   * succeed with a probability based on energy and CPR quality.
   */
  shockPolicy?: { convertOnShock?: number; minPerfusion?: number }
  roscState?: Partial<PatientState>
  noVfDegradation?: boolean
  /** Return 'success' / 'fail' to override the default shock response. */
  onShock?: (sim: Simulator, ctx: ShockContext) => 'default' | 'success' | 'fail' | void
  /** Return true if the scenario fully handled the drug's effect. */
  onDrug?: (sim: Simulator, drug: DrugId) => boolean | void
  onTick?: (sim: Simulator, dt: number) => void
  /** Built by an instructor in the scenario builder. */
  custom?: boolean
  /** Default adult. Sets CPR targets, breath size, ratio and weight-based doses. */
  patientSize?: PatientSize
  weightKg?: number
  /** Reversible cause (H's and T's) the trainee has to find and treat. */
  cause?: CauseCase
  /** Pick one of these causes at random each time the scenario loads. */
  causePool?: CauseCase[]
  /** Score whether naloxone was given (opioid overdose). */
  expectNaloxone?: boolean
}

const NO_CONNECTIONS: Partial<Connections> = {
  ecgLeads: false,
  pads: false,
  spo2Probe: false,
  capnoLine: false,
  bpCuff: false,
}

const epiCount = (sim: Simulator) => sim.drugsGiven.filter((d) => d.drug === 'epinephrine').length

/** Good-volume breaths given since the patient arrested. */
const goodVentsSinceArrest = (sim: Simulator) => {
  const t = sim.cpr.targets
  const from = sim.arrestOnset ?? 0
  return sim.cpr.ventilations.filter((v) => v.t >= from && v.volumeMl >= t.ventVolumeMinMl && v.volumeMl <= t.ventVolumeMaxMl).length
}

/** Compressions given since the patient arrested. */
const compressionsSinceArrest = (sim: Simulator) => {
  const from = sim.arrestOnset ?? 0
  return sim.cpr.compressions.filter((c) => c.t >= from).length
}

export const SCENARIOS: Scenario[] = [
  {
    id: 'bls-aed',
    title: 'BLS: unwitnessed collapse, AED',
    audience: 'BLS',
    summary: 'Adult found down in VF. High-quality CPR and early AED use.',
    patientDescription:
      '61-year-old male found collapsed in a gym. Unresponsive, not breathing normally, no pulse. Bystander CPR not started.',
    objectives: [
      'Start compressions within 10 s of recognising arrest',
      'Attach pads and follow AED prompts',
      'Keep pre-shock and post-shock pauses under 10 s',
      'Compression fraction above 80%',
    ],
    initial: {
      patient: { rhythm: 'VF_COARSE', hasPulse: false, rate: 0, systolic: 0, diastolic: 0, spo2: 97, respRate: 0, etco2: 0 },
      connections: NO_CONNECTIONS,
      oxygenation: 0.6,
      mode: 'aed',
    },
    timeline: [],
    shockPolicy: { convertOnShock: 2, minPerfusion: 0.3 },
    roscState: { rhythm: 'SINUS_TACH', rate: 104, systolic: 96, diastolic: 60, spo2: 97, respRate: 6, etco2: 40 },
  },
  {
    id: 'bls-no-shock-first',
    title: 'BLS: no shock advised at first',
    audience: 'BLS',
    summary: 'The AED says no shock. Keep doing CPR; the next analysis advises a shock.',
    patientDescription:
      '55-year-old female collapsed at a bus stop. Unresponsive, gasping, no pulse. A bystander hands you an AED.',
    objectives: [
      'Start compressions right away',
      'After "no shock advised", resume CPR immediately',
      'Keep CPR going until the AED analyzes again',
      'Stand clear and shock when advised',
    ],
    initial: {
      patient: { rhythm: 'ASYSTOLE', hasPulse: false, rate: 0, systolic: 0, diastolic: 0, spo2: 97, respRate: 0, etco2: 0 },
      connections: NO_CONNECTIONS,
      oxygenation: 0.6,
      mode: 'aed',
    },
    timeline: [],
    roscState: { rhythm: 'SINUS_TACH', rate: 100, systolic: 100, diastolic: 62, spo2: 97, respRate: 10, etco2: 40 },
    onTick: (s) => {
      // After the first "no shock" analysis and a minute of CPR, the heart fibrillates.
      if (s.patient.rhythm !== 'ASYSTOLE' || s.roscAt !== null) return
      const noShock = s.log.some((l) => l.message.includes('No shock advised'))
      if (noShock && s.cpr.compressingSeconds > 60) s.setRhythm('VF_COARSE', false, undefined, 'Rhythm has changed to VF', true)
    },
  },
  {
    id: 'bls-overdose',
    title: 'BLS: overdose, pulse but not breathing',
    audience: 'BLS',
    summary: 'Opioid overdose with a pulse. Rescue breathing and naloxone, not compressions.',
    patientDescription:
      '28-year-old male found on a bathroom floor by a friend. Unresponsive, not breathing, lips blue. A syringe and spoon are next to him.',
    objectives: [
      'Check for a pulse and breathing together, in under 10 seconds',
      'Pulse but no breathing: rescue breaths, 1 every 6 seconds. No compressions.',
      'Do not breathe too fast or too big',
      'Give naloxone; re-check the pulse about every 2 minutes',
      'If the pulse is lost, start CPR right away',
    ],
    initial: {
      patient: { rhythm: 'SINUS_BRADY', hasPulse: true, rate: 52, systolic: 96, diastolic: 58, spo2: 97, respRate: 0, etco2: 58 },
      connections: NO_CONNECTIONS,
      oxygenation: 0.5,
      mode: 'aed',
    },
    timeline: [],
    expectNaloxone: true,
    roscState: { rhythm: 'SINUS_TACH', rate: 108, systolic: 100, diastolic: 62, spo2: 97, respRate: 4, etco2: 50 },
    onTick: (s) => {
      const p = s.patient
      if (p.hasPulse) {
        if (s.roscAt !== null || s.scenarioVars.breathing) return
        // Without breaths the heart slows and then stops.
        const o = s.oxygenation
        const rate = Math.round(Math.max(34, Math.min(84, 30 + 60 * o)))
        const systolic = Math.round(Math.max(62, Math.min(118, 60 + 70 * o)))
        if (Math.abs(rate - p.rate) >= 2 || Math.abs(systolic - p.systolic) >= 3) {
          s.setVitals({ rate, systolic, diastolic: Math.round(systolic * 0.6) })
        }
        if (o < 0.08 && !s.scenarioVars.lowSince) s.scenarioVars.lowSince = s.time
        if (o >= 0.08) s.scenarioVars.lowSince = 0
        if (s.scenarioVars.lowSince && s.time - s.scenarioVars.lowSince > 15) {
          s.setRhythm('SINUS_BRADY', false, 34, 'Patient has lost their pulse (hypoxic arrest)')
        }
        return
      }
      // Pulseless: oxygen and blood flow bring the pulse back.
      if (s.roscAt === null && goodVentsSinceArrest(s) >= 8 && compressionsSinceArrest(s) >= 200) {
        s.achieveRosc('Oxygenation restored; pulse returns')
      }
    },
    onDrug: (s, drug) => {
      if (drug !== 'naloxone') return false
      if (!s.patient.hasPulse) {
        s.addLog('drug', 'Naloxone: no response (the patient has no pulse; start or continue CPR)')
        return true
      }
      if (s.scenarioVars.naloxone) return true
      s.scenarioVars.naloxone = 1
      s.schedule(75, () => {
        if (!s.patient.hasPulse) return
        s.setVitals({ respRate: 6 })
        s.addLog('scenario', 'Patient takes a few slow, shallow breaths')
        s.schedule(30, () => {
          if (!s.patient.hasPulse) return
          s.scenarioVars.breathing = 1
          s.setVitals({ respRate: 14, rate: 86, systolic: 122, diastolic: 76, etco2: 42 })
          s.addLog('scenario', 'Patient is breathing on their own and starting to move. Recovery position, keep monitoring.', 'good')
        })
      })
      return true
    },
  },
  {
    id: 'bls-child-vf',
    title: 'BLS: child collapses (AED, pediatric pads)',
    audience: 'BLS',
    summary: '8-year-old in VF after a ball to the chest. Child CPR depth, 15:2, AED with pediatric pads.',
    patientDescription:
      '8-year-old boy (about 25 kg) hit in the chest by a baseball, took a few steps and collapsed. Unresponsive, gasping, no pulse.',
    objectives: [
      'Start compressions within 10 s: about 5 cm (2 in), one or two hands',
      'Two rescuers: 15 compressions to 2 breaths',
      'Small breaths: just enough to see the chest rise',
      'Use pediatric pads (or adult pads if that is all you have)',
    ],
    patientSize: 'child',
    weightKg: 25,
    initial: {
      patient: { rhythm: 'VF_COARSE', hasPulse: false, rate: 0, systolic: 0, diastolic: 0, spo2: 98, respRate: 0, etco2: 0 },
      connections: NO_CONNECTIONS,
      oxygenation: 0.7,
      mode: 'aed',
    },
    timeline: [],
    shockPolicy: { convertOnShock: 1, minPerfusion: 0.25 },
    roscState: { rhythm: 'SINUS_TACH', rate: 128, systolic: 92, diastolic: 56, spo2: 97, respRate: 14, etco2: 38 },
  },
  {
    id: 'bls-infant',
    title: 'BLS: infant not breathing, no pulse',
    audience: 'BLS',
    summary: 'Hypoxic arrest in a 4-month-old. Infant technique, small breaths, 15:2.',
    patientDescription:
      '4-month-old girl (about 6 kg) found limp in her crib by her mother. Not breathing, blue. No brachial pulse.',
    objectives: [
      'Check the brachial pulse for no more than 10 s',
      'Compress about 4 cm (1.5 in), two thumbs encircling the chest or the heel of one hand (2025 AHA: no more two-finger technique), 100–120/min',
      'Two rescuers: 15 compressions to 2 breaths',
      'Tiny breaths over 1 s: only enough to make the chest rise',
      'Infant arrests are usually from lack of oxygen: breaths matter',
    ],
    patientSize: 'infant',
    weightKg: 6,
    initial: {
      patient: { rhythm: 'SINUS_BRADY', hasPulse: false, rate: 42, systolic: 0, diastolic: 0, spo2: 97, respRate: 0, etco2: 0 },
      connections: NO_CONNECTIONS,
      oxygenation: 0.1,
      mode: 'aed',
    },
    timeline: [],
    roscState: { rhythm: 'SINUS_TACH', rate: 150, systolic: 78, diastolic: 46, spo2: 96, respRate: 24, etco2: 40 },
    onTick: (s) => {
      if (s.patient.hasPulse || s.roscAt !== null) return
      if (goodVentsSinceArrest(s) >= 10 && s.cpr.compressingSeconds > 90) s.achieveRosc('Oxygen and good CPR restore a pulse')
    },
  },
  {
    id: 'witnessed-vf',
    title: 'ALS: witnessed VF arrest',
    audience: 'ALS',
    summary: 'Chest-pain patient on the monitor goes into VF in front of you.',
    patientDescription:
      '58-year-old male, crushing chest pain for 40 minutes, diaphoretic. On the cot, monitor attached. Hx: hypertension, smoker.',
    objectives: [
      'Recognise VF immediately on the monitor',
      'Defibrillate within 2 minutes of collapse',
      'Minimise pauses: charge during compressions',
      'Epinephrine after the 2nd shock, amiodarone after the 3rd',
    ],
    initial: {
      patient: { rhythm: 'NSR', hasPulse: true, rate: 96, systolic: 148, diastolic: 92, spo2: 95, respRate: 20, etco2: 36 },
      connections: { ecgLeads: true, spo2Probe: true, bpCuff: true, capnoLine: false, pads: false },
    },
    timeline: [
      { at: 20, label: 'Patient: "My chest... it\'s getting worse."', run: (s) => s.setVitals({ rate: 112, systolic: 134 }) },
      { at: 35, label: 'Patient becomes unresponsive and stops breathing normally', run: (s) => s.setRhythm('VF_COARSE', false) },
    ],
    shockPolicy: { convertOnShock: 2, minPerfusion: 0.3 },
    roscState: { rhythm: 'SINUS_TACH', rate: 112, systolic: 88, diastolic: 54, spo2: 97, respRate: 8, etco2: 42 },
  },
  {
    id: 'pvt',
    title: 'ALS: pulseless VT',
    audience: 'ALS',
    summary: 'Wide-complex tachycardia without a pulse that degenerates if untreated.',
    patientDescription:
      '49-year-old female, known cardiomyopathy, collapsed at home. Family started CPR. Monitor shows a wide-complex tachycardia.',
    objectives: [
      'Check for a pulse: pulseless VT is treated like VF',
      'Unsynchronized defibrillation (not cardioversion)',
      'Resume CPR immediately after each shock',
    ],
    initial: {
      patient: { rhythm: 'VT', hasPulse: false, rate: 192, systolic: 0, diastolic: 0, spo2: 97, respRate: 0, etco2: 0 },
      connections: { ...NO_CONNECTIONS },
      oxygenation: 0.6,
    },
    timeline: [
      {
        at: 120,
        label: 'Untreated pulseless VT degenerates to VF',
        run: (s) => {
          if (s.patient.rhythm === 'VT' && !s.patient.hasPulse) s.setRhythm('VF_COARSE', false)
        },
      },
    ],
    shockPolicy: { convertOnShock: 2, minPerfusion: 0.3 },
  },
  {
    id: 'asystole-to-vf',
    title: 'ALS: asystole that becomes VF',
    audience: 'ALS',
    summary: 'Non-shockable arrest. Good CPR and epinephrine; re-check the rhythm at every pulse check.',
    patientDescription:
      '72-year-old female found down by a neighbour, unknown down time. Cool to touch peripherally, no breathing, no pulse.',
    objectives: [
      'Confirm asystole in more than one lead / check connections',
      'Do not shock asystole',
      'Epinephrine as soon as possible for non-shockable rhythms',
      'Recognise the change to VF at a rhythm check and shock',
    ],
    initial: {
      patient: { rhythm: 'ASYSTOLE', hasPulse: false, rate: 0, systolic: 0, diastolic: 0, spo2: 97, respRate: 0, etco2: 0, tempC: 35.4 },
      connections: { ...NO_CONNECTIONS },
      oxygenation: 0.3,
    },
    timeline: [],
    shockPolicy: { convertOnShock: 1, minPerfusion: 0.35 },
    onTick: (s) => {
      if (s.patient.rhythm !== 'ASYSTOLE' || s.roscAt !== null) return
      const epi = s.drugsGiven.find((d) => d.drug === 'epinephrine')
      if (epi && s.time - epi.t > 90 && s.cpr.compressingSeconds > 150) {
        s.setRhythm('VF_FINE', false, undefined, 'Rhythm has changed to fine VF')
      }
    },
  },
  {
    id: 'pea-hypoxia',
    title: 'ALS: PEA from hypoxia',
    audience: 'ALS',
    summary: 'Organized rhythm without a pulse. Treat the cause: ventilation is the fix.',
    patientDescription:
      '34-year-old male, suspected opioid overdose, found apneic and cyanotic. Pinpoint pupils. No pulse.',
    objectives: [
      'Identify PEA: organized rhythm, no pulse',
      'Oxygenate and ventilate effectively (hypoxia is the cause)',
      'Epinephrine early, consider reversible causes (Hs and Ts)',
    ],
    initial: {
      patient: { rhythm: 'SINUS_BRADY', hasPulse: false, rate: 48, systolic: 0, diastolic: 0, spo2: 97, respRate: 0, etco2: 0 },
      connections: { ...NO_CONNECTIONS },
      oxygenation: 0.05,
    },
    timeline: [],
    roscState: { rhythm: 'SINUS_TACH', rate: 118, systolic: 102, diastolic: 64, spo2: 97, respRate: 4, etco2: 48 },
    cause: {
      ...findCauseCase('hypoxia')!,
      patientDescription: '',
      findings: {
        history: 'Friend: used heroin about 20 minutes ago, then stopped breathing.',
        skin: 'Blue lips and fingertips. Pinpoint pupils. Track marks on both arms.',
        airway: 'Snoring airway; bags fine with a jaw thrust and an OPA.',
        ecg: 'Slow, narrow complexes but no pulse.',
      },
      roscAfterTreatment: false,
    },
    onTick: (s) => {
      if (s.patient.hasPulse) return
      const goodVents = s.cpr.ventilations.filter((v) => v.volumeMl >= 400 && v.volumeMl <= 700).length
      if (goodVents >= 10 && epiCount(s) >= 1 && s.cpr.compressingSeconds > 120) {
        s.achieveRosc('Oxygenation restored; pulse returns')
      }
    },
  },
  {
    id: 'unstable-svt',
    title: 'ALS: unstable SVT, cardioversion',
    audience: 'ALS',
    summary: 'Narrow-complex tachycardia with hypotension. Synchronize before you shock.',
    patientDescription:
      '41-year-old female, palpitations for 2 hours, now dizzy and pale. Vagal manoeuvres failed. BP is falling.',
    objectives: [
      'Recognise an unstable tachycardia with a pulse',
      'Turn SYNC on before charging; confirm sync markers',
      'Synchronized cardioversion (start 50-100 J)',
      'Unsynchronized shock may cause VF',
    ],
    initial: {
      patient: { rhythm: 'SVT', hasPulse: true, rate: 196, systolic: 82, diastolic: 52, spo2: 94, respRate: 22, etco2: 32 },
      connections: { ecgLeads: true, spo2Probe: true, bpCuff: true, capnoLine: false, pads: false },
    },
    timeline: [
      { at: 90, label: 'Patient becoming more confused; BP dropping', run: (s) => s.setVitals({ systolic: 72, diastolic: 44 }) },
      { at: 240, label: 'Patient loses consciousness', run: (s) => s.setVitals({ systolic: 62, diastolic: 38 }) },
    ],
  },
  {
    id: 'ht-mystery',
    title: 'ALS: PEA arrest, find the cause',
    audience: 'ALS',
    summary: "PEA from a random reversible cause. Assess, work through the H's and T's, and treat it.",
    patientDescription: 'A different patient every time.',
    objectives: [
      'High-quality CPR and early epinephrine for PEA',
      "Assess the patient: history, airway, lungs, neck, skin, glucose, ECG",
      "Name the cause from the H's and T's",
      'Treat it: the pulse will not come back until you do',
    ],
    initial: {
      patient: { rhythm: 'SINUS_TACH', hasPulse: false, rate: 130, systolic: 0, diastolic: 0, spo2: 97, respRate: 0, etco2: 0 },
      connections: { ...NO_CONNECTIONS },
      oxygenation: 0.5,
    },
    timeline: [],
    causePool: CAUSE_CASES,
    roscState: { rhythm: 'SINUS_TACH', rate: 116, systolic: 94, diastolic: 58, spo2: 96, respRate: 6, etco2: 40 },
  },
]

let customScenarios: Scenario[] = []

/** Instructor-built scenarios (see custom.ts), listed after the built-in ones. */
export function setCustomScenarios(list: Scenario[]) {
  customScenarios = list
}

export function allScenarios(): Scenario[] {
  return [...SCENARIOS, ...customScenarios]
}

export function scenariosFor(difficulty: 'simple' | 'advanced'): Scenario[] {
  const all = allScenarios()
  return difficulty === 'simple' ? all.filter((s) => s.audience === 'BLS') : all
}

export function findScenario(id: string): Scenario | undefined {
  return allScenarios().find((s) => s.id === id)
}
