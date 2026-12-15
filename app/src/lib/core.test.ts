import 'fake-indexeddb/auto'
import { zipSync, strToU8 } from 'fflate'
import { beforeEach, describe, expect, it } from 'vitest'
import { scriptTurns } from '../components/ItemExtras'
import { splitOnSilence } from './audio'
import { exportProgress, importProgress } from './backup'
import { _resetDb, allItems, allQState, db, getMedia } from './db'
import { importPack } from './importPack'
import { INTERVALS, isDue, isNew, nextState, recordAnswer } from './srs'
import { isMock, isSpoken, isTalk, partLabel, partName, unitTitle } from './meta'
import type { Book, Item, Pack } from './types'

const DAY = 86_400_000

const item = (id: string, nos: number[]): Item => ({
  id, book: 'b', section: 'listening', test: 1, part: 3, title: id, first: nos[0],
  audio: ['a.mp3'], prep: 12, images: [], script: 'W: Hi. M: Hello.', translation: [], vocab: [],
  questions: nos.map(no => ({ no, stem: `q${no}`, stemJa: '', answer: 'B', rate: null, explanation: '',
    choices: (['A', 'B', 'C', 'D'] as const).map(label => ({ label, text: label, ja: '' })) })),
})

function packZip(items: Item[]) {
  const pack: Pack = { format: 'toeic-pack/1', exportedAt: 'x',
    books: [{ id: 'b', title: 'B', section: 'listening', tests: [{ test: 1, parts: [3] }] }], items }
  return zipSync({ 'pack.json': strToU8(JSON.stringify(pack)), media: { 'a.mp3': new Uint8Array([1, 2, 3]) } },
    { level: 0 })
}

async function freshDb() {
  await _resetDb()
  await new Promise<void>((res, rej) => {
    const r = indexedDB.deleteDatabase('toeic-trainer')
    r.onsuccess = () => res(); r.onerror = () => rej(r.error)
  })
}

describe('review scheduling', () => {
  it('keeps a first-time correct answer out of review', () => {
    const s = nextState(undefined, 'i', 1, true, 0)
    expect(s.due).toBeNull()
    expect(s.seen).toBe(1)
  })
  it('puts a miss into review tomorrow and spaces it out on success', () => {
    let s = nextState(undefined, 'i', 1, false, 0)
    expect(s.due).toBe(INTERVALS[0] * DAY)
    s = nextState(s, 'i', 1, true, DAY)
    expect(s.due).toBe(DAY + INTERVALS[1] * DAY)
    s = nextState(s, 'i', 1, true, 2 * DAY)
    s = nextState(s, 'i', 1, true, 3 * DAY)
    expect(s.due).toBe(3 * DAY + INTERVALS[3] * DAY)
    s = nextState(s, 'i', 1, true, 4 * DAY)
    expect(s.due).toBeNull() // mastered
  })
  it('a miss during review starts the spacing over', () => {
    let s = nextState(undefined, 'i', 1, false, 0)
    s = nextState(s, 'i', 1, true, DAY)
    s = nextState(s, 'i', 1, false, 2 * DAY)
    expect(s.streak).toBe(0)
    expect(s.due).toBe(3 * DAY)
  })
})

describe('silence segmentation', () => {
  it('splits on gaps and finds where the talk ends', () => {
    // 20 ms frames: speech 0–12 s with short pauses, a 2 s gap, then a question
    const rms: number[] = []
    const add = (secs: number, v: number) => { for (let i = 0; i < secs / 0.02; i++) rms.push(v) }
    add(4, 0.5); add(0.5, 0); add(4, 0.5); add(0.5, 0); add(4, 0.5); add(2.2, 0); add(3, 0.5); add(1, 0)
    const s = splitOnSilence(rms, 0.02, 0.05, 0.32, 1.8, rms.length * 0.02)
    expect(s.segments.length).toBe(4)
    expect(s.talkEnd).toBeGreaterThan(12.9)
    expect(s.talkEnd).toBeLessThan(13.3)
  })
})

describe('script turns', () => {
  it('splits on speaker labels', () => {
    const t = scriptTurns("W1: Hello, you've reached us. M: Hi. W2: Sure.")
    expect(t.map(x => x.spk)).toEqual(['W1', 'M', 'W2'])
    expect(t[0].text).toBe("Hello, you've reached us.")
  })
})

