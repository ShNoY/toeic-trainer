import { useState } from 'react'
import { Icon } from '../components/Icons'
import { SetRow } from '../components/SetViews'
import { type Library as Lib } from '../lib/library'
import { partLabel, partName, shortTitle, unitIsSet, unitTitle } from '../lib/meta'
import { href } from '../lib/router'
import { allSets, stats } from '../lib/sets'

/**
 * Every set on one page, filtered by chips instead of nested screens: pick a
 * book and/or a part and the list narrows in place. Reviews, ★ and mistakes
 * across all books sit on top as ready-made sets.
 */
export function Library({ lib, params }: { lib: Lib; params: URLSearchParams }) {
  const [book, setBook] = useState(params.get('book') ?? '')
  const [part, setPart] = useState<number | null>(null)
  const sets = allSets(lib).filter(s => !book || s.book.id === book)
  const parts = [...new Set(sets.map(s => s.part))].sort((a, b) => a - b)
  const shown = sets.filter(s => part == null || s.part === part)
  const all = stats(lib, lib.items)
  const b0 = lib.books.find(b => b.id === book) ?? sets[0]?.book

  const smart = [
    { f: 'due', icon: 'repeat' as const, name: '今日の復習', n: all.due, cls: 'b' },
    { f: 'wrong', icon: 'x' as const, name: '間違えた問題', n: all.wrong, cls: 'o' },
    { f: 'flag', icon: 'star' as const, name: '苦手 ★', n: all.flagged, cls: 'y' },
  ]

  return (
    <>
      <header className="hero-head">
        <h1 className="display">ライブラリ</h1>
      </header>

      <div className="card list">
        {smart.map(s => (
          <a key={s.f} className="lrow" href={href('/start', { filter: s.f })} aria-disabled={!s.n}>
            <span className={`tile ${s.cls}`}><Icon name={s.icon} size={20} /></span>
            <span className="grow"><b>{s.name}</b><span className="meta">すべての本から</span></span>
            <span className="count num">{s.n}<small>セット</small></span>
            <Icon name="chevR" size={16} className="faint" />
          </a>
        ))}
        <a className="lrow" href="#/shadow">
          <span className="tile c"><Icon name="wave" size={20} /></span>
          <span className="grow"><b>シャドーイング</b><span className="meta">音声をフレーズごとに練習</span></span>
          <Icon name="chevR" size={16} className="faint" />
        </a>
      </div>

      {lib.books.length > 1 && (
        <div className="chips">
          <button className={!book ? 'on' : ''} onClick={() => { setBook(''); setPart(null) }}>すべての本</button>
          {lib.books.map(b => (
            <button key={b.id} className={book === b.id ? 'on' : ''} onClick={() => { setBook(b.id); setPart(null) }}>{shortTitle(b)}</button>
          ))}
        </div>
      )}
      {parts.length > 1 && (
        <div className="chips">
          <button className={part == null ? 'on' : ''} onClick={() => setPart(null)}>すべて</button>
          {parts.map(p => <button key={p} className={part === p ? 'on' : ''} onClick={() => setPart(p)}>{partLabel(b0, p) || '問題'}</button>)}
        </div>
      )}

      {lib.books.filter(b => !book || b.id === book).map(b => {
        const mine = shown.filter(s => s.book.id === b.id)
        if (!mine.length) return null
        const units = [...new Set(mine.map(s => s.test))]
        if (unitIsSet(b)) return (
          <section key={b.id}>
            {!book && <div className="section-head"><h2>{shortTitle(b)}</h2></div>}
            <div className="card list">
              {mine.map(s => {
                const sst = stats(lib, s.items)
                return <SetRow key={s.key} set={s} st={sst} title={unitTitle(b, s.test)}
                               meta={`${partName(b, s.part) ? `${partName(b, s.part)} ・ ` : ''}${s.items.length}セット ・ ${sst.total}問`} />
              })}
            </div>
          </section>
        )
        return (
          <section key={b.id}>
            {!book && <div className="section-head"><h2>{shortTitle(b)}</h2></div>}
            {units.map(t => {
              const st = stats(lib, lib.items.filter(i => i.book === b.id && i.test === t))
              return (
                <div className="card list" key={t}>
                  <a className="unit-row" href={href('/start', { book: b.id, test: t })}>
                    <b>{unitTitle(b, t)}</b>
                    <span className="sub num">{st.seen}/{st.total}問</span>
                    <Icon name="chevR" size={15} className="faint" />
                  </a>
                  {mine.filter(s => s.test === t).map(s => {
                    const sst = stats(lib, s.items)
                    const pn = partName(b, s.part)
                    const pl = partLabel(b, s.part)
                    return <SetRow key={s.key} set={s} st={sst} title={pl || unitTitle(b, t)}
                                   meta={`${pn && pn !== pl ? `${pn} ・ ` : ''}${s.items.length}セット ・ ${sst.total}問`} />
                  })}
                </div>
              )
            })}
          </section>
        )
      })}
      {!shown.length && <div className="empty">該当するセットがありません。</div>}
    </>
  )
}
