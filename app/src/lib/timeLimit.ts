// How long a practice set may take before it is graded as it stands.
// The numbers follow the usual TOEIC pacing advice (and, for listening, the
// exam's own answer pauses), so a card trains the speed the real test needs:
//
// - Part 1/2: about 5 s to mark after the audio (the exam's pause)
// - Part 3/4: 8 s per question; the questions and their pauses are inside the
//   audio, so 8 s are left after it ends for the last one
// - Part 5: 20 s a question (30 questions in 10 min)
// - Part 6: 30 s a question, 2 min a passage (16 questions in 8 min)
// - Part 7: 1 min a question for single passages (Q147–175); double passages
//   (Q176–185) 5 min a set and triple passages (Q186–200) 6 min a set, so Part 7
//   takes 57 min and the whole section exactly 75
import { isSpoken, isTalk } from './meta'
import type { Book, Item, Timing } from './types'

export interface Limit {
  seconds: number
  /** 'audio': the clock starts when the audio ends; 'shown': when the set appears */
  from: 'audio' | 'shown'
}

const TOEIC_PART = (b: Book | undefined, i: Item) => (b?.partNames ? 0 : i.part)

export function timeLimit(item: Item, book?: Book): Limit {
  const n = Math.max(item.questions.length, 1)
  if (item.section === 'listening') {
    const from = item.audio.length ? 'audio' : 'shown'
    return { seconds: isSpoken(item) ? 5 : 8, from }
  }
  switch (TOEIC_PART(book, item)) {
    case 5: return { seconds: 20 * n, from: 'shown' }
    case 6: return { seconds: 30 * n, from: 'shown' }
    case 7: {
      // the test always places doubles at 176–185 and triples at 186–200
      const first = item.questions[0]?.no ?? 0
      if (n >= 5) return { seconds: first >= 186 ? 360 : 300, from: 'shown' }
      return { seconds: 60 * n, from: 'shown' }
    }
  }
  // books with their own grouping: judge by shape
  if (!item.images.length && n === 1) return { seconds: 20, from: 'shown' }
  return { seconds: 60 * n, from: 'shown' }
}

/**
 * Seconds of 先読み before a listening set's audio, decided here rather than by
 * the card so every book paces the same:
 *
 * - Part 1: 5 s to look at the photo (in the exam it is up while the previous
 *   question's pause runs)
 * - Part 2: none; nothing is printed
 * - Part 3/4: 4 s a question (the usual advice is about 3 s each, 9–12 s a set),
 *   and 6 s more for each figure, so a plain set gets 12 s and a graphic one 18 s
 */
export function prepSeconds(item: Item): number {
  if (item.section !== 'listening' || !item.audio.length) return 0
  if (isTalk(item)) return 4 * item.questions.length + (item.images.length ? 6 : 0)
  if (isSpoken(item)) return item.images.length ? 5 : 0
  return 0
}

/**
 * Per-set timing of a session's answers: a set took as long as its last
 * answer, and was in time if that came within its limit. Answers saved
 * before timing existed are skipped.
 */
export function timeStats(answers: (Timing & { itemId: string })[]) {
  const sets = new Map<string, { secs: number; limit: number }>()
  for (const a of answers) {
    if (a.limit == null) continue
    const s = sets.get(a.itemId)
    sets.set(a.itemId, { secs: Math.max(s?.secs ?? 0, a.secs ?? 0), limit: a.limit })
  }
  const all = [...sets.values()]
  return {
    sets: all.length,
    inTime: all.filter(s => s.secs <= s.limit).length,
    avgSecs: all.length ? all.reduce((n, s) => n + s.secs, 0) / all.length : 0,
  }
}
