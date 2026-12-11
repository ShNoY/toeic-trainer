import { Icon, Ring } from '../components/Icons'
import { PART_NAMES, type Library } from '../lib/library'
import { href } from '../lib/router'
import { endOfToday, isDue, isNew } from '../lib/srs'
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

const WEEK = ['日', '月', '火', '水', '木', '金', '土']

export function Home({ lib }: { lib: Library }) {
  const d = new Date()
  const head = (
    <header className="hero-head">
      <div className="eyebrow grad">TOEIC Trainer</div>
      <h1 className="display">{d.getMonth() + 1}月{d.getDate()}日<span className="faint">（{WEEK[d.getDay()]}）</span></h1>
    </header>
  )
  if (!lib.items.length) {
    return (
      <>
        {head}
        <div className="hero">
          <div className="label">はじめに</div>
          <p style={{ margin: '8px 0 16px', color: 'rgb(255 255 255 / .8)' }}>
            Ankiのデッキから書き出した <code>toeic-pack.zip</code> を読み込んでください。
          </p>
          <a className="btn light block" href="#/import"><Icon name="upload" />パックを読み込む</a>
        </div>
      </>
    )
  }
  const now = Date.now()
  const due = lib.items.filter(i => isDue(i, lib.qs, now))
  const dueQ = [...lib.qs.values()].filter(s => s.due != null && s.due <= endOfToday(now)).length
  const flagged = lib.items.filter(i => lib.notes.get(i.id)?.flagged).length
  const all = partStats(lib, lib.items)
  const acc = all.seen ? Math.round((all.correctLast / all.seen) * 100) : null

  return (
    <>
      {head}
      <div className="hero">
        <div className="label">今日の復習</div>
        <div className="count num">{dueQ}<small>問</small></div>
        <p className="note">{dueQ ? '間違えた問題が戻ってきています。新規とは別に解きます。' : '今日の復習はありません。新しい問題に進みましょう。'}</p>
        <a className="btn light block" href={href('/practice', { filter: 'due' })} aria-disabled={!due.length}>
          <Icon name="play" size={16} />復習をはじめる
        </a>
      </div>

      <div className="stats">
        <div><span>解答済み</span><b className="num">{all.seen}</b><span className="num">/ {all.total}問</span></div>
        <div><span>正答率</span><b className="num">{acc ?? '–'}<small style={{ fontSize: 13 }}>%</small></b><span>最新の解答</span></div>
        <a href={href('/start', { filter: 'flag' })}><span>苦手</span><b className="num" style={{ color: 'var(--warn)' }}>{flagged}</b><span>★ を解く →</span></a>
      </div>

      <p className="faint" style={{ fontSize: 11, margin: '10px 2px 0' }}>
        円＝正答率（緑 正解・赤 不正解）　<span style={{ color: 'var(--accent-2)' }}>●</span> まだ解いていないセット数
      </p>

      {lib.books.map(b => (
        <section key={b.id}>
          <div className="section-title">
            <span className={`tag ${b.section === 'listening' ? 'listen' : 'read'}`}>{b.section === 'listening' ? 'LISTENING' : 'READING'}</span>
            <h2>{b.title.replace(/^TOEIC/, '')}</h2>
          </div>
          {b.tests.map(t => {
            const its = lib.items.filter(i => i.book === b.id && i.test === t.test)
            const st = partStats(lib, its)
            return (
              <div className="card" key={t.test}>
                <div className="test-head">
                  <div className="test-no">TEST<b>{t.test}</b></div>
                  <div className="grow">
                    <div className="sub num">{st.seen} / {st.total}問</div>
                    <div className="meter">
                      <i className="g" style={{ width: `${(st.correctLast / st.total) * 100}%` }} />
                      <i className="r" style={{ width: `${((st.seen - st.correctLast) / st.total) * 100}%` }} />
                    </div>
                  </div>
                  <a className="btn small" href={href('/nonstop', { book: b.id, test: t.test })}>
                    <Icon name="bolt" size={15} />本番
                  </a>
                </div>
                <div className="part-grid">
                  {t.parts.map(p => {
                    const s = partStats(lib, its.filter(i => i.part === p))
                    const pct = s.seen ? Math.round((s.correctLast / s.seen) * 100) : null
                    return (
                      <a key={p} className="part-cell" href={href('/start', { book: b.id, test: t.test, part: p })}>
                        <Ring ok={s.correctLast / s.total} ng={(s.seen - s.correctLast) / s.total}
                              label={pct == null ? '–' : pct} />
                        <div className="grow">
                          <div className="pn">Part {p}{s.newItems > 0 && <span className="new">{s.newItems}</span>}</div>
                          <div className="ns">{PART_NAMES[p]}</div>
                        </div>
                      </a>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </section>
      ))}
    </>
  )
}
