// What a book or item looks like to the user, in one place. Packs may describe
// their own structure (Book.kind, unitLabel, partNames, Item.spoken/talk); when
// they don't, everything falls back to the TOEIC layout, so the 精選模試 packs
// exported before these fields existed behave exactly as before.
import type { Book, Item } from './types'

export const TOEIC_PART_NAMES: Record<number, string> = {
  1: '写真描写', 2: '応答', 3: '会話', 4: '説明文', 5: '短文穴埋め', 6: '長文穴埋め', 7: '読解',
}

export const isMock = (b: Book | undefined) => (b?.kind ?? 'mock') === 'mock'

export const unitLabel = (b: Book | undefined) => b?.unitLabel ?? 'TEST'

export const unitName = (b: Book | undefined, test: number) =>
  b?.tests.find(t => t.test === test)?.name

/** 'TEST 3', 'Day 5', 'Day 5 依頼・提案' */
export function unitTitle(b: Book | undefined, test: number, withName = true) {
  const name = withName ? unitName(b, test) : undefined
  return `${unitLabel(b)} ${test}${name ? ` ${name}` : ''}`
}

/** the part's descriptive name: '応答', or the book's own */
export function partName(b: Book | undefined, part: number) {
  if (b?.partNames) return b.partNames[String(part)] ?? ''
  return TOEIC_PART_NAMES[part] ?? ''
}

/** the part's short label: 'Part 2', or whatever the book's partFormat says; '' for part 0 */
export function partLabel(b: Book | undefined, part: number) {
  if (!part) return ''
  const f = b?.partFormat ?? 'Part {n}'
  return f.replace('{n}', String(part)).replace('{name}', partName(b, part)).trim()
}

/** listening choices that are heard, not printed */
export const isSpoken = (i: Item) => i.spoken ?? (i.section === 'listening' && i.part >= 1 && i.part <= 2)

/** a talk followed by spoken questions: preview, talk-only shadowing */
export const isTalk = (i: Item) => i.talk ?? (i.section === 'listening' && i.part >= 3)

/** every unit has a single part, so the unit itself is the set (Day 3 依頼・提案) */
export const unitIsSet = (b: Book | undefined) => Boolean(b && b.tests.every(t => t.parts.length <= 1))

export const readingMinutes = (b: Book | undefined) => b?.timeLimit ?? 75

/** a book's title without the 'TOEIC' prefix every one of them carries */
export const shortTitle = (b: Book | undefined) => (b?.title ?? '').replace(/^TOEIC\s*/, '')

/** worth shadowing: listening audio longer than a photo's four lines */
export const isShadowable = (i: Item) => i.section === 'listening' && i.audio.length > 0 && (isTalk(i) || i.part !== 1)

/** shadowing self-ratings, index = ItemNote.shadow */
export const SHADOW_LEVELS = ['未着手', '練習中', 'ほぼ言える', 'スラスラ']
