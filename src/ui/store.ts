import { useSyncExternalStore } from 'react'
import { Simulator, type MonitorSnapshot } from '../engine/simulator'
import { HardwareHub } from '../hardware/hub'
import { WebSerialAdapter } from '../hardware/serial'
import { AutoCpr, VirtualAedTrainer, VirtualManikin } from '../hardware/virtual'
import { AudioEngine } from './audio'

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

sim.loadScenario(null)

export function useSnapshot(): MonitorSnapshot {
  return useSyncExternalStore(
    (cb) => sim.subscribe(cb),
    () => sim.getSnapshot(),
  )
}
