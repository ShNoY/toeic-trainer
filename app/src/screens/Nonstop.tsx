import { Icon, Ring } from '../components/Icons'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fmt } from '../components/AudioPlayer'
import { Img } from '../components/Img'
import { QuestionBlock } from '../components/QuestionBlock'
import { prefetch } from '../lib/cloud'
import { putSession } from '../lib/db'
import { type Library } from '../lib/library'
import { isTalk, partLabel, readingMinutes, shortTitle, unitTitle } from '../lib/meta'
import { mediaUrl } from '../lib/media'
import { href, num } from '../lib/router'
import { recordAnswer } from '../lib/srs'
import type { Book, Item, Label, SessionRecord } from '../lib/types'
import { Top } from './Practice'
import { coverColor, crumbsFor } from '../lib/shelf'
import type { Crumb } from '../components/SetViews'

interface Props { lib: Library; params: URLSearchParams; reload: () => Promise<void> }

type Picks = Record<string, Label> // key `${itemId}#${qno}`
const pk = (i: Item, no: number) => `${i.id}#${no}`

/**
 * 本番モード. Listening plays every track of the test back to back: the book's
 * recordings already carry the test's answer pauses (5 s after Part 1/2, 8 s
 * after each Part 3/4 question, 12 s for a graphic one), so playing them in
 * order reproduces the real pacing. Nothing is marked until the end.
 * Reading is the 75-minute block with free navigation.
 */
export function Nonstop({ lib, params, reload }: Props) {
  const book = lib.books.find(b => b.id === params.get('book'))
  const test = num(params, 'test')
  const parts = (params.get('parts') ?? '').split('').map(Number).filter(Boolean)
  const items = useMemo(() => lib.items.filter(i =>
    i.book === book?.id && i.test === test && (!parts.length || parts.includes(i.part))),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [lib.items, book?.id, test, params.get('parts')])

  // fetch the whole test's audio and images now, so the test never waits
  useEffect(() => prefetch(items), [items])
  const [picks, setPicks] = useState<Picks>({})
  const [state, setState] = useState<'ready' | 'running' | 'finished'>('ready')
  const [result, setResult] = useState<SessionRecord | null>(null)
  const [startedAt, setStartedAt] = useState(0)

  if (!book || test == null || !items.length) {
    return <><Top title="本番モード" /><div className="empty">対象の問題がありません。</div></>
  }
  const label = `${shortTitle(book)} ${unitTitle(book, test, false)}${parts.length ? ` ${parts.map(p => partLabel(book, p)).join('・')}` : ''}`
  const pick = (i: Item, no: number, l: Label) => setPicks(p => ({ ...p, [pk(i, no)]: l }))

  /**
   * Grade what was actually presented. Stopping a listening run early must not
   * mark the sets that never played as wrong — that would flood 復習 with
   * questions the user never heard. Reading is time-boxed like the real test,
   * so every question counts.
   */
  const finish = async (reached = items.length - 1) => {
    const sessionId = `${Date.now()}-ns`
    const answers: SessionRecord['answers'] = []
    const byPart: SessionRecord['byPart'] = {}
    for (const i of items.slice(0, reached + 1)) {
      for (const q of i.questions) {
        const choice = picks[pk(i, q.no)] ?? null
        const correct = await recordAnswer(i, q.no, choice, 'nonstop', sessionId)
        answers.push({ itemId: i.id, qno: q.no, choice, correct })
        byPart[i.part] ??= { total: 0, correct: 0 }
        byPart[i.part].total++
        if (correct) byPart[i.part].correct++
      }
    }
    const rec: SessionRecord = {
      id: sessionId, mode: 'nonstop', label, startedAt, endedAt: Date.now(),
      total: answers.length, correct: answers.filter(a => a.correct).length, byPart, answers,
    }
    await putSession(rec)
    await reload()
    setResult(rec)
    setState('finished')
  }

  if (state === 'finished' && result) {
    const graded = new Set(result.answers.map(a => a.itemId))
    return <NonstopResult lib={lib} rec={result} items={items.filter(i => graded.has(i.id))} />
  }

  if (state === 'ready') {
    const nq = items.reduce((n, i) => n + i.questions.length, 0)
    return (
      <>
        <Top title="本番モード" />
        <header style={{ padding: '6px 2px 16px' }}>
          <div className="eyebrow" style={{ color: 'var(--warn)' }}>NONSTOP</div>
          <h1 className="display">{label.replace(/^TOEIC/, '')}</h1>
        </header>
        <div className="card">
          <div className="stat" style={{ marginBottom: 14 }}>
            <div><span className="sub">問題数</span><b className="num">{nq}</b></div>
            <div><span className="sub">{book.section === 'listening' ? '形式' : '制限時間'}</span><b>{book.section === 'listening' ? 'ノンストップ' : `${readingMinutes(book)}分`}</b></div>
          </div>
          <p className="sub">
            {book.section === 'listening'
              ? '音声は止まらずに最後まで流れます。解答は最後にまとめて採点します。'
              : `${readingMinutes(book)}分のタイマーで解きます。問題は自由に行き来できます。`}
          </p>
          {book.section === 'listening' && items.some(isTalk) && (
            <p className="sub">Part 3/4 は、本番と同じく音声の合間に次のセットの設問を先読みできます。画面は自動でスリープしないようにします。</p>
          )}
          <button className="btn primary block" style={{ minHeight: 52, fontSize: 16 }} onClick={() => { setStartedAt(Date.now()); setState('running') }}>
            <Icon name="play" size={16} />開始
          </button>
        </div>
      </>
    )
  }

  const mark = { color: coverColor(lib, book.id), crumbs: crumbsFor(lib, { book: book.id }).slice(1, 2) }
  return book.section === 'listening'
    ? <ListeningRun book={book} items={items} picks={picks} pick={pick} onFinish={finish} title={label} mark={mark} />
    : <ReadingRun book={book} items={items} picks={picks} pick={pick} onFinish={finish} title={label} mark={mark} />
}

