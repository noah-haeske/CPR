# CPR Trainer: simulated patient monitor

A web app for training EMTs, paramedics and first responders on CPR and
cardiac arrest care. It emulates a field monitor/defibrillator (ECG, SpO2,
capnography, NIBP, AED and manual defib with sync) driven by a simulated
patient whose state follows a scenario and responds to what the rescuers do.

**Training use only. This is not a medical device.**

## Simple and advanced modes

Switch in the header; the choice is remembered.

- **Simple (BLS):** for an AHA-style BLS course. The device works as an AED
  only: ECG, CPR feedback, voice prompts and one Shock button. Only BLS
  scenarios are offered. Physiology is forgiving: any shock the AED advises works,
  there is no probe lag, and VF does not degrade.
- **Advanced (ALS):** everything below, including manual defib, sync,
  capnography, SpO2, NIBP, drugs, all scenarios and the full physiology model.

## Keyboard controls

The keyboard is the main way to do CPR. Press **?** in the app for the list.

| Key | Action |
| --- | --- |
| Space | Chest compression (hold = chest down, release = recoil) |
| V | Give a breath |
| P | AED pads on / off |
| A | Analyze (AED) |
| S | Shock (when ready) |
| K | Check pulse |
| M | Metronome on / off |
| Enter | Start / pause |
| D | Debrief |
| C, [ ], Y, N | Advanced: charge, energy down/up, sync, blood pressure |

## Instructor-suggested training points

- **Bagging too fast counts against you.** Every breath is checked for
  hyperventilation: more than 2 breaths per 30:2 (or 15:2) cycle, breaths after
  too few compressions, or (with a pulse or an advanced airway) breaths closer
  than about 1 every 6 s for an adult, every 2–3 s for a child or infant. The
  debrief scores "Not bagging too fast" separately from breath volume, the
  monitor flags BREATHS TOO FAST, and overventilation lowers blood flow and EtCO2.
- **Children and infants.** Scenarios can be adult, child (25 kg) or infant
  (6 kg). Depth targets, breath volume, the 15:2 two-rescuer ratio, AED energy
  (pediatric pads, 50 J), manual energy in J/kg and drug doses per kg all follow
  the patient. The scenario builder has a patient size too.
- **Overdose with a pulse.** "BLS: overdose, pulse but not breathing": check the
  pulse, give rescue breaths and naloxone, don't compress. Compressions with a
  pulse, a slow start or the wrong breathing rate are scored. Without breaths the
  patient has a hypoxic arrest.
- **H's and T's (ALS).** "ALS: PEA arrest, find the cause" picks a random
  reversible cause (the instructor can choose one). The rescuer assesses the
  patient for clues, marks the cause they suspect and treats it; the pulse only
  comes back after the right treatment. The debrief scores finding and treating it.

## Class mode

One instructor phone can run several trainee tablets at once.

1. On the phone, open the site with `?join` (or `?teach` to go straight there) and press **Start a class**. It shows a class code and QR code.
2. On each tablet, scan the QR code, or press **Instructor remote → Join a class**, type the code and a name.
3. The phone shows a live leaderboard (rate, depth, compression fraction, score) and can load a scenario, start, pause, switch BLS/ALS or show the debrief on every tablet at once. Tap a trainee to see their patient and control just that tablet.

Tablets stream their status straight to the phone over WebRTC, like the single instructor remote. The scenario list only offers scenarios every tablet has.

## Scenario builder

Instructors can script their own cases (Scenario tab, **Scenario builder**): a starting rhythm and vitals, then steps of the form "when X, do Y".

- Triggers: at a time, after shock N, after N seconds of compressions, after drug dose N (ALS).
- Actions: change rhythm (an organized rhythm without a pulse is PEA), change vitals, ROSC, or just a message. Each step can be hidden from the trainee's log.
- Shocks either follow the normal rules for the mode or only do what the script says.

Scenarios are saved in the browser and appear under "My scenarios" (also on the instructor remote). Share one with **Share link** (the whole scenario is in the link, no server) or **Export** / **Import file**. Imported scenarios and links are validated before use.

## Guided coach

In Simple mode a coach card sits above the side panel and says the one thing to do next, following the adult BLS sequence: start compressions, get the AED pads on, hands off for analysis, shock, 30:2 cycles, ROSC. It corrects rate, depth and recoil, counts down to the next breaths and rhythm check, and offers a button for the step when it can (Start, put pads on, give breath). Turn it off with **Coach** in the header.

## Instructor remote

An instructor can run the scenario from their phone while the trainee works on the main screen.

