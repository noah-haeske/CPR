/**
 * Guided coach for first-timers in Simple (BLS) mode.
 *
 * Looks at the simulation and says the one thing the rescuer should do next,
 * in plain words, following the AHA adult BLS sequence:
 * compressions -> AED pads -> analyze / shock -> 30:2 CPR -> repeat until ROSC.
 */
import { fmtClock, type Simulator } from './simulator'
import type { CprCue } from './cpr'

export type CoachTone = 'do' | 'stop' | 'good' | 'info'
export type CoachAction = 'start' | 'pads' | 'breath'
export type CoachStepId = 'start' | 'compress' | 'pads' | 'analyze' | 'shock' | 'cycle' | 'rosc'

export interface CoachAdvice {
  /** Which stage of the BLS sequence this is, for the progress strip. */
  stage: CoachStepId
  tone: CoachTone
  title: string
  text: string
  /** A button the coach card can offer to do the step right away. */
  action?: CoachAction
}

export const COACH_STAGES: { id: CoachStepId; label: string }[] = [
  { id: 'compress', label: 'Compress' },
  { id: 'pads', label: 'AED pads' },
  { id: 'analyze', label: 'Analyze' },
  { id: 'shock', label: 'Shock' },
  { id: 'cycle', label: '30:2 CPR' },
  { id: 'rosc', label: 'ROSC' },
]

const CUE_FIX: Partial<Record<CprCue, string>> = {
  'push-faster': 'Push faster: aim for 100 to 120 a minute. Follow the metronome.',
  'slow-down': 'Slow down a little: aim for 100 to 120 a minute.',
  'push-harder': 'Push harder: at least 5 cm (2 inches) deep.',
  'push-softer': 'A bit too deep: aim for 5 to 6 cm.',
  'release-fully': 'Let the chest come all the way back up between compressions.',
}

/**
 * Compressions since the last breath, breaths since the last compression, and
 * (while breaths are being given) how many compressions came before them.
 */
export function cycleCounts(sim: Simulator): { compressions: number; breaths: number; cycleCompressions: number } {
  const comps = sim.cpr.compressions
  const vents = sim.cpr.ventilations
  const lastVentT = vents.length ? vents[vents.length - 1].t : -Infinity
  const lastCompT = comps.length ? comps[comps.length - 1].t : -Infinity
  let compressions = 0
  for (let i = comps.length - 1; i >= 0 && comps[i].t > lastVentT; i--) compressions++
  let breaths = 0
  for (let i = vents.length - 1; i >= 0 && vents[i].t > lastCompT; i--) breaths++
  let cycleCompressions = compressions
  if (breaths > 0) {
    const prevVentT = vents.length > breaths ? vents[vents.length - 1 - breaths].t : -Infinity
    cycleCompressions = comps.filter((c) => c.t > prevVentT).length
  }
  return { compressions, breaths, cycleCompressions }
}

export function coachAdvice(sim: Simulator): CoachAdvice {
  const s = sim.getSnapshot()
  const d = s.defib
  const aed = d.mode === 'aed'

  if (!s.running) {
    return s.time === 0
      ? {
          stage: 'start',
          tone: 'do',
          title: 'Ready when you are',
          text: 'Press Start. The coach will tell you what to do at each step.',
          action: 'start',
        }
      : { stage: 'start', tone: 'info', title: 'Paused', text: 'Press Start to carry on.', action: 'start' }
  }

  if (s.patient.hasPulse) {
    if (s.roscAt !== null) {
      return {
        stage: 'rosc',
        tone: 'good',
        title: 'ROSC: the pulse is back!',
        text: 'Stop compressions. Leave the AED pads on, watch the breathing, and be ready if they arrest again. Open Debrief in the Scenario tab to see your score.',
      }
    }
    return { stage: 'start', tone: 'info', title: 'Watch the patient', text: 'The patient still has a pulse. Be ready to act if they collapse.' }
  }

  // Cardiac arrest from here on.
  if (s.firstCompressionAfterArrest === null) {
    return {
      stage: 'compress',
      tone: 'do',
      title: 'Start compressions now',
      text: 'Not breathing normally and no pulse. Push hard and fast in the center of the chest: press Space once per compression, 100 to 120 a minute.',
    }
  }

  if (aed && (d.aedPhase === 'analyzing' || d.aedPhase === 'motion')) {
    return {
      stage: 'analyze',
      tone: 'stop',
      title: 'Hands off!',
      text: d.aedPhase === 'motion' ? 'The AED felt movement. Stop compressions and don’t touch the patient.' : 'The AED is checking the heart rhythm. Don’t touch the patient.',
    }
  }
  if (aed && d.aedPhase === 'charging') {
    return { stage: 'shock', tone: 'stop', title: 'Stay clear', text: 'The AED is charging. Nobody touch the patient.' }
  }
  if (aed && d.aedPhase === 'shock-ready') {
    return { stage: 'shock', tone: 'stop', title: 'Shock advised', text: 'Shout “Everyone clear!”, check nobody is touching the patient, then press S or the flashing Shock button.' }
  }

  const { compressions, breaths, cycleCompressions } = cycleCounts(sim)

  if (aed && !s.connections.pads) {
    return {
      stage: 'pads',
      tone: 'do',
      title: 'Get the AED on',
      text: 'Keep compressing while your partner puts the AED pads on the bare chest. Press P (or tap “AED pads on chest”).',
      action: 'pads',
    }
  }

  const rhythmCheck = aed && d.aedPhase === 'cpr' && d.aedTimer > 0 ? ` Next rhythm check in ${fmtClock(Math.ceil(d.aedTimer))}.` : ''
  const stage: CoachStepId = d.shockCount > 0 || d.aedPhase === 'cpr' ? 'cycle' : 'compress'

  if (!s.advancedAirway && cycleCompressions >= 30 && breaths < 2) {
    return {
      stage,
      tone: 'do',
      title: breaths === 0 ? 'Give 2 breaths' : 'One more breath',
      text: 'Tilt the head, lift the chin, and give a breath over 1 second (press V or “Give breath”). Then straight back to compressions.',
      action: 'breath',
    }
  }

  if (s.cpr.currentPauseSeconds >= 2) {
    return {
      stage,
      tone: 'do',
      title: breaths >= 2 ? 'Back to compressions' : 'Resume compressions',
      text: `Every second off the chest drops blood flow to the heart. Push now.${rhythmCheck}`,
    }
  }

  const fix = CUE_FIX[s.cpr.cue]
  if (fix) return { stage, tone: 'do', title: 'Adjust your compressions', text: fix + rhythmCheck }

  const left = Math.max(0, 30 - compressions)
  return {
    stage,
    tone: 'good',
    title: 'Good compressions',
    text: s.advancedAirway ? `Keep going.${rhythmCheck}` : `${left} more, then 2 breaths.${rhythmCheck}`,
  }
}
