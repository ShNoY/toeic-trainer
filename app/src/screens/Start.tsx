import { useState } from 'react'
import { Icon } from '../components/Icons'
import { Bar, Spine } from '../components/SetViews'
import { coverColor, crumbsFor } from '../lib/shelf'
import { inScope, type Library, type Scope } from '../lib/library'
import { isMock, isTalk, partLabel, partName, readingMinutes, shortTitle, unitIsSet, unitTitle } from '../lib/meta'
import { go, href, num } from '../lib/router'
import { nextFilter, stats } from '../lib/sets'
import { qkey } from '../lib/types'
import { FILTER_NAMES, Top, type Filter } from './Practice'

// only the ones with something in them are offered
const MODES: { f: Filter; short: string }[] = [
  { f: 'due', short: '復習' },
  { f: 'new', short: '新しい' },
  { f: 'wrong', short: '間違い' },
  { f: 'flag', short: '苦手★' },
  { f: 'all', short: '全部' },
]

const CONTINUE: Record<Filter, string> = { due: '復習する', new: '続ける', wrong: '間違いを解き直す', flag: '苦手を解く', all: 'もう一周する' }

/**
 * A set's own page: where you are (breadcrumbs, the book's colour), how far
 * along, one button that starts, the modes that have anything in them as a
 * switch above it, 本番モード set apart, and the questions underneath.
 */
