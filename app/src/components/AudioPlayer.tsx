import { useEffect, useRef, useState } from 'react'
import { useMediaUrl } from '../lib/media'
import { Icon } from './Icons'

export function fmt(t: number) {
  if (!isFinite(t)) return '0:00'
  const m = Math.floor(t / 60)
  return `${m}:${String(Math.floor(t % 60)).padStart(2, '0')}`
}

interface Props {
  name: string
  autoPlay?: boolean
  onEnded?: () => void
  rate?: number
}

/** A compact player for one track: play/pause, seek bar, −5s, restart. */
export function AudioPlayer({ name, autoPlay, onEnded, rate = 1 }: Props) {
  const url = useMediaUrl(name)
  const ref = useRef<HTMLAudioElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const [playing, setPlaying] = useState(false)
  const [t, setT] = useState(0)
  const [d, setD] = useState(0)

  useEffect(() => {
    const a = ref.current
    if (!a || !url) return
    a.playbackRate = rate
    if (autoPlay) void a.play().catch(() => setPlaying(false))
  }, [url, autoPlay, rate])

  const a = ref.current
  const seek = (e: React.PointerEvent) => {
    const el = bar.current
    if (!a || !el || !d) return
    const r = el.getBoundingClientRect()
    a.currentTime = Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1) * d
    setT(a.currentTime)
  }
  const pct = d ? (t / d) * 100 : 0
  return (
    <div className="player">
      <audio ref={ref} src={url} preload="auto"
             onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
             onTimeUpdate={e => setT(e.currentTarget.currentTime)}
             onLoadedMetadata={e => { setD(e.currentTarget.duration); e.currentTarget.playbackRate = rate }}
             onEnded={() => { setPlaying(false); onEnded?.() }} />
      <button className="pp" disabled={!url} aria-label={playing ? '一時停止' : '再生'}
              onClick={() => (a?.paused ? void a.play() : a?.pause())}>
        <Icon name={playing ? 'pause' : 'play'} size={20} />
      </button>
      <div className="track">
        <div className="scrub" ref={bar}
             onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); seek(e) }}
             onPointerMove={e => { if (e.buttons) seek(e) }}>
          <i style={{ width: `${pct}%` }} /><b style={{ left: `${pct}%` }} />
        </div>
        <div className="time"><span>{fmt(t)}</span><span>{fmt(d)}</span></div>
      </div>
      <button className="ib" disabled={!url} aria-label="5秒戻る"
              onClick={() => { if (a) { a.currentTime = Math.max(0, a.currentTime - 5); void a.play() } }}>
        <Icon name="back5" size={18} />
      </button>
      <button className="ib" disabled={!url} aria-label="最初から"
              onClick={() => { if (a) { a.currentTime = 0; void a.play() } }}>
        <Icon name="restart" size={18} />
      </button>
    </div>
  )
}
