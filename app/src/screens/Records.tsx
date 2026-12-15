import { Icon, Ring } from '../components/Icons'
import { AccountCard } from '../components/AccountCard'
import { useEffect, useState } from 'react'
import { allSessions } from '../lib/db'
import { exportProgress, importProgress, type Backup } from '../lib/backup'
import { bookOf, type Library } from '../lib/library'
import { partLabel, partName, SHADOW_LEVELS, shortTitle } from '../lib/meta'
import { bookProgress } from '../lib/sets'
import { Tile } from '../components/SetViews'
import type { Book } from '../lib/types'
import { href } from '../lib/router'
import { dayKey, fmtDuration, useStreak } from '../lib/studyTime'
import { timeStats } from '../lib/timeLimit'
import { qkey, type SessionRecord } from '../lib/types'

const MODE: Record<string, string> = { practice: '練習', review: '復習', nonstop: '本番' }

export function Records({ lib, reload }: { lib: Library; reload: () => Promise<void> }) {
  const [sessions, setSessions] = useState<SessionRecord[]>([])
  const [msg, setMsg] = useState<string>()
  const { study, streak } = useStreak(lib)
  useEffect(() => { void allSessions().then(setSessions) }, [lib])

  // accuracy by part over every question's latest answer
  // TOEIC parts are pooled across books; a book with its own part names keeps its own rows
  const parts = new Map<string, { seen: number; ok: number; total: number; label: string; name: string; order: number }>()
  for (const i of lib.items) for (const q of i.questions) {
    const b = bookOf(lib, i)
    const k = b?.partNames ? `${i.book}|${i.part}` : `|${i.part}`
    const r = parts.get(k) ?? { seen: 0, ok: 0, total: 0, label: partLabel(b, i.part) || b?.title || '', name: partName(b, i.part),
                                order: (b?.partNames ? 100 : 0) + i.part }
    const s = lib.qs.get(qkey(i.id, q.no))
    r.total++
    if (s?.seen) { r.seen++; if (s.lastCorrect) r.ok++ }
    parts.set(k, r)
  }
  const memos = lib.items.filter(i => lib.notes.get(i.id)?.memo)
  const flagged = lib.items.filter(i => lib.notes.get(i.id)?.flagged)

  const download = async () => {
    const b = await exportProgress()
    const blob = new Blob([JSON.stringify(b)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `toeic-progress-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
  }
  const upload = async (f: File) => {
    try {
      const r = await importProgress(JSON.parse(await f.text()) as Backup)
      await reload()
      setMsg(`進捗を取り込みました（解答 ${r.attempts} 件を追加）`)
    } catch (e) {
      setMsg(`取り込めませんでした: ${e instanceof Error ? e.message : e}`)
    }
  }

  return (
    <>
      <header className="hero-head">
        <div className="eyebrow grad">STATS</div>
        <h1 className="display">記録</h1>
      </header>
      <div className="card">
        <h2>学習時間</h2>
        <div className="streak">
          <div className={`flame ${streak.today ? 'on' : ''}`}><Icon name="flame" size={26} /></div>
          <div className="grow">
            <div><b className="num">{streak.current}</b><span>日連続</span></div>
            <div className="sub">{streak.current === 0 ? '今日から始めましょう' : streak.today ? '今日も達成！' : '今日やると記録がのびます'} ・ 最長 {streak.best}日</div>
          </div>
        </div>
        <div className="stat" style={{ marginBottom: 14 }}>
          <div><span className="sub">今日</span><b className="num" style={{ color: 'var(--accent)' }}>{study ? fmtDuration(study.today) : '–'}</b></div>
          <div><span className="sub">合計</span><b className="num">{study ? fmtDuration(study.total) : '–'}</b></div>
        </div>
        <WeekBars byDay={study?.byDay ?? {}} />
        <p className="faint" style={{ fontSize: 11, margin: '10px 0 0' }}>練習・本番・シャドーイング・解説の画面を開いている時間（3分以上操作がなく音声も止まっているときは数えません）。</p>
      </div>

      {lib.books.map(b => <BookCard key={b.id} lib={lib} book={b} />)}

      <AccountCard />

      <div className="card">
        <h2>パート別の正答率</h2>
        <div className="part-grid">
          {[...parts.entries()].sort((a, b) => a[1].order - b[1].order).map(([p, r]) => (
            <div key={p} className="part-cell">
              <Ring ok={r.total ? r.ok / r.total : 0} ng={r.total ? (r.seen - r.ok) / r.total : 0} size={48}
                    label={r.seen ? Math.round((r.ok / r.seen) * 100) : '–'} />
              <div className="grow">
                <div className="pn">{r.label}</div>
                {r.name !== r.label && <div className="ns">{r.name}</div>}<div className="ns num faint">{r.seen}/{r.total}問</div>
              </div>
            </div>
          ))}
        </div>
        <p className="sub" style={{ margin: '10px 0 0' }}>円の中は解いた問題の正答率（各問の最新の解答）。緑＝正解、赤＝不正解、灰＝未着手。</p>
      </div>

      <div className="card">
        <h2>メモ（なぜ間違えたか） {memos.length}</h2>
        {!memos.length && <p className="sub">問題の解説画面でメモを書くと、ここに一覧で出ます。</p>}
        {memos.map(i => (
          <a key={i.id} href={href('/item', { id: i.id })} className="list-row" style={{ alignItems: 'flex-start' }}>
            <span className="grow">
              <b style={{ fontSize: 14 }}>{i.title}</b>
              <div className="sub" style={{ whiteSpace: 'pre-wrap' }}>{lib.notes.get(i.id)?.memo}</div>
            </span>
            <Icon name="chevR" size={16} className="chev" />
          </a>
        ))}
      </div>

      <div className="card">
        <h2>苦手 ★ {flagged.length}</h2>
        {flagged.map(i => (
          <a key={i.id} href={href('/item', { id: i.id })} className="list-row">
            <Icon name="starFill" size={14} className="warn" /><span className="grow">{i.title}</span>
            <Icon name="chevR" size={16} className="chev" />
          </a>
        ))}
        {!flagged.length && <p className="sub" style={{ margin: 0 }}>解説画面の「苦手に登録」で追加できます。</p>}
        {flagged.length > 0 && <a className="btn small" style={{ marginTop: 10 }} href={href('/start', { filter: 'flag' })}><Icon name="play" size={13} />苦手をまとめて解く</a>}
      </div>

      <div className="card">
        <h2>履歴</h2>
        {!sessions.length && <p className="sub">まだありません。</p>}
        {sessions.slice(0, 50).map(s => (
          <div key={s.id} className="list-row">
            <span className={`chip ${s.mode === 'review' ? 'ng' : s.mode === 'nonstop' ? 'accent' : ''}`}>{MODE[s.mode]}</span>
            <span className="grow" style={{ fontSize: 13, lineHeight: 1.4 }}>{s.label.replace(/^TOEIC/, '')}
              <div className="faint" style={{ fontSize: 11 }}>{new Date(s.endedAt).toLocaleDateString()}<TimeLine s={s} /></div></span>
            <b className="num">{s.correct}<span className="sub">/{s.total}</span></b>
          </div>
        ))}
      </div>

      <div className="card">
        <h2>進捗のバックアップ</h2>
        <p className="sub" style={{ marginTop: 0 }}>
          解答履歴をファイルに書き出して、別の端末で取り込めます（重複は自動で除かれます）。Google でログインしないときや、念のための保存に。
        </p>
        <div className="row">
          <button className="btn small" onClick={() => void download()}><Icon name="download" size={16} />書き出す</button>
          <label className="btn small"><Icon name="upload" size={16} />取り込む
            <input type="file" accept=".json,application/json" hidden
                   onChange={e => { const f = e.target.files?.[0]; if (f) void upload(f) }} />
          </label>
        </div>
        {msg && <p className="sub">{msg}</p>}
      </div>
      <a className="btn block" href="#/import"><Icon name="book" size={17} />パックを読み込み直す</a>
    </>
  )
}

const pct = (n: number, d: number) => d ? Math.round((n / d) * 100) : 0
/** bar widths stay unrounded so a single item still shows */
const w = (n: number, d: number) => ({ width: `${d ? (n / d) * 100 : 0}%` })

/** One book: how much is done (新規), how the misses are coming back (復習), and shadowing. */
function BookCard({ lib, book }: { lib: Library; book: Book }) {
  const { learn, review, shadow } = bookProgress(lib, book)
  const shTotal = shadow.reduce((a, b) => a + b, 0)
  return (
    <div className="card book-prog">
      <div className="bp-head">
        <Tile listening={book.section === 'listening'} size={38} />
        <span className="grow"><b>{shortTitle(book)}</b><span className="sub">{learn.total}問</span></span>
      </div>

      <div className="bp-sec">
        <div className="bp-row"><span>新規</span><b className="num">{pct(learn.seen, learn.total)}<small>%</small></b></div>
        <div className="bar"><i className="g" style={w(learn.ok, learn.total)} /><i className="o" style={w(learn.ng, learn.total)} /></div>
        <div className="sub num">解いた {learn.seen}/{learn.total}問{learn.seen > 0 && ` ・ 正答率 ${pct(learn.ok, learn.seen)}%`}</div>
      </div>

      <div className="bp-sec">
        <div className="bp-row"><span>復習</span><b className="num">{review.missed ? pct(review.graduated, review.missed) : '–'}{review.missed > 0 && <small>%</small>}</b></div>
        <div className="bar"><i className="g" style={w(review.graduated, review.missed)} /><i className="o" style={w(review.reviewing, review.missed)} /></div>
        <div className="sub num">
          {review.missed
            ? `間違えた ${review.missed}問のうち 卒業 ${review.graduated} ・ 復習中 ${review.reviewing}`
            : 'まだ間違えた問題はありません'}
        </div>
        {review.dueToday > 0 && (
          <a className="btn small" style={{ marginTop: 8 }} href={href('/practice', { book: book.id, filter: 'due' })}>
            <Icon name="play" size={13} />今日の復習 {review.dueToday}問
          </a>
        )}
      </div>

      {shTotal > 0 && (
        <div className="bp-sec">
          <div className="bp-row"><span>シャドーイング</span><b className="num">{pct(shadow[3], shTotal)}<small>%</small></b></div>
          <div className="bar">
            <i className="g" style={w(shadow[3], shTotal)} />
            <i className="y" style={w(shadow[2], shTotal)} />
            <i className="o" style={w(shadow[1], shTotal)} />
          </div>
          <div className="legend" style={{ margin: '6px 0 0' }}>
            <span><i className="g" />{SHADOW_LEVELS[3]} {shadow[3]}</span>
            <span><i className="y" />{SHADOW_LEVELS[2]} {shadow[2]}</span>
            <span><i className="o" />{SHADOW_LEVELS[1]} {shadow[1]}</span>
            <span><i />{SHADOW_LEVELS[0]} {shadow[0]}</span>
          </div>
        </div>
      )}
    </div>
  )
}

const WD = ['日', '月', '火', '水', '木', '金', '土']

/** The last 7 days as small bars. */
function WeekBars({ byDay }: { byDay: Record<string, number> }) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const t = Date.now() - (6 - i) * 86400000
    return { k: dayKey(t), wd: WD[new Date(t).getDay()], sec: byDay[dayKey(t)] ?? 0 }
  })
  const max = Math.max(...days.map(d => d.sec), 600)
  return (
    <div className="week">
      {days.map((d, i) => (
        <div key={d.k} className={i === 6 ? 'today' : ''}>
          <span className="v num">{d.sec >= 60 ? Math.round(d.sec / 60) : ''}</span>
          <i style={{ height: `${Math.max((d.sec / max) * 100, d.sec ? 4 : 0)}%` }} />
          <span className="d">{d.wd}</span>
        </div>
      ))}
    </div>
  )
}

/** '・時間内 4/5・平均 18.2秒' for sessions that recorded answer times */
function TimeLine({ s }: { s: SessionRecord }) {
  const t = timeStats(s.answers)
  if (!t.sets) return null
  return <span className="num">・時間内 {t.inTime}/{t.sets}・平均 {t.avgSecs.toFixed(1)}秒</span>
}