1. On the trainee screen, press **Instructor remote**. It shows a 6 digit room code and a QR code.
2. The instructor scans the QR code with the phone camera, or opens the site with `?join` and types the code.
3. The phone becomes the instructor panel: load and start scenarios, switch Simple/Advanced, change rhythm and vitals, give ROSC, and open the debrief on the trainee screen. It shows the patient's hidden state, what the trainee's monitor shows, and live CPR quality and score.

While an instructor is connected, the trainee screen hides the patient's hidden state. No login or backend: the devices pair through the free public PeerJS signalling server and then talk directly over WebRTC. Both devices need internet to pair. On networks that block peer-to-peer traffic, pairing may fail. To use your own signalling server, add `?peer=https://your-host:port/path` to the trainee URL (the join link carries it along).

## Features

- **Monitor screen**: sweeping ECG (leads or pads), SpO2 pleth, EtCO2
  capnography, CPR depth trace, HR / SpO2 / EtCO2 / RR / NIBP numerics, and
  alarms with tones.
- **Rhythms**: NSR, sinus brady/tach, AF, SVT, complete heart block, VT,
  coarse and fine VF, asystole, and PEA (any organized rhythm without a pulse).
  Chest compressions show up as artifact on the ECG, as on a real monitor.
- **Defibrillator**: Monitor, AED and Manual modes. Energy select, charge,
  shock, disarm, synchronized cardioversion with R-wave markers.
  The AED follows the usual prompt flow (attach pads, analyze, motion
  detected, shock advised / no shock advised, 2-minute CPR) with voice prompts.
- **Physiology**:
  - EtCO2 during CPR follows compression quality.
  - Coronary perfusion builds during compressions and drains in pauses, so long
    pre-shock pauses lower the chance of a successful shock.
  - Untreated VF degrades to fine VF.
  - An unsynchronized shock on a perfusing rhythm can cause VF.
  - Adenosine, epinephrine, antiarrhythmics and atropine have simple effects.
- **CPR feedback**: rate, depth, recoil, compression fraction, pause timer and
  coaching cues (push harder, slow down, release fully, resume CPR), plus a
  metronome.
- **Scenarios**: BLS AED drill, witnessed VF, pulseless VT, asystole that
  becomes VF, PEA from hypoxia, and unstable SVT for cardioversion. There is
  also a free-play mode where the instructor controls the patient.
- **Instructor panel**: start/pause, 1-4x speed, change rhythm, pulse and
  vitals live, trigger arrest or ROSC, see hidden patient state and the event log.
- **Scored debrief**: a pass/fail score card against adult BLS targets (rate,
  depth, recoil, compression fraction, pauses, time to first compression and
  first shock, breaths, safety) with trainee name, date and a print layout for
  instructors. Below it: time to first compression and first shock, CCF, % rate/depth/
  recoil in target, pauses with reasons, shocks with pre/post-shock pauses,
  drugs, safety events (such as a shock while someone was touching the patient),
  and JSON export.
- **Hardware-ready**: a virtual manikin and virtual AED trainer today. Real
  devices plug into the same adapter interface; a USB serial adapter with a
  simple JSON protocol is included. See [docs/HARDWARE.md](docs/HARDWARE.md).

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # engine and protocol tests
npm run build    # static site in dist/
```

### Quick tour

1. **Instructor** tab: pick "ALS: witnessed VF arrest", then **Load / reset**
   and **Start**.
2. About 35 s in, the patient arrests. Press **Space** once per compression
   (the chest picture moves with it) and **V** to ventilate.
   You can also turn on Auto-CPR for a partner.
3. Tick **Defib pads**, switch the monitor to **Manual**, then **Charge** while
   compressions continue, and **Shock**.
4. Open **Debrief** to see how you did.

## Project layout

```
src/engine/      Simulation (no UI): rhythms, patient model, defib/AED, CPR analysis, scenarios
src/hardware/    Adapter interface, virtual devices, Web Serial adapter, protocol
src/ui/          React components: monitor, rescuer, instructor, hardware, debrief
docs/            Hardware integration guide
```

The engine runs in simulated seconds and is fully unit-testable. The UI calls
`sim.advance()` every animation frame, and the waveform canvases read the
simulator's sample buffers directly.

## Adding a scenario

Scenarios live in `src/engine/scenarios.ts`. Each one sets the starting patient
and monitor connections, then defines a timeline of events plus optional hooks
(`onShock`, `onDrug`, `onTick`) and a `shockPolicy`, such as "converts on the
2nd shock if CPR was adequate".

## Deploying

`.github/workflows/ci.yml` lints, tests and builds every PR. On `main` it also
publishes the app to GitHub Pages once Pages is set to "GitHub Actions" in the
repository settings.