export function Start({ lib, params }: { lib: Library; params: URLSearchParams }) {
  const scope: Scope = { book: params.get('book') ?? undefined, test: num(params, 'test'), part: num(params, 'part') }
  const asked = params.get('filter') as Filter | null
  const [order, setOrder] = useState(params.get('order') ?? 'book')
  const [n, setN] = useState(0)
  const [showAll, setShowAll] = useState(false)
  const book = lib.books.find(b => b.id === scope.book)
  const items = lib.items.filter(i => inScope(i, scope))
  const st = stats(lib, items)
  const counts: Record<Filter, number> = { new: st.newItems, due: st.due, wrong: st.wrong, flag: st.flagged, all: items.length }
  const main: Filter = asked && counts[asked] ? asked : nextFilter(st)
  const start = (filter: Filter) => go('/practice', { ...scope, filter, order, n: n || undefined })

  const asUnit = unitIsSet(book) && scope.test != null
  const pl = scope.part != null && !asUnit ? partLabel(book, scope.part) : ''
  const pn = scope.part != null && !asUnit ? partName(book, scope.part) : ''
  const title = !book ? (asked ? FILTER_NAMES[asked] : 'すべての問題')
    : pl || (scope.test != null ? unitTitle(book, scope.test) : shortTitle(book))
  const eyebrow = !book ? 'すべての本' : [shortTitle(book), pl && scope.test != null ? unitTitle(book, scope.test) : ''].filter(Boolean).join(' ・ ')
  const listening = items[0]?.section === 'listening'
  const shadowPart = items.find(i => i.section === 'listening' && i.audio.length && (isTalk(i) || i.part !== 1))?.part
  const list = showAll || items.length <= 16 ? items : items.slice(0, 12)

  const color = book ? coverColor(lib, book.id) : undefined
  const modes = MODES.filter(m => counts[m.f] > 0 && !(m.f === 'all' && counts.new === counts.all))
  const [pick, setPick] = useState<Filter>(main)
  const chosen: Filter = counts[pick] ? pick : main
  const mock = scope.book && scope.test != null && isMock(book)

  return (
    <>
      <Top title={title} color={color} crumbs={crumbsFor(lib, scope).slice(0, -1)} />
      <header className="set-head row" style={{ gap: 12, flexWrap: 'nowrap' }}>
        {color && <Spine color={color} size={1.35} />}
        <div className="grow">
          <h1 className="display" style={{ fontSize: 26 }}>{title}{pn && pn !== pl && <span className="faint" style={{ fontSize: 16, marginLeft: 8 }}>{pn}</span>}</h1>
          <div className="sub num">{eyebrow && `${eyebrow} ・ `}{items.length}セット ・ {st.total}問</div>
        </div>
      </header>

      <div className="card">
        <Bar st={st} />
        <div className="legend num">
          <span><i className="g" />正解 {st.ok}</span>
          <span><i className="o" />間違い {st.ng}</span>
          <span><i />未着手 {st.total - st.seen}</span>
        </div>
        {modes.length > 1 && (
          <div className="mode-pick">
            <div className="lbl">どれを解く？</div>
            <div className="seg wide" style={{ marginBottom: 0 }}>
              {modes.map(m => (
                <button key={m.f} className={chosen === m.f ? 'on' : ''} onClick={() => setPick(m.f)}>
                  {m.short} <span className="num">{counts[m.f]}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <button className="btn primary block big-btn" disabled={!counts[chosen]} onClick={() => start(chosen)}>
          <Icon name="play" size={16} />{st.seen === 0 ? 'はじめる' : CONTINUE[chosen]}
          <span style={{ opacity: .8, fontWeight: 600 }}>（{n ? Math.min(n, counts[chosen]) : counts[chosen]}セット）</span>
        </button>
        <details className="opts">
          <summary><Icon name="sheet" size={14} />並び順・セット数<span className="right">{order === 'book' ? '本の順' : 'ランダム'} ・ {n ? `${n}セット` : '全部'}</span></summary>
          <div className="opts-line">
            <div className="seg tight">
              <button className={order === 'book' ? 'on' : ''} onClick={() => setOrder('book')}>本の順</button>
              <button className={order === 'random' ? 'on' : ''} onClick={() => setOrder('random')}>ランダム</button>
            </div>
            <div className="seg tight">
              {[0, 5, 10, 20].map(x => <button key={x} className={n === x ? 'on' : ''} onClick={() => setN(x)}>{x ? `${x}` : '全部'}</button>)}
            </div>
          </div>
        </details>
      </div>

      {mock && (
        <>
          <a className="exam" href={href('/nonstop', { book: scope.book, test: scope.test, parts: scope.part != null ? String(scope.part) : undefined })}>
            <b><Icon name="clock" size={16} />本番モード{scope.part != null && pl ? `（${pl}）` : `（${unitTitle(book, scope.test!, false)} 全体）`}</b>
            <span>{listening ? '音声を止めずに通しで解く' : `${readingMinutes(book)}分タイマー`}・最後にまとめて採点</span>
          </a>
          {scope.part != null && (
            <a className="exam-more" href={href('/nonstop', { book: scope.book, test: scope.test })}>
              {unitTitle(book, scope.test!, false)} 全体を本番モードで解く<Icon name="chevR" size={13} />
            </a>
          )}
        </>
      )}
      {shadowPart != null && (
        <div className="quiet-links">
          <a href={href('/shadow', { book: scope.book, test: scope.test, part: shadowPart })}><Icon name="wave" size={15} />この範囲でシャドーイング</a>
        </div>
      )}

      <div className="section-head"><h2>問題</h2><span className="sub">{items.length}セット</span></div>
      <div className="card list">
        {list.map(i => (
          <a key={i.id} className="lrow q-row" href={href('/item', { id: i.id })}>
            <span className="grow">
              <b>{book && scope.part != null ? i.title.replace(/^(TEST|Day|Unit)\s*\d+\s+(Part\s*\d\s+)?/, '') : i.title}</b>
              <span className="dots">
                {i.questions.map(q => {
                  const s = lib.qs.get(qkey(i.id, q.no))
                  return <i key={q.no} className={!s?.seen ? '' : s.lastCorrect ? 'g' : 'o'} title={`Q${q.no}`} />
                })}
              </span>
            </span>
            {lib.notes.get(i.id)?.flagged && <Icon name="starFill" size={15} className="warn" />}
            <Icon name="chevR" size={16} className="faint" />
          </a>
        ))}
        {items.length > list.length && (
          <button className="lrow more" onClick={() => setShowAll(true)}>残り {items.length - list.length} セットを表示</button>
        )}
      </div>
    </>
  )
}
