# Connecting training hardware

The simulator never talks to a device directly. Every device, real or virtual,
is a **hardware adapter** (`src/hardware/types.ts`) that turns what the device
senses into a small set of events, and optionally accepts commands back.

```
 feedback manikin ─┐                          ┌─> compressions / ventilations
 AED trainer ──────┼─> HardwareAdapter ─> HardwareHub ─> Simulator
 on-screen UI ─────┘        ^                 │
                            └── prompts, defib state, shock ──┘
```

Adapters that ship today:

| Adapter | Transport | Status |
| --- | --- | --- |
| `VirtualManikin` | On-screen chest, space bar, auto-CPR | Working |
| `VirtualAedTrainer` | On-screen Charge / Shock / Analyze buttons | Working |
| `WebSerialAdapter` | USB serial (Web Serial API, Chrome/Edge desktop) | Working, protocol below |
| Bluetooth manikins (Laerdal QCPR, Prestan, Brayden, etc.) | Web Bluetooth | Not yet. Each vendor uses its own BLE profile; add one adapter per vendor |

## Events (device → simulator)

| Event | Fields | Meaning |
| --- | --- | --- |
| `compression` | `depthMm`, `recoilComplete`, `handPositionOk?` | One compression, sent when the chest comes back up |
| `ventilation` | `volumeMl` | One breath delivered |
| `pads` | `attached` | Defib pads placed on / removed from the manikin |
| `button` | `shock` \| `analyze` \| `charge` \| `disarm` | Button on an AED / defib trainer |
| `log` | `message` | Diagnostic text, shown in the event log |

## Commands (simulator → device)

| Command | Fields | Use |
| --- | --- | --- |
| `prompt` | `text` | AED voice prompt; a trainer can show or speak it |
| `state` | `mode`, `charged`, `charging`, `aedPhase`, `energyJ` | Light the shock button when charged, etc. |
| `shock` | `energyJ` | A shock was delivered (click a relay, flash an LED) |

## Serial protocol v1

Newline-delimited JSON, 115200 baud, one object per line.

Device to app:

```json
{"type":"hello","device":"DIY manikin","protocol":1}
{"type":"compression","depthMm":54,"recoil":true}
{"type":"ventilation","volumeMl":480}
{"type":"pads","attached":true}
{"type":"button","button":"shock"}
```

Short forms for small microcontrollers:

```json
{"t":"c","d":54,"r":1}
{"t":"v","v":480}
{"t":"p","a":1}
{"t":"b","b":"shock"}
```

App to device:

```json
{"type":"prompt","text":"Analyzing heart rhythm. Do not touch the patient."}
{"type":"state","mode":"aed","charged":true,"charging":false,"aedPhase":"shock-ready","energyJ":150}
{"type":"shock","energyJ":150}
```

Lines starting with `#` are ignored, so firmware can print debug text.

To connect: open the **Hardware** tab, click **Connect** on "USB / serial
device", and pick the port. Web Serial needs Chrome or Edge on desktop and a
secure origin (https or localhost).

## Example: DIY manikin with a distance sensor (Arduino)

A VL53L0X time-of-flight sensor under the chest plate measures how far the
chest moves. The sketch reports one `compression` per push and a `pads` event
from a switch under each pad position.

```cpp
#include <Wire.h>
#include <VL53L0X.h>

VL53L0X tof;
const int PADS_PIN = 2;      // switch closes when both pads are placed
float restMm = 0;            // chest at rest
float peak = 0;
bool down = false;
int lastPads = -1;

void setup() {
  Serial.begin(115200);
  Wire.begin();
  tof.init();
  tof.startContinuous(10);
  pinMode(PADS_PIN, INPUT_PULLUP);
  delay(200);
  restMm = tof.readRangeContinuousMillimeters();
  Serial.println("{\"type\":\"hello\",\"device\":\"DIY manikin\",\"protocol\":1}");
}

void loop() {
  float depth = tof.readRangeContinuousMillimeters() - restMm; // sensor below plate: grows as chest goes down
  if (depth < 0) depth = 0;
  if (!down && depth > 10) { down = true; peak = depth; }
  if (down) {
    if (depth > peak) peak = depth;
    if (depth < 3) {                       // full recoil
      Serial.print("{\"t\":\"c\",\"d\":"); Serial.print(peak, 0); Serial.println(",\"r\":1}");
      down = false;
    } else if (depth > 8 && depth < peak - 15 && depth > prevDepth()) {
      // pushed again before the chest came all the way up: incomplete recoil
      Serial.print("{\"t\":\"c\",\"d\":"); Serial.print(peak, 0); Serial.println(",\"r\":0}");
      peak = depth;
    }
  }
  int pads = digitalRead(PADS_PIN) == LOW;
  if (pads != lastPads) {
    Serial.print("{\"t\":\"p\",\"a\":"); Serial.print(pads); Serial.println("}");
    lastPads = pads;
  }
  remember(depth);
}

float _prev = 0;
float prevDepth() { return _prev; }
void remember(float d) { _prev = d; }
```

A breath sensor (flow sensor or a pressure sensor in the manikin's lung bag)
can send `{"t":"v","v":<mL>}` the same way, and an AED trainer's buttons send
`{"t":"b","b":"shock"}`.

## Commercial devices

Most commercial feedback manikins stream over Bluetooth LE with a vendor
protocol, and some vendors publish an SDK. There are two ways to support one:

1. Write a Web Bluetooth adapter in `src/hardware/` that implements
   `HardwareAdapter` and maps the vendor's characteristics to the events above.
2. Run a small bridge (phone app or Raspberry Pi) that uses the vendor SDK and
   writes serial protocol v1 lines to a USB serial port.
