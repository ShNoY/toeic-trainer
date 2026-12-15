import { Icon } from '../components/Icons'
import { Bar, Spine } from '../components/SetViews'
import { type Library } from '../lib/library'
import { go, href } from '../lib/router'
import { allSets, nextFilter, recentSets, scopeOf, setTitle, stats, type SetStats, type StudySet } from '../lib/sets'
import { bookName, coverColor, shelves } from '../lib/shelf'
import { endOfToday } from '../lib/srs'
import { fmtDuration, useStreak } from '../lib/studyTime'
import { ShelfCover } from './Library'

const WEEK = ['日', '月', '火', '水', '木', '金', '土']

const CONTINUE: Record<string, string> = { due: '復習する', new: '続ける', wrong: '間違いを解き直す', all: 'もう一周' }

interface Next { eyebrow: string; title: string; sub: string; button: string; go: () => void; color?: string }

/**
 * Home answers one question, "what now?": a single card for the next thing
 * to do, one line to carry on where you left off, and the shelf.
 */
export function Home({ lib }: { lib: Library }) {
  const { study, streak } = useStreak(lib)
  const d = new Date()
  const head = (
    <header className="home-head">
      <div className="grow">
        <div className="sub">{d.getMonth() + 1}月{d.getDate()}日（{WEEK[d.getDay()]}）{study && study.today > 0 && ` ・ 今日 ${fmtDuration(study.today)}`}</div>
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
        <div className="card">
          <h3>はじめに</h3>
          <p className="sub">Ankiのデッキから書き出した <code>toeic-pack.zip</code> を読み込んでください。ほかの端末で Google にログインして使っているなら、記録画面でログインするだけで問題が出てきます。</p>
          <a className="btn primary block" href="#/import"><Icon name="upload" />パックを読み込む</a>
          <a className="btn block" style={{ marginTop: 8 }} href="#/records">Google でログイン</a>
        </div>
      </>
    )
  }

  const now = Date.now()
  const dueQ = [...lib.qs.values()].filter(s => s.due != null && s.due <= endOfToday(now)).length
  const recent = recentSets(lib, 8)
  const going = recent.find(r => r.st.due || r.st.newItems || r.st.ng)
  const fresh = (() => {
    const s = allSets(lib).find(x => stats(lib, x.items).seen === 0)
    return s ? { set: s, st: stats(lib, s.items) } : undefined
  })()

  const setNext = ({ set, st }: { set: StudySet; st: SetStats }, eyebrow: string): Next => {
    const f = nextFilter(st)
    return {
      eyebrow, title: setTitle(set), color: coverColor(lib, set.book.id),
      sub: `${bookName(lib, set.book)} ・ ${st.seen === 0 ? `${st.total}問` : `${st.seen}/${st.total}問 解答済み`}`,
      button: st.seen === 0 ? 'はじめる' : CONTINUE[f],
      go: () => go('/practice', { ...scopeOf(set), filter: f }),
    }
  }
  const next: Next | undefined = dueQ > 0
    ? { eyebrow: '次にやること', title: `今日の復習 ${dueQ}問`, sub: '間違えた問題が戻ってきています', button: '復習をはじめる', go: () => go('/practice', { filter: 'due' }) }
    : going ? setNext(going, '次にやること ・ 続きから')
    : fresh ? setNext(fresh, '次にやること ・ 新しく始める')
    : undefined
  // the line under the card: the set you were last in, unless the card already is it
  const cont = dueQ > 0 ? going : undefined

  const shelf = shelves(lib)
  return (
    <>
      {head}
      {next && (
        <div className="next">
          <div className="eyebrow">{next.eyebrow}</div>
          <h3>{next.title}</h3>
          <div className="sub row" style={{ gap: 6 }}>{next.color && <Spine color={next.color} size={0.45} />}{next.sub}</div>
          <button className="btn block" onClick={next.go}><Icon name="play" size={16} />{next.button}</button>
        </div>
      )}
      {cont && (
        <a className="card cont" href={href('/start', { ...scopeOf(cont.set) })}>
          <Spine color={coverColor(lib, cont.set.book.id)} />
          <span className="grow">
            <span className="sub" style={{ display: 'block', fontSize: 12 }}>続きから ・ {bookName(lib, cont.set.book)}</span>
            <b>{setTitle(cont.set)}</b> <span className="sub num">{cont.st.seen}/{cont.st.total}問</span>
            <Bar st={cont.st} thin />
          </span>
          <Icon name="chevR" size={16} className="faint" />
        </a>
      )}

      <div className="group-head"><h2>本棚</h2><a href="#/library">すべて見る</a></div>
      <div className="shelf strip">
        {shelf.slice(0, 3).map(s => <ShelfCover key={s.id} lib={lib} shelf={s} small />)}
        {shelf.length > 3
          ? <a href="#/library"><span className="cover add">ほか{shelf.length - 3}冊</span></a>
          : <a href="#/import"><span className="cover add"><Icon name="plus" size={18} />追加</span></a>}
      </div>
    </>
  )
}
