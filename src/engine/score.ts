import { CPR_TARGETS } from './cpr'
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
    if (dt > 0 && dt < CPR_TARGETS.pauseThreshold) {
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
    target: '50–60 mm (2–2.4 in), ≥ 80%',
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
    status: c.arrestSeconds < 30 ? 'na' : c.ccf >= CPR_TARGETS.ccfTarget ? 'pass' : c.ccf >= 0.6 ? 'close' : 'fail',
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
  items.push({
    id: 'breaths',
    label: 'Breaths',
    target: 'Given, with good volume (≥ 80%)',
    result: vents ? `${vents} given, ${c.pctVentVolumeOk}% good` : 'None given',
    status: !hadArrest || c.arrestSeconds < 60 ? 'na' : vents === 0 ? 'fail' : c.pctVentVolumeOk >= 80 ? 'pass' : c.pctVentVolumeOk >= 50 ? 'close' : 'fail',
  })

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
