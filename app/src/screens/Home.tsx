import { Icon } from '../components/Icons'
import { Bar, Spine } from '../components/SetViews'
import { type Library } from '../lib/library'
import { go, href } from '../lib/router'
import { allSets, bookPlan, nextFilter, recentSets, scopeOf, setTitle, stats, type SetStats, type StudySet } from '../lib/sets'
import { bookName, coverColor, shelves } from '../lib/shelf'
import { isMock } from '../lib/meta'
import { endOfToday } from '../lib/srs'
import { fmtDuration, useStreak } from '../lib/studyTime'

const WEEK = ['日', '月', '火', '水', '木', '金', '土']

const CONTINUE: Record<string, string> = { due: '復習する', new: '続ける', wrong: '間違いを解き直す', all: 'もう一周' }

interface Next { eyebrow: string; title: string; sub: string; button: string; go: () => void; color?: string }

/**
 * Home answers "what now?" and "how far am I?": a single card for the next
 * thing to do, and per book how many TESTs or Units are done and which set
 * comes next.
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

      <div className="group-head"><h2>進み具合</h2><a href="#/library">本棚</a></div>
      <div className="card list">
        {shelves(lib).map(sh => {
          const st = stats(lib, lib.items.filter(i => sh.books.some(b => b.id === i.book)))
          return (
            <div key={sh.id} className="prog">
              <a className="prog-head" href={href('/library', { book: sh.id })}>
                <Spine color={sh.color} size={0.8} />
                <span className="grow">
                  <b>{sh.title}</b>
                  <span className="meta num">{st.seen === 0 ? `${st.total}問 ・ 未着手` : `${st.seen}/${st.total}問 解答済み`}{st.due ? ` ・ 復習 ${st.due}セット` : ''}</span>
                </span>
                <Icon name="chevR" size={16} className="faint" />
              </a>
              {sh.books.map(b => {
                const p = bookPlan(lib, b)
                return (
                  <div key={b.id} className="prog-line">
                    <span className="what">
                      <span className="num">{p.unit} {p.done}/{p.total}{isMock(b) ? '回' : ''}</span>
                      <span className="dots-row">{Array.from({ length: p.total }, (_, k) => <i key={k} className={k < p.done ? 'on' : ''} style={k < p.done ? { background: sh.color } : undefined} />)}</span>
                    </span>
                    {p.next
                      ? <a className="go" href={href('/start', { ...scopeOf(p.next.set) })} style={{ color: sh.color }}>次は {setTitle(p.next.set)}<Icon name="chevR" size={13} /></a>
                      : <span className="go done"><Icon name="check" size={13} />一周済み</span>}
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
    </>
  )
}
