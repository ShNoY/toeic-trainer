// How books sit on the shelf. A pack may ship one physical book as several
// app books (公式 Part3&4音声速解 and 公式 Part3&4音声速解 Unit): a book whose
// title is another's plus a word is shelved inside it as a second section,
// so the user sees one cover and switches between テスト and Unit inside.
// Each shelf gets a cover colour, kept the same everywhere it appears so the
// colour alone says which book you are in.
import type { Library, Scope } from './library'
import { isMock, partLabel, unitIsSet, unitLabel, unitTitle } from './meta'
import { href } from './router'
import type { Book } from './types'

export interface Shelf {
  /** the first book's id; any of its books' ids also finds it */
  id: string
  title: string
  color: string
  books: Book[]
}

// dark enough for white text on top
// far apart in hue, in the order books are handed them
const COVERS = ['#0F6E56', '#534AB7', '#993C1D', '#185FA5', '#993556', '#854F0B', '#3B6D11']

const short = (t: string) => t.replace(/^TOEIC\s*/, '')

const cache = new WeakMap<Book[], Shelf[]>()

export function shelves(lib: Pick<Library, 'books'>): Shelf[] {
  const hit = cache.get(lib.books)
  if (hit) return hit
  const out: Shelf[] = []
  // shortest titles first, so a base book exists before its add-ons look for it
  const byLen = [...lib.books].sort((a, b) => a.title.length - b.title.length)
  for (const b of byLen) {
    const home = out.find(s => b.title.startsWith(`${s.books[0].title} `))
    if (home) home.books.push(b)
    else out.push({ id: b.id, title: short(b.title), color: '', books: [b] })
  }
  // back to the library's own order
  const pos = (s: Shelf) => Math.min(...s.books.map(b => lib.books.indexOf(b)))
  out.sort((a, b) => pos(a) - pos(b))
  // by place on the shelf, so neighbours never share a colour; a new book goes on the end
  out.forEach((s, i) => { s.color = COVERS[i % COVERS.length] })
  cache.set(lib.books, out)
  return out
}

export function shelfOf(lib: Pick<Library, 'books'>, bookId: string | undefined | null): Shelf | undefined {
  return bookId ? shelves(lib).find(s => s.books.some(b => b.id === bookId)) : undefined
}

export const coverColor = (lib: Pick<Library, 'books'>, bookId: string | undefined | null) =>
  shelfOf(lib, bookId)?.color ?? '#5F5E5A'

/** a book's name inside its shelf: 'Unit' for the add-on, 'テスト' or 'Day' for the base */
export function sectionName(shelf: Shelf, b: Book) {
  const rest = b.title.slice(shelf.books[0].title.length).trim()
  if (rest) return rest
  return isMock(b) ? 'テスト' : unitLabel(b)
}

/** a shelf's name with its section when it has several: '公式TOEIC Part3&4音声速解 Unit' */
export function bookName(lib: Pick<Library, 'books'>, b: Book) {
  const sh = shelfOf(lib, b.id)
  return sh && sh.books.length > 1 ? `${sh.title}（${sectionName(sh, b)}）` : short(b.title)
}

/** 本棚 › 音声速解（テスト） › TEST 2 › Part 3, each step a link back up */
export function crumbsFor(lib: Pick<Library, 'books'>, scope: Scope) {
  const b = lib.books.find(x => x.id === scope.book)
  if (!b) return [{ label: 'ホーム', href: '#/' }]
  const out = [{ label: '本棚', href: '#/library' }, { label: bookName(lib, b), href: href('/library', { book: b.id }) }]
  if (scope.test != null) {
    const asSet = unitIsSet(b)
    out.push({ label: unitTitle(b, scope.test, asSet), href: href('/start', { book: b.id, test: scope.test, part: asSet ? scope.part : undefined }) })
    if (!asSet && scope.part != null && partLabel(b, scope.part)) {
      out.push({ label: partLabel(b, scope.part), href: href('/start', { book: b.id, test: scope.test, part: scope.part }) })
    }
  }
  return out
}
