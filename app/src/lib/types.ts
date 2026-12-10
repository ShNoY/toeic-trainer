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
  test: number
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
}

export interface Book {
  id: string
  title: string
  section: 'listening' | 'reading'
  tests: { test: number; parts: number[] }[]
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
  answers: { itemId: string; qno: number; choice: Label | null; correct: boolean }[]
}

export const qkey = (itemId: string, qno: number) => `${itemId}#${qno}`
