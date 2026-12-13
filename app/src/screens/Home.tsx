import { Icon } from '../components/Icons'
import { Bar, Carousel, SetRow, Tile } from '../components/SetViews'
import { type Library } from '../lib/library'
import { go, href } from '../lib/router'
import { allSets, nextFilter, recentSets, scopeOf, setSub, setTitle, stats, type SetStats, type StudySet } from '../lib/sets'
import { endOfToday } from '../lib/srs'
import { fmtDuration, useStreak } from '../lib/studyTime'

const WEEK = ['日', '月', '火', '水', '木', '金', '土']

const CONTINUE: Record<string, string> = { due: '復習する', new: '続ける', wrong: '間違いを解き直す', all: 'もう一周' }

/**
 * Home: pick up where you left off in one tap. The carousel holds the sets
 * in progress, each with a button that goes straight into the right questions
 * (reviews, then new, then mistakes), so there is no book → TEST → Part walk.
 */
export function Home({ lib }: { lib: Library }) {
  const { study, streak } = useStreak(lib)
  const d = new Date()
  const head = (
    <header className="home-head">
      <div className="grow">
        <div className="sub">{d.getMonth() + 1}月{d.getDate()}日（{WEEK[d.getDay()]}）</div>
        <h1 className="display">おかえりなさい</h1>
      </div>
      <a className={`streak-pill ${streak.today ? 'on' : ''}`} href="#/records">
        <Icon name="flame" size={16} /><b className="num">{streak.current}</b>
      </a>
    </header>
  )
  if (!lib.items.length) {
    return (
      <>
        {head}
        <div className="jump only">
          <h3>はじめに</h3>
          <p className="sub">Ankiのデッキから書き出した <code>toeic-pack.zip</code> を読み込んでください。ほかの端末で同期を使っているなら、記録画面で同期をはじめるだけで問題が届きます。</p>
          <a className="btn primary block" href="#/import"><Icon name="upload" />パックを読み込む</a>
          <a className="btn block" style={{ marginTop: 8 }} href="#/records"><Icon name="repeat" size={16} />同期をはじめる</a>
        </div>
      </>
    )
  }

  const now = Date.now()
  const dueQ = [...lib.qs.values()].filter(s => s.due != null && s.due <= endOfToday(now)).length
  const recent = recentSets(lib, 8)
  const sets = allSets(lib)
  // in progress first; then, per book, the first set not yet started
  const jump: { set: StudySet; st: SetStats }[] = recent.filter(r => r.st.due || r.st.newItems || r.st.ng).slice(0, 4)
  for (const b of lib.books) {
    if (jump.length >= 5) break
    const s = sets.find(x => x.book.id === b.id && !jump.some(j => j.set.key === x.key) && stats(lib, x.items).seen === 0)
    if (s) jump.push({ set: s, st: stats(lib, s.items) })
  }

  return (
    <>
      {head}
      <div className="section-head"><h2>続きから</h2>{study && study.today > 0 && <span className="sub">今日 {fmtDuration(study.today)}</span>}</div>
      <Carousel>
        {[...(dueQ > 0 ? [(
          <div className="jump review" key="review">
            <div className="row" style={{ gap: 10 }}>
              <span className="tile w"><Icon name="repeat" size={20} /></span>
              <div className="grow"><h3>今日の復習</h3><div className="sub">間違えた問題が戻ってきています</div></div>
            </div>
            <div className="big-count num">{dueQ}<small>問</small></div>
            <button className="btn light block" onClick={() => go('/practice', { filter: 'due' })}>復習する</button>
          </div>
        )] : []), ...jump.map(({ set, st }) => {
          const f = nextFilter(st)
          return (
            <div className="jump" key={set.key}>
              <a className="row" style={{ gap: 10, color: 'inherit' }} href={href('/start', { ...scopeOf(set) })}>
                <Tile listening={set.book.section === 'listening'} size={40} />
                <div className="grow">
                  <h3>{setTitle(set)}</h3>
                  <div className="sub ellipsis">{setSub(set)}</div>
                </div>
              </a>
              <Bar st={st} />
              <div className="sub num">{st.seen === 0 ? `${st.total}問 ・ まだ解いていません` : `${st.seen}/${st.total}問 解答済み${st.due ? ` ・ 復習 ${st.due}セット` : ''}`}</div>
              <button className="btn primary block" onClick={() => go('/practice', { ...scopeOf(set), filter: f })}>
                {st.seen === 0 ? 'はじめる' : CONTINUE[f]}
              </button>
            </div>
          )
        })]}
      </Carousel>

      {recent.length > 0 && <>
        <div className="section-head"><h2>最近</h2><a href="#/library">すべて見る</a></div>
        <div className="card list">
          {recent.slice(0, 6).map(({ set, st }) => <SetRow key={set.key} set={set} st={st} />)}
        </div>
      </>}

      <div className="section-head"><h2>本</h2><a href="#/library">ライブラリ</a></div>
      <div className="card list">
        {lib.books.map(b => {
          const st = stats(lib, lib.items.filter(i => i.book === b.id))
          return (
            <a key={b.id} className="lrow" href={href('/library', { book: b.id })}>
              <Tile listening={b.section === 'listening'} />
              <span className="grow">
                <b>{b.title.replace(/^TOEIC\s*/, '')}</b>
                <span className="meta">{b.unitLabel ?? 'TEST'} {b.tests[0]?.test}{b.tests.length > 1 ? `–${b.tests[b.tests.length - 1].test}` : ''} ・ {st.total}問 ・ {Math.round((st.seen / (st.total || 1)) * 100)}% 解答済み</span>
                {st.seen > 0 && <Bar st={st} thin />}
              </span>
              <Icon name="chevR" size={16} className="faint" />
            </a>
          )
        })}
      </div>
    </>
  )
}
