/// <reference types="node" />
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { exportProgress, type Backup } from './backup'
import { _resetDb, allQState, db, getMeta } from './db'
import { _push, _reset, _signedIn, _state, loadMedia, refresh, type Account } from './cloud'
import type { Book, Item } from './types'

/**
 * A stand-in for the Drive API: one account's appDataFolder (files with a name,
 * bytes and appProperties) and a log of calls. Accepts the token "good".
 */
function fakeDrive() {
  const files = new Map<string, { name: string; bytes: Buffer; appProperties: Record<string, string>; t: number }>()
  const calls: string[] = []
  let n = 0
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })

  /** Split a multipart/related body into its JSON metadata and its bytes. */
  async function parts(body: Blob, type: string) {
    const b = type.split('boundary=')[1]
    const raw = Buffer.from(await body.arrayBuffer())
    const sep = Buffer.from(`--${b}\r\n`)
    const p1 = raw.indexOf(sep) + sep.length
    const p2 = raw.indexOf(sep, p1)
    const meta = JSON.parse(raw.subarray(raw.indexOf('\r\n\r\n', p1) + 4, p2 - 2).toString())
    const start = raw.indexOf('\r\n\r\n', p2) + 4
    const end = raw.lastIndexOf(Buffer.from(`\r\n--${b}--`))
    return { meta, bytes: raw.subarray(start, end) }
  }

  const fetchFn = vi.fn(async (url: string, init: RequestInit = {}) => {
    const u = new URL(url)
    const method = init.method ?? 'GET'
    calls.push(`${method} ${u.pathname}`)
    const h = init.headers as Record<string, string>
    if (h.Authorization !== 'Bearer good') return json({ error: { message: 'Invalid Credentials' } }, 401)
    if (u.pathname === '/drive/v3/about') return json({ user: { emailAddress: 'me@example.com', displayName: 'Me' } })
    if (u.pathname === '/drive/v3/files' && method === 'GET') {
      expect(u.searchParams.get('spaces')).toBe('appDataFolder')
      const list = [...files].sort((a, b) => b[1].t - a[1].t)
        .map(([id, f]) => ({ id, name: f.name, appProperties: f.appProperties }))
      return json({ files: list })
    }
    let m = u.pathname.match(/^\/drive\/v3\/files\/(\w+)$/)
    if (m && u.searchParams.get('alt') === 'media') return new Response(new Uint8Array(files.get(m[1])!.bytes))
    if (m && method === 'GET') { const f = files.get(m[1])!; return json({ id: m[1], name: f.name, appProperties: f.appProperties }) }
    if (u.pathname === '/upload/drive/v3/files' && method === 'POST') {
      const { meta, bytes } = await parts(init.body as Blob, h['Content-Type'])
      expect(meta.parents).toEqual(['appDataFolder'])
      const id = `f${++n}`
      files.set(id, { name: meta.name, bytes, appProperties: meta.appProperties, t: n })
      return json({ id })
    }
    m = u.pathname.match(/^\/upload\/drive\/v3\/files\/(\w+)$/)
    if (m && method === 'PATCH') {
      const { meta, bytes } = await parts(init.body as Blob, h['Content-Type'])
      const f = files.get(m[1])!
      files.set(m[1], { ...f, bytes, appProperties: meta.appProperties, t: ++n })
      return json({ id: m[1] })
    }
    return json({ error: { message: 'Not Found' } }, 404)
  })

  const names = () => [...files.values()].map(f => f.name).sort()
  const read = (name: string) => [...files.values()].find(f => f.name === name)!.bytes.toString()
  /** another device writes a file */
  const write = (name: string, content: string) => {
    const hit = [...files].find(([, f]) => f.name === name)
    const f = { name, bytes: Buffer.from(content), appProperties: { sha: `other${++n}` }, t: n }
    files.set(hit?.[0] ?? `f${n}`, f)
  }
  return { calls, fetchFn, names, read, write, files }
}

async function freshDb() {
  await _resetDb()
  await new Promise<void>((res, rej) => {
    const r = indexedDB.deleteDatabase('toeic-trainer')
    r.onsuccess = () => res(); r.onerror = () => rej(r.error)
  })
}

const otherDevice = (base: Backup): Backup => ({
  ...base,
  attempts: [{ itemId: 'x', qno: 1, choice: 'A', correct: true, mode: 'practice', at: 1000, sessionId: 's' }],
  qstate: [{ key: 'x#1', itemId: 'x', qno: 1, seen: 1, correct: 1, wrong: 0, streak: 0, due: null, lastAt: 1000, lastCorrect: true }],
  studyTime: { phone: { '2026-12-01': 600 } },
})

const book: Book = { id: 'b1', title: 'Test Book', section: 'listening', tests: [{ test: 1, parts: [2] }] }
const item: Item = {
  id: 'b1/T1/P2/Q7', book: 'b1', section: 'listening', test: 1, part: 2, title: 'Q7', first: 7,
  audio: ['q7.mp3'], prep: null, images: [], questions: [], script: '', translation: [], vocab: [],
}

