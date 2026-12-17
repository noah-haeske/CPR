/**
 * Reversible causes of cardiac arrest: the H's and T's.
 *
 * An ALS scenario can carry a cause. The trainee assesses the patient to find
 * clues, names the cause they suspect, and treats it. A PEA arrest with a cause
 * only gets a pulse back once the cause has been treated.
 */
import type { PatientState } from './types'

export type CauseId =
  | 'hypovolemia'
  | 'hypoxia'
  | 'hydrogen'
  | 'potassium'
  | 'hypothermia'
  | 'tension'
  | 'tamponade'
  | 'toxins'
  | 'pe'
  | 'mi'

export const CAUSES: { id: CauseId; label: string; group: 'H' | 'T' }[] = [
  { id: 'hypovolemia', label: 'Hypovolemia', group: 'H' },
  { id: 'hypoxia', label: 'Hypoxia', group: 'H' },
  { id: 'hydrogen', label: 'Hydrogen ion (acidosis)', group: 'H' },
  { id: 'potassium', label: 'Hypo-/hyperkalemia', group: 'H' },
  { id: 'hypothermia', label: 'Hypothermia', group: 'H' },
  { id: 'tension', label: 'Tension pneumothorax', group: 'T' },
  { id: 'tamponade', label: 'Tamponade (cardiac)', group: 'T' },
  { id: 'toxins', label: 'Toxins', group: 'T' },
  { id: 'pe', label: 'Thrombosis, pulmonary (PE)', group: 'T' },
  { id: 'mi', label: 'Thrombosis, coronary (MI)', group: 'T' },
]

export function causeLabel(id: CauseId): string {
  return CAUSES.find((c) => c.id === id)?.label ?? id
}

export type AssessmentId = 'history' | 'airway' | 'lungs' | 'neck' | 'skin' | 'bleeding' | 'glucose' | 'ecg'

export const ASSESSMENTS: { id: AssessmentId; label: string }[] = [
  { id: 'history', label: 'Ask about history' },
  { id: 'airway', label: 'How does it bag?' },
  { id: 'lungs', label: 'Lung sounds' },
  { id: 'neck', label: 'Neck veins, trachea' },
  { id: 'skin', label: 'Skin, temperature' },
  { id: 'bleeding', label: 'Bleeding, trauma' },
  { id: 'glucose', label: 'Blood glucose' },
  { id: 'ecg', label: 'Look closely at ECG' },
]

/** What the rescuer finds when nothing points to a cause. */
export const NORMAL_FINDINGS: Record<AssessmentId, string> = {
  history: 'Bystanders don’t know much about the patient.',
  airway: 'Bags easily, with good chest rise.',
  lungs: 'Breath sounds equal on both sides with ventilation.',
  neck: 'Neck veins not distended. Trachea midline.',
  skin: 'Pale, normal temperature to the touch.',
  bleeding: 'No obvious bleeding or injury.',
  glucose: 'Blood glucose 118 mg/dL (6.5 mmol/L).',
  ecg: 'Narrow complexes, nothing unusual about their shape.',
}

/** 'ventilate' is not a button: good breaths count as treating hypoxia. */
export type TreatmentId =
  | 'needle'
  | 'fluids'
  | 'calcium'
  | 'bicarb'
  | 'pericardiocentesis'
  | 'fibrinolytic'
  | 'rewarm'
  | 'dextrose'
  | 'ventilate'

export const TREATMENTS: { id: Exclude<TreatmentId, 'ventilate'>; label: string; detail: string }[] = [
  { id: 'needle', label: 'Needle decompression', detail: 'Chest, affected side' },
  { id: 'fluids', label: 'Fluid bolus / blood', detail: 'Wide open IV/IO' },
  { id: 'calcium', label: 'Calcium chloride', detail: '1 g IV/IO' },
  { id: 'bicarb', label: 'Sodium bicarbonate', detail: '50 mEq IV/IO' },
  { id: 'pericardiocentesis', label: 'Pericardiocentesis', detail: 'Needle to pericardium' },
  { id: 'fibrinolytic', label: 'Fibrinolytic', detail: 'e.g. tPA IV' },
  { id: 'rewarm', label: 'Active rewarming', detail: 'Warm fluids, heat packs' },
  { id: 'dextrose', label: 'Dextrose', detail: 'D10 IV' },
]

