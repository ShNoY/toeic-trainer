import { useEffect, useRef, useState } from 'react'
import { href } from '../lib/router'
import { setSub, setTitle, type SetStats, type StudySet } from '../lib/sets'
import { Icon } from './Icons'

/** Green = right on the latest answer, orange = still wrong, the rest untouched. */
export function Bar({ st, thin }: { st: SetStats; thin?: boolean }) {
  const t = st.total || 1
  return (
    <div className={`bar ${thin ? 'thin' : ''}`}>
      <i className="g" style={{ width: `${(st.ok / t) * 100}%` }} />
      <i className="o" style={{ width: `${(st.ng / t) * 100}%` }} />
    </div>
  )
}

export function Tile({ listening, size = 44 }: { listening: boolean; size?: number }) {
  return (
    <span className={`tile ${listening ? 'l' : 'r'}`} style={{ width: size, height: size }}>
      <Icon name={listening ? 'headphones' : 'book'} size={Math.round(size * 0.46)} />
    </span>
  )
}

/** A set as one row: tile, title, what is in it, how far along. */
export function SetRow({ set, st, title, meta }: { set: StudySet; st: SetStats; title?: string; meta?: string }) {
  return (
    <a className="lrow" href={href('/start', { book: set.book.id, test: set.test, part: set.part })}>
      <Tile listening={set.book.section === 'listening'} />
      <span className="grow">
        <b>{title ?? setTitle(set)}</b>
        <span className="meta">{meta ?? `${setSub(set)} ・ ${st.total}問`}</span>
        {st.seen > 0 && <Bar st={st} thin />}
      </span>
      {st.due > 0 && <span className="pill due">復習 {st.due}</span>}
      {st.due === 0 && st.newItems === set.items.length && <span className="pill">未着手</span>}
    </a>
  )
}

/**
 * Cards in a row that swipe on a phone. A mouse can't swipe, so there are
 * also arrows and page dots underneath; the arrows hide on touch screens.
 */
export function Carousel({ children }: { children: React.ReactNode[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(0)
  const n = children.length
  const cards = () => [...(ref.current?.children ?? [])].filter(c => c.classList.contains('jump')) as HTMLElement[]
  const goTo = (i: number) => {
    const el = ref.current, c = cards()[Math.max(0, Math.min(n - 1, i))]
    if (el && c) el.scrollTo({ left: c.offsetLeft - el.offsetLeft - 16, behavior: 'smooth' })
  }
  const onScroll = () => {
    const el = ref.current
    if (!el) return
    const cs = cards()
    // the card whose left edge is nearest the track's left padding
    let best = 0, d = Infinity
    cs.forEach((c, i) => { const x = Math.abs(c.offsetLeft - el.offsetLeft - 16 - el.scrollLeft); if (x < d) { d = x; best = i } })
    // at the far right the last card may never reach the left edge
    if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 4) best = cs.length - 1
    setAt(best)
  }
  useEffect(onScroll, [n])
  return (
    <>
      <div className="carousel" ref={ref} onScroll={onScroll}>{children}</div>
      {n > 1 && (
        <div className="pager">
          <button className="arrow" aria-label="前へ" disabled={at === 0} onClick={() => goTo(at - 1)}><Icon name="chevL" size={18} /></button>
          <div className="pdots">
            {children.map((_, i) => <button key={i} aria-label={`${i + 1}枚目`} className={i === at ? 'on' : ''} onClick={() => goTo(i)} />)}
          </div>
          <button className="arrow" aria-label="次へ" disabled={at === n - 1} onClick={() => goTo(at + 1)}><Icon name="chevR" size={18} /></button>
        </div>
      )}
    </>
  )
}

/** A book's cover: its shelf colour, a spine line, title and how far along. */
export function Cover({ color, title, kind, foot, pct, small }: {
  color: string; title: string; kind?: string; foot?: string; pct?: number; small?: boolean
}) {
  return (
    <span className={`cover ${small ? 'small' : ''}`} style={{ background: color }}>
      <span>
        {kind && <span className="kind">{kind}</span>}
        <b>{title}</b>
      </span>
      <span>
        {foot && <span className="foot num">{foot}</span>}
        {pct != null && <span className="cbar"><i style={{ width: `${Math.round(pct * 100)}%` }} /></span>}
      </span>
    </span>
  )
}

/** A thumbnail cover beside a title, so a row says which book it is from. */
export const Spine = ({ color, size = 1 }: { color: string; size?: number }) =>
  <span className="spine" style={{ background: color, width: 24 * size, height: 34 * size }} />

export interface Crumb { label: string; href?: string }

/** where you are: 本棚 › 音声速解 › TEST 2 › Part 3 */
export function Crumbs({ items, color }: { items: Crumb[]; color?: string }) {
  return (
    <nav className="crumbs" aria-label="現在地">
      {items.map((c, i) => (
        <span key={i}>
          {i > 0 && <Icon name="chevR" size={11} className="faint" />}
          {c.href && i < items.length - 1
            ? <a href={c.href} style={i === 1 && color ? { color } : undefined}>{c.label}</a>
            : <b>{c.label}</b>}
        </span>
      ))}
    </nav>
  )
}
