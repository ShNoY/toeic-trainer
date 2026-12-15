// A "set" is what the user picks to study: one unit's part (TEST 1 Part 3,
// Day 4). Home, Library and the set page all work from this flat list, so
// any set is one tap from Home or Library instead of book → TEST → Part.
import type { Library, Scope } from './library'
import { isNew, isDue, everWrong, endOfToday } from './srs'
import { qkey, type Book, type Item } from './types'
import { isShadowable, partLabel, partName, shortTitle, unitIsSet, unitLabel, unitTitle } from './meta'
import type { Filter } from '../screens/Practice'

export interface StudySet {
  key: string
  book: Book
  test: number
  part: number
  items: Item[]
}

export interface SetStats {
  total: number
  seen: number
  ok: number
  ng: number
  newItems: number
  due: number
  wrong: number
  flagged: number
  /** epoch ms of the latest answer in the set; 0 = never studied */
  lastAt: number
}

export function allSets(lib: Library): StudySet[] {
  const out: StudySet[] = []
  for (const b of lib.books) for (const t of b.tests) for (const p of t.parts) {
    const items = lib.items.filter(i => i.book === b.id && i.test === t.test && i.part === p)
    if (items.length) out.push({ key: `${b.id}|${t.test}|${p}`, book: b, test: t.test, part: p, items })
  }
  return out
}

export function stats(lib: Library, items: Item[]): SetStats {
  const s: SetStats = { total: 0, seen: 0, ok: 0, ng: 0, newItems: 0, due: 0, wrong: 0, flagged: 0, lastAt: 0 }
  for (const i of items) {
    for (const q of i.questions) {
      s.total++
      const st = lib.qs.get(qkey(i.id, q.no))
      if (st?.seen) {
        s.seen++
        if (st.lastCorrect) s.ok++; else s.ng++
        if (st.lastAt > s.lastAt) s.lastAt = st.lastAt
      }
    }
    if (isNew(i, lib.qs)) s.newItems++
    if (isDue(i, lib.qs)) s.due++
    if (everWrong(i, lib.qs)) s.wrong++
    if (lib.notes.get(i.id)?.flagged) s.flagged++
  }
  return s
}

/** What 続ける should do: reviews first, then new sets, then mistakes, then everything again. */
export function nextFilter(s: SetStats): Filter {
  return s.due ? 'due' : s.newItems ? 'new' : s.wrong ? 'wrong' : 'all'
}

export const scopeOf = (s: StudySet): Scope => ({ book: s.book.id, test: s.test, part: s.part })

/** 'TEST 1 ・ Part 3' / 'Day 3 依頼・提案' */
export function setTitle(s: StudySet) {
  const pl = partLabel(s.book, s.part)
  if (unitIsSet(s.book)) return unitTitle(s.book, s.test)
  return pl && s.book.tests.length > 1 ? `${unitTitle(s.book, s.test)} ・ ${pl}` : pl || unitTitle(s.book, s.test)
}

/** the line under a set's title: '会話 ・ 精選模試リスニング3' */
export function setSub(s: StudySet) {
  const pn = partName(s.book, s.part)
  return [unitIsSet(s.book) || pn !== partLabel(s.book, s.part) ? pn : '', shortTitle(s.book)].filter(Boolean).join(' ・ ')
}

/** Sets with any answer, most recent first. */
export function recentSets(lib: Library, limit = 8) {
  return allSets(lib)
    .map(s => ({ set: s, st: stats(lib, s.items) }))
    .filter(x => x.st.lastAt > 0)
    .sort((a, b) => b.st.lastAt - a.st.lastAt)
    .slice(0, limit)
}

export interface BookProgress {
  /** every question in the book, and how its latest answer went */
  learn: SetStats
  /** questions ever missed, split into still in review and out of it (4 right in a row) */
  review: { missed: number; reviewing: number; graduated: number; dueToday: number }
  /** shadowable items by self-rating level 0–3; empty for books with no audio */
  shadow: number[]
}

export function bookProgress(lib: Library, book: Book, now = Date.now()): BookProgress {
  const items = lib.items.filter(i => i.book === book.id)
  const review = { missed: 0, reviewing: 0, graduated: 0, dueToday: 0 }
  const limit = endOfToday(now)
  for (const i of items) for (const q of i.questions) {
    const st = lib.qs.get(qkey(i.id, q.no))
    if (!st?.wrong) continue
    review.missed++
    if (st.due == null) review.graduated++
    else { review.reviewing++; if (st.due <= limit) review.dueToday++ }
  }
  const sh = items.filter(isShadowable)
  const shadow = sh.length ? [0, 0, 0, 0] : []
  for (const i of sh) shadow[Math.min(3, Math.max(0, lib.notes.get(i.id)?.shadow ?? 0))]++
  return { learn: stats(lib, items), review, shadow }
}

export interface BookPlan {
  /** TESTs or Units with every question answered at least once */
  done: number
  total: number
  /** 'TEST' or 'Unit' as the book counts them */
  unit: string
  /** where to carry on: a set half done, else the first not started; none once all are done */
  next?: { set: StudySet; st: SetStats }
}

/** How far through a book you are, counted in its own TESTs or Units, and what comes next. */
export function bookPlan(lib: Library, book: Book): BookPlan {
  const sets = allSets(lib).filter(s => s.book.id === book.id).map(set => ({ set, st: stats(lib, set.items) }))
  const units = [...new Set(sets.map(s => s.set.test))]
  const done = units.filter(t => sets.filter(s => s.set.test === t).every(s => s.st.seen === s.st.total)).length
  const next = sets.find(s => s.st.seen > 0 && s.st.seen < s.st.total) ?? sets.find(s => s.st.seen === 0)
  return { done, total: units.length, unit: unitLabel(book), next }
}
