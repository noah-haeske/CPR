import { useEffect, useSyncExternalStore } from 'react'
import { aedTrainer, audio, manikin, sim } from './store'

/**
 * Keyboard controls. The keyboard is the main way to do CPR:
 * Space = one compression (hold = chest stays down, release = recoil), V = breath.
 */

export interface Hotkey {
  key: string
  label: string
  /** Shown only in Advanced mode. */
  advanced?: boolean
}

export const HOTKEYS: Hotkey[] = [
  { key: 'Space', label: 'Chest compression' },
  { key: 'V', label: 'Give a breath' },
  { key: 'P', label: 'AED pads on / off' },
  { key: 'A', label: 'Analyze (AED)' },
  { key: 'S', label: 'Shock (when ready)' },
  { key: 'K', label: 'Check pulse' },
  { key: 'M', label: 'Metronome on / off' },
  { key: 'Enter', label: 'Start / pause' },
  { key: 'D', label: 'Debrief' },
  { key: 'C', label: 'Charge (manual defib)', advanced: true },
  { key: '[ ]', label: 'Energy down / up', advanced: true },
  { key: 'Y', label: 'Sync on / off', advanced: true },
  { key: 'N', label: 'Take a blood pressure', advanced: true },
  { key: '?', label: 'Show these keys' },
]

/**
 * Depth and recoil used for Space-bar compressions, and the volume of a V-key
 * breath. They follow the patient's size; Advanced mode can change them.
 */
export const keyCpr = { depthMm: 55, lean: false, breathMl: 500 }

// ---------------------------------------------------------------- small shared state for the UI

interface KeyState {
  /** Space is held down (the chest picture stays pressed). */
  chestDown: boolean
  /** Result of the last pulse check, for a few seconds. */
  pulse: { present: boolean; at: number } | null
  helpOpen: boolean
}

let state: KeyState = { chestDown: false, pulse: null, helpOpen: false }
const listeners = new Set<() => void>()
function set(patch: Partial<KeyState>) {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}

export function useKeyState(): KeyState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => {
        listeners.delete(l)
      }
    },
    () => state,
  )
}

export function setHelpOpen(open: boolean) {
  set({ helpOpen: open })
}

let pulseTimer: ReturnType<typeof setTimeout> | null = null
export function checkPulse() {
  const present = sim.checkPulse()
  set({ pulse: { present, at: Date.now() } })
  if (pulseTimer) clearTimeout(pulseTimer)
  pulseTimer = setTimeout(() => set({ pulse: null }), 5000)
}

export function toggleMetronome() {
  audio.setMetronome(audio.metronomeBpm ? 0 : 110)
  sim.notify()
}

export function toggleRunning() {
  if (sim.running) sim.pause()
  else sim.start()
}

export function compressionDown() {
  if (state.chestDown) return
  set({ chestDown: true })
  manikin.compress(Math.max(0, keyCpr.depthMm + (Math.random() - 0.5) * 4), !keyCpr.lean)
}

export function compressionUp() {
  if (state.chestDown) set({ chestDown: false })
}

// ---------------------------------------------------------------- the key handler

function isTyping(t: EventTarget | null) {
  const el = t as HTMLElement | null
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
}

/** Install the global keyboard controls (once, in the App). */
export function useHotkeys({ onDebrief }: { onDebrief: () => void }) {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return
      // A dialog is open: only Escape (and ? to close the key list) do anything.
      if (document.querySelector('.modal-backdrop') && !state.helpOpen) return
      if (state.helpOpen) {
        if (e.key === 'Escape' || e.key === '?') {
          e.preventDefault()
          setHelpOpen(false)
        }
        return
      }
      const advanced = sim.getSnapshot().difficulty === 'advanced'
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
      let handled = true
      if (e.code === 'Space') {
        if (!e.repeat) compressionDown()
      } else if (e.repeat) {
        handled = false
      } else if (k === 'v') manikin.ventilate(keyCpr.breathMl)
      else if (k === 'p') manikin.setPads(!sim.getSnapshot().connections.pads)
      else if (k === 'a') aedTrainer.press('analyze')
      else if (k === 's') aedTrainer.press('shock')
      else if (k === 'k') checkPulse()
      else if (k === 'm') toggleMetronome()
      else if (k === 'd') onDebrief()
      else if (k === '?') setHelpOpen(true)
      else if (k === 'Enter') {
        // Let Enter work normally on a focused button or link.
        const tag = (e.target as HTMLElement | null)?.tagName
        if (tag === 'BUTTON' || tag === 'A') handled = false
        else toggleRunning()
      } else if (advanced && k === 'c') aedTrainer.press('charge')
      else if (advanced && k === '[') sim.stepEnergy(-1)
      else if (advanced && k === ']') sim.stepEnergy(1)
      else if (advanced && k === 'y') sim.toggleSync()
      else if (advanced && k === 'n') sim.startNibp()
      else handled = false
      if (handled) e.preventDefault()
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') compressionUp()
    }
    // Releasing Space in another window must not leave the chest pressed.
    const blur = () => compressionUp()
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  }, [onDebrief])
}