describe('pack import and progress', () => {
  beforeEach(freshDb)

  it('streams a pack in and keeps history when a newer pack is imported', async () => {
    const z = packZip([item('b/T1/P3/Q32-34', [32, 33, 34])])
    const r = await importPack(new Blob([z as BlobPart]).stream(), z.length)
    expect(r).toMatchObject({ books: 1, items: 1, questions: 3, media: 1 })
    expect((await getMedia('a.mp3'))?.size).toBe(3)

    const [it0] = await allItems()
    await recordAnswer(it0, 32, 'A', 'practice', 's1')
    let qs = await allQState()
    expect(isNew(it0, qs)).toBe(false)
    expect(isDue(it0, qs, Date.now() + DAY)).toBe(true)

    // a corrected export replaces the item, not the learner's state
    const fixed = item('b/T1/P3/Q32-34', [32, 33, 34]); fixed.title = 'fixed'
    const z2 = packZip([fixed])
    await importPack(new Blob([z2 as BlobPart]).stream(), z2.length)
    expect((await allItems())[0].title).toBe('fixed')
    qs = await allQState()
    expect(qs.get('b/T1/P3/Q32-34#32')?.wrong).toBe(1)
  })

  it('rejects a zip without a pack', async () => {
    const z = zipSync({ 'x.txt': strToU8('hi') })
    await expect(importPack(new Blob([z as BlobPart]).stream(), z.length)).rejects.toThrow()
  })

  it('merges a progress backup without duplicating it', async () => {
    const z = packZip([item('b/T1/P3/Q32-34', [32, 33, 34])])
    await importPack(new Blob([z as BlobPart]).stream(), z.length)
    const [it0] = await allItems()
    await recordAnswer(it0, 33, 'C', 'practice', 's1', Date.now(), { secs: 31.4, limit: 24, inTime: false })
    const b = await exportProgress()
    await freshDb()
    await importProgress(b)
    await importProgress(b)
    const d = await db()
    expect((await d.getAll('attempts')).length).toBe(1)
    // answer times travel with the backup (and so with Drive)
    expect((await d.getAll('attempts'))[0]).toMatchObject({ secs: 31.4, limit: 24, inTime: false })
    expect((await allQState()).get('b/T1/P3/Q32-34#33')?.wrong).toBe(1)
  })
})

import { mergeStudyTime, summarize } from './studyTime'
describe('study time', () => {
  it('sums devices and merges idempotently', () => {
    const pc = { pc: { '2026-12-10': 600, '2026-12-11': 300 } }
    const phone = { ph: { '2026-12-11': 1200 } }
    const merged = mergeStudyTime(pc, phone)
    expect(mergeStudyTime(merged, phone)).toEqual(merged)
    const s = summarize(merged, '2026-12-11')
    expect(s.today).toBe(1500)
    expect(s.total).toBe(2100)
  })
})

import { streaks } from './studyTime'
describe('streaks', () => {
  const now = new Date('2026-12-11T10:00:00').getTime()
  it('counts back from today, or from yesterday before today is done', () => {
    expect(streaks(new Set(['2026-12-09', '2026-12-10', '2026-12-11']), now)).toEqual({ current: 3, best: 3, today: true })
    expect(streaks(new Set(['2026-12-09', '2026-12-10']), now)).toEqual({ current: 2, best: 2, today: false })
    expect(streaks(new Set(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-09']), now).current).toBe(0)
    expect(streaks(new Set(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-09']), now).best).toBe(3)
  })
})

describe('book layout', () => {
  const toeic: Book = { id: 'b', title: 'TOEIC X', section: 'listening', tests: [{ test: 2, parts: [2] }] }
  const drill: Book = { id: 'd', title: 'Part2 drill', section: 'listening', kind: 'drill', unitLabel: 'Day',
    tests: [{ test: 3, parts: [2], name: '依頼・提案' }], partNames: { 2: '応答問題' }, partFormat: '{name}' }

  it('falls back to the TOEIC layout for packs without layout fields', () => {
    expect(isMock(toeic)).toBe(true)
    expect(unitTitle(toeic, 2)).toBe('TEST 2')
    expect(partLabel(toeic, 2)).toBe('Part 2')
    expect(partName(toeic, 2)).toBe('応答')
    expect(isSpoken({ ...item('x', [1]), part: 2 })).toBe(true)
    expect(isTalk(item('x', [1]))).toBe(true)
  })

  it('uses the book’s own units and part names', () => {
    expect(isMock(drill)).toBe(false)
    expect(unitTitle(drill, 3)).toBe('Day 3 依頼・提案')
    expect(unitTitle(drill, 3, false)).toBe('Day 3')
    expect(partLabel(drill, 2)).toBe('応答問題')
    expect(partLabel(drill, 0)).toBe('')
  })

  it('lets an item override how it is presented', () => {
    expect(isSpoken({ ...item('x', [1]), part: 7, section: 'reading', spoken: true })).toBe(true)
    expect(isTalk({ ...item('x', [1]), talk: false })).toBe(false)
  })
})
