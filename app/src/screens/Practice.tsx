import { useEffect, useRef, useState } from 'react'
import { AudioPlayer } from '../components/AudioPlayer'
import { Icon, Ring } from '../components/Icons'
import { Crumbs, type Crumb } from '../components/SetViews'
import { coverColor, crumbsFor } from '../lib/shelf'
import { Img } from '../components/Img'
import { ItemExtras } from '../components/ItemExtras'
import { QuestionBlock } from '../components/QuestionBlock'
import { prefetch } from '../lib/cloud'
import { putSession } from '../lib/db'
import { bookOf, inScope, scopeLabel, type Library, type Scope } from '../lib/library'
import { partLabel } from '../lib/meta'
import { href, num } from '../lib/router'
import { everWrong, isDue, isNew, recordAnswer } from '../lib/srs'
import { prepSeconds, timeLimit, timeStats } from '../lib/timeLimit'
import type { Item, Label, SessionRecord } from '../lib/types'

export type Filter = 'new' | 'all' | 'wrong' | 'flag' | 'due'

export const FILTER_NAMES: Record<Filter, string> = {
  new: '新規のみ', all: 'すべて', wrong: '間違えたことがある', flag: '苦手（★）', due: '今日の復習',
}

export function selectItems(lib: Library, scope: Scope, filter: Filter): Item[] {
  return lib.items.filter(i => inScope(i, scope)).filter(i => {
    switch (filter) {
      case 'new': return isNew(i, lib.qs)
      case 'wrong': return everWrong(i, lib.qs)
      case 'flag': return Boolean(lib.notes.get(i.id)?.flagged)
      case 'due': return isDue(i, lib.qs)
      default: return true
    }
  })
}

function shuffle<T>(a: T[]) {
  const b = [...a]
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]]
  }
  return b
}

interface Props { lib: Library; params: URLSearchParams; reload: () => Promise<void> }

