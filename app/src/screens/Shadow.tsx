import { Icon } from '../components/Icons'
import { useEffect, useMemo, useRef, useState } from 'react'
import { fmt } from '../components/AudioPlayer'
import { Script } from '../components/ItemExtras'
import { segment, type Segmentation } from '../lib/audio'
import { type Library } from '../lib/library'
import { isShadowable, isTalk, partLabel, SHADOW_LEVELS, shortTitle, unitTitle } from '../lib/meta'
import { getNote, putNote } from '../lib/db'
import { useMediaUrl } from '../lib/media'
import { href, num } from '../lib/router'
import type { Item } from '../lib/types'
import { Top } from './Practice'
import { coverColor, crumbsFor } from '../lib/shelf'

interface Props { lib: Library; params: URLSearchParams; reload: () => Promise<void> }

const RATES = [0.6, 0.75, 0.85, 1, 1.1, 1.25]

export function Shadow({ lib, params, reload }: Props) {
  const id = params.get('id')
  const item = id ? lib.byId.get(id) : undefined
  if (!item) return <ShadowList lib={lib} params={params} reload={reload} />
  return <ShadowItem key={item.id} item={item} lib={lib} reload={reload} />
}

function ShadowList({ lib, params }: Props) {
  const test = num(params, 'test')
  const bookId = params.get('book')
  const audible = lib.items.filter(i => i.section === 'listening' && i.audio.length && (!bookId || i.book === bookId))
  const parts = [...new Set(audible.filter(isShadowable).map(i => i.part))].sort((a, b) => a - b)
  const [part, setPart] = useState(num(params, 'part') ?? (parts.includes(3) ? 3 : parts[0]))
  const [flagOnly, setFlagOnly] = useState(false)
  const book0 = lib.books.find(b => b.id === (bookId ?? audible[0]?.book))
  const listening = audible.filter(i =>
    i.part === part && (test == null || i.test === test) && (!flagOnly || lib.notes.get(i.id)?.flagged))
  const tests = [...new Set(listening.map(i => `${i.book}|${i.test}`))]
  return (
    <>
      <header className="hero-head">
        <div className="eyebrow" style={{ color: 'var(--listen)' }}>SHADOWING</div>
        <h1 className="display">シャドーイング</h1>
      </header>
      <div className="card">
        <div className="row">
          <div className="seg">
            {parts.map(p => <button key={p} className={part === p ? 'on' : ''} onClick={() => setPart(p)}>{partLabel(book0, p) || '全部'}</button>)}
          </div>
          <label className="toggle"><input type="checkbox" checked={flagOnly} onChange={e => setFlagOnly(e.target.checked)} /> 苦手のみ</label>
        </div>
      </div>
      {tests.map(k => {
        const [b, t] = k.split('|')
        const rows = listening.filter(i => i.book === b && i.test === Number(t))
        return (
          <div className="card" key={k}>
            <h2>{shortTitle(lib.books.find(x => x.id === b))} ・ {unitTitle(lib.books.find(x => x.id === b), Number(t))}</h2>
            <div className="seglist">
              {rows.map(i => (
                <a key={i.id} href={href('/shadow', { id: i.id })}>
                  <Icon name="headphones" size={16} className="faint" />
                  <span className="grow">{i.title.replace(/^(TEST|Day|Unit)\s*\d+ /, '')}</span>
                  {lib.notes.get(i.id)?.flagged && <Icon name="starFill" size={14} className="warn" />}
                  {(lib.notes.get(i.id)?.shadow ?? 0) > 0 && <span className={`pill lv${lib.notes.get(i.id)!.shadow}`}>{SHADOW_LEVELS[lib.notes.get(i.id)!.shadow!]}</span>}
                  <Icon name="chevR" size={15} className="faint" />
                </a>
              ))}
            </div>
          </div>
        )
      })}
      {!listening.length && <div className="empty">該当する問題がありません。</div>}
    </>
  )
}

type RunMode = 'through' | 'repeat' | 'shadow'

