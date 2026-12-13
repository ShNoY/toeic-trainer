/// <reference types="node" />
import 'fake-indexeddb/auto'
import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { exportProgress, type Backup } from './backup'
import { _resetDb, allQState, db, getMeta } from './db'
import { connect, syncNow, type SyncConfig } from './sync'
import type { Book, Item } from './types'

/**
 * A stand-in for the GitHub API: one account, one repository with a git object
 * store (blobs, trees, commits) and a branch ref, and a log of calls.
 */
function fakeGitHub({ isPrivate = true } = {}) {
  const blobs = new Map<string, Buffer>()
  const trees = new Map<string, Map<string, string>>()
  const commits = new Map<string, { tree: string; parents: string[] }>()
  const calls: string[] = []
  let n = 0
  const sha = (b: Buffer) => createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${b.length}\0`), b])).digest('hex')
  const addBlob = (b: Buffer) => { const s = sha(b); blobs.set(s, b); return s }
  const addTree = (files: Map<string, string>) => { const s = `t${++n}`; trees.set(s, files); return s }
  const addCommit = (tree: string, parents: string[]) => { const s = `c${++n}`; commits.set(s, { tree, parents }); return s }
  let head = addCommit(addTree(new Map([['README.md', addBlob(Buffer.from('# data'))]])), [])

  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
  const fetchFn = vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.github.com', '').split('?')[0]
    const method = init.method ?? 'GET'
    calls.push(`${method} ${path}`)
    const h = init.headers as Record<string, string>
    if (h.Authorization !== 'Bearer good') return json({ message: 'Bad credentials' }, 401)
    const body = init.body ? JSON.parse(init.body as string) : null
    if (path === '/user') return json({ login: 'me' })
    if (path === '/repos/me/toeic-trainer-data') return json({ private: isPrivate, default_branch: 'main' })
    const g = path.replace('/repos/me/toeic-trainer-data/git', '')
    if (g === '/ref/heads/main') return json({ object: { sha: head } })
    if (g === '/refs/heads/main' && method === 'PATCH') {
      if (!commits.get(body.sha)!.parents.includes(head)) return json({ message: 'not a fast forward' }, 422)
      head = body.sha
      return json({ object: { sha: head } })
    }
    let m = g.match(/^\/commits\/(\w+)$/)
    if (m) return json({ tree: { sha: commits.get(m[1])!.tree } })
    m = g.match(/^\/trees\/(\w+)$/)
    if (m) return json({ tree: [...trees.get(m[1])!].map(([p, s]) => ({ path: p, sha: s, type: 'blob' })) })
    m = g.match(/^\/blobs\/(\w+)$/)
    if (m) return new Response(new Uint8Array(blobs.get(m[1])!))
    if (g === '/blobs' && method === 'POST') return json({ sha: addBlob(Buffer.from(body.content, 'base64')) }, 201)
    if (g === '/trees' && method === 'POST') {
      const files = new Map(trees.get(body.base_tree))
      for (const e of body.tree) files.set(e.path, e.sha)
      return json({ sha: addTree(files) }, 201)
    }
    if (g === '/commits' && method === 'POST') return json({ sha: addCommit(body.tree, body.parents) }, 201)
    return json({ message: 'Not Found' }, 404)
  })

  const files = () => trees.get(commits.get(head)!.tree)!
  const read = (p: string) => blobs.get(files().get(p)!)!.toString()
  /** another device commits files straight to the branch */
  const commitFiles = (add: Record<string, Buffer | string>) => {
    const f = new Map(files())
    for (const [p, c] of Object.entries(add)) f.set(p, addBlob(Buffer.from(c)))
    head = addCommit(addTree(f), [head])
  }
  return { calls, fetchFn, files, read, commitFiles, blobs }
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

describe('repository sync', () => {
  beforeEach(freshDb)

  it('rejects a bad token without saving it', async () => {
    vi.stubGlobal('fetch', fakeGitHub().fetchFn)
    await expect(connect('bad')).rejects.toThrow('トークンが無効')
    expect(await getMeta('sync')).toBeUndefined()
  })

  it('refuses a public repository', async () => {
    vi.stubGlobal('fetch', fakeGitHub({ isPrivate: false }).fetchFn)
    await expect(connect('good')).rejects.toThrow('非公開')
    expect(await getMeta('sync')).toBeUndefined()
  })

  it('uploads this device’s pack, and a second device receives it', async () => {
    const gh = fakeGitHub()
    vi.stubGlobal('fetch', gh.fetchFn)
    const d = await db()
    await d.put('books', book)
    await d.put('items', item)
    await d.put('media', new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mpeg' }), 'q7.mp3')
    await connect('good')
    expect([...gh.files().keys()].sort()).toEqual(['README.md', 'books/b1.json', 'media/q7.mp3', 'progress.json'])
    expect((await getMeta<SyncConfig>('sync'))?.lastError).toBeUndefined()

    // a phone with nothing on it
    await freshDb()
    const n = await connect('good')
    expect(n).toBeGreaterThan(0)
    const d2 = await db()
    expect((await d2.get('books', 'b1'))?.title).toBe('Test Book')
    expect((await d2.get('items', item.id))?.audio).toEqual(['q7.mp3'])
    const m = await d2.get('media', 'q7.mp3')
    expect(new Uint8Array(await m!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
    expect(m!.type).toBe('audio/mpeg')

    // nothing new on either side: no commit
    gh.calls.length = 0
    expect(await syncNow()).toBe(0)
    expect(gh.calls.filter(c => c.startsWith('POST') || c.startsWith('PATCH'))).toEqual([])
  })

  it('does not upload a pack the repository already has', async () => {
    const gh = fakeGitHub()
    vi.stubGlobal('fetch', gh.fetchFn)
    const d = await db()
    await d.put('books', book)
    await d.put('items', item)
    await connect('good')
    const before = gh.blobs.size
    // a second device that imported the same pack itself
    await freshDb()
    const d2 = await db()
    await d2.put('books', book)
    await d2.put('items', item)
    gh.calls.length = 0
    await connect('good')
    expect(gh.blobs.size).toBe(before)
    expect(gh.calls).not.toContain('POST /repos/me/toeic-trainer-data/git/blobs')
  })

  it('merges another device’s history and pushes the union', async () => {
    const gh = fakeGitHub()
    vi.stubGlobal('fetch', gh.fetchFn)
    await connect('good')
    gh.commitFiles({ 'progress.json': JSON.stringify(otherDevice(await exportProgress())) })

    expect(await syncNow()).toBeGreaterThan(0)
    expect((await allQState()).get('x#1')?.seen).toBe(1)
    expect((await (await db()).getAll('attempts')).length).toBe(1)
  })

  it('starts over when another device committed in between', async () => {
    const gh = fakeGitHub()
    vi.stubGlobal('fetch', gh.fetchFn)
    await connect('good')
    // the phone commits right after this device reads HEAD
    let once = true
    const inner = gh.fetchFn.getMockImplementation()!
    gh.fetchFn.mockImplementation(async (url: string, init?: RequestInit) => {
      const r = await inner(url, init)
      if (once && url.includes('/git/trees/') && !init?.method) {
        once = false
        gh.commitFiles({ 'progress.json': JSON.stringify(otherDevice(await exportProgress())) })
      }
      return r
    })
    await (await db()).put('notes', { itemId: 'n1', flagged: true, memo: '', updatedAt: 5 })
    await syncNow()
    expect((await getMeta<SyncConfig>('sync'))?.lastError).toBeUndefined()
    const pushed = JSON.parse(gh.read('progress.json')) as Backup
    expect(pushed.notes.map(n => n.itemId)).toEqual(['n1'])
    expect(pushed.qstate.map(q => q.key)).toEqual(['x#1'])
  })

  it('keeps the error for the screen instead of throwing from the background', async () => {
    vi.stubGlobal('fetch', fakeGitHub().fetchFn)
    await connect('good')
    const cfg = (await getMeta<SyncConfig>('sync'))!
    await (await db()).put('meta', { ...cfg, token: 'revoked' }, 'sync')
    await syncNow()
    expect((await getMeta<SyncConfig>('sync'))?.lastError).toContain('トークンが無効')
  })
})
