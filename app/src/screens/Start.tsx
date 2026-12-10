import { useState } from 'react'
import { PART_NAMES, inScope, scopeLabel, type Library, type Scope } from '../lib/library'
import { go, href, num } from '../lib/router'
import { FILTER_NAMES, selectItems, Top, type Filter } from './Practice'

/** Choose what to practise in a scope: which questions, in what order, how many. */
export function Start({ lib, params }: { lib: Library; params: URLSearchParams }) {
  const scope: Scope = { book: params.get('book') ?? undefined, test: num(params, 'test'), part: num(params, 'part') }
  const [filter, setFilter] = useState<Filter>((params.get('filter') as Filter) ?? 'new')
  const [order, setOrder] = useState(params.get('order') ?? 'book')
  const [n, setN] = useState(0)

  const filters: Filter[] = ['new', 'all', 'wrong', 'flag', 'due']
  const counts = Object.fromEntries(filters.map(f => [f, selectItems(lib, scope, f).length])) as Record<Filter, number>
  const sample = lib.items.find(i => inScope(i, scope))
  const listening = sample?.section === 'listening'

  return (
    <>
      <Top title={scopeLabel(lib, scope)} />
      <div className="card">
        <h2>練習</h2>
        {scope.part != null && <p className="sub" style={{ marginTop: 0 }}>Part {scope.part} {PART_NAMES[scope.part]}</p>}
        <div style={{ display: 'grid', gap: 6, marginBottom: 12 }}>
          {filters.map(f => (
            <button key={f} className={`opt ${filter === f ? 'sel' : ''}`} onClick={() => setFilter(f)}
                    disabled={!counts[f]}>
              <span className="grow">{FILTER_NAMES[f]}</span>
              <span className="chip">{counts[f]}</span>
            </button>
          ))}
        </div>
        <div className="row" style={{ marginBottom: 10 }}>
          <span className="sub">順番</span>
          <div className="seg">
            <button className={order === 'book' ? 'on' : ''} onClick={() => setOrder('book')}>本の順</button>
            <button className={order === 'random' ? 'on' : ''} onClick={() => setOrder('random')}>ランダム</button>
          </div>
          <span className="sub">数</span>
          <div className="seg">
            {[0, 5, 10, 20].map(x => <button key={x} className={n === x ? 'on' : ''} onClick={() => setN(x)}>{x || '全部'}</button>)}
          </div>
        </div>
        <button className="btn primary block" disabled={!counts[filter]}
                onClick={() => go('/practice', { ...scope, filter, order, n: n || undefined })}>
          開始（{n ? Math.min(n, counts[filter]) : counts[filter]}セット）
        </button>
      </div>

      {listening && (scope.part == null || scope.part >= 2) && (
        <div className="card">
          <h2>シャドーイング</h2>
          <a className="btn block" href={href('/shadow', { test: scope.test, part: scope.part ?? 3 })}>この範囲でシャドーイング</a>
        </div>
      )}

      {scope.book && scope.test != null && (
        <div className="card">
          <h2>本番モード</h2>
          <p className="sub" style={{ marginTop: 0 }}>
            {listening ? '止まらずに最後まで流れます。' : '75分タイマー。'}最後にまとめて採点します。
          </p>
          <div className="row">
            <a className="btn" href={href('/nonstop', { book: scope.book, test: scope.test })}>TEST{scope.test} 全体</a>
            {listening && <>
              <a className="btn" href={href('/nonstop', { book: scope.book, test: scope.test, parts: '12' })}>Part 1–2</a>
              <a className="btn" href={href('/nonstop', { book: scope.book, test: scope.test, parts: '34' })}>Part 3–4</a>
            </>}
            {scope.part != null && (
              <a className="btn" href={href('/nonstop', { book: scope.book, test: scope.test, parts: String(scope.part) })}>Part {scope.part} だけ</a>
            )}
          </div>
        </div>
      )}
    </>
  )
}
