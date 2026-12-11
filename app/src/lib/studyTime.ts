// Study time, kept per device so that merging a backup from another device adds
// that device's time instead of double counting: { [deviceId]: { [yyyy-mm-dd]: seconds } }.
import { useEffect, useState } from 'react'
import { allSessions, getMeta, setMeta } from './db'

export type StudyTime = Record<string, Record<string, number>>

export const dayKey = (t = Date.now()) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

async function deviceId() {
  let id = await getMeta<string>('deviceId')
  if (!id) { id = Math.random().toString(36).slice(2, 10); await setMeta('deviceId', id) }
  return id
}

/**
 * The first time, seed from the session history kept before time tracking
 * existed (each finished session's length, capped at 3 h) under 'before'.
 */
export async function loadStudyTime(): Promise<StudyTime> {
  const st = await getMeta<StudyTime>('studyTime')
  if (st) return st
  const before: Record<string, number> = {}
  for (const s of await allSessions()) {
    const sec = Math.min(Math.max(0, (s.endedAt - s.startedAt) / 1000), 3 * 3600)
    before[dayKey(s.startedAt)] = Math.round((before[dayKey(s.startedAt)] ?? 0) + sec)
  }
  const seeded: StudyTime = Object.keys(before).length ? { before } : {}
  await setMeta('studyTime', seeded)
  return seeded
}

let chain: Promise<unknown> = Promise.resolve()
/** Add seconds to today's total on this device (writes are serialised). */
export function addStudySeconds(sec: number, at = Date.now()) {
  chain = chain.then(async () => {
    const id = await deviceId()
    const st = await loadStudyTime()
    const days = (st[id] ??= {})
    const k = dayKey(at)
    days[k] = (days[k] ?? 0) + sec
    await setMeta('studyTime', st)
  })
  return chain
}

/** Merge another device's record: per device and day, the larger value wins (idempotent). */
export function mergeStudyTime(a: StudyTime, b: StudyTime): StudyTime {
  const out: StudyTime = structuredClone(a)
  for (const [dev, days] of Object.entries(b)) {
    const o = (out[dev] ??= {})
    for (const [k, s] of Object.entries(days)) o[k] = Math.max(o[k] ?? 0, s)
  }
  return out
}

export function summarize(st: StudyTime, today = dayKey()) {
  let total = 0, todaySec = 0
  const byDay: Record<string, number> = {}
  for (const days of Object.values(st)) for (const [k, s] of Object.entries(days)) {
    total += s
    byDay[k] = (byDay[k] ?? 0) + s
    if (k === today) todaySec += s
  }
  return { today: todaySec, total, byDay }
}

export function fmtDuration(sec: number) {
  const m = Math.floor(sec / 60)
  if (m < 60) return `${m}分`
  return `${Math.floor(m / 60)}時間${String(m % 60).padStart(2, '0')}分`
}

const TICK = 15
const IDLE_MS = 3 * 60 * 1000

/**
 * Count time while a study screen is open and visible, and the user is
 * actually there: they touched or typed in the last 3 minutes, or audio is
 * playing (a NONSTOP run can go minutes without a tap).
 */
export function useStudyTracker(active: boolean) {
  useEffect(() => {
    if (!active) return
    let last = Date.now()
    const mark = () => { last = Date.now() }
    const evs = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const
    evs.forEach(e => addEventListener(e, mark, { passive: true }))
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      const playing = [...document.querySelectorAll('audio')].some(a => !a.paused)
      if (playing || Date.now() - last < IDLE_MS) void addStudySeconds(TICK)
    }, TICK * 1000)
    return () => { clearInterval(t); evs.forEach(e => removeEventListener(e, mark)) }
  }, [active])
}

export function useStudySummary(dep: unknown) {
  const [s, setS] = useState<ReturnType<typeof summarize> | null>(null)
  useEffect(() => {
    let alive = true
    const load = () => loadStudyTime().then(st => { if (alive) setS(summarize(st)) })
    void load()
    const t = setInterval(load, 30000)
    return () => { alive = false; clearInterval(t) }
  }, [dep])
  return s
}

/**
 * Consecutive study days ending today — or yesterday, so the streak is still
 * shown before today's first session. `days` holds every studied day key.
 */
export function streaks(days: Set<string>, now = Date.now()) {
  const back = (k: number) => dayKey(now - k * 86400000)
  const start = days.has(back(0)) ? 0 : 1
  let current = 0
  while (days.has(back(start + current))) current++
  // best: walk the sorted days and count runs of consecutive dates
  const sorted = [...days].sort()
  let best = 0, run = 0, prev = ''
  for (const k of sorted) {
    const p = new Date(`${k}T12:00:00`)
    p.setDate(p.getDate() - 1)
    run = prev && dayKey(p.getTime()) === prev ? run + 1 : 1
    best = Math.max(best, run)
    prev = k
  }
  return { current, best: Math.max(best, current), today: days.has(back(0)) }
}

/** Study time plus the streak, where a day counts once it has a minute of study or a finished session. */
export function useStreak(dep: unknown) {
  const study = useStudySummary(dep)
  const [sessionDays, setSessionDays] = useState<string[]>([])
  useEffect(() => { void allSessions().then(ss => setSessionDays(ss.map(s => dayKey(s.endedAt)))) }, [dep])
  const days = new Set([
    ...Object.entries(study?.byDay ?? {}).filter(([, s]) => s >= 60).map(([k]) => k),
    ...sessionDays,
  ])
  return { study, streak: streaks(days) }
}
