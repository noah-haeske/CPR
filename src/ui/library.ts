import { useSyncExternalStore } from 'react'
import { compileCustom, parseCustom, type CustomScenarioDef } from '../engine/custom'
import { setCustomScenarios } from '../engine/scenarios'

/** The instructor's saved custom scenarios, kept in this browser. */
const KEY = 'cpr-trainer-custom-scenarios'
const listeners = new Set<() => void>()
let defs: CustomScenarioDef[] = load()
apply()

function load(): CustomScenarioDef[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(raw) ? raw.map(parseCustom).filter((d): d is CustomScenarioDef => d !== null) : []
  } catch {
    return []
  }
}

function apply() {
  setCustomScenarios(defs.map(compileCustom))
  try {
    localStorage.setItem(KEY, JSON.stringify(defs))
  } catch {
    // storage full or unavailable: kept for this session only
  }
  listeners.forEach((l) => l())
}

export function customDefs(): CustomScenarioDef[] {
  return defs
}

export function findCustom(id: string): CustomScenarioDef | undefined {
  return defs.find((d) => d.id === id)
}

/** Add or replace (by id). */
export function saveCustom(def: CustomScenarioDef) {
  const i = defs.findIndex((d) => d.id === def.id)
  defs = i >= 0 ? defs.map((d, j) => (j === i ? def : d)) : [...defs, def]
  apply()
}

export function deleteCustom(id: string) {
  defs = defs.filter((d) => d.id !== id)
  apply()
}

export function useCustomDefs(): CustomScenarioDef[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => {
        listeners.delete(l)
      }
    },
    () => defs,
  )
}
