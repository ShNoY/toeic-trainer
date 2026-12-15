import { db, markChanged } from './db'
import { qkey, type Item, type Label, type Mode, type QState, type Timing } from './types'

const DAY = 86_400_000
/** Days until the next review after 1, 2, 3 consecutive correct answers. */
export const INTERVALS = [1, 3, 7, 21]
/** Correct this many times in a row after a miss and the question leaves review. */
export const MASTERED = INTERVALS.length

export function endOfToday(now = Date.now()) {
  const d = new Date(now)
  d.setHours(23, 59, 59, 999)
  return d.getTime()
}

/**
 * Next state for a question after one answer.
 *
 * A first-time correct answer never enters review: the point of 新規 is that it
 * stays separate from 復習. A miss puts the question in review for tomorrow;
 * each correct answer after that pushes it out (1→3→7→21 days) until four in a
 * row take it out of review altogether.
 */
export function nextState(prev: QState | undefined, itemId: string, qno: number,
                          correct: boolean, now = Date.now()): QState {
  const s: QState = prev ? { ...prev } : {
    key: qkey(itemId, qno), itemId, qno,
    seen: 0, correct: 0, wrong: 0, streak: 0, due: null, lastAt: 0, lastCorrect: false,
  }
  s.seen += 1
  s.lastAt = now
  s.lastCorrect = correct
  if (!correct) {
    s.wrong += 1
    s.streak = 0
    s.due = now + INTERVALS[0] * DAY
    return s
  }
  s.correct += 1
  const inReview = s.due !== null
  if (!inReview) return s
  s.streak += 1
  s.due = s.streak >= MASTERED ? null : now + INTERVALS[s.streak] * DAY
  return s
}

export async function recordAnswer(item: Item, qno: number, choice: Label | null,
                                   mode: Mode, sessionId: string, now = Date.now(), timing: Timing = {}) {
  const q = item.questions.find(x => x.no === qno)
  if (!q) throw new Error(`${item.id} has no question ${qno}`)
  const correct = choice === q.answer
  const d = await db()
  const tx = d.transaction(['attempts', 'qstate'], 'readwrite')
  await tx.objectStore('attempts').add({ itemId: item.id, qno, choice, correct, mode, at: now, sessionId, ...timing })
  const qs = tx.objectStore('qstate')
  await qs.put(nextState(await qs.get(qkey(item.id, qno)), item.id, qno, correct, now))
  await tx.done
  markChanged()
  return correct
}

/** An item is new until any of its questions has been answered. */
export function isNew(item: Item, qs: Map<string, QState>) {
  return item.questions.every(q => !qs.get(qkey(item.id, q.no))?.seen)
}

export function isDue(item: Item, qs: Map<string, QState>, now = Date.now()) {
  const limit = endOfToday(now)
  return item.questions.some(q => {
    const due = qs.get(qkey(item.id, q.no))?.due
    return due != null && due <= limit
  })
}

export function everWrong(item: Item, qs: Map<string, QState>) {
  return item.questions.some(q => (qs.get(qkey(item.id, q.no))?.wrong ?? 0) > 0)
}