function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    const get = () => navigator.wakeLock.request('screen').then(l => { lock = l }).catch(() => {})
    void get()
    const vis = () => { if (document.visibilityState === 'visible') void get() }
    document.addEventListener('visibilitychange', vis)
    return () => { document.removeEventListener('visibilitychange', vis); void lock?.release() }
  }, [on])
}

interface RunProps {
  book: Book
  items: Item[]
  picks: Picks
  pick: (i: Item, no: number, l: Label) => void
  /** index of the last item presented */
  onFinish: (reached?: number) => void
  title: string
  /** the book's colour and name for the top bar */
  mark: { color: string; crumbs: Crumb[] }
}

function ListeningRun({ book, items, picks, pick, onFinish, title, mark }: RunProps) {
  const audio = useRef<HTMLAudioElement>(null)
  const [idx, setIdx] = useState(0)
  const [banner, setBanner] = useState<string | null>(null)
  const [paused, setPaused] = useState(false)
  const [t, setT] = useState(0)
  const [sheet, setSheet] = useState(false)
  useWakeLock(true)

  const playIdx = useCallback(async (i: number) => {
    const it = items[i]
    const a = audio.current
    if (!it || !a) return
    const url = await mediaUrl(it.audio[0])
    if (!url) return
    a.src = url
    a.currentTime = 0
    await a.play().catch(() => setPaused(true))
  }, [items])

  // directions audio is not in the pack, so a new Part gets a short banner
  const advance = useCallback(() => {
    const n = idx + 1
    if (n >= items.length) { onFinish(idx); return }
    if (items[n].part !== items[idx].part) {
      setBanner(partLabel(book, items[n].part) || title)
      setIdx(n)
      setTimeout(() => { setBanner(null); void playIdx(n) }, 3000)
    } else {
      setIdx(n)
      void playIdx(n)
    }
  }, [idx, items, onFinish, playIdx])

  useEffect(() => { void playIdx(0) }, [playIdx])

  const it = items[idx]
  const next = items[idx + 1]
  const peek = next && isTalk(next) && next.part === it.part

  return (
    <>
      <Top title={title} color={mark.color} crumbs={mark.crumbs} right={<span className="chip num">{idx + 1} / {items.length}</span>} progress={idx / items.length} />
      <audio ref={audio} preload="auto" onEnded={advance}
             onTimeUpdate={e => setT(e.currentTarget.currentTime)}
             onPlay={() => setPaused(false)} onPause={e => { if (!e.currentTarget.ended) setPaused(true) }} />
      {banner ? (
        <div className="card banner"><div className="big">{banner}</div><div className="sub">まもなく始まります</div></div>
      ) : (
        <div className="card">
          <div className="row" style={{ marginBottom: 6 }}>
            {partLabel(book, it.part) && <span className="chip accent">{partLabel(book, it.part)}</span>}<b>{it.title}</b>
            <span className="chip right num"><span className={paused ? '' : 'rec-dot'} style={{ background: 'var(--accent-2)' }} />{fmt(t)}</span>
          </div>
          {it.images.map(im => <div key={im} style={{ marginBottom: 10 }}><Img name={im} photo={it.section === 'listening'} /></div>)}
          {it.questions.map(q => (
            <QuestionBlock key={q.no} item={it} q={q} choice={picks[pk(it, q.no)]} reveal={false}
                           onPick={l => pick(it, q.no, l)} />
          ))}
          {peek && (
            <details className="sec">
              <summary>次のセットを先読み（{next.title}）</summary>
              {next.images.map(im => <div key={im} style={{ marginBottom: 10 }}><Img name={im} /></div>)}
              {next.questions.map(q => (
                <QuestionBlock key={q.no} item={next} q={q} choice={picks[pk(next, q.no)]} reveal={false}
                               onPick={l => pick(next, q.no, l)} />
              ))}
            </details>
          )}
        </div>
      )}
      {sheet && <AnswerSheet items={items} picks={picks} pick={pick} current={it.id} />}
      <div className="dock row">
        <button className={`btn small ${sheet ? 'on' : ''}`} onClick={() => setSheet(s => !s)}><Icon name="sheet" size={16} />解答用紙</button>
        {paused
          ? <button className="btn small primary" onClick={() => void audio.current?.play()}><Icon name="play" size={14} />再開</button>
          : <button className="btn small icon" aria-label="一時停止" onClick={() => audio.current?.pause()}><Icon name="pause" size={14} /></button>}
        <button className="btn small right"
                onClick={() => { if (confirm('ここで終了して採点しますか？（まだ流れていない問題は採点しません）')) { audio.current?.pause(); onFinish(idx) } }}>
          終了して採点
        </button>
      </div>
    </>
  )
}

