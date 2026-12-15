import { useCallback, useEffect, useState } from 'react'
import { CPR_TARGETS, type CprCue } from '../engine/cpr'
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

const CO2_REFS = [{ value: 0 }, { value: 25, label: '25' }, { value: 50, label: '50' }]
const CPR_REFS = [{ value: CPR_TARGETS.depthMinMm, label: '50' }, { value: CPR_TARGETS.depthMaxMm, label: '60' }]

const MODES: { id: MonitorMode; label: string }[] = [
  { id: 'monitor', label: 'MONITOR' },
  { id: 'aed', label: 'AED' },
  { id: 'manual', label: 'MANUAL' },
]

function useAudioState() {
  const [, force] = useState(0)
  useEffect(() => audio.onChange(() => force((n) => n + 1)), [])
  return audio
}

/** Physical key beside the screen, with its function printed on it. */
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
  const ecgOn = s.connections.ecgLeads || s.connections.pads
  const showCpr = s.cpr.totalCompressions > 0 && (s.cpr.active || !s.patient.hasPulse)
  const syncMarkers = useCallback(() => sim.recentBeatTimes(), [])
  const alarmsActive = s.alarms.length > 0 && s.alarmsSilencedFor <= 0
  const topAlarm = s.alarms.find((x) => x.level === 'high') ?? s.alarms[0]
  const manual = d.mode === 'manual'
  const simple = s.difficulty === 'simple'

  return (
    <div className="device">
      <div className={`bezel ${simple ? 'simple' : ''}`}>
        {!simple && (
        <div className="softkeys">
          <SoftKey label="SYNC" lit={d.sync} disabled={!manual} onClick={() => sim.toggleSync()} />
          <SoftKey label="DISARM" disabled={!d.charged && !d.charging} onClick={() => aedTrainer.press('disarm')} />
          <SoftKey label="NIBP" lit={s.nibpMeasuring} onClick={() => sim.startNibp()} />
          <SoftKey label="AUTO BP" lit={s.nibpAutoMinutes > 0} onClick={() => sim.setNibpAuto(s.nibpAutoMinutes ? 0 : 3)} />
          <SoftKey label="SILENCE" lit={s.alarmsSilencedFor > 0} onClick={() => sim.silenceAlarms()} />
          <SoftKey label="METRONOME" lit={a.metronomeBpm > 0} onClick={() => a.setMetronome(a.metronomeBpm ? 0 : 110)} />
          <SoftKey label="QRS BEEP" lit={a.qrsBeep} onClick={() => a.setQrsBeep(!a.qrsBeep)} />
        </div>
        )}

        <div className="screen">
          <div className="status-bar">
            <span className="sb-mode">{MODES.find((m) => m.id === d.mode)?.label}</span>
            <span className="sb-dim">Adult</span>
            {d.sync && <span className="sb-sync">SYNC</span>}
            <span className={`sb-alarm ${alarmsActive && topAlarm ? `lvl-${topAlarm.level}` : ''}`}>
              {topAlarm ? `${topAlarm.label}${s.alarmsSilencedFor > 0 ? ' (silenced)' : ''}` : ''}
            </span>
            {s.cpr.arrestSeconds > 0 && <span className="sb-cpr">CPR {fmtClock(s.cpr.arrestSeconds)}</span>}
            <span className="sb-clock">{fmtClock(s.time)}</span>
            <span className="sb-battery" aria-hidden>
              <span />
            </span>
          </div>

          <div className="waves">
            <Waveform
              channel={sim.ecg}
              color="#3dff6e"
              label={s.connections.pads ? 'PADS' : 'II'}
              sublabel="1.0 cm/mV"
              min={-1.6}
              max={2.2}
              height={simple ? 190 : 140}
              offText={ecgOn ? undefined : 'LEADS OFF'}
              syncMarkers={d.sync ? syncMarkers : undefined}
            />
            {!simple && <Waveform channel={sim.pleth} color="#38d9ff" label="SpO2" min={-0.1} max={1.6} height={66} offText={s.connections.spo2Probe ? undefined : 'SpO2 SENSOR OFF'} />}
            {!simple && <Waveform channel={sim.co2} color="#ffd23f" label="CO2" sublabel="mmHg" min={0} max={55} height={66} refLines={CO2_REFS} fill offText={s.connections.capnoLine ? undefined : 'CO2 LINE OFF'} />}
            {showCpr && <Waveform channel={sim.cprWave} color="#ff8bd0" label="CPR" sublabel="depth mm" min={80} max={-14} height={simple ? 110 : 76} refLines={CPR_REFS} />}
            {showCpr && (
              <div className={`cpr-box cue-${s.cpr.cue}`}>
                <div>
                  <span>RATE</span> <b>{s.cpr.rate ? Math.round(s.cpr.rate) : '--'}</b>
                </div>
                <div>
                  <span>DEPTH</span> <b>{s.cpr.lastDepthMm !== null ? Math.round(s.cpr.lastDepthMm) : '--'}</b>
                </div>
                <div>
                  <span>CCF</span> <b>{Math.round(s.cpr.ccf * 100)}%</b>
                </div>
                {s.cpr.currentPauseSeconds > 0 ? (
                  <div className="cpr-pause">PAUSE {Math.floor(s.cpr.currentPauseSeconds)}s</div>
                ) : (
                  <div className="cpr-cue">{CUE_TEXT[s.cpr.cue]}</div>
                )}
              </div>
            )}
          </div>

          {!simple && (
          <div className="numbar">
            <div className="tile t-hr">
              <div className="tile-head">HR</div>
              <div className="tile-val">{!ecgOn || s.hr === null ? '---' : s.hr}</div>
            </div>
            <div className="tile t-bp">
              <div className="tile-head">NIBP {s.nibpMeasuring && <em className="blink">measuring</em>}</div>
              <div className="tile-val bp">
                {s.nibp?.systolic != null ? (
                  <>
                    <span className="frac">
                      <span>{s.nibp.systolic}</span>
                      <span>{s.nibp.diastolic}</span>
                    </span>
                    <span className="map">({s.nibp.map})</span>
                  </>
                ) : (
                  <span className="dash">---/---</span>
                )}
              </div>
              {s.nibp && <div className="tile-sub">@ {fmtClock(s.nibp.t)}</div>}
            </div>
            <div className="tile t-co2">
              <div className="tile-head">
                EtCO2 <span>RR {s.respRate ?? '--'}</span>
              </div>
              <div className="tile-val">{s.etco2 ?? '---'}</div>
            </div>
            <div className="tile t-spo2">
              <div className="tile-head">
                SpO2 <span>PR {s.pulseRate ?? '--'}</span>
              </div>
              <div className="tile-val">{s.spo2 ?? '---'}</div>
            </div>
          </div>
          )}

          <div className={`msg-bar ${d.mode === 'aed' ? `aed phase-${d.aedPhase}` : ''}`}>
            {d.mode === 'aed' ? (
              <>
                <span>{d.aedPrompt}</span>
                {(d.aedPhase === 'cpr' || d.aedPhase === 'analyzing') && d.aedTimer > 0 && <b>{fmtClock(d.aedTimer)}</b>}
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

        {!simple && (
        <div className="side-controls">
          <div className="dial-label">MODE</div>
          <div className="mode-dial" role="radiogroup" aria-label="Mode">
            {MODES.map((m) => (
              <button key={m.id} role="radio" aria-checked={d.mode === m.id} className={d.mode === m.id ? 'on' : ''} onClick={() => sim.setMode(m.id)}>
                {m.label}
              </button>
            ))}
          </div>
          <div className="leds">
            <span className="led power" title="Power" />
            <span className={`led charge ${d.charged ? 'on' : ''}`} title="Charged" />
          </div>
        </div>
        )}
      </div>

      <div className="therapy">
        {simple && <span className="therapy-hint">Press the flashing button when the AED tells you to shock.</span>}
        {!simple && (
        <>
        <button className="tbtn analyze" disabled={d.mode !== 'aed'} onClick={() => aedTrainer.press('analyze')}>
          ANALYZE
        </button>
        <div className="step">
          <span className="num">1</span>
          <div className="energy-rocker">
            <button disabled={!manual} onClick={() => sim.stepEnergy(1)} aria-label="Energy up">
              ▲
            </button>
            <span>ENERGY SELECT</span>
            <button disabled={!manual} onClick={() => sim.stepEnergy(-1)} aria-label="Energy down">
              ▼
            </button>
          </div>
        </div>
        <div className="step">
          <span className="num">2</span>
          <button className="tbtn charge" disabled={!manual} onClick={() => aedTrainer.press('charge')}>
            CHARGE
          </button>
        </div>
        </>
        )}
        <div className="step">
          {!simple && <span className="num">3</span>}
          <button className={`shock-btn ${d.charged ? 'armed' : ''}`} disabled={!d.charged} onClick={() => aedTrainer.press('shock')} aria-label="Shock">
            <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden>
              <path d="M13 2 4 14h7l-1 8 9-12h-7z" fill="currentColor" />
            </svg>
          </button>
          <span className="shock-label">SHOCK</span>
        </div>
      </div>
    </div>
  )
}
