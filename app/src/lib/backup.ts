// The learning history lives in each device's IndexedDB. A backup file moves it
// between devices (PC ↔ phone) without any server: answers, review state,
// stars, memos and session results — not the pack, which is imported separately.
import { db, setMeta } from './db'
import { loadStudyTime, mergeStudyTime, type StudyTime } from './studyTime'
import type { Attempt, ItemNote, QState, SessionRecord } from './types'

export interface Backup {
  format: 'toeic-progress/1'
  exportedAt: string
  attempts: Attempt[]
  qstate: QState[]
  notes: ItemNote[]
  sessions: SessionRecord[]
  /** added later; older backups lack it */
  studyTime?: StudyTime
}

export async function exportProgress(): Promise<Backup> {
  const d = await db()
  return {
    format: 'toeic-progress/1',
    exportedAt: new Date().toISOString(),
    attempts: await d.getAll('attempts'),
    qstate: await d.getAll('qstate'),
    notes: await d.getAll('notes'),
    sessions: await d.getAll('sessions'),
    studyTime: await loadStudyTime(),
  }
}

/**
 * Merge a backup into this device. Attempts and sessions are unioned; for the
 * per-question state and the notes, whichever side was touched last wins, so
 * importing the same backup twice changes nothing.
 */
export async function importProgress(b: Backup) {
  if (b.format !== 'toeic-progress/1') throw new Error('進捗のバックアップファイルではありません')
  const d = await db()
  const tx = d.transaction(['attempts', 'qstate', 'notes', 'sessions'], 'readwrite')
  const at = tx.objectStore('attempts')
  const have = new Set((await at.getAll()).map(a => `${a.itemId}#${a.qno}#${a.at}`))
  let added = 0
  for (const a of b.attempts) {
    if (have.has(`${a.itemId}#${a.qno}#${a.at}`)) continue
    const { id: _id, ...rest } = a
    void _id
    await at.add(rest as Attempt)
    added++
  }
  let changed = added
  const qs = tx.objectStore('qstate')
  for (const s of b.qstate) {
    const cur = await qs.get(s.key)
    if (!cur || cur.lastAt < s.lastAt) { await qs.put(s); changed++ }
  }
  const ns = tx.objectStore('notes')
  for (const n of b.notes) {
    const cur = await ns.get(n.itemId)
    if (!cur || cur.updatedAt < n.updatedAt) { await ns.put(n); changed++ }
  }
  const ss = tx.objectStore('sessions')
  for (const s of b.sessions) if (!(await ss.get(s.id))) { await ss.put(s); changed++ }
  await tx.done
  if (b.studyTime) {
    const mine = await loadStudyTime()
    const merged = mergeStudyTime(mine, b.studyTime)
    if (JSON.stringify(merged) !== JSON.stringify(mine)) { await setMeta('studyTime', merged); changed++ }
  }
  return { attempts: added, changed }
}