function ReadingRun({ book, items, picks, pick, onFinish, title, mark }: RunProps) {
  const LIMIT = readingMinutes(book) * 60
  const [idx, setIdx] = useState(0)
  const [left, setLeft] = useState(LIMIT)
  const [sheet, setSheet] = useState(false)
  const top = useRef<HTMLDivElement>(null)
  useWakeLock(true)
  useEffect(() => {
    if (left <= 0) { onFinish(); return }
    const t = setTimeout(() => setLeft(l => l - 1), 1000)
    return () => clearTimeout(t)
  }, [left, onFinish])
  useEffect(() => { top.current?.scrollIntoView({ block: 'start' }) }, [idx])

  const it = items[idx]
  const answered = items.reduce((n, i) => n + i.questions.filter(q => picks[pk(i, q.no)]).length, 0)
  const total = items.reduce((n, i) => n + i.questions.length, 0)
  return (
    <>
      <div ref={top} />
      <Top title={title} color={mark.color} crumbs={mark.crumbs} right={<span className={`chip num ${left < 300 ? 'ng' : 'accent'}`}><Icon name="clock" size={13} />{fmt(left)}</span>}
           progress={answered / total} />
      <div className="card">
        <div className="row" style={{ marginBottom: 6 }}><b>{it.title}</b><span className="sub right">{answered}/{total} 解答済み</span></div>
        {it.images.map(im => <div key={im} style={{ marginBottom: 10 }}><Img name={im} photo={it.section === 'listening'} /></div>)}
        {it.questions.map(q => (
          <QuestionBlock key={q.no} item={it} q={q} choice={picks[pk(it, q.no)]} reveal={false}
                         onPick={l => pick(it, q.no, l)} />
        ))}
      </div>
      {sheet && <AnswerSheet items={items} picks={picks} pick={pick} current={it.id}
                             onJump={id => { setIdx(items.findIndex(i => i.id === id)); setSheet(false) }} />}
      <div className="dock row">
        <button className="btn small icon" aria-label="前" disabled={idx === 0} onClick={() => setIdx(idx - 1)}><Icon name="chevL" size={16} /></button>
        <button className={`btn small ${sheet ? 'on' : ''}`} onClick={() => setSheet(s => !s)}><Icon name="sheet" size={16} />解答用紙</button>
        <button className="btn small icon" aria-label="次" disabled={idx + 1 >= items.length} onClick={() => setIdx(idx + 1)}><Icon name="chevR" size={16} /></button>
        <button className="btn small primary right"
                onClick={() => { if (confirm(`提出して採点しますか？（${total - answered}問 未回答）`)) onFinish() }}>提出</button>
      </div>
    </>
  )
}

