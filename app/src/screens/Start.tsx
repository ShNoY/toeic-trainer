import { useState } from 'react'
import { Icon, type IconName } from '../components/Icons'
import { Bar } from '../components/SetViews'
import { inScope, type Library, type Scope } from '../lib/library'
import { isMock, isTalk, partLabel, partName, readingMinutes, shortTitle, unitIsSet, unitTitle } from '../lib/meta'
import { go, href, num } from '../lib/router'
import { nextFilter, stats } from '../lib/sets'
import { qkey } from '../lib/types'
import { FILTER_NAMES, Top, type Filter } from './Practice'

const MODES: { f: Filter; icon: IconName; name: string; desc: string; cls: string }[] = [
  { f: 'new', icon: 'play', name: '新しい問題', desc: 'まだ解いていないセットだけ', cls: 'b' },
  { f: 'due', icon: 'repeat', name: '今日の復習', desc: '翌日・3日・7日・21日の間隔で戻る', cls: 'g' },
  { f: 'wrong', icon: 'x', name: '間違えた問題', desc: '一度でも間違えたセット', cls: 'o' },
  { f: 'flag', icon: 'star', name: '苦手 ★', desc: '自分で登録したセット', cls: 'y' },
  { f: 'all', icon: 'book', name: 'すべて', desc: '解いたものも含めて全部', cls: 'v' },
]

const CONTINUE: Record<Filter, string> = { due: '復習する', new: '続ける', wrong: '間違いを解き直す', flag: '苦手を解く', all: 'もう一周する' }

/**
 * A set's own page, like a flashcard set: what is in it and how far along,
 * one big button that carries on, the study modes as rows that start at once,
 * and the questions themselves underneath.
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

  return (
    <>
      <Top title={title} />
      <header className="set-head">
        <div className="eyebrow" style={{ color: listening ? 'var(--listen)' : 'var(--read)' }}>{eyebrow}</div>
        <h1 className="display">{title}{pn && pn !== pl && <span className="faint" style={{ fontSize: 17, marginLeft: 8 }}>{pn}</span>}</h1>
        <div className="sub num">{items.length}セット ・ {st.total}問</div>
      </header>

      <div className="card">
        <Bar st={st} />
        <div className="legend num">
          <span><i className="g" />正解 {st.ok}</span>
          <span><i className="o" />間違い {st.ng}</span>
          <span><i />未着手 {st.total - st.seen}</span>
        </div>
        <button className="btn primary block big-btn" disabled={!counts[main]} onClick={() => start(main)}>
          <Icon name="play" size={16} />{st.seen === 0 ? 'はじめる' : CONTINUE[main]}
          <span style={{ opacity: .8, fontWeight: 600 }}>（{n ? Math.min(n, counts[main]) : counts[main]}セット）</span>
        </button>
        <div className="opts-line">
          <div className="seg tight">
            <button className={order === 'book' ? 'on' : ''} onClick={() => setOrder('book')}>本の順</button>
            <button className={order === 'random' ? 'on' : ''} onClick={() => setOrder('random')}>ランダム</button>
          </div>
          <div className="seg tight">
            {[0, 5, 10, 20].map(x => <button key={x} className={n === x ? 'on' : ''} onClick={() => setN(x)}>{x ? `${x}` : '全部'}</button>)}
          </div>
        </div>
      </div>

      <div className="section-head"><h2>学習モード</h2></div>
      <div className="card list">
        {MODES.map(m => (
          <button key={m.f} className="lrow" disabled={!counts[m.f]} onClick={() => start(m.f)}>
            <span className={`tile ${m.cls}`}><Icon name={m.icon} size={20} /></span>
            <span className="grow"><b>{m.name}</b><span className="meta">{m.desc}</span></span>
            <span className="count num">{counts[m.f]}<small>セット</small></span>
            <Icon name="chevR" size={16} className="faint" />
          </button>
        ))}
        {scope.book && scope.test != null && isMock(book) && (
          <a className="lrow" href={href('/nonstop', { book: scope.book, test: scope.test, parts: scope.part != null ? String(scope.part) : undefined })}>
            <span className="tile y"><Icon name="bolt" size={20} /></span>
            <span className="grow">
              <b>本番モード{scope.part != null && pl ? `（${pl}）` : ''}</b>
              <span className="meta">{listening ? '音声を止めずに通しで解く' : `${readingMinutes(book)}分タイマー`}・最後にまとめて採点</span>
            </span>
            <Icon name="chevR" size={16} className="faint" />
          </a>
        )}
        {scope.book && scope.test != null && scope.part != null && isMock(book) && (
          <a className="lrow" href={href('/nonstop', { book: scope.book, test: scope.test })}>
            <span className="tile y"><Icon name="bolt" size={20} /></span>
            <span className="grow"><b>本番モード（{unitTitle(book, scope.test, false)} 全体）</b><span className="meta">{listening ? '全パートを通しで' : `${readingMinutes(book)}分タイマー`}</span></span>
            <Icon name="chevR" size={16} className="faint" />
          </a>
        )}
        {shadowPart != null && (
          <a className="lrow" href={href('/shadow', { book: scope.book, test: scope.test, part: shadowPart })}>
            <span className="tile c"><Icon name="wave" size={20} /></span>
            <span className="grow"><b>シャドーイング</b><span className="meta">この範囲の音声でフレーズ練習</span></span>
            <Icon name="chevR" size={16} className="faint" />
          </a>
        )}
      </div>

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
