import { useEffect, useRef } from 'react'
import type { WaveChannel } from '../engine/channel'

interface Props {
  channel: WaveChannel
  color: string
  label: string
  sublabel?: string
  min: number
  max: number
  height: number
  /** Text shown when the channel has no signal (e.g. "LEADS OFF"). */
  offText?: string
  /** Horizontal reference lines (in signal units) with optional labels. */
  refLines?: { value: number; label?: string }[]
  /** Times (s) of R waves to mark with sync triangles. */
  syncMarkers?: () => number[]
  fill?: boolean
}

export function Waveform({ channel, color, label, sublabel, min, max, height, offText, refLines, syncMarkers, fill }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let raf = 0
    const draw = () => {
      raf = requestAnimationFrame(draw)
      const dpr = window.devicePixelRatio || 1
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr)
        canvas.height = Math.round(h * dpr)
      }
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      const buf = channel.buffer
      const n = buf.length
      const head = channel.writeIndex
      const gap = Math.max(4, Math.round(n * 0.03))
      const yOf = (v: number) => h - 4 - ((v - min) / (max - min)) * (h - 8)

      if (refLines) {
        ctx.strokeStyle = 'rgba(255,255,255,0.12)'
        ctx.fillStyle = 'rgba(255,255,255,0.4)'
        ctx.font = '10px ui-monospace, monospace'
        ctx.setLineDash([4, 6])
        for (const r of refLines) {
          const y = yOf(r.value)
          ctx.beginPath()
          ctx.moveTo(0, y)
          ctx.lineTo(w, y)
          ctx.stroke()
          if (r.label) ctx.fillText(r.label, w - 26, y - 2)
        }
        ctx.setLineDash([])
      }

      let hasSignal = false
      ctx.strokeStyle = color
      ctx.lineWidth = 1.8
      ctx.lineJoin = 'round'
      ctx.beginPath()
      let pen = false
      for (let i = 0; i < n; i++) {
        const dist = (i - head + n) % n
        const v = buf[i]
        if (dist < gap || Number.isNaN(v)) {
          pen = false
          continue
        }
        hasSignal = true
        const x = (i / n) * w
        const y = Math.max(1, Math.min(h - 1, yOf(v)))
        if (!pen) {
          ctx.moveTo(x, y)
          pen = true
        } else ctx.lineTo(x, y)
      }
      ctx.stroke()
      if (fill && hasSignal) {
        ctx.globalAlpha = 0.18
        ctx.fillStyle = color
        for (let i = 0; i < n; i++) {
          const dist = (i - head + n) % n
          const v = buf[i]
          if (dist < gap || Number.isNaN(v)) continue
          const x = (i / n) * w
          const y = yOf(v)
          ctx.fillRect(x, y, w / n + 0.5, h - 4 - y)
        }
        ctx.globalAlpha = 1
      }

      if (syncMarkers) {
        ctx.fillStyle = '#ffffff'
        for (const t of syncMarkers()) {
          const k = Math.round(t * channel.rate)
          if (channel.total - k >= n || k >= channel.total) continue
          const i = k % n
          if ((i - head + n) % n < gap) continue
          const x = (i / n) * w
          ctx.beginPath()
          ctx.moveTo(x - 5, 4)
          ctx.lineTo(x + 5, 4)
          ctx.lineTo(x, 12)
          ctx.closePath()
          ctx.fill()
        }
      }

      if (!hasSignal && offText) {
        ctx.fillStyle = color
        ctx.font = 'bold 14px ui-monospace, monospace'
        ctx.setLineDash([6, 6])
        ctx.strokeStyle = color
        ctx.beginPath()
        ctx.moveTo(0, h / 2)
        ctx.lineTo(w, h / 2)
        ctx.stroke()
        ctx.setLineDash([])
        ctx.fillText(offText, 80, h / 2 - 8)
      }
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [channel, color, min, max, offText, refLines, syncMarkers, fill])

  return (
    <div className="wave" style={{ height }}>
      <div className="wave-label" style={{ color }}>
        {label}
        {sublabel && <span className="wave-sublabel">{sublabel}</span>}
      </div>
      <canvas ref={canvasRef} />
    </div>
  )
}