function AnswerSheet({ items, picks, pick, current, onJump, reveal }: {
  items: Item[]; picks: Picks; pick?: RunProps['pick']; current?: string
  onJump?: (id: string) => void; reveal?: boolean
}) {
  return (
    <div className="card">
      <h2>解答用紙</h2>
      <div className="sheet">
        {items.flatMap(i => i.questions.map(q => {
          const mine = picks[pk(i, q.no)]
          return (
            <div key={pk(i, q.no)} className={`cell ${i.id === current ? 'cur' : ''}`}>
              <span className="n" onClick={() => onJump?.(i.id)} style={{ cursor: onJump ? 'pointer' : undefined }}>{q.no}</span>
              {(['A', 'B', 'C', 'D'] as Label[]).slice(0, q.choices.length).map(l => {
                const cls = reveal ? (l === q.answer ? 'right' : l === mine ? 'wrong' : '') : l === mine ? 'on' : ''
                return <button key={l} className={cls} disabled={reveal} onClick={() => pick?.(i, q.no, l)}>{l}</button>
              })}
            </div>
          )
        }))}
      </div>
    </div>
  )
}

function NonstopResult({ lib, rec, items }: { lib: Library; rec: SessionRecord; items: Item[] }) {
  const picks: Picks = Object.fromEntries(rec.answers.filter(a => a.choice).map(a => [`${a.itemId}#${a.qno}`, a.choice as Label]))
  const wrong = [...new Set(rec.answers.filter(a => !a.correct).map(a => a.itemId))]
  return (
    <>
      <Top title="本番モード 結果" />
      <div className="card">
        <div className="sub" style={{ marginBottom: 12 }}>{rec.label}</div>
        <div className="score">
          <Ring ok={rec.correct / rec.total} ng={1 - rec.correct / rec.total} size={84}
                label={<span style={{ fontSize: 18 }}>{Math.round((rec.correct / rec.total) * 100)}%</span>} />
          <div><div className="big num">{rec.correct}<small> / {rec.total}</small></div>
            <div className="sub">所要 {fmt((rec.endedAt - rec.startedAt) / 1000)}</div></div>
        </div>
        <div className="stat">
          {Object.entries(rec.byPart).map(([p, v]) => (
            <div key={p}><span className="sub">{partLabel(lib.books.find(b => b.id === items[0]?.book), Number(p)) || '正解'}</span><b>{v.correct}/{v.total}</b></div>
          ))}
        </div>
      </div>
      <AnswerSheet items={items} picks={picks} reveal />
      {wrong.length > 0 && (
        <div className="card">
          <h2>間違えた問題（{wrong.length}セット）</h2>
          {wrong.map(id => (
            <a key={id} href={href('/item', { id })} className="list-row">
              <span className="grow">{lib.byId.get(id)?.title}</span><Icon name="chevR" size={16} className="chev" />
            </a>
          ))}
        </div>
      )}
      <a className="btn primary block" href="#/">ホームへ</a>
    </>
  )
}
