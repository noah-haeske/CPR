import { causeLabel } from './causes'
import { isShockableArrest } from './rhythms'
import type { Simulator } from './simulator'

export type ScoreStatus = 'pass' | 'close' | 'fail' | 'na'

export interface ScoreItem {
  id: string
  label: string
  target: string
  result: string
  status: ScoreStatus
  /** A failed critical item fails the whole run, whatever the score. */
  critical?: boolean
}

export interface ScoreCard {
  items: ScoreItem[]
  /** 0..100 over the items that apply. "close" counts half. */
  percent: number
  passed: boolean
  summary: string
}

const PASS_PERCENT = 80

/** Mean rate (/min) over compressions that were part of continuous CPR. */
export function meanCompressionRate(sim: Simulator): number | null {
  const c = sim.cpr.compressions
  let total = 0
  let n = 0
  for (let i = 1; i < c.length; i++) {
    const dt = c[i].t - c[i - 1].t
    if (dt > 0 && dt < sim.cpr.targets.pauseThreshold) {
      total += dt
      n++
    }
  }
  return n ? 60 / (total / n) : null
}

export function meanDepth(sim: Simulator): number | null {
  const c = sim.cpr.compressions
  return c.length ? c.reduce((a, x) => a + x.depthMm, 0) / c.length : null
}

/**
 * Score a run against adult BLS targets (AHA): rate 100-120/min, depth
 * 50-60 mm, full recoil, compression fraction of at least 80% (60% minimum),
 * pauses under 10 s, first compression within 10 s and early defibrillation.
 */