const writes = (calls: string[]) => calls.filter(c => c.startsWith('POST') || c.startsWith('PATCH'))

/** A new device: empty database, nothing in memory. */
async function newDevice() {
  await freshDb()
  _reset()
}

describe('Google Drive as the home of the data', () => {
  beforeEach(async () => {
    await newDevice()
    // a question on screen, so a run-out sign-in never navigates away in a test
    vi.stubGlobal('location', { hash: '#/practice' })
    vi.stubGlobal('document', { visibilityState: 'visible' })
    vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} })
  })

  it('puts a pack on Drive; another device gets the books at once and media when opened', async () => {
    const g = fakeDrive()
    vi.stubGlobal('fetch', g.fetchFn)
    const d = await db()
    await d.put('books', book)
    await d.put('items', item)
    await d.put('media', new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mpeg' }), 'q7.mp3')
    await _signedIn('good')
    expect(g.names()).toEqual(['books/b1.json', 'media/q7.mp3', 'progress.json'])
    expect((await getMeta<Account>('sync'))?.email).toBe('me@example.com')

    // a phone with nothing on it: the library is complete, the audio stays on Drive for now
    await newDevice()
    expect(await _signedIn('good')).toBeGreaterThan(0)
    const d2 = await db()
    expect((await d2.get('books', 'b1'))?.title).toBe('Test Book')
    expect((await d2.get('items', item.id))?.audio).toEqual(['q7.mp3'])
    expect(await d2.get('media', 'q7.mp3')).toBeUndefined()

    // the question is opened: fetched once, then kept
    const m = await loadMedia('q7.mp3')
    expect(new Uint8Array(await m!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
    expect((await d2.get('media', 'q7.mp3'))?.type).toBe('audio/mpeg')
    g.calls.length = 0
    await loadMedia('q7.mp3')
    expect(g.calls).toEqual([])

    // nothing new on either side: nothing written
    await refresh()
    await _push()
    expect(writes(g.calls)).toEqual([])
  })

  it('does not upload a pack Drive already has', async () => {
    const g = fakeDrive()
    vi.stubGlobal('fetch', g.fetchFn)
    const d = await db()
    await d.put('books', book)
    await d.put('items', item)
    await _signedIn('good')
    // a second device that imported the same pack itself
    await newDevice()
    const d2 = await db()
    await d2.put('books', book)
    await d2.put('items', item)
    g.calls.length = 0
    await _signedIn('good')
    expect(g.names()).toEqual(['books/b1.json', 'progress.json'])
    expect(writes(g.calls)).toEqual([])
  })

  it('merges what another device wrote before writing, so neither loses anything', async () => {
    const g = fakeDrive()
    vi.stubGlobal('fetch', g.fetchFn)
    await _signedIn('good')
    // the phone answered something since this device last looked
    g.write('progress.json', JSON.stringify(otherDevice(await exportProgress())))
    await (await db()).put('notes', { itemId: 'n1', flagged: true, memo: '', updatedAt: 5 })
    await _push()

    expect((await allQState()).get('x#1')?.seen).toBe(1)
    expect((await (await db()).getAll('attempts')).length).toBe(1)
    const pushed = JSON.parse(g.read('progress.json')) as Backup
    expect(pushed.notes.map(x => x.itemId)).toEqual(['n1'])
    expect(pushed.qstate.map(q => q.key)).toEqual(['x#1'])
    expect(g.names()).toEqual(['progress.json']) // updated in place, not duplicated
  })

  it('asks for a new sign-in when the token runs out, keeping the account', async () => {
    const g = fakeDrive()
    vi.stubGlobal('fetch', g.fetchFn)
    await _signedIn('good')
    const a = (await getMeta<Account>('sync'))!
    const s = _state()
    if (s.kind !== 'on') throw new Error('not signed in')
    // as if Google had revoked it
    s.account.token = 'expired'
    await refresh()
    expect((await getMeta<Account>('sync'))).toEqual({ ...a, token: undefined })
    const after = _state()
    expect(after.kind === 'on' && after.login).toBe(true)
    // and does not even try Drive while it has no token
    g.calls.length = 0
    await refresh()
    expect(await loadMedia('nothing.mp3')).toBeUndefined()
    expect(g.calls).toEqual([])
  })

  it('shows other errors instead of throwing from the background', async () => {
    const g = fakeDrive()
    vi.stubGlobal('fetch', g.fetchFn)
    await _signedIn('good')
    g.fetchFn.mockImplementationOnce(async () => new Response('', { status: 500 }))
    await refresh()
    const s = _state()
    expect(s.kind === 'on' && s.error).toContain('500')
    await refresh()
    expect(_state()).not.toHaveProperty('error', expect.anything())
  })
})
