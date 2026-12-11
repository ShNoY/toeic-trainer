import { useState } from 'react'
import { Icon } from '../components/Icons'
import { PART_NAMES, inScope, scopeLabel, type Library, type Scope } from '../lib/library'
import { go, href, num } from '../lib/router'
import { FILTER_NAMES, selectItems, Top, type Filter } from './Practice'

/** Choose what to practise in a scope: which questions, in what order, how many. */
export function Start({ lib, params }: { lib: Library; params: URLSearchParams }) {
  const scope: Scope = { book: params.get('book') ?? undefined, test: num(params, 'test'), part: num(params, 'part') }
  const filters: Filter[] = ['new', 'due', 'wrong', 'flag', 'all']
  const counts = Object.fromEntries(filters.map(f => [f, selectItems(lib, scope, f).length])) as Record<Filter, number>
  // start on the asked-for filter, or the first one that has something to do
  const [filter, setFilter] = useState<Filter>(() => {
    const asked = params.get('filter') as Filter | null
    if (asked && counts[asked]) return asked
    return filters.find(f => counts[f]) ?? asked ?? 'new'
  })
  const [order, setOrder] = useState(params.get('order') ?? 'book')
  const [n, setN] = useState(0)
  const sample = lib.items.find(i => inScope(i, scope))
  const listening = sample?.section === 'listening'
  const book = lib.books.find(b => b.id === scope.book)

  return (
    <>
      <Top title={scopeLabel(lib, scope)} />
      <header style={{ padding: '6px 2px 16px' }}>
        <div className="eyebrow" style={{ color: listening ? 'var(--listen)' : 'var(--read)' }}>
          {book ? book.title.replace(/^TOEIC/, '') : 'すべての本'}{scope.test != null && ` ・ TEST ${scope.test}`}
        </div>
        <h1 className="display">
          {scope.part != null ? <>Part {scope.part}<span className="faint" style={{ fontSize: 18, marginLeft: 8 }}>{PART_NAMES[scope.part]}</span></>
            : scope.test != null ? `TEST ${scope.test}` : FILTER_NAMES[filter]}
        </h1>
      </header>

      <div className="card">
        <div className="field">
          <span className="lbl">出題</span>
          <div style={{ display: 'grid', gap: 6, width: '100%' }}>
            {filters.map(f => (
              <button key={f} className={`choice ${filter === f ? 'on' : ''}`} onClick={() => setFilter(f)} disabled={!counts[f]}>
                <span className="dot" />{FILTER_NAMES[f]}<span className="n">{counts[f]}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="row" style={{ gap: 18, alignItems: 'flex-start' }}>
          <div className="field">
            <span className="lbl">順番</span>
            <div className="seg">
              <button className={order === 'book' ? 'on' : ''} onClick={() => setOrder('book')}>本の順</button>
              <button className={order === 'random' ? 'on' : ''} onClick={() => setOrder('random')}>ランダム</button>
            </div>
          </div>
          <div className="field">
            <span className="lbl">セット数</span>
            <div className="seg">
              {[0, 5, 10, 20].map(x => <button key={x} className={n === x ? 'on' : ''} onClick={() => setN(x)}>{x || '全部'}</button>)}
            </div>
          </div>
        </div>
        <button className="btn primary block" style={{ minHeight: 52, fontSize: 16 }} disabled={!counts[filter]}
                onClick={() => go('/practice', { ...scope, filter, order, n: n || undefined })}>
          <Icon name="play" size={16} />開始 <span style={{ opacity: .8, fontWeight: 600 }}>（{n ? Math.min(n, counts[filter]) : counts[filter]}セット）</span>
        </button>
      </div>

      {scope.book && scope.test != null && (
        <div className="card">
          <div className="mode-card" style={{ marginBottom: 12 }}>
            <div className="mi y"><Icon name="bolt" size={22} /></div>
            <div className="grow">
              <h3>本番モード</h3>
              <div className="sub">{listening ? '音声は止まらずに最後まで流れます。' : '75分タイマー。'}最後にまとめて採点します。</div>
            </div>
          </div>
          <div className="row">
            <a className="btn small" href={href('/nonstop', { book: scope.book, test: scope.test })}>TEST{scope.test} 全体</a>
            {listening && <>
              <a className="btn small" href={href('/nonstop', { book: scope.book, test: scope.test, parts: '12' })}>Part 1–2</a>
              <a className="btn small" href={href('/nonstop', { book: scope.book, test: scope.test, parts: '34' })}>Part 3–4</a>
            </>}
            {scope.part != null && (
              <a className="btn small" href={href('/nonstop', { book: scope.book, test: scope.test, parts: String(scope.part) })}>Part {scope.part} だけ</a>
            )}
          </div>
        </div>
      )}

      {listening && (scope.part == null || scope.part >= 2) && (
        <a className="card mode-card" href={href('/shadow', { test: scope.test, part: scope.part ?? 3 })}>
          <div className="mi c"><Icon name="wave" size={22} /></div>
          <div className="grow"><h3>シャドーイング</h3><div className="sub">この範囲の音声でフレーズ練習</div></div>
          <Icon name="chevR" size={18} className="faint" />
        </a>
      )}
    </>
  )
}