export function Practice({ lib, params, reload }: Props) {
  const scope: Scope = { book: params.get('book') ?? undefined, test: num(params, 'test'), part: num(params, 'part') }
  const filter = (params.get('filter') ?? 'new') as Filter
  const order = params.get('order') ?? 'book'
  const limit = num(params, 'n') ?? 0
  const mode = filter === 'due' ? 'review' : 'practice'

  // the queue is fixed when the session starts, so answering does not reshuffle it
  const [queue] = useState(() => {
    const ids = params.get('ids')
    if (ids) return ids.split(',').map(id => lib.byId.get(id)).filter(Boolean) as Item[]
    const sel = selectItems(lib, scope, filter)
    const ordered = order === 'random' ? shuffle(sel) : sel
    return limit > 0 ? ordered.slice(0, limit) : ordered
  })
  // fetch the whole session's audio and images now, so nothing waits mid-way
  useEffect(() => prefetch(queue), [queue])
  const [sessionId] = useState(() => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`)
  const [startedAt] = useState(Date.now)
  const [idx, setIdx] = useState(0)
  const [picks, setPicks] = useState<Record<number, Label>>({})
  const [revealed, setRevealed] = useState(false)
  const [phase, setPhase] = useState<'prep' | 'go'>('go')
  // when the answer clock started (ms). Running out only marks the set as over
  // time; answering carries on as normal.
  const [clock, setClock] = useState<number | null>(null)
  // when each question was last picked (ms); a ref so the clock's callback sees it
  const pickedAt = useRef<Record<number, number>>({})
  const [log, setLog] = useState<SessionRecord['answers']>([])
  const [done, setDone] = useState(false)
  const top = useRef<HTMLDivElement>(null)

  const item = queue[idx]
  const prep = item ? prepSeconds(item) : 0
  const hasPrep = prep > 0
  const tl = item ? timeLimit(item, bookOf(lib, item)) : null

  useEffect(() => {
    setPicks({}); setRevealed(false); pickedAt.current = {}
    setClock(tl?.from === 'shown' ? Date.now() : null)
    setPhase(hasPrep ? 'prep' : 'go')
    top.current?.scrollIntoView({ block: 'start' })
  }, [idx, hasPrep])

  const reveal = async (p = picks) => {
    if (!item || revealed) return
    setRevealed(true)
    const now = Date.now()
    const rows: SessionRecord['answers'] = []
    for (const q of item.questions) {
      const choice = p[q.no] ?? null
      // seconds on the set's clock; an answer given before it started (during the audio) is 0
      const at = choice ? pickedAt.current[q.no] ?? now : now
      const secs = clock == null || at < clock ? 0 : Math.round((at - clock) / 100) / 10
      const timing = tl ? { secs, limit: tl.seconds, inTime: choice != null && secs <= tl.seconds } : {}
      const correct = await recordAnswer(item, q.no, choice, mode, sessionId, now, timing)
      rows.push({ itemId: item.id, qno: q.no, choice, correct, ...timing })
    }
    setLog(l => [...l, ...rows])
  }

  const pick = (qno: number, l: Label) => {
    if (revealed) return
    const p = { ...picks, [qno]: l }
    pickedAt.current[qno] = Date.now()
    setPicks(p)
    // a single question checks itself; a set waits for 答え合わせ
    if (item.questions.length === 1) void reveal(p)
  }

  const finish = async () => {
    const byPart: SessionRecord['byPart'] = {}
    for (const a of log) {
      const part = lib.byId.get(a.itemId)?.part ?? 0
      byPart[part] ??= { total: 0, correct: 0 }
      byPart[part].total++
      if (a.correct) byPart[part].correct++
    }
    if (log.length) {
      await putSession({
        id: sessionId, mode, label: `${scopeLabel(lib, scope)}・${FILTER_NAMES[filter]}`,
        startedAt, endedAt: Date.now(), total: log.length,
        correct: log.filter(a => a.correct).length, byPart, answers: log,
      })
    }
    await reload()
    setDone(true)
  }

  const next = () => (idx + 1 < queue.length ? setIdx(idx + 1) : void finish())

  // desktop: 1-4 or a-d picks, Enter moves on
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!item || (e.target as HTMLElement).tagName === 'TEXTAREA') return
      const l = ({ '1': 'A', '2': 'B', '3': 'C', '4': 'D', a: 'A', b: 'B', c: 'C', d: 'D' } as Record<string, Label>)[e.key.toLowerCase()]
      if (l && item.questions.length === 1 && !revealed) pick(item.questions[0].no, l)
      if (e.key === 'Enter' && revealed) next()
    }
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  })

  if (!queue.length) {
    return (
      <>
        <Top title={scopeLabel(lib, scope)} />
        <div className="empty">
          {FILTER_NAMES[filter]}の問題はありません。<br />
          <a href="#/">ホームに戻る</a>
        </div>
      </>
    )
  }

  if (done) return <Summary lib={lib} log={log} label={`${scopeLabel(lib, scope)}・${FILTER_NAMES[filter]}`} />

  const allPicked = item.questions.every(q => picks[q.no])
  return (
    <>
      <div ref={top} />
      <Top title={`${item.title}`} color={coverColor(lib, item.book)}
           crumbs={crumbsFor(lib, { book: item.book, test: item.test, part: item.part }).slice(1, 2)} right={<span className="chip num">{idx + 1} / {queue.length}</span>}
           progress={(idx + (revealed ? 1 : 0)) / queue.length} />
      <div className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <span className={`chip ${mode === 'review' ? 'ng' : 'accent'}`}>{mode === 'review' ? '復習' : FILTER_NAMES[filter]}</span>
          {partLabel(bookOf(lib, item), item.part) && <span className="chip">{partLabel(bookOf(lib, item), item.part)}</span>}
        </div>
        {item.images.map(im => <div key={im} style={{ marginBottom: 10 }}><Img name={im} photo={item.section === 'listening'} /></div>)}
        {item.section === 'listening' && item.audio[0] && (
          phase === 'prep'
            ? <Prep seconds={prep} onDone={() => setPhase('go')} />
            : <AudioPlayer key={item.id} name={item.audio[0]} autoPlay
                           onEnded={() => setClock(c => c ?? Date.now())} />
        )}
        {!revealed && tl && (
          clock != null
            ? <Countdown key={`${item.id}-${clock}`} start={clock} seconds={tl.seconds} />
            : <div className="sub limit-note">制限時間 {tl.seconds}秒（音声が終わってから）</div>
        )}
        {revealed && <TimeResult rows={log.filter(a => a.itemId === item.id)} />}
        {item.questions.map(q => (
          <QuestionBlock key={q.no} item={item} q={q} choice={picks[q.no]} reveal={revealed}
                         onPick={l => pick(q.no, l)} />
        ))}
        {!revealed && item.questions.length > 1 && (
          <button className="btn primary block" onClick={() => void reveal()}>
            {allPicked ? '答え合わせ' : '答え合わせ（未回答あり）'}
          </button>
        )}
        {revealed && <ItemExtras item={item} onChange={reload} />}
      </div>
      {revealed && (
        <div className="dock row">
          <span className="grow">
            <span className="sub">このセッション</span><br />
            <b className="num" style={{ color: 'var(--ok)' }}>{log.filter(a => a.correct).length}</b>
            <span className="sub num"> / {log.length} 正解</span>
          </span>
          <button className="btn primary" onClick={next}>
            {idx + 1 < queue.length ? <>次へ<Icon name="arrowR" size={17} /></> : '結果を見る'}
          </button>
        </div>
      )}
    </>
  )
}

/** 先読み: the photo or the printed questions are on screen while this runs down. */
function Prep({ seconds, onDone }: { seconds: number; onDone: () => void }) {
  const [left, setLeft] = useState(seconds)
  useEffect(() => {
    if (left <= 0) { onDone(); return }
    const t = setTimeout(() => setLeft(l => l - 1), 1000)
    return () => clearTimeout(t)
  }, [left, onDone])
  return (
    <div className="prep-box">
      <div className="sec-left">{left}</div>
      <div className="grow">
        <b style={{ fontSize: 14 }}>先読み</b> <span className="sub">秒後に再生</span>
        <div className="prep"><i style={{ width: `${(left / seconds) * 100}%` }} /></div>
      </div>
      <button className="btn small" onClick={onDone}><Icon name="play" size={13} />再生</button>
    </div>
  )
}

const clockText = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}秒`)

/** The answer clock. It counts from a fixed start, so a hidden tab or a slow
 * render cannot stretch it, and past the limit it keeps counting the overrun. */
function Countdown({ start, seconds }: { start: number; seconds: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [])
  const used = (now - start) / 1000
  const left = seconds - used
  const over = left < 0
  return (
    <div className={`limit-box ${over ? 'over' : left <= Math.min(10, seconds / 4) ? 'low' : ''}`}>
      <span className="num">{over ? `+${clockText(Math.floor(-left))}` : clockText(Math.ceil(left))}</span>
      <div className="limit"><i style={{ width: `${Math.max(0, left / seconds) * 100}%` }} /></div>
      <span className="sub">{over ? '時間オーバー' : `制限 ${clockText(seconds)}`}</span>
    </div>
  )
}

/** how long the set took against its limit, once answered */
function TimeResult({ rows }: { rows: SessionRecord['answers'] }) {
  const timed = rows.filter(r => r.limit != null)
  if (!timed.length) return null
  const secs = Math.max(...timed.map(r => r.secs ?? 0))
  const ok = secs <= timed[0].limit!
  return (
    <div className={`chip ${ok ? 'ok' : 'ng'}`} style={{ marginBottom: 10 }}>
      <span className="num">{secs.toFixed(1)}秒</span>・{ok ? '時間内' : '時間オーバー'}（制限 {clockText(timed[0].limit!)}）
    </div>
  )
}

export function Top({ title, right, progress, crumbs, color }: {
  title: string; right?: React.ReactNode; progress?: number; crumbs?: Crumb[]; color?: string
}) {
  return (
    <div className="top">
      {color && <span className="bookmark" style={{ background: color }} />}
      <button className="back" aria-label="戻る" onClick={() => history.back()}><Icon name="chevL" size={18} /></button>
      {crumbs?.length
        ? <div className="titles"><Crumbs items={crumbs} color={color} /><h1>{title}</h1></div>
        : <h1>{title}</h1>}
      {right}
      {progress != null && <div className="progress-top"><i style={{ width: `${progress * 100}%` }} /></div>}
    </div>
  )
}

export function Summary({ lib, log, label }: { lib: Library; log: SessionRecord['answers']; label: string }) {
  const ok = log.filter(a => a.correct).length
  const wrongItems = [...new Set(log.filter(a => !a.correct).map(a => a.itemId))]
    .map(id => lib.byId.get(id)).filter(Boolean) as Item[]
  const parts = [...new Set(log.map(a => lib.byId.get(a.itemId)?.part ?? 0))].sort()
  const time = timeStats(log)
  return (
    <>
      <Top title="結果" />
      <div className="card">
        <div className="sub" style={{ marginBottom: 12 }}>{label}</div>
        <div className="score">
          <Ring ok={log.length ? ok / log.length : 0} ng={log.length ? 1 - ok / log.length : 0} size={84}
                label={<span style={{ fontSize: 18 }}>{log.length ? Math.round((ok / log.length) * 100) : 0}%</span>} />
          <div><div className="big num">{ok}<small> / {log.length}</small></div><div className="sub">正解</div></div>
        </div>
        {time.sets > 0 && (
          <div className="stat">
            <div><span className="sub">時間内</span><b className="num">{time.inTime}/{time.sets}</b></div>
            <div><span className="sub">平均</span><b className="num">{time.avgSecs.toFixed(1)}秒</b></div>
          </div>
        )}
        <div className="stat">
          {parts.map(p => {
            const r = log.filter(a => lib.byId.get(a.itemId)?.part === p)
            return <div key={p}><span className="sub">{partLabel(lib.books.find(b => b.id === lib.byId.get(log[0]?.itemId)?.book), p) || '正解'}</span><b>{r.filter(a => a.correct).length}/{r.length}</b></div>
          })}
        </div>
      </div>
      {wrongItems.length > 0 && (
        <div className="card">
          <h2>間違えた問題</h2>
          {wrongItems.map(i => (
            <a key={i.id} href={href('/item', { id: i.id })} className="list-row">
              <span className="grow">{i.title}</span><Icon name="chevR" size={16} className="chev" />
            </a>
          ))}
          <p className="sub">明日から「今日の復習」に出てきます。</p>
        </div>
      )}
      <a className="btn primary block" href="#/">ホームへ</a>
    </>
  )
}
