// The pack written by exporter/export_pack.py, and the app's own records.

export type Label = 'A' | 'B' | 'C' | 'D'

export interface Choice {
  label: Label
  text: string
  ja: string
}

export interface Question {
  no: number
  stem: string
  stemJa: string
  choices: Choice[]
  answer: Label
  rate: string | null
  explanation: string // trusted HTML from the user's own pack
}

export interface Item {
  id: string
  book: string
  section: 'listening' | 'reading'
  /** the unit the item belongs to: a mock test's TEST number, a drill book's Day / Unit / chapter (1-based order) */
  test: number
  /** TOEIC part 1–7, or any grouping number the book defines in Book.partNames; 0 = none */
  part: number
  title: string
  first: number
  audio: string[]
  prep: number | null
  images: string[]
  questions: Question[]
  script: string
  translation: string[]
  vocab: string[]
  /**
   * Choices are only heard, not printed (TOEIC Part 1/2), so they show as bare
   * letters until the answer is revealed. Absent: decided by section and part.
   */
  spoken?: boolean
  /**
   * The audio is a talk followed by spoken questions with pauses (TOEIC Part
   * 3/4): question preview, script open by default, talk-only shadowing.
   * Absent: decided by section and part.
   */
  talk?: boolean
}

/**
 * - mock: full practice tests. Units are TESTs and 本番モード is offered.
 * - drill: a workbook split into Days / Units / chapters by topic. No 本番モード.
 */
export type BookKind = 'mock' | 'drill'

export interface Unit {
  test: number
  parts: number[]
  /** the chapter's own title, e.g. 'WH疑問文' */
  name?: string
}

export interface Book {
  id: string
  title: string
  section: 'listening' | 'reading'
  tests: Unit[]
  /** default 'mock' */
  kind?: BookKind
  /** word shown before a unit number: 'TEST' (default), 'Day', 'Unit', '章' … */
  unitLabel?: string
  /** names for the book's part numbers; overrides the TOEIC names */
  partNames?: Record<string, string>
  /** how a part is shown, e.g. 'Part {n}' (default) or '{name}' to show only the name */
  partFormat?: string
  /** minutes for a reading 本番モード; default 75 */
  timeLimit?: number
}

export interface Pack {
  format: string
  exportedAt: string
  books: Book[]
  items: Item[]
}

export type Mode = 'practice' | 'review' | 'nonstop'

export interface Attempt {
  id?: number
  itemId: string
  qno: number
  choice: Label | null
  correct: boolean
  mode: Mode
  at: number
  sessionId: string
  /** seconds from the set's answer clock starting to this answer (listening: from the audio's end; 0 = during it) */
  secs?: number
  /** the set's time limit in seconds */
  limit?: number
  /** answered within the limit */
  inTime?: boolean
}

/** Per-question learning state. Key is `${itemId}#${qno}`. */
export interface QState {
  key: string
  itemId: string
  qno: number
  seen: number
  correct: number
  wrong: number
  /** consecutive correct answers since the last miss */
  streak: number
  /** epoch ms the question is due for review; null = not in review */
  due: number | null
  lastAt: number
  lastCorrect: boolean
}

export interface ItemNote {
  itemId: string
  flagged: boolean
  memo: string
  /** shadowing self-rating: 0/undefined = not yet, 1 練習中, 2 ほぼ言える, 3 スラスラ */
  shadow?: number
  updatedAt: number
}

export interface SessionRecord {
  id: string
  mode: Mode
  label: string
  startedAt: number
  endedAt: number
  total: number
  correct: number
  byPart: Record<number, { total: number; correct: number }>
  answers: ({ itemId: string; qno: number; choice: Label | null; correct: boolean } & Timing)[]
}

export interface Timing { secs?: number; limit?: number; inTime?: boolean }

export const qkey = (itemId: string, qno: number) => `${itemId}#${qno}`
