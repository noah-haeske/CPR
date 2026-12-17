import { useCallback, useEffect, useMemo, useState } from 'react'
import { type CprCue } from '../engine/cpr'
import { fmtClock } from '../engine/simulator'
import type { MonitorMode } from '../engine/types'
import { aedTrainer, audio, sim, useSnapshot } from './store'
import { Waveform } from './Waveform'

const CUE_TEXT: Record<CprCue, string> = {
  none: '',
  'push-faster': 'PUSH FASTER',
  'slow-down': 'SLOW DOWN',
  'push-harder': 'PUSH HARDER',
  'push-softer': 'TOO DEEP',
  'release-fully': 'RELEASE FULLY',
  good: 'GOOD CPR',
  resume: 'RESUME CPR',
}

const COLORS = {
  ecg: '#22ff22',
  pleth: '#22f2ff',
  co2: '#ff6bff',
  cpr: '#ff6a2b',
}

const CO2_REFS = [{ value: 0 }, { value: 25, label: '25' }, { value: 50, label: '50' }]

const MODES: { id: MonitorMode; label: string }[] = [
  { id: 'monitor', label: 'Monitor' },
  { id: 'aed', label: 'AED' },
  { id: 'manual', label: 'Manual' },
]

function useAudioState() {
  const [, force] = useState(0)
  useEffect(() => audio.onChange(() => force((n) => n + 1)), [])
  return audio
}

function SoftKey({ label, onClick, lit, disabled }: { label: string; onClick: () => void; lit?: boolean; disabled?: boolean }) {
  return (
    <button className={`softkey ${lit ? 'lit' : ''}`} onClick={onClick} disabled={disabled}>
      {label}
    </button>
  )
}