export function treatmentLabel(id: TreatmentId): string {
  return id === 'ventilate' ? 'Effective ventilation' : TREATMENTS.find((t) => t.id === id)?.label ?? id
}

/** One way a patient can arrest from a reversible cause. */
export interface CauseCase {
  cause: CauseId
  patientDescription: string
  patient: Partial<PatientState>
  oxygenation?: number
  /** Findings that differ from NORMAL_FINDINGS. */
  findings: Partial<Record<AssessmentId, string>>
  /** Any of these treats the cause. */
  treatments: TreatmentId[]
  /** What the rescuer sees after the right treatment. */
  response?: string
  /** EtCO2 during CPR is multiplied by this (e.g. low with a PE). */
  etco2Scale?: number
  /**
   * Default true: a PEA arrest gets a pulse back after 30 s of CPR once the
   * cause is treated. Set false when the scenario decides ROSC itself.
   */
  roscAfterTreatment?: boolean
}

const PEA = { hasPulse: false, systolic: 0, diastolic: 0, spo2: 97, respRate: 0, etco2: 0 }

/** Mixed PEA arrests for the "find the cause" scenario. */
export const CAUSE_CASES: CauseCase[] = [
  {
    cause: 'hypovolemia',
    patientDescription:
      '47-year-old male who has been vomiting blood since this morning. Collapsed in the bathroom; family started CPR.',
    patient: { ...PEA, rhythm: 'SINUS_TACH', rate: 138 },
    oxygenation: 0.5,
    findings: {
      history: 'Wife: stomach ulcers, drinks heavily, vomited blood twice today and passed black stool.',
      skin: 'Very pale, cool and clammy. Lower eyelids are white inside.',
      bleeding: 'Coffee-ground vomit and dark tarry stool on the floor. No injuries.',
      neck: 'Neck veins flat. Trachea midline.',
      ecg: 'Fast, narrow sinus complexes but no pulse.',
    },
    treatments: ['fluids'],
    response: 'Fluids and blood running wide open.',
  },
  {
    cause: 'hypoxia',
    patientDescription:
      '29-year-old female pulled from the deep end of a pool by a lifeguard after an unknown time under water.',
    patient: { ...PEA, rhythm: 'SINUS_BRADY', rate: 38 },
    oxygenation: 0.05,
    findings: {
      history: 'Lifeguard: found her at the bottom of the pool, maybe 4 or 5 minutes.',
      skin: 'Blue lips and face, cool and wet.',
      airway: 'Water and froth in the airway. Bags fine after suction.',
      lungs: 'Coarse wet sounds on both sides.',
      ecg: 'Slow, narrow complexes but no pulse.',
    },
    treatments: ['ventilate'],
  },
  {
    cause: 'hydrogen',
    patientDescription: '19-year-old female, type 1 diabetic, vomiting for 2 days. Collapsed at home in front of her roommate.',
    patient: { ...PEA, rhythm: 'SINUS_TACH', rate: 128 },
    oxygenation: 0.6,
    findings: {
      history: 'Roommate: ran out of insulin 3 days ago. Was breathing very fast and deep before she collapsed.',
      skin: 'Dry lips and mouth, sweet fruity smell on the breath.',
      glucose: 'Blood glucose: HI (over 600 mg/dL, 33 mmol/L).',
      ecg: 'Fast, narrow complexes but no pulse.',
    },
    treatments: ['bicarb'],
    response: 'Bicarbonate in.',
  },
  {
    cause: 'potassium',
    patientDescription: '68-year-old female on dialysis, felt weak all day, then collapsed at home.',
    patient: { ...PEA, rhythm: 'CHB', rate: 30 },
    oxygenation: 0.6,
    findings: {
      history: 'Daughter: kidney failure, dialysis Mon/Wed/Fri. She missed both sessions this week.',
      skin: 'Dialysis fistula in the left forearm with a buzzing thrill.',
      ecg: 'Very wide, slow complexes with tall, peaked T waves.',
    },
    treatments: ['calcium', 'bicarb'],
    response: 'Calcium in. The QRS complexes look narrower.',
  },
  {
    cause: 'hypothermia',
    patientDescription: '78-year-old male found lying in the snow behind his house early this morning. Stiff and cold.',
    patient: { ...PEA, rhythm: 'SINUS_BRADY', rate: 26, tempC: 27 },
    oxygenation: 0.6,
    findings: {
      history: 'Neighbour: he has dementia and wanders at night. Out at least 6 hours.',
      skin: 'Ice cold to the touch. Core temperature 27 °C (81 °F).',
      ecg: 'Slow rhythm with a hump at the end of each QRS (J or Osborn waves). Shivering artifact.',
    },
    treatments: ['rewarm'],
    response: 'Active rewarming started. Core temperature climbing.',
  },
  {
    cause: 'tension',
    patientDescription:
      '24-year-old male, motorcycle crash, chest hit the handlebars. Was gasping and getting harder to bag, then lost his pulse.',
    patient: { ...PEA, rhythm: 'SINUS_TACH', rate: 132 },
    oxygenation: 0.4,
    findings: {
      airway: 'Very hard to bag. High resistance with every breath.',
      lungs: 'No breath sounds on the left. Right side clear.',
      neck: 'Neck veins distended. Trachea pushed to the right.',
      bleeding: 'Bruising and crackling under the skin over the left chest. No major bleeding.',
      skin: 'Blue above the nipple line.',
      ecg: 'Fast, narrow complexes but no pulse.',
    },
    treatments: ['needle'],
    response: 'A rush of air from the left chest. Bagging is much easier.',
    etco2Scale: 0.6,
  },
  {
    cause: 'tamponade',
    patientDescription: '31-year-old male stabbed once in the left chest. Talking at first, then went pale and lost his pulse.',
    patient: { ...PEA, rhythm: 'SINUS_TACH', rate: 124 },
    oxygenation: 0.7,
    findings: {
      bleeding: 'Small stab wound just left of the breastbone. Very little external bleeding.',
      neck: 'Neck veins distended. Trachea midline.',
      lungs: 'Breath sounds equal on both sides.',
      ecg: 'Fast, low-voltage complexes but no pulse.',
    },
    treatments: ['pericardiocentesis'],
    response: 'Dark blood drawn back from the pericardium.',
  },
  {
    cause: 'toxins',
    patientDescription: '44-year-old female found unresponsive on the couch by her husband.',
    patient: { ...PEA, rhythm: 'SINUS_BRADY', rate: 32 },
    oxygenation: 0.6,
    findings: {
      history: 'Husband: she has been depressed. His blood pressure pills (verapamil) bottle is empty on the table.',
      skin: 'Warm, normal colour.',
      ecg: 'Very slow, narrow complexes but no pulse.',
    },
    treatments: ['calcium'],
    response: 'Calcium in.',
  },
  {
    cause: 'pe',
    patientDescription:
      '56-year-old female, 6 days after knee replacement surgery. Sudden shortness of breath and chest pain, then collapsed.',
    patient: { ...PEA, rhythm: 'SINUS_TACH', rate: 126 },
    oxygenation: 0.4,
    findings: {
      history: 'Husband: knee surgery last week, hasn’t been walking much. Suddenly couldn’t catch her breath.',
      skin: 'Right calf swollen, red and tender. Blue lips.',
      neck: 'Neck veins distended. Trachea midline.',
      lungs: 'Breath sounds equal and clear on both sides.',
      ecg: 'Fast, narrow complexes but no pulse. EtCO2 stays low even with good CPR.',
    },
    treatments: ['fibrinolytic'],
    response: 'Fibrinolytic given. Plan to keep CPR going for a while.',
    etco2Scale: 0.45,
  },
]

export function findCauseCase(cause: CauseId): CauseCase | undefined {
  return CAUSE_CASES.find((c) => c.cause === cause)
}
