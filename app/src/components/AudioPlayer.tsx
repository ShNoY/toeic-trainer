import { useEffect, useRef, useState } from 'react'
import { useMediaUrl } from '../lib/media'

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

/** A compact player for one track: play/pause, replay, -5s, time. */
export function AudioPlayer({ name, autoPlay, onEnded, rate = 1 }: Props) {
  const url = useMediaUrl(name)
  const ref = useRef<HTMLAudioElement>(null)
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
  return (
    <div className="player">
      <audio ref={ref} src={url} preload="auto"
             onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
             onTimeUpdate={e => setT(e.currentTarget.currentTime)}
             onLoadedMetadata={e => { setD(e.currentTarget.duration); e.currentTarget.playbackRate = rate }}
             onEnded={() => { setPlaying(false); onEnded?.() }} />
      <button className="btn small primary" disabled={!url}
              onClick={() => (a?.paused ? void a.play() : a?.pause())}>
        {playing ? '❚❚ 一時停止' : '▶ 再生'}
      </button>
      <button className="btn small" disabled={!url}
              onClick={() => { if (a) { a.currentTime = Math.max(0, a.currentTime - 5); void a.play() } }}>−5秒</button>
      <button className="btn small" disabled={!url}
              onClick={() => { if (a) { a.currentTime = 0; void a.play() } }}>↻ 最初から</button>
      <span className="time">{fmt(t)} / {fmt(d)}</span>
    </div>
  )
}
