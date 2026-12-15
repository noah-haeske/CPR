import { useSyncExternalStore } from 'react'
import { findScenario } from '../engine/scenarios'
import { Simulator, type Difficulty, type MonitorSnapshot } from '../engine/simulator'
import { HardwareHub } from '../hardware/hub'
import { WebSerialAdapter } from '../hardware/serial'
import { AutoCpr, VirtualAedTrainer, VirtualManikin } from '../hardware/virtual'
import { RoomHost, type HostState } from '../remote/link'
import { AudioEngine } from './audio'
import './library'

/** App-wide singletons: one simulated patient + monitor and its devices. */
export const sim = new Simulator()
export const hub = new HardwareHub(sim)
export const manikin = new VirtualManikin()
export const aedTrainer = new VirtualAedTrainer()
export const serialDevice = new WebSerialAdapter()
export const autoCpr = new AutoCpr(manikin, () => (sim.running ? sim.speed : 1))
export const audio = new AudioEngine(sim)

hub.register(manikin)
hub.register(aedTrainer)
hub.register(serialDevice)
void manikin.connect()
void aedTrainer.connect()

const DIFFICULTY_KEY = 'cpr-trainer-difficulty'

function savedDifficulty(): Difficulty {
  try {
    return localStorage.getItem(DIFFICULTY_KEY) === 'advanced' ? 'advanced' : 'simple'
  } catch {
    return 'simple'
  }
}

/** Switch between simple (BLS) and advanced (ALS) mode; reloads the scenario. */
export function setDifficulty(d: Difficulty) {
  try {
    localStorage.setItem(DIFFICULTY_KEY, d)
  } catch {
    // storage unavailable: the choice just isn't remembered
  }
  autoCpr.stop()
  sim.setDifficulty(d)
  sim.loadScenario(d === 'simple' ? findScenario('bls-aed')! : null)
}

setDifficulty(savedDifficulty())

export function useSnapshot(): MonitorSnapshot {
  return useSyncExternalStore(
    (cb) => sim.subscribe(cb),
    () => sim.getSnapshot(),
  )
}

// ---------------------------------------------------------------- instructor remote

const debriefListeners = new Set<() => void>()

/** The App opens the debrief when the instructor asks for it from their phone. */
export function onDebriefRequest(l: () => void) {
  debriefListeners.add(l)
  return () => {
    debriefListeners.delete(l)
  }
}

/** Room that lets an instructor's phone drive this device's scenario. */
export const room = new RoomHost(sim, {
  setDifficulty,
  openDebrief: () => debriefListeners.forEach((l) => l()),
})

export function useRoom(): HostState {
  return useSyncExternalStore(room.subscribe, room.getState)
}
