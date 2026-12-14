import { useCallback, useEffect, useMemo, useState } from 'react'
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
  good: 'GOOD COMPRESSIONS',
  resume: 'RESUME CPR',
}

const CO2_REFS = [{ value: 0 }, { value: 25, label: '25' }, { value: 50, label: '50' }]
const CPR_REFS = [{ value: CPR_TARGETS.depthMinMm, label: '50' }, { value: CPR_TARGETS.depthMaxMm, label: '60' }]

function useAudioState() {
  const [, force] = useState(0)
  useEffect(() => audio.onChange(() => force((n) => n + 1)), [])
  return audio
}

export function Monitor() {
  const s = useSnapshot()
  const a = useAudioState()
  const d = s.defib
  const ecgOn = s.connections.ecgLeads || s.connections.pads
  const ecgSource = s.connections.pads ? 'PADS' : 'II'
  const showCpr = s.cpr.totalCompressions > 0 && (s.cpr.active || !s.patient.hasPulse)
  const syncMarkers = useCallback(() => sim.recentBeatTimes(), [])
  const alarmsActive = s.alarms.length > 0 && s.alarmsSilencedFor <= 0
  const topAlarm = s.alarms.find((x) => x.level === 'high') ?? s.alarms[0]
  const nibpText = s.nibp
    ? s.nibp.systolic !== null
      ? `${s.nibp.systolic}/${s.nibp.diastolic}`
      : '---/---'
    : '---/---'

  const modes: { id: MonitorMode; label: string }[] = useMemo(
    () => [
      { id: 'monitor', label: 'Monitor' },
      { id: 'aed', label: 'AED' },
      { id: 'manual', label: 'Manual' },
    ],
    [],
  )

  const pressShock = () => aedTrainer.press('shock')

  return (
    <div className="device">
      <div className="device-top">
        <span className="brand">SimMonitor 12</span>
        <div className="mode-switch" role="radiogroup" aria-label="Device mode">
          {modes.map((m) => (
            <button
              key={m.id}
              className={d.mode === m.id ? 'on' : ''}
              onClick={() => sim.setMode(m.id)}
              role="radio"
              aria-checked={d.mode === m.id}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <div className="screen">
        <div className="screen-header">
          <span className="hdr-mode">{d.mode === 'aed' ? 'AED' : d.mode === 'manual' ? 'MANUAL' : 'MONITOR'}</span>
          {d.sync && <span className="hdr-sync">SYNC</span>}
          <span className={`hdr-alarm ${alarmsActive && topAlarm ? `lvl-${topAlarm.level}` : ''}`}>
            {topAlarm ? topAlarm.label : ''}
            {s.alarmsSilencedFor > 0 && topAlarm ? ' (silenced)' : ''}
          </span>
          <span className="hdr-time">
            {s.cpr.arrestSeconds > 0 && <span className="hdr-arrest">CPR {fmtClock(s.cpr.arrestSeconds)}</span>}
            {fmtClock(s.time)}
          </span>
        </div>

        <div className="screen-body">
          <div className="waves">
            <Waveform
              channel={sim.ecg}
              color="#3dff6e"
              label={ecgSource}
              sublabel="x1.0"
              min={-1.6}
              max={2.2}
              height={150}
              offText={ecgOn ? undefined : 'LEADS OFF'}
              syncMarkers={d.sync ? syncMarkers : undefined}
            />
            <Waveform channel={sim.pleth} color="#38d9ff" label="SpO2" min={-0.1} max={1.6} height={70} offText={s.connections.spo2Probe ? undefined : 'SpO2 PROBE OFF'} />
            <Waveform channel={sim.co2} color="#ffd23f" label="CO2" sublabel="mmHg" min={0} max={55} height={80} refLines={CO2_REFS} fill offText={s.connections.capnoLine ? undefined : 'CO2 LINE OFF'} />
            {showCpr && <Waveform channel={sim.cprWave} color="#ff8bd0" label="CPR depth" sublabel="mm" min={80} max={-14} height={70} refLines={CPR_REFS} />}
          </div>

          <div className="numerics">
            <div className="num num-hr">
              <div className="num-label">HR <span>bpm</span></div>
              <div className="num-value">{!ecgOn ? '---' : s.hr === null ? '---' : s.hr}</div>
            </div>
            <div className="num num-spo2">
              <div className="num-label">SpO2 <span>%</span></div>
              <div className="num-value">{s.spo2 ?? '---'}</div>
              <div className="num-sub">PR {s.pulseRate ?? '---'}</div>
            </div>
            <div className="num num-co2">
              <div className="num-label">EtCO2 <span>mmHg</span></div>
              <div className="num-value">{s.etco2 ?? '---'}</div>
              <div className="num-sub">RR {s.respRate ?? '---'}</div>
            </div>
            <div className="num num-bp">
              <div className="num-label">
                NIBP <span>mmHg</span> {s.nibpMeasuring && <em className="blink">measuring</em>}
              </div>
              <div className="num-value small">{nibpText}</div>
              <div className="num-sub">
                {s.nibp?.map ? `(${s.nibp.map})` : ''} {s.nibp ? `@ ${fmtClock(s.nibp.t)}` : ''}
                {s.nibpAutoMinutes ? ` auto ${s.nibpAutoMinutes}m` : ''}
              </div>
            </div>
            {showCpr && (
              <div className={`num num-cpr cue-${s.cpr.cue}`}>
                <div className="num-label">CPR</div>
                <div className="cpr-row">
                  <span>Rate</span>
                  <b>{s.cpr.rate ? Math.round(s.cpr.rate) : '--'}</b>
                </div>
                <div className="cpr-row">
                  <span>Depth</span>
                  <b>{s.cpr.lastDepthMm !== null ? `${Math.round(s.cpr.lastDepthMm)} mm` : '--'}</b>
                </div>
                <div className="cpr-row">
                  <span>CCF</span>
                  <b>{Math.round(s.cpr.ccf * 100)}%</b>
                </div>
                {s.cpr.currentPauseSeconds > 0 && <div className="cpr-pause">PAUSE {Math.floor(s.cpr.currentPauseSeconds)} s</div>}
                <div className="cpr-cue">{CUE_TEXT[s.cpr.cue]}</div>
              </div>
            )}
          </div>
        </div>

        <div className="screen-footer">
          {d.mode === 'aed' ? (
            <div className={`aed-prompt phase-${d.aedPhase}`}>
              <span>{d.aedPrompt}</span>
              {(d.aedPhase === 'cpr' || d.aedPhase === 'analyzing') && d.aedTimer > 0 && (
                <span className="aed-timer">{fmtClock(d.aedTimer)}</span>
              )}
            </div>
          ) : d.mode === 'manual' ? (
            <div className="defib-status">
              <span className="energy">{d.energyJ} J</span>
              <span>
                {d.charging
                  ? `CHARGING ${Math.round(d.chargeProgress * 100)}%`
                  : d.charged
                    ? d.pendingSyncShock
                      ? 'WAITING FOR R WAVE…'
                      : 'CHARGED – PRESS SHOCK'
                    : s.connections.pads
                      ? 'Energy selected'
                      : 'CONNECT PADS'}
              </span>
              {d.charging && (
                <span className="charge-bar">
                  <span style={{ width: `${d.chargeProgress * 100}%` }} />
                </span>
              )}
              <span className="shocks">Shocks: {d.shockCount}</span>
            </div>
          ) : (
            <div className="defib-status">
              <span>Shocks: {d.shockCount}</span>
              <span className="muted">{s.scenarioTitle ?? 'Free play'}</span>
            </div>
          )}
        </div>
      </div>

      <div className="device-controls">
        <div className="ctrl-group">
          <button className="hw" disabled={d.mode !== 'manual'} onClick={() => sim.stepEnergy(-1)} aria-label="Energy down">
            ▼
          </button>
          <div className="ctrl-label">Energy</div>
          <button className="hw" disabled={d.mode !== 'manual'} onClick={() => sim.stepEnergy(1)} aria-label="Energy up">
            ▲
          </button>
        </div>
        <button className="hw hw-charge" disabled={d.mode !== 'manual'} onClick={() => aedTrainer.press('charge')}>
          ② Charge
        </button>
        <button
          className={`hw hw-shock ${d.charged ? 'armed' : ''}`}
          disabled={!d.charged}
          onClick={pressShock}
        >
          ③ Shock
        </button>
        <button className={`hw ${d.sync ? 'lit' : ''}`} disabled={d.mode !== 'manual'} onClick={() => sim.toggleSync()}>
          Sync
        </button>
        <button className="hw" disabled={!d.charged && !d.charging} onClick={() => aedTrainer.press('disarm')}>
          Disarm
        </button>
        <button className="hw" disabled={d.mode !== 'aed'} onClick={() => aedTrainer.press('analyze')}>
          Analyze
        </button>
        <div className="ctrl-sep" />
        <button className="hw" onClick={() => sim.startNibp()}>
          NIBP
        </button>
        <button className="hw" onClick={() => sim.setNibpAuto(s.nibpAutoMinutes ? 0 : 3)}>
          NIBP auto {s.nibpAutoMinutes ? 'off' : '3m'}
        </button>
        <button className="hw" onClick={() => sim.silenceAlarms()}>
          Silence
        </button>
        <button className={`hw ${a.metronomeBpm ? 'lit' : ''}`} onClick={() => a.setMetronome(a.metronomeBpm ? 0 : 110)}>
          Metronome
        </button>
        <button className={`hw ${a.qrsBeep ? 'lit' : ''}`} onClick={() => a.setQrsBeep(!a.qrsBeep)}>
          QRS beep
        </button>
      </div>
    </div>
  )
}
