import { PART_NAMES, type Library } from '../lib/library'
import { href } from '../lib/router'
import { endOfToday, everWrong, isDue, isNew } from '../lib/srs'
import { qkey, type Item } from '../lib/types'

function partStats(lib: Library, items: Item[]) {
  let total = 0, seen = 0, correctLast = 0
  for (const i of items) for (const q of i.questions) {
    total++
    const s = lib.qs.get(qkey(i.id, q.no))
    if (s?.seen) { seen++; if (s.lastCorrect) correctLast++ }
  }
  return { total, seen, correctLast, newItems: items.filter(i => isNew(i, lib.qs)).length }
}

export function Home({ lib }: { lib: Library }) {
  if (!lib.items.length) {
    return (
      <>
        <div className="top"><h1>TOEIC トレーナー</h1></div>
        <div className="card">
          <h2>はじめに</h2>
          <p>問題データ（パック）を読み込んでください。Ankiのデッキから書き出した <code>toeic-pack.zip</code> を使います。</p>
          <a className="btn primary block" href="#/import">パックを読み込む</a>
        </div>
      </>
    )
  }
  const now = Date.now()
  const due = lib.items.filter(i => isDue(i, lib.qs, now))
  const dueQ = [...lib.qs.values()].filter(s => s.due != null && s.due <= endOfToday(now)).length
  const flagged = lib.items.filter(i => lib.notes.get(i.id)?.flagged)
  const wrongEver = lib.items.filter(i => everWrong(i, lib.qs))

  return (
    <>
      <div className="top"><h1>TOEIC トレーナー</h1></div>
      <div className="card">
        <div className="row">
          <a className="btn primary grow" href={href('/practice', { filter: 'due' })} aria-disabled={!due.length}
             style={{ textAlign: 'center', textDecoration: 'none', opacity: due.length ? 1 : 0.5 }}>
            今日の復習　<b>{dueQ}</b>問
          </a>
          <a className="btn grow" href={href('/start', { filter: 'flag' })}
             style={{ textAlign: 'center', textDecoration: 'none' }}>苦手 ★ {flagged.length}</a>
        </div>
        <p className="sub" style={{ margin: '8px 0 0' }}>
          復習は「新規」とは別に出ます。新規の練習に復習が混ざることはありません。
          {wrongEver.length > 0 && <> 間違えたことのあるセット: {wrongEver.length}</>}
        </p>
      </div>

      {lib.books.map(b => (
        <div className="card" key={b.id}>
          <h2>{b.title}</h2>
          {b.tests.map(t => {
            const its = lib.items.filter(i => i.book === b.id && i.test === t.test)
            const st = partStats(lib, its)
            return (
              <div key={t.test} style={{ borderTop: '1px solid var(--line)', padding: '10px 0 4px' }}>
                <div className="row" style={{ marginBottom: 6 }}>
                  <b>TEST{t.test}</b>
                  <span className="sub">{st.seen}/{st.total}問 解答済み</span>
                  <a className="btn small right" href={href('/nonstop', { book: b.id, test: t.test })}>本番モード</a>
                </div>
                <div className="part-grid">
                  {t.parts.map(p => {
                    const pi = its.filter(i => i.part === p)
                    const s = partStats(lib, pi)
                    return (
                      <a key={p} className="part-cell" style={{ textDecoration: 'none', color: 'inherit' }}
                         href={href('/start', { book: b.id, test: t.test, part: p })}>
                        <b>Part {p}</b> <span className="sub">{PART_NAMES[p]}</span>
                        <div className="bar">
                          <i className="g" style={{ width: `${(s.correctLast / s.total) * 100}%` }} />
                          <i className="r" style={{ width: `${((s.seen - s.correctLast) / s.total) * 100}%` }} />
                        </div>
                        <div className="sub">新規 {s.newItems} / {pi.length}</div>
                      </a>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      ))}
    </>
  )
}