export function Monitor() {
  const s = useSnapshot()
  const a = useAudioState()
  const d = s.defib
  const simple = s.difficulty === 'simple'
  const manual = d.mode === 'manual'
  const ecgOn = s.connections.ecgLeads || s.connections.pads
  const showCpr = s.cpr.totalCompressions > 0 && (s.cpr.active || !s.patient.hasPulse)
  const syncMarkers = useCallback(() => sim.recentBeatTimes(), [])
  const { depthMinMm, depthMaxMm } = s.targets
  const cprRefs = useMemo(
    () => [
      { value: depthMinMm, label: String(depthMinMm) },
      { value: depthMaxMm, label: String(depthMaxMm) },
    ],
    [depthMinMm, depthMaxMm],
  )
  const alarmsActive = s.alarms.length > 0 && s.alarmsSilencedFor <= 0
  const topAlarm = s.alarms.find((x) => x.level === 'high') ?? s.alarms[0]

  // Big AED status box for simple mode, including the countdown to the next rhythm check.
  const aedBox = (() => {
    if (d.mode !== 'aed') return null
    switch (d.aedPhase) {
      case 'cpr':
        return { label: 'NEXT RHYTHM CHECK', value: fmtClock(d.aedTimer), tone: 'cpr', small: false }
      case 'analyzing':
      case 'motion':
        return { label: 'AED', value: 'ANALYZING', tone: 'hold', small: true }
      case 'charging':
        return { label: 'AED', value: 'CHARGING', tone: 'hold', small: true }
      case 'shock-ready':
        return { label: 'AED', value: 'SHOCK NOW', tone: 'shock', small: true }
      default:
        return { label: 'AED', value: 'ATTACH PADS', tone: 'idle', small: true }
    }
  })()

  return (
    <div className="device">
      <div className="screen">
        <div className="status-bar">
          <span className="sb-mode">{simple ? 'AED' : MODES.find((m) => m.id === d.mode)?.label.toUpperCase()}</span>
          <span>{s.patientSize === 'adult' ? 'Adult' : s.patientSize === 'child' ? `Pediatric ${s.weightKg} kg` : `Infant ${s.weightKg} kg`}</span>
          {d.sync && <span className="sb-sync">SYNC</span>}
          <span className={`sb-alarm ${alarmsActive && topAlarm ? `lvl-${topAlarm.level}` : ''}`}>
            {topAlarm ? `${topAlarm.label}${s.alarmsSilencedFor > 0 ? ' (silenced)' : ''}` : ''}
          </span>
          {s.cpr.arrestSeconds > 0 && <span>CPR {fmtClock(s.cpr.arrestSeconds)}</span>}
          <span>{fmtClock(s.time)}</span>
          <span className="sb-battery" aria-hidden>
            <span />
          </span>
        </div>

        <div className="screen-main">
          <div className="waves">
            <Waveform
              channel={sim.ecg}
              color={COLORS.ecg}
              label={s.connections.pads ? 'PADS' : 'II'}
              sublabel="X1    Diagnostic"
              min={-1.6}
              max={2.2}
              height={simple ? 200 : 130}
              offText={ecgOn ? undefined : 'LEADS OFF'}
              syncMarkers={d.sync ? syncMarkers : undefined}
            />
            {!simple && (
              <Waveform channel={sim.pleth} color={COLORS.pleth} label="Pleth" min={-0.1} max={1.6} height={74} offText={s.connections.spo2Probe ? undefined : 'SpO2 SENSOR OFF'} />
            )}
            {!simple && (
              <Waveform channel={sim.co2} color={COLORS.co2} label="CO2" min={0} max={55} height={74} refLines={CO2_REFS} offText={s.connections.capnoLine ? undefined : 'CO2 LINE OFF'} />
            )}
            {(showCpr || simple || s.hyperventilating) && (
              <Waveform channel={sim.cprWave} color={COLORS.cpr} label="CPR depth" sublabel="mm" min={80} max={-14} height={simple ? 130 : 80} refLines={cprRefs} />
            )}
          </div>

          <div className="numerics">
            <div className="nbox n-hr">
              <div className="nbox-head">
                <span>ECG</span>
                <span className="unit">bpm</span>
              </div>
              <div className="nbox-val huge">{!ecgOn || s.hr === null ? '---' : s.hr}</div>
            </div>

            {simple && aedBox && (
              <div className={`nbox n-aed tone-${aedBox.tone}`}>
                <div className="nbox-head">
                  <span>{aedBox.label}</span>
                </div>
                <div className={`nbox-val ${aedBox.small ? 'mid' : ''}`}>{aedBox.value}</div>
              </div>
            )}

            {!simple && (
              <div className="nbox n-spo2">
                <div className="nbox-head">
                  <span>SpO2</span>
                  <span className="unit">%</span>
                </div>
                <div className="nbox-row">
                  <div className="nbox-val">{s.spo2 ?? '---'}</div>
                  <div className="spo2-bar" aria-hidden>
                    {Array.from({ length: 8 }, (_, i) => (
                      <span key={i} className={s.spo2 !== null && 7 - i < Math.round(((s.spo2 - 60) / 40) * 8) ? 'on' : ''} />
                    ))}
                  </div>
                </div>
                <div className="nbox-sub">PR {s.pulseRate ?? '---'}</div>
              </div>
            )}

            {!simple && (
              <div className="nbox n-co2">
                <div className="nbox-head">
                  <span>CO2</span>
                  <span className="unit">mmHg</span>
                </div>
                <div className="nbox-val">{s.etco2 ?? '---'}</div>
                <div className="nbox-sub">awRR {s.respRate ?? '---'}</div>
              </div>
            )}

            {!simple && (
              <div className="nbox n-nibp">
                <div className="nbox-head">
                  <span>NIBP</span>
                  <span className="unit">mmHg</span>
                </div>
                <div className="nbox-val bp">
                  {s.nibp?.systolic != null ? `${s.nibp.systolic}/${s.nibp.diastolic}` : '---/---'}
                  {s.nibp?.map != null && <span className="map"> ({s.nibp.map})</span>}
                </div>
                <div className="nbox-sub">
                  {s.nibpMeasuring ? <span className="blink">Measuring…</span> : s.nibpAutoMinutes ? `Auto ${s.nibpAutoMinutes} min` : 'Manual'}
                  {s.nibp && !s.nibpMeasuring ? ` @ ${fmtClock(s.nibp.t)}` : ''}
                </div>
              </div>
            )}

            {(showCpr || simple || s.hyperventilating) && (
              <div className={`nbox n-cpr cue-${s.cpr.cue}`}>
                <div className="nbox-head">
                  <span>CPR</span>
                  <span className="unit">CCF {Math.round(s.cpr.ccf * 100)}%</span>
                </div>
                <div className="cpr-nums">
                  <div>
                    <b>{s.cpr.rate ? Math.round(s.cpr.rate) : '--'}</b>
                    <span>/min</span>
                  </div>
                  <div>
                    <b>{s.cpr.lastDepthMm !== null ? Math.round(s.cpr.lastDepthMm) : '--'}</b>
                    <span>mm</span>
                  </div>
                </div>
                {s.hyperventilating ? (
                  <div className="cpr-flag pause">BREATHS TOO FAST</div>
                ) : s.cpr.currentPauseSeconds > 0 ? (
                  <div className="cpr-flag pause">HANDS OFF {Math.floor(s.cpr.currentPauseSeconds)}s</div>
                ) : (
                  <div className="cpr-flag">{CUE_TEXT[s.cpr.cue]}</div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className={`msg-bar ${d.mode === 'aed' ? `aed phase-${d.aedPhase}` : ''}`}>
          {d.mode === 'aed' ? (
            <>
              <span>{d.aedPrompt}</span>
              {!simple && (d.aedPhase === 'cpr' || d.aedPhase === 'analyzing') && d.aedTimer > 0 && <b>{fmtClock(d.aedTimer)}</b>}
            </>
          ) : manual ? (
            <>
              <b className="energy">{d.energyJ} J</b>
              <span>
                {d.charging
                  ? `CHARGING ${Math.round(d.chargeProgress * 100)}%`
                  : d.charged
                    ? d.pendingSyncShock
                      ? 'WAITING FOR R WAVE…'
                      : 'CHARGED: PRESS SHOCK'
                    : s.connections.pads
                      ? 'Select energy, then charge'
                      : 'CONNECT PADS'}
              </span>
              {d.charging && (
                <span className="charge-bar">
                  <span style={{ width: `${d.chargeProgress * 100}%` }} />
                </span>
              )}
              <span className="shocks">Shocks {d.shockCount}</span>
            </>
          ) : (
            <>
              <span>{s.scenarioTitle ?? 'Free play'}</span>
              <span className="shocks">Shocks {d.shockCount}</span>
            </>
          )}
        </div>
      </div>

      <div className="controls">
        {!simple && (
          <div className="ctrl-row">
            <div className="mode-tabs" role="radiogroup" aria-label="Mode">
              {MODES.map((m) => (
                <button key={m.id} role="radio" aria-checked={d.mode === m.id} className={d.mode === m.id ? 'on' : ''} onClick={() => sim.setMode(m.id)}>
                  {m.label}
                </button>
              ))}
            </div>
            <div className="softkeys">
              <SoftKey label="Sync" lit={d.sync} disabled={!manual} onClick={() => sim.toggleSync()} />
              <SoftKey label="Disarm" disabled={!d.charged && !d.charging} onClick={() => aedTrainer.press('disarm')} />
              <SoftKey label="NIBP" lit={s.nibpMeasuring} onClick={() => sim.startNibp()} />
              <SoftKey label="Auto BP" lit={s.nibpAutoMinutes > 0} onClick={() => sim.setNibpAuto(s.nibpAutoMinutes ? 0 : 3)} />
              <SoftKey label="Silence" lit={s.alarmsSilencedFor > 0} onClick={() => sim.silenceAlarms()} />
              <SoftKey label="Metronome" lit={a.metronomeBpm > 0} onClick={() => a.setMetronome(a.metronomeBpm ? 0 : 110)} />
              <SoftKey label="QRS beep" lit={a.qrsBeep} onClick={() => a.setQrsBeep(!a.qrsBeep)} />
            </div>
          </div>
        )}
        <div className="ctrl-row therapy">
          {simple ? (
            <span className="therapy-hint">Press the flashing Shock button (or S) when the AED tells you to.</span>
          ) : (
            <>
              <button className="tbtn" disabled={d.mode !== 'aed'} onClick={() => aedTrainer.press('analyze')}>
                Analyze <kbd>A</kbd>
              </button>
              <span className="step-num">1</span>
              <div className="energy-rocker">
                <button disabled={!manual} onClick={() => sim.stepEnergy(-1)} aria-label="Energy down">
                  ▼
                </button>
                <span>{d.energyJ} J</span>
                <button disabled={!manual} onClick={() => sim.stepEnergy(1)} aria-label="Energy up">
                  ▲
                </button>
              </div>
              <span className="step-num">2</span>
              <button className="tbtn charge" disabled={!manual} onClick={() => aedTrainer.press('charge')}>
                Charge <kbd>C</kbd>
              </button>
              <span className="step-num">3</span>
            </>
          )}
          <button className={`shock-btn ${d.charged ? 'armed' : ''}`} disabled={!d.charged} onClick={() => aedTrainer.press('shock')} aria-label="Shock">
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden>
              <path d="M13 2 4 14h7l-1 8 9-12h-7z" fill="currentColor" />
            </svg>
            Shock <kbd>S</kbd>
          </button>
        </div>
      </div>
    </div>
  )
}