export function scoreRun(sim: Simulator): ScoreCard {
  const snap = sim.getSnapshot()
  const c = snap.cpr
  const items: ScoreItem[] = []
  const hadArrest = snap.arrestOnset !== null
  const n = c.totalCompressions
  const t = sim.cpr.targets
  const adult = t.size === 'adult'

  const toFirstComp = snap.arrestOnset !== null && snap.firstCompressionAfterArrest !== null ? snap.firstCompressionAfterArrest - snap.arrestOnset : null
  items.push({
    id: 'first-compression',
    label: 'Start compressions quickly',
    target: '≤ 10 s after arrest',
    result: toFirstComp !== null ? `${toFirstComp.toFixed(0)} s` : hadArrest ? 'No compressions' : 'No arrest',
    status: !hadArrest ? 'na' : toFirstComp === null ? 'fail' : toFirstComp <= 10 ? 'pass' : toFirstComp <= 20 ? 'close' : 'fail',
  })

  const rate = meanCompressionRate(sim)
  items.push({
    id: 'rate',
    label: 'Compression rate',
    target: '100–120/min, ≥ 80% of the time',
    result: rate !== null ? `avg ${Math.round(rate)}/min, ${c.pctRateOk}% in range` : '—',
    status: n < 10 ? 'na' : c.pctRateOk >= 80 ? 'pass' : c.pctRateOk >= 60 ? 'close' : 'fail',
  })

  const depth = meanDepth(sim)
  items.push({
    id: 'depth',
    label: 'Compression depth',
    target: `${t.depthText}, ≥ 80%`,
    result: depth !== null ? `avg ${Math.round(depth)} mm, ${c.pctDepthOk}% in range` : '—',
    status: n < 10 ? 'na' : c.pctDepthOk >= 80 ? 'pass' : c.pctDepthOk >= 60 ? 'close' : 'fail',
  })

  items.push({
    id: 'recoil',
    label: 'Full chest recoil',
    target: '≥ 80% of compressions',
    result: n ? `${c.pctRecoilOk}%` : '—',
    status: n < 10 ? 'na' : c.pctRecoilOk >= 80 ? 'pass' : c.pctRecoilOk >= 60 ? 'close' : 'fail',
  })

  items.push({
    id: 'ccf',
    label: 'Compression fraction (hands on chest)',
    target: '≥ 80% (60% minimum)',
    result: c.arrestSeconds > 0 ? `${Math.round(c.ccf * 100)}%` : '—',
    status: c.arrestSeconds < 30 ? 'na' : c.ccf >= t.ccfTarget ? 'pass' : c.ccf >= 0.6 ? 'close' : 'fail',
  })

  items.push({
    id: 'pauses',
    label: 'Longest pause',
    target: '≤ 10 s',
    result: n ? `${c.longestPauseSeconds.toFixed(1)} s` : '—',
    status: n < 10 ? 'na' : c.longestPauseSeconds <= 10 ? 'pass' : c.longestPauseSeconds <= 15 ? 'close' : 'fail',
  })

  // Defibrillation: only scored if the patient was in a shockable rhythm at some point.
  const shockableSeen = snap.shocks.some((s) => isShockableArrest(s.rhythm, s.hasPulse)) ||
    sim.log.some((l) => l.message.includes('Shock advised')) ||
    (hadArrest && isShockableArrest(snap.patient.rhythm, snap.patient.hasPulse))
  const toFirstShock = snap.arrestOnset !== null && snap.firstShockAfterArrest !== null ? snap.firstShockAfterArrest - snap.arrestOnset : null
  items.push({
    id: 'first-shock',
    label: 'Time to first shock',
    target: '≤ 3 min after arrest',
    result: toFirstShock !== null ? `${Math.floor(toFirstShock / 60)}m ${Math.round(toFirstShock % 60)}s` : 'No shock',
    status: !shockableSeen ? 'na' : toFirstShock === null ? 'fail' : toFirstShock <= 180 ? 'pass' : toFirstShock <= 300 ? 'close' : 'fail',
  })

  const arrestShocks = snap.shocks.filter((s) => !s.hasPulse && s.preShockPause !== null)
  const worstPre = arrestShocks.length ? Math.max(...arrestShocks.map((s) => s.preShockPause!)) : null
  items.push({
    id: 'pre-shock',
    label: 'Pause before each shock',
    target: '≤ 10 s',
    result: worstPre !== null ? `longest ${worstPre.toFixed(1)} s` : '—',
    status: worstPre === null ? 'na' : worstPre <= 10 ? 'pass' : worstPre <= 15 ? 'close' : 'fail',
  })

  const vents = c.ventilations
  const rescue = sim.rescueSeconds >= 20
  items.push({
    id: 'breaths',
    label: 'Breath volume',
    target: `${t.ventVolumeMinMl}–${t.ventVolumeMaxMl} mL, chest rises (≥ 80%)`,
    result: vents ? `${vents} given, ${c.pctVentVolumeOk}% good` : 'None given',
    status: (!hadArrest || c.arrestSeconds < 60) && !rescue ? 'na' : vents === 0 ? 'fail' : c.pctVentVolumeOk >= 80 ? 'pass' : c.pctVentVolumeOk >= 50 ? 'close' : 'fail',
  })

  // Hyperventilation: breaths given too often, however good their volume.
  const tooFastPct = vents ? (100 * c.ventTooFast) / vents : 0
  items.push({
    id: 'breath-rate',
    label: 'Not bagging too fast',
    target: `${t.ratio}:2 in CPR; 1 every ${adult ? '6' : '2–3'} s with a pulse or advanced airway`,
    result: vents ? (c.ventTooFast ? `${c.ventTooFast} of ${vents} breaths too fast (peak ${peakBreathRate(sim)}/min)` : `None too fast (peak ${peakBreathRate(sim)}/min)`) : '—',
    status: vents < 2 ? 'na' : tooFastPct <= 10 ? 'pass' : tooFastPct <= 25 ? 'close' : 'fail',
  })

  // Pulse but not breathing (e.g. opioid overdose): rescue breaths, not CPR.
  if (rescue || sim.compressionsWithPulse > 0) {
    const firstBreath = sim.firstRescueBreathAt !== null && sim.rescueNeededAt !== null ? sim.firstRescueBreathAt - sim.rescueNeededAt : null
    if (rescue) {
      items.push({
        id: 'rescue-start',
        label: 'Start rescue breaths quickly',
        target: '≤ 30 s',
        result: firstBreath !== null ? `${firstBreath.toFixed(0)} s` : 'No rescue breaths',
        status: firstBreath === null ? 'fail' : firstBreath <= 30 ? 'pass' : firstBreath <= 60 ? 'close' : 'fail',
      })
      const perMin = (60 * sim.rescueBreaths) / sim.rescueSeconds
      const [lo, hi] = adult ? [8, 12] : [17, 30]
      const [lo2, hi2] = adult ? [6, 15] : [12, 40]
      items.push({
        id: 'rescue-rate',
        label: 'Rescue breathing rate',
        target: adult ? '1 every 6 s (8–12/min)' : '1 every 2–3 s (20–30/min)',
        result: `${perMin.toFixed(1)}/min over ${Math.round(sim.rescueSeconds)} s`,
        status: sim.rescueSeconds < 30 ? 'na' : perMin >= lo && perMin <= hi ? 'pass' : perMin >= lo2 && perMin <= hi2 ? 'close' : 'fail',
      })
    }
    const wp = sim.compressionsWithPulse
    items.push({
      id: 'pulse-compressions',
      label: 'No compressions with a pulse',
      target: 'Check the pulse; breaths only if it is there',
      result: wp ? `${wp} compressions with a pulse` : 'None',
      status: wp === 0 ? 'pass' : wp <= 15 ? 'close' : 'fail',
    })
  }

  if (sim.scenario?.expectNaloxone) {
    const nal = snap.drugsGiven.find((d) => d.drug === 'naloxone')
    items.push({
      id: 'naloxone',
      label: 'Naloxone given',
      target: 'Suspected opioid overdose',
      result: nal ? `at ${Math.floor(nal.t / 60)}m ${Math.round(nal.t % 60)}s` : 'Not given',
      status: nal ? 'pass' : 'fail',
    })
  }

  // H's and T's: find and treat the cause.
  const cause = sim.cause
  if (cause) {
    const wrong = sim.suspected.filter((x) => x !== cause.cause).length
    const found = sim.suspected.includes(cause.cause)
    items.push({
      id: 'cause-found',
      label: "Found the cause (H's and T's)",
      target: causeLabel(cause.cause),
      result: found ? (wrong ? `Yes, plus ${wrong} other guess${wrong > 1 ? 'es' : ''}` : 'Yes') : sim.suspected.length ? `No: ${sim.suspected.map(causeLabel).join(', ')}` : 'No cause named',
      status: found ? (wrong >= 3 ? 'close' : 'pass') : 'fail',
    })
    const from = snap.arrestOnset ?? 0
    const tt = sim.causeTreatedAt !== null ? sim.causeTreatedAt - from : null
    items.push({
      id: 'cause-treated',
      label: 'Treated the cause',
      target: '≤ 5 min after arrest',
      result: tt !== null ? `${Math.floor(tt / 60)}m ${Math.round(tt % 60)}s` : 'Not treated',
      status: tt === null ? 'fail' : tt <= 300 ? 'pass' : tt <= 480 ? 'close' : 'fail',
    })
  }

  const unsafe = sim.log.filter((l) => l.category === 'safety').length
  items.push({
    id: 'safety',
    label: 'Everyone clear during shocks',
    target: 'Nobody touching the patient',
    result: unsafe ? `${unsafe} unsafe shock${unsafe > 1 ? 's' : ''}` : snap.shocks.length ? 'Clear every time' : '—',
    status: !snap.shocks.length ? 'na' : unsafe ? 'fail' : 'pass',
    critical: true,
  })

  const scored = items.filter((i) => i.status !== 'na')
  const points = scored.reduce((a, i) => a + (i.status === 'pass' ? 1 : i.status === 'close' ? 0.5 : 0), 0)
  const percent = scored.length ? Math.round((100 * points) / scored.length) : 0
  const criticalFail = items.some((i) => i.critical && i.status === 'fail')
  const passed = scored.length > 0 && percent >= PASS_PERCENT && !criticalFail
  const summary = !scored.length
    ? 'Not enough activity to score yet.'
    : criticalFail
      ? 'Needs practice: a shock was delivered while someone was touching the patient.'
      : passed
        ? 'Pass: CPR met the BLS targets.'
        : `Needs practice: ${scored.filter((i) => i.status === 'fail').map((i) => i.label.toLowerCase()).join(', ') || 'several items were only close to target'}.`
  return { items, percent, passed, summary }
}

/** Most breaths given in any 60 s window. */
export function peakBreathRate(sim: Simulator): number {
  const v = sim.cpr.ventilations
  let best = 0
  let j = 0
  for (let i = 0; i < v.length; i++) {
    while (v[i].t - v[j].t >= 60) j++
    best = Math.max(best, i - j + 1)
  }
  return best
}
