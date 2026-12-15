import { describe, expect, it } from 'vitest'
import { bookName, crumbsFor, sectionName, shelves } from './shelf'
import type { Book } from './types'

const book = (id: string, title: string, extra: Partial<Book> = {}): Book =>
  ({ id, title, section: 'listening', tests: [{ test: 1, parts: [3, 4] }], ...extra })

describe('shelves', () => {
  const books = [
    book('l3', 'TOEIC 精選模試リスニング3'),
    book('p34', '公式TOEIC Part3&4音声速解'),
    book('p34u', '公式TOEIC Part3&4音声速解 Unit', { kind: 'drill', unitLabel: 'Unit', tests: [{ test: 1, parts: [3] }] }),
  ]
  const lib = { books }

  it('shelves a book titled as another plus a word inside it', () => {
    const s = shelves(lib)
    expect(s.map(x => x.books.map(b => b.id))).toEqual([['l3'], ['p34', 'p34u']])
    expect(s.map(x => x.title)).toEqual(['精選模試リスニング3', '公式TOEIC Part3&4音声速解'])
    expect(sectionName(s[1], books[1])).toBe('テスト')
    expect(sectionName(s[1], books[2])).toBe('Unit')
  })

  it('gives neighbours different colours', () => {
    const [a, b] = shelves(lib)
    expect(a.color).not.toBe(b.color)
  })

  it('names the section only when a shelf has several', () => {
    expect(bookName(lib, books[0])).toBe('精選模試リスニング3')
    expect(bookName(lib, books[2])).toBe('公式TOEIC Part3&4音声速解（Unit）')
  })

  it('builds breadcrumbs down to the part', () => {
    expect(crumbsFor(lib, { book: 'p34', test: 1, part: 3 }).map(c => c.label))
      .toEqual(['本棚', '公式TOEIC Part3&4音声速解（テスト）', 'TEST 1', 'Part 3'])
    expect(crumbsFor(lib, {}).map(c => c.label)).toEqual(['ホーム'])
  })
})
