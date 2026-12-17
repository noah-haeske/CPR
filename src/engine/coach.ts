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
export type CoachAction = 'start' | 'pads' | 'breath' | 'pulse' | 'naloxone'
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
  { id: 'cycle', label: 'CPR cycles' },
  { id: 'rosc', label: 'ROSC' },
]

function cueFix(cue: CprCue, sim: Simulator): string | undefined {
  const size = sim.patientSize
  const depth = size === 'adult' ? 'at least 5 cm (2 inches)' : size === 'child' ? 'about 5 cm (2 inches), a third of the chest' : 'about 4 cm (1.5 inches), a third of the chest'
  const fixes: Partial<Record<CprCue, string>> = {
    'push-faster': 'Push faster: aim for 100 to 120 a minute. Follow the metronome.',
    'slow-down': 'Slow down a little: aim for 100 to 120 a minute.',
    'push-harder': `Push harder: ${depth} deep.`,
    'push-softer': size === 'adult' ? 'A bit too deep: aim for 5 to 6 cm.' : `Too deep for this ${size}: ${depth}.`,
    'release-fully': 'Let the chest come all the way back up between compressions.',
  }
  return fixes[cue]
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

  const kid = s.patientSize !== 'adult'
  const ratio = s.targets.ratio

  if (s.patient.hasPulse && s.needsRescueBreaths) return rescueAdvice(sim)

  if (s.patient.hasPulse) {
    if (s.patient.respRate >= 10 && sim.rescueSeconds > 0 && s.roscAt === null) {
      return {
        stage: 'rosc',
        tone: 'good',
        title: 'Breathing on their own',
        text: 'Good work. Put them in the recovery position, keep watching the breathing, and stay with them: naloxone can wear off. Open Debrief to see your score.',
      }
    }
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
      text: kid
        ? `Not breathing and no pulse. Push ${s.patientSize === 'infant' ? 'with two thumbs (hands around the chest) or the heel of one hand, about 4 cm' : 'about 5 cm, one or two hands'}, 100 to 120 a minute: press Space once per compression.`
        : 'Not breathing normally and no pulse. Push hard and fast in the center of the chest: press Space once per compression, 100 to 120 a minute.',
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
      text: kid
        ? `Keep compressing while your partner puts the AED pads on${s.patientSize === 'infant' ? ': front of the chest and the back' : ''}. Use pediatric pads if you have them. Press P (or tap “AED pads on chest”).`
        : 'Keep compressing while your partner puts the AED pads on the bare chest. Press P (or tap “AED pads on chest”).',
      action: 'pads',
    }
  }

  const rhythmCheck = aed && d.aedPhase === 'cpr' && d.aedTimer > 0 ? ` Next rhythm check in ${fmtClock(Math.ceil(d.aedTimer))}.` : ''
  const stage: CoachStepId = d.shockCount > 0 || d.aedPhase === 'cpr' ? 'cycle' : 'compress'

  if (!s.advancedAirway && cycleCompressions >= ratio && breaths < 2) {
    return {
      stage,
      tone: 'do',
      title: breaths === 0 ? 'Give 2 breaths' : 'One more breath',
      text: kid
        ? 'Open the airway and give a small breath over 1 second, just enough to see the chest rise (press V). Then straight back to compressions.'
        : 'Tilt the head, lift the chin, and give a breath over 1 second (press V or “Give breath”). Then straight back to compressions.',
      action: 'breath',
    }
  }

  if (!s.advancedAirway && breaths >= 2) {
    return { stage, tone: 'do', title: 'Back to compressions', text: 'Two breaths is enough. Extra breaths take time off the chest and overinflate the lungs.' }
  }

  if (s.cpr.currentPauseSeconds >= 2) {
    return {
      stage,
      tone: 'do',
      title: breaths >= 2 ? 'Back to compressions' : 'Resume compressions',
      text: `Every second off the chest drops blood flow to the heart. Push now.${rhythmCheck}`,
    }
  }

  const fix = cueFix(s.cpr.cue, sim)
  if (fix) return { stage, tone: 'do', title: 'Adjust your compressions', text: fix + rhythmCheck }

  const left = Math.max(0, ratio - compressions)
  return {
    stage,
    tone: 'good',
    title: 'Good compressions',
    text: s.advancedAirway ? `Keep going.${rhythmCheck}` : `${left} more, then 2 breaths.${rhythmCheck}`,
  }
}

/** Pulse present but not breathing: rescue breaths and naloxone, not compressions. */
function rescueAdvice(sim: Simulator): CoachAdvice {
  const s = sim.getSnapshot()
  const kid = s.patientSize !== 'adult'
  const every = kid ? 3 : 6
  if (sim.cpr.isCompressing(s.time)) {
    return {
      stage: 'start',
      tone: 'stop',
      title: 'Stop compressions: there is a pulse',
      text: 'This patient has a pulse but isn’t breathing. They need breaths, not compressions.',
    }
  }
  if (s.pulseChecks === 0) {
    return {
      stage: 'start',
      tone: 'do',
      title: 'Check pulse and breathing',
      text: 'Before you start compressions, check for a pulse and breathing at the same time, for no more than 10 seconds. Press K.',
      action: 'pulse',
    }
  }
  const vents = sim.cpr.ventilations
  const last = vents[vents.length - 1]
  const since = last ? s.time - last.t : Infinity
  const gaveNaloxone = s.drugsGiven.some((d) => d.drug === 'naloxone')
  const naloxoneHint = !gaveNaloxone && sim.scenario?.expectNaloxone && vents.length >= 2
  if (last && sim.breathTooFast(s.time)) {
    return {
      stage: 'start',
      tone: 'stop',
      title: 'Too fast: wait',
      text: `Breathing for the patient too fast hurts blood flow. One breath every ${kid ? '2 to 3' : '6'} seconds.`,
    }
  }
  if (since >= every - 0.5) {
    return {
      stage: 'start',
      tone: 'do',
      title: last ? 'Breath now' : 'Pulse, no breathing: give breaths',
      text: last
        ? `Give one breath over 1 second (press V). Then count to ${every} before the next one.`
        : `Give 1 breath every ${kid ? '2 to 3' : '6'} seconds (press V), just enough to see the chest rise. No compressions while there’s a pulse.`,
      action: 'breath',
    }
  }
  if (naloxoneHint) {
    return {
      stage: 'start',
      tone: 'do',
      title: 'Give naloxone',
      text: 'Signs of an opioid overdose. Keep up the breaths while your partner gives naloxone.',
      action: 'naloxone',
    }
  }
  return {
    stage: 'start',
    tone: 'good',
    title: 'Good rescue breathing',
    text: `Next breath in ${Math.max(1, Math.ceil(every - since))} s. Re-check the pulse about every 2 minutes; if it’s gone, start CPR.`,
  }
}
