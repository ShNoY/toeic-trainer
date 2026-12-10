// Loads the whole library into memory once. 515 items and their state are a
// few hundred KB; holding them is far simpler than querying per screen.
import { useCallback, useEffect, useState } from 'react'
import { allBooks, allItems, allNotes, allQState } from './db'
import type { Book, Item, ItemNote, QState } from './types'

export interface Library {
  books: Book[]
  items: Item[]
  byId: Map<string, Item>
  qs: Map<string, QState>
  notes: Map<string, ItemNote>
}

export function useLibrary() {
  const [lib, setLib] = useState<Library | null>(null)
  const reload = useCallback(async () => {
    const [books, items, qs, notes] = await Promise.all([allBooks(), allItems(), allQState(), allNotes()])
    books.sort((a, b) => a.section.localeCompare(b.section) || a.title.localeCompare(b.title))
    setLib({ books, items, byId: new Map(items.map(i => [i.id, i])), qs, notes })
  }, [])
  useEffect(() => { void reload() }, [reload])
  return { lib, reload }
}

export interface Scope {
  book?: string
  test?: number
  part?: number
}

export function inScope(i: Item, s: Scope) {
  return (!s.book || i.book === s.book) && (s.test == null || i.test === s.test) &&
    (s.part == null || i.part === s.part)
}

export function scopeLabel(lib: Library, s: Scope) {
  const b = lib.books.find(x => x.id === s.book)
  return [b?.title ?? 'すべて', s.test != null ? `TEST${s.test}` : '', s.part != null ? `Part ${s.part}` : '']
    .filter(Boolean).join(' / ')
}

export const PART_NAMES: Record<number, string> = {
  1: '写真描写', 2: '応答', 3: '会話', 4: '説明文', 5: '短文穴埋め', 6: '長文穴埋め', 7: '読解',
}
