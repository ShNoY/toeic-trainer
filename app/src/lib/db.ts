import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Attempt, Book, Item, ItemNote, QState, SessionRecord } from './types'

interface Schema extends DBSchema {
  books: { key: string; value: Book }
  items: { key: string; value: Item; indexes: { book: string } }
  media: { key: string; value: Blob }
  attempts: { key: number; value: Attempt; indexes: { itemId: string; at: number } }
  qstate: { key: string; value: QState; indexes: { itemId: string; due: number } }
  notes: { key: string; value: ItemNote }
  sessions: { key: string; value: SessionRecord; indexes: { endedAt: number } }
  meta: { key: string; value: unknown }
}

let dbp: Promise<IDBPDatabase<Schema>> | null = null

export function db() {
  dbp ??= openDB<Schema>('toeic-trainer', 1, {
    upgrade(d) {
      d.createObjectStore('books', { keyPath: 'id' })
      d.createObjectStore('items', { keyPath: 'id' }).createIndex('book', 'book')
      d.createObjectStore('media')
      const a = d.createObjectStore('attempts', { keyPath: 'id', autoIncrement: true })
      a.createIndex('itemId', 'itemId')
      a.createIndex('at', 'at')
      const q = d.createObjectStore('qstate', { keyPath: 'key' })
      q.createIndex('itemId', 'itemId')
      q.createIndex('due', 'due')
      d.createObjectStore('notes', { keyPath: 'itemId' })
      d.createObjectStore('sessions', { keyPath: 'id' }).createIndex('endedAt', 'endedAt')
      d.createObjectStore('meta')
    },
  })
  return dbp
}

/** For tests: close and forget the connection so the database can be deleted. */
export async function _resetDb() {
  if (dbp) (await dbp).close()
  dbp = null
}

export async function allItems(): Promise<Item[]> {
  const items = await (await db()).getAll('items')
  return items.sort((a, b) =>
    a.book.localeCompare(b.book) || a.test - b.test || a.first - b.first)
}

export async function allBooks(): Promise<Book[]> {
  return (await db()).getAll('books')
}

export async function allQState(): Promise<Map<string, QState>> {
  const rows = await (await db()).getAll('qstate')
  return new Map(rows.map(r => [r.key, r]))
}

export async function allNotes(): Promise<Map<string, ItemNote>> {
  const rows = await (await db()).getAll('notes')
  return new Map(rows.map(r => [r.itemId, r]))
}

export async function getNote(itemId: string): Promise<ItemNote> {
  return (await (await db()).get('notes', itemId)) ??
    { itemId, flagged: false, memo: '', updatedAt: 0 }
}

export async function putNote(n: ItemNote) {
  await (await db()).put('notes', { ...n, updatedAt: Date.now() })
  markChanged(true)
}

export async function getMedia(name: string): Promise<Blob | undefined> {
  return (await db()).get('media', name)
}

export async function putSession(s: SessionRecord) {
  await (await db()).put('sessions', s)
  markChanged(true)
}

export async function allSessions(): Promise<SessionRecord[]> {
  const rows = await (await db()).getAll('sessions')
  return rows.sort((a, b) => b.endedAt - a.endedAt)
}

/** Fired whenever learning data changes locally (answers, sessions, notes), so sync can follow. */
export const localChanges = new EventTarget()
export const markChanged = (urgent = false) =>
  localChanges.dispatchEvent(new CustomEvent('change', { detail: { urgent } }))

export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await (await db()).get('meta', key)) as T | undefined
}

export async function setMeta(key: string, value: unknown) {
  await (await db()).put('meta', value, key)
}

/** Remember repository paths to upload on the next sync (a pack imported on this device). */
export async function addPending(paths: string[]) {
  const cur = (await getMeta<string[]>('syncPending')) ?? []
  await setMeta('syncPending', [...new Set([...cur, ...paths])])
}
