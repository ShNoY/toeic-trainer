import { useState } from 'react'
import { Icon } from '../components/Icons'
import { Bar, Cover } from '../components/SetViews'
import { type Library as Lib } from '../lib/library'
import { isMock, isShadowable, partLabel, partName, unitIsSet, unitTitle } from '../lib/meta'
import { go, href } from '../lib/router'
import { allSets, bookPlan, nextFilter, scopeOf, setTitle, stats, type SetStats } from '../lib/sets'
import { sectionName, shelfOf, shelves, type Shelf } from '../lib/shelf'
import type { Book } from '../lib/types'

/**
 * 本棚: every book as a cover. Tapping one opens it (?book=), where its
 * TESTs or Units are listed in the book's own colour.
 */
export function Library({ lib, params }: { lib: Lib; params: URLSearchParams }) {
  const shelf = shelfOf(lib, params.get('book'))
  if (shelf) return <BookPage lib={lib} shelf={shelf} open={params.get('book') ?? shelf.id} />

  const all = stats(lib, lib.items)
  const cross = [
    { f: 'due', icon: 'repeat' as const, name: '今日の復習', n: all.due },
    { f: 'wrong', icon: 'x' as const, name: '間違えた問題', n: all.wrong },
    { f: 'flag', icon: 'star' as const, name: '苦手 ★', n: all.flagged },
  ].filter(c => c.n > 0)
  const canShadow = lib.items.some(isShadowable)

  return (
    <>
      <header className="hero-head">
        <h1 className="display">本棚</h1>
        <div className="sub">{shelves(lib).length}冊</div>
      </header>
      <div className="shelf">
        {shelves(lib).map(s => <ShelfCover key={s.id} lib={lib} shelf={s} />)}
        <a href="#/import"><span className="cover add"><Icon name="plus" size={20} />本を追加</span></a>
      </div>
      {(cross.length > 0 || canShadow) && <>
        <div className="group-head"><h2>本をまたいで練習</h2></div>
        <div className="quiet-links">
          {cross.map(c => (
            <a key={c.f} href={href('/start', { filter: c.f })}><Icon name={c.icon} size={15} />{c.name}<span className="n num">{c.n}</span><small>セット</small></a>
          ))}
          {canShadow && <a href="#/shadow"><Icon name="wave" size={15} />シャドーイング</a>}
        </div>
      </>}
    </>
  )
}

const kindOf = (s: Shelf) => s.books.map(b => (isMock(b) ? `模試${b.tests.length}回` : `${b.unitLabel ?? 'ドリル'}${b.tests.length}`)).join(' + ')

export function ShelfCover({ lib, shelf, small }: { lib: Lib; shelf: Shelf; small?: boolean }) {
  const st = stats(lib, lib.items.filter(i => shelf.books.some(b => b.id === i.book)))
  const foot = st.seen === 0 ? '未着手' : `${Math.round((st.seen / (st.total || 1)) * 100)}%${st.due ? ` ・ 復習 ${st.due}` : ''}`
  return (
    <a href={href('/library', { book: shelf.id })} aria-label={shelf.title}>
      <Cover color={shelf.color} title={shelf.title} kind={small ? undefined : kindOf(shelf)}
             foot={small ? undefined : foot} pct={st.seen / (st.total || 1)} small={small} />
    </a>
  )
}

function status(st: SetStats) {
  if (st.due) return <span className="pill due">復習 {st.due}</span>
  if (st.seen === 0) return <span className="pill">未着手</span>
  if (st.seen === st.total) return <span className="pill done"><Icon name="check" size={12} />一周</span>
  return <span className="pill num">{Math.round((st.seen / st.total) * 100)}%</span>
}