function ShadowItem({ item, lib, reload }: { item: Item; lib: Library; reload: () => Promise<void> }) {
  const url = useMediaUrl(item.audio[0])
  const a = useRef<HTMLAudioElement>(null)
  const run = useRef(0) // bumping this cancels whatever is playing
  const [seg, setSeg] = useState<Segmentation | null>(null)
  const [rate, setRate] = useState(1)
  const [mode, setMode] = useState<RunMode>('repeat')
  const [talkOnly, setTalkOnly] = useState(isTalk(item))
  const [showScript, setShowScript] = useState(true)
  const [showJa, setShowJa] = useState(false)
  const [reps, setReps] = useState(1)
  const [gapFactor, setGapFactor] = useState(1.2)
  const [cur, setCur] = useState(-1)
  const [busy, setBusy] = useState(false)
  const [loop, setLoop] = useState(false)
  const [status, setStatus] = useState('')
  const rec = useRecorder()

  useEffect(() => {
    if (!url) return
    setStatus('音声を解析中…')
    segment(url).then(s => { setSeg(s); setStatus('') }).catch(() => setStatus('音声を解析できませんでした'))
  }, [url])

  useEffect(() => {
    const el = a.current
    if (!el) return
    el.playbackRate = rate
    ;(el as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true
  }, [rate, url])

  useEffect(() => () => { run.current++; a.current?.pause() }, [])

  const segs = useMemo(() => {
    if (!seg) return []
    return talkOnly ? seg.segments.filter(s => s.start < seg.talkEnd) : seg.segments
  }, [seg, talkOnly])
  const rangeEnd = seg ? (talkOnly ? seg.talkEnd : seg.duration) : 0

  const sleep = (ms: number, token: number) => new Promise<boolean>(r =>
    setTimeout(() => r(token === run.current), ms))

  const playRange = (start: number, end: number, token: number) => new Promise<boolean>(resolve => {
    const el = a.current
    if (!el) return resolve(false)
    el.currentTime = start
    void el.play()
    const tick = () => {
      if (token !== run.current) { resolve(false); return }
      if (el.currentTime >= end || el.ended) { el.pause(); resolve(true); return }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })

  const stop = () => { run.current++; a.current?.pause(); setBusy(false); setCur(-1); if (rec.recording) rec.stop() }

  const start = async (from = 0) => {
    if (!seg || !segs.length) return
    const token = ++run.current
    setBusy(true)
    if (mode === 'shadow' && rec.armed) await rec.start()
    do {
      if (mode === 'repeat') {
        for (let i = from; i < segs.length; i++) {
          setCur(i)
          for (let r = 0; r < reps; r++) {
            if (!(await playRange(segs[i].start, segs[i].end, token))) return
            const ms = ((segs[i].end - segs[i].start) / rate) * gapFactor * 1000
            if (!(await sleep(ms, token))) return
          }
        }
      } else {
        // continuous: highlight the phrase being played
        const el = a.current!
        const on = () => setCur(segs.findIndex(s => el.currentTime >= s.start && el.currentTime < s.end + 0.05))
        el.addEventListener('timeupdate', on)
        const ok = await playRange(from > 0 ? segs[from].start : 0, rangeEnd, token)
        el.removeEventListener('timeupdate', on)
        if (!ok) return
      }
      from = 0
    } while (loop && token === run.current)
    if (token === run.current) { setBusy(false); setCur(-1); if (rec.recording) rec.stop() }
  }

  const dim = mode === 'shadow' && !showScript
  return (
    <>
      <Top title={`シャドーイング ${item.title}`} color={coverColor(lib, item.book)} crumbs={crumbsFor(lib, { book: item.book }).slice(1, 2)} />
      <audio ref={a} src={url} preload="auto" />
      <div className="card">
        <div style={{ marginBottom: 10 }}>
          <div className="seg" style={{ display: 'flex' }}>
            {([['through', '通し'], ['repeat', 'リピート'], ['shadow', 'シャドーイング']] as [RunMode, string][]).map(([m, n]) => (
              <button key={m} className={mode === m ? 'on' : ''} onClick={() => { stop(); setMode(m) }}>{n}</button>
            ))}
          </div>
        </div>
        <p className="sub" style={{ margin: '0 0 8px' }}>
          {mode === 'through' && '音声を通しで流します。スクリプトを見ながら意味をつかむ段階に。'}
          {mode === 'repeat' && 'フレーズごとに止まります。止まっている間に、聞いたとおりに声に出してください。'}
          {mode === 'shadow' && '音声に少し遅れて、かぶせるように声に出します。慣れたらスクリプトを隠してください。'}
        </p>
        <div className="field">
          <span className="lbl">速度</span>
          <div className="seg tight">
            {RATES.map(r => <button key={r} className={rate === r ? 'on' : ''} onClick={() => setRate(r)}>{r}×</button>)}
          </div>
        </div>
        <div style={{ display: 'grid', gap: 10, marginBottom: 14 }}>
          {isTalk(item) && <label className="toggle"><input type="checkbox" checked={talkOnly} onChange={e => { stop(); setTalkOnly(e.target.checked) }} /> 会話・トークのみ（設問の読み上げを除く）</label>}
          <label className="toggle"><input type="checkbox" checked={loop} onChange={e => setLoop(e.target.checked)} /> くり返す</label>
        </div>
        {mode === 'repeat' && (
          <div className="row" style={{ gap: 14, alignItems: 'flex-start' }}>
            <div className="field">
              <span className="lbl">各フレーズ</span>
              <div className="seg tight">{[1, 2, 3].map(n => <button key={n} className={reps === n ? 'on' : ''} onClick={() => setReps(n)}>{n}回</button>)}</div>
            </div>
            <div className="field">
              <span className="lbl">声に出す間</span>
              <div className="seg tight">{[0.8, 1.2, 1.6, 2].map(g => <button key={g} className={gapFactor === g ? 'on' : ''} onClick={() => setGapFactor(g)}>{g}倍</button>)}</div>
            </div>
          </div>
        )}
        {mode === 'shadow' && (
          <div className="row" style={{ marginBottom: 8 }}>
            <label className="toggle"><input type="checkbox" checked={rec.armed} onChange={e => rec.setArmed(e.target.checked)} /> 自分の声を録音する（イヤホン推奨）</label>
            {rec.recording && <span className="row sub"><span className="rec-dot" /> 録音中</span>}
          </div>
        )}
        <div className="row">
          {!busy
            ? <button className="btn primary" disabled={!segs.length} onClick={() => void start(Math.max(cur, 0))}><Icon name="play" size={15} />開始</button>
            : <button className="btn" onClick={stop}><Icon name="stop" size={14} />停止</button>}
          <span className="sub">{status || (seg ? `${segs.length}フレーズ・${fmt(rangeEnd)}` : '')}</span>
        </div>
        {rec.url && (
          <div style={{ marginTop: 10 }}>
            <div className="sub">あなたの録音</div>
            <audio controls src={rec.url} style={{ width: '100%' }} />
          </div>
        )}
        {rec.error && <p className="sub" style={{ color: 'var(--ng)' }}>{rec.error}</p>}
      </div>

      <div className="card">
        <div className="row" style={{ marginBottom: 6 }}>
          <h2 className="grow" style={{ margin: 0 }}>スクリプト</h2>
          <label className="toggle"><input type="checkbox" checked={showScript} onChange={e => setShowScript(e.target.checked)} /> 表示</label>
          <label className="toggle"><input type="checkbox" checked={showJa} onChange={e => setShowJa(e.target.checked)} /> 訳</label>
        </div>
        <div style={{ filter: dim ? 'blur(6px)' : undefined, transition: 'filter .2s' }}
             onClick={() => dim && setShowScript(true)}>
          {showScript || mode !== 'shadow'
            ? item.script
              ? <Script text={item.script} />
              : <div className="script">{item.questions.flatMap(q => [q.stem, ...q.choices.map(c => `(${c.label}) ${c.text}`)]).filter(Boolean).join('\n')}</div>
            : <div className="sub">タップで表示</div>}
        </div>
        {showJa && item.translation.length > 0 && (
          <div className="expl" style={{ marginTop: 8, color: 'var(--sub)' }}>{item.translation.map((t, i) => <p key={i}>{t}</p>)}</div>
        )}
      </div>

      <ShadowLevel item={item} level={lib.notes.get(item.id)?.shadow ?? 0} onChange={reload} />

      {segs.length > 0 && (
        <div className="card">
          <h2>フレーズ（タップでそこから）</h2>
          <div className="seglist">
            {segs.map((s, i) => (
              <button key={i} className={i === cur ? 'on' : ''}
                      onClick={() => { stop(); setTimeout(() => void start(i), 30) }}>
                <span className="idx">{String(i + 1).padStart(2, '0')}</span>
                <span className="grow">{fmt(s.start)} – {fmt(s.end)}</span>
                <span className="sub">{(s.end - s.start).toFixed(1)}s</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  )
}

/** Self-rating of how well this one can be shadowed; tap the current level again to clear it. */
function ShadowLevel({ item, level, onChange }: { item: Item; level: number; onChange: () => Promise<void> }) {
  const set = async (lv: number) => {
    const n = await getNote(item.id)
    await putNote({ ...n, shadow: n.shadow === lv ? 0 : lv })
    await onChange()
  }
  return (
    <div className="card">
      <h2>習得度</h2>
      <div className="seg" style={{ display: 'flex' }}>
        {[1, 2, 3].map(lv => <button key={lv} className={level === lv ? 'on' : ''} onClick={() => void set(lv)}>{SHADOW_LEVELS[lv]}</button>)}
      </div>
      <p className="sub" style={{ margin: '8px 0 0' }}>スラスラ＝スクリプトを見ずに、1.0×で最後までついていける。記録画面の本ごとの学習状況に出ます。</p>
    </div>
  )
}

/** Record the user's voice with MediaRecorder. Needs https (or localhost) for the mic. */
function useRecorder() {
  const [armed, setArmed] = useState(false)
  const [recording, setRecording] = useState(false)
  const [url, setUrl] = useState<string>()
  const [error, setError] = useState<string>()
  const mr = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  return {
    armed, setArmed, recording, url, error,
    async start() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        const r = new MediaRecorder(stream)
        chunks.current = []
        r.ondataavailable = e => { if (e.data.size) chunks.current.push(e.data) }
        r.onstop = () => {
          stream.getTracks().forEach(t => t.stop())
          if (url) URL.revokeObjectURL(url)
          setUrl(URL.createObjectURL(new Blob(chunks.current, { type: r.mimeType })))
          setRecording(false)
        }
        r.start()
        mr.current = r
        setRecording(true)
        setError(undefined)
      } catch {
        setError('マイクを使えませんでした。ブラウザの許可、または https で開いているかを確認してください。')
      }
    },
    stop() { mr.current?.state === 'recording' && mr.current.stop() },
  }
}
