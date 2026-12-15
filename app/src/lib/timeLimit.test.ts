import { describe, expect, it } from 'vitest'
import { prepSeconds, timeLimit, timeStats } from './timeLimit'
import type { Book, Item } from './types'

const q = (no: number) => ({ no, stem: '', stemJa: '', choices: [], answer: 'A' as const, rate: null, explanation: '' })
const item = (section: Item['section'], part: number, nq: number, extra: Partial<Item> = {}): Item => ({
  id: 'x', book: 'b', section, test: 1, part, title: '', first: 1, audio: section === 'listening' ? ['a.mp3'] : [],
  prep: null, images: part >= 6 ? ['p.jpg'] : [], questions: Array.from({ length: nq }, (_, i) => q(i + 1)),
  script: '', translation: [], vocab: [], ...extra,
})

describe('timeLimit', () => {
  it('follows TOEIC pacing per part and question count', () => {
    expect(timeLimit(item('listening', 1, 1))).toEqual({ seconds: 5, from: 'audio' })
    expect(timeLimit(item('listening', 2, 1))).toEqual({ seconds: 5, from: 'audio' })
    expect(timeLimit(item('listening', 3, 3))).toEqual({ seconds: 8, from: 'audio' })
    expect(timeLimit(item('reading', 5, 1))).toEqual({ seconds: 20, from: 'shown' })
    expect(timeLimit(item('reading', 6, 4)).seconds).toBe(120)
    expect(timeLimit(item('reading', 7, 2)).seconds).toBe(120)
    expect(timeLimit(item('reading', 7, 4)).seconds).toBe(240)
    const set = (from: number) => item('reading', 7, 5, { questions: [0, 1, 2, 3, 4].map(k => q(from + k)) })
    expect(timeLimit(set(176)).seconds).toBe(300) // double
    expect(timeLimit(set(181)).seconds).toBe(300)
    expect(timeLimit(set(186)).seconds).toBe(360) // triple
    expect(timeLimit(set(196)).seconds).toBe(360)
  })
  it('judges books with their own grouping by shape', () => {
    const drill = { partNames: { 5: '依頼' } } as unknown as Book
    expect(timeLimit(item('reading', 5, 3, { images: ['p.jpg'] }), drill).seconds).toBe(180)
    expect(timeLimit(item('reading', 6, 1, { images: [] }), drill).seconds).toBe(20)
  })
})

describe('timeStats', () => {
  it('times a set by its last answer and skips untimed answers', () => {
    expect(timeStats([
      { itemId: 'a', secs: 10, limit: 20 },
      { itemId: 'b', secs: 50, limit: 120 }, { itemId: 'b', secs: 130, limit: 120 },
      { itemId: 'c' },
    ])).toEqual({ sets: 2, inTime: 1, avgSecs: 70 })
  })
})

describe('prepSeconds', () => {
  it('gives listening sets their 先読み', () => {
    expect(prepSeconds(item('listening', 1, 1, { images: ['photo.jpg'] }))).toBe(5)
    expect(prepSeconds(item('listening', 2, 1))).toBe(0)
    expect(prepSeconds(item('listening', 3, 3))).toBe(12)
    expect(prepSeconds(item('listening', 4, 3, { images: ['chart.jpg'] }))).toBe(18)
    expect(prepSeconds(item('listening', 3, 3, { images: ['a.jpg', 'b.jpg'] }))).toBe(18)
    expect(prepSeconds(item('reading', 5, 1))).toBe(0)
  })
})