/** One book opened: its colour on top, its sections as a switch, its TESTs or Units below. */
function BookPage({ lib, shelf, open }: { lib: Lib; shelf: Shelf; open: string }) {
  const [cur, setCur] = useState(open)
  const book = shelf.books.find(b => b.id === cur) ?? shelf.books[0]
  const st = stats(lib, lib.items.filter(i => shelf.books.some(b => b.id === i.book)))
  const mine = stats(lib, lib.items.filter(i => i.book === book.id))
  const plan = bookPlan(lib, book)
  const nextKey = plan.next?.set.key
  return (
    <>
      <header className="book-head" style={{ background: shelf.color }}>
        <a className="backlink" href="#/library"><Icon name="chevL" size={15} />本棚</a>
        <h1>{shelf.title}</h1>
        <div className="sub num">
          {shelf.books.map(b => `${sectionName(shelf, b)} ${lib.items.filter(i => i.book === b.id).length}セット`).join(' ・ ')}
          {' ・ '}{st.seen === 0 ? '未着手' : `${st.seen}/${st.total}問 解答済み`}
        </div>
        <span className="cbar"><i style={{ width: `${(st.seen / (st.total || 1)) * 100}%` }} /></span>
      </header>

      {shelf.books.length > 1 && (
        <div className="seg wide">
          {shelf.books.map(b => (
            <button key={b.id} className={b.id === book.id ? 'on' : ''}
                    onClick={() => { setCur(b.id); history.replaceState(null, '', href('/library', { book: b.id })) }}>
              {sectionName(shelf, b)}{!isMock(b) && '（練習）'}
            </button>
          ))}
        </div>
      )}

      {mine.due > 0 && (
        <div className="card list">
          <a className="lrow" href={href('/start', { book: book.id, filter: 'due' })}>
            <span className="tile b"><Icon name="repeat" size={20} /></span>
            <span className="grow"><b>この本の復習</b><span className="meta">間違えた問題が戻ってきています</span></span>
            <span className="count num">{mine.due}<small>セット</small></span>
            <Icon name="chevR" size={16} className="faint" />
          </a>
        </div>
      )}

      {plan.next ? (
        <div className="next-up" style={{ borderColor: shelf.color }}>
          <div className="row" style={{ gap: 10, flexWrap: 'nowrap' }}>
            <span className="grow">
              <span className="eyebrow" style={{ color: shelf.color }}>次はここ</span>
              <b>{setTitle(plan.next.set)}</b>
              <span className="meta num">
                {plan.unit} {plan.done}/{plan.total} 完了 ・ {plan.next.st.seen === 0 ? `${plan.next.st.total}問` : `${plan.next.st.seen}/${plan.next.st.total}問 解答済み`}
              </span>
            </span>
          </div>
          <button className="btn block" style={{ background: shelf.color, borderColor: shelf.color, color: '#fff', marginTop: 10 }}
                  onClick={() => go('/practice', { ...scopeOf(plan.next!.set), filter: nextFilter(plan.next!.st) })}>
            <Icon name="play" size={15} />{plan.next.st.seen === 0 ? 'はじめる' : '続ける'}
          </button>
        </div>
      ) : (
        <div className="next-up done"><b><Icon name="check" size={16} />{plan.unit} {plan.total}/{plan.total} 一周しました</b><span className="meta">間違えた問題は復習で戻ってきます</span></div>
      )}

      {unitIsSet(book) ? <UnitList lib={lib} book={book} nextKey={nextKey} /> : <TestList lib={lib} book={book} nextKey={nextKey} />}

      {lib.items.some(i => i.book === book.id && isShadowable(i)) && (
        <div className="quiet-links" style={{ marginTop: 14 }}>
          <a href={href('/shadow', { book: book.id })}><Icon name="wave" size={15} />この本でシャドーイング</a>
        </div>
      )}
    </>
  )
}

/** Units that are sets in themselves (Unit 1 店員と客の会話), grouped by part. */
function UnitList({ lib, book, nextKey }: { lib: Lib; book: Book; nextKey?: string }) {
  const sets = allSets(lib).filter(s => s.book.id === book.id)
  const parts = [...new Set(sets.map(s => s.part))]
  return <>
    {parts.map(p => (
      <section key={p}>
        {parts.length > 1 && <div className="group-head"><h2>{[partLabel(book, p), partName(book, p)].filter(Boolean).join(' ・ ')}</h2></div>}
        <div className="card list">
          {sets.filter(s => s.part === p).map(s => {
            const sst = stats(lib, s.items)
            return (
              <a key={s.key} className={`lrow ${s.key === nextKey ? 'is-next' : ''}`} href={href('/start', { book: book.id, test: s.test, part: s.part })}>
                <span className="grow">
                  <b>{unitTitle(book, s.test)}</b>
                  <span className="meta">{s.items.length}セット ・ {sst.total}問</span>
                  {sst.seen > 0 && <Bar st={sst} thin />}
                </span>
                {s.key === nextKey ? <span className="pill upnext">次はここ</span> : status(sst)}
                <Icon name="chevR" size={16} className="faint" />
              </a>
            )
          })}
        </div>
      </section>
    ))}
  </>
}

/** A mock book: each TEST with its parts underneath. */
function TestList({ lib, book, nextKey }: { lib: Lib; book: Book; nextKey?: string }) {
  const sets = allSets(lib).filter(s => s.book.id === book.id)
  const tests = [...new Set(sets.map(s => s.test))]
  return <>
    {tests.map(t => {
      const tsets = sets.filter(s => s.test === t)
      const tst = stats(lib, tsets.flatMap(s => s.items))
      return (
        <section key={t}>
          <div className="group-head">
            <h2>{unitTitle(book, t)}</h2>
            <a className="num" href={href('/start', { book: book.id, test: t })}>{tst.seen}/{tst.total}問 ・ 全体</a>
          </div>
          <div className="card list">
            {tsets.map(s => {
              const sst = stats(lib, s.items)
              const pl = partLabel(book, s.part), pn = partName(book, s.part)
              return (
                <a key={s.key} className={`lrow ${s.key === nextKey ? 'is-next' : ''}`} href={href('/start', { book: book.id, test: t, part: s.part })}>
                  <span className="grow">
                    <b>{pl || unitTitle(book, t)}{pn && pn !== pl && <span className="pn">{pn}</span>}</b>
                    <span className="meta">{s.items.length}セット ・ {sst.total}問</span>
                    {sst.seen > 0 && <Bar st={sst} thin />}
                  </span>
                  {s.key === nextKey ? <span className="pill upnext">次はここ</span> : status(sst)}
                  <Icon name="chevR" size={16} className="faint" />
                </a>
              )
            })}
          </div>
        </section>
      )
    })}
  </>
}
