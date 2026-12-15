import { compileCustom, encodeCustom, type CustomScenarioDef } from '../engine/custom'
import { setDifficulty, sim } from './store'

export function shareLink(def: CustomScenarioDef): string {
  const u = new URL(location.href)
  u.search = ''
  u.hash = ''
  u.searchParams.set('scenario', encodeCustom(def))
  return u.toString()
}

/** Load a custom scenario, switching to Advanced first if it is an ALS one. */
export function loadCustom(def: CustomScenarioDef) {
  if (def.audience === 'ALS' && sim.getSnapshot().difficulty === 'simple') setDifficulty('advanced')
  sim.loadScenario(compileCustom(def))
}

export function download(def: CustomScenarioDef) {
  const blob = new Blob([JSON.stringify(def, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${def.title.replace(/[^\w-]+/g, '_') || 'scenario'}.json`
  a.click()
  URL.revokeObjectURL(a.href)
}

