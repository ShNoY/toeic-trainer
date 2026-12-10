import { useEffect, useRef, useState } from 'react'
import { AudioPlayer } from '../components/AudioPlayer'
import { Img } from '../components/Img'
import { ItemExtras } from '../components/ItemExtras'
import { QuestionBlock } from '../components/QuestionBlock'
import { putSession } from '../lib/db'
import { inScope, scopeLabel, type Library, type Scope } from '../lib/library'
import { href, num } from '../lib/router'
import { everWrong, isDue, isNew, recordAnswer } from '../lib/srs'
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
  const [sessionId] = useState(() => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`)
  const [startedAt] = useState(Date.now)
  const [idx, setIdx] = useState(0)
  const [picks, setPicks] = useState<Record<number, Label>>({})
  const [revealed, setRevealed] = useState(false)
  const [phase, setPhase] = useState<'prep' | 'go'>('go')
  const [log, setLog] = useState<SessionRecord['answers']>([])
  const [done, setDone] = useState(false)
  const top = useRef<HTMLDivElement>(null)

  const item = queue[idx]
  const hasPrep = Boolean(item && item.section === 'listening' && item.part >= 3 && (item.prep ?? 0) > 0)

  useEffect(() => {
    setPicks({}); setRevealed(false)
    setPhase(hasPrep ? 'prep' : 'go')
    top.current?.scrollIntoView({ block: 'start' })
  }, [idx, hasPrep])

  const reveal = async (p = picks) => {
    if (!item || revealed) return
    setRevealed(true)
    const rows: SessionRecord['answers'] = []
    for (const q of item.questions) {
      const choice = p[q.no] ?? null
      const correct = await recordAnswer(item, q.no, choice, mode, sessionId)
      rows.push({ itemId: item.id, qno: q.no, choice, correct })
    }
    setLog(l => [...l, ...rows])
  }

  const pick = (qno: number, l: Label) => {
    if (revealed) return
    const p = { ...picks, [qno]: l }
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
      <Top title={`${item.title}`} right={<span className="chip">{idx + 1} / {queue.length}</span>} />
      <div className="card">
        <div className="row" style={{ marginBottom: 8 }}>
          <span className="chip">{FILTER_NAMES[filter]}</span>
          {mode === 'review' && <span className="chip ng">復習</span>}
        </div>
        {item.images.map(im => <div key={im} style={{ marginBottom: 10 }}><Img name={im} photo={item.section === 'listening'} /></div>)}
        {item.section === 'listening' && item.audio[0] && (
          phase === 'prep'
            ? <Prep seconds={item.prep ?? 0} onDone={() => setPhase('go')} />
            : <div style={{ margin: '4px 0 12px' }}><AudioPlayer key={item.id} name={item.audio[0]} autoPlay /></div>
        )}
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
          <span className="sub grow">
            {log.filter(a => a.correct).length} / {log.length} 正解
          </span>
          <button className="btn primary" onClick={next}>
            {idx + 1 < queue.length ? '次へ →' : '結果を見る'}
          </button>
        </div>
      )}
    </>
  )
}

/** Part 3/4 先読み: the printed questions are on screen while this runs down. */
function Prep({ seconds, onDone }: { seconds: number; onDone: () => void }) {
  const [left, setLeft] = useState(seconds)
  useEffect(() => {
    if (left <= 0) { onDone(); return }
    const t = setTimeout(() => setLeft(l => l - 1), 1000)
    return () => clearTimeout(t)
  }, [left, onDone])
  return (
    <div style={{ margin: '4px 0 12px' }}>
      <div className="row">
        <b>先読み</b><span className="sub">あと {left} 秒で音声が始まります</span>
        <button className="btn small right" onClick={onDone}>すぐ再生</button>
      </div>
      <div className="prep"><i style={{ width: `${(left / seconds) * 100}%` }} /></div>
    </div>
  )
}

export function Top({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <div className="top">
      <button className="back" aria-label="戻る" onClick={() => history.back()}>‹</button>
      <h1>{title}</h1>
      {right}
    </div>
  )
}

export function Summary({ lib, log, label }: { lib: Library; log: SessionRecord['answers']; label: string }) {
  const ok = log.filter(a => a.correct).length
  const wrongItems = [...new Set(log.filter(a => !a.correct).map(a => a.itemId))]
    .map(id => lib.byId.get(id)).filter(Boolean) as Item[]
  const parts = [...new Set(log.map(a => lib.byId.get(a.itemId)?.part ?? 0))].sort()
  return (
    <>
      <Top title="結果" />
      <div className="card">
        <div className="sub">{label}</div>
        <div className="big">{ok} / {log.length}</div>
        <div className="sub">正答率 {log.length ? Math.round((ok / log.length) * 100) : 0}%</div>
        <div className="stat" style={{ marginTop: 10 }}>
          {parts.map(p => {
            const r = log.filter(a => lib.byId.get(a.itemId)?.part === p)
            return <div key={p}><span className="sub">Part {p}</span><b>{r.filter(a => a.correct).length}/{r.length}</b></div>
          })}
        </div>
      </div>
      {wrongItems.length > 0 && (
        <div className="card">
          <h2>間違えた問題</h2>
          {wrongItems.map(i => (
            <div key={i.id} className="row" style={{ padding: '4px 0' }}>
              <a href={href('/item', { id: i.id })} className="grow">{i.title}</a>
            </div>
          ))}
          <p className="sub">明日から「今日の復習」に出てきます。</p>
        </div>
      )}
      <a className="btn block" href="#/">ホームへ</a>
    </>
  )
}
