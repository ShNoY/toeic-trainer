import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { exportProgress, type Backup } from './backup'
import { _resetDb, allQState, db, getMeta } from './db'
import { connect, syncNow, type SyncConfig } from './sync'

const FILE = 'toeic-progress.json'

/** A stand-in for the GitHub API: one account, its gists, and a log of calls. */
function fakeGitHub() {
  const gists = new Map<string, { description: string; content: string }>()
  const calls: string[] = []
  let n = 0
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
  const view = (id: string) => {
    const g = gists.get(id)!
    return { id, description: g.description, files: { [FILE]: { content: g.content, truncated: false } } }
  }
  const fetchFn = vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.github.com', '').split('?')[0]
    const method = init.method ?? 'GET'
    calls.push(`${method} ${path}`)
    if ((init.headers as Record<string, string>).Authorization !== 'Bearer good') return json({ message: 'Bad credentials' }, 401)
    if (path === '/user') return json({ login: 'me' })
    if (path === '/gists' && method === 'GET') return json([...gists.keys()].map(view))
    if (path === '/gists' && method === 'POST') {
      const b = JSON.parse(init.body as string)
      const id = `g${++n}`
      gists.set(id, { description: b.description, content: b.files[FILE].content })
      return json(view(id), 201)
    }
    const m = path.match(/^\/gists\/(\w+)$/)
    if (m && method === 'GET') return json(view(m[1]))
    if (m && method === 'PATCH') {
      gists.get(m[1])!.content = JSON.parse(init.body as string).files[FILE].content
      return json(view(m[1]))
    }
    return json({}, 404)
  })
  return { gists, calls, fetchFn }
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

describe('gist sync', () => {
  beforeEach(freshDb)

  it('rejects a bad token without saving it', async () => {
    const gh = fakeGitHub()
    vi.stubGlobal('fetch', gh.fetchFn)
    await expect(connect('bad')).rejects.toThrow('トークンが無効')
    expect(await getMeta('sync')).toBeUndefined()
  })

  it('creates the gist once, and a second device finds it', async () => {
    const gh = fakeGitHub()
    vi.stubGlobal('fetch', gh.fetchFn)
    await connect('good')
    await connect('good')
    expect(gh.gists.size).toBe(1)
    expect((await getMeta<SyncConfig>('sync'))?.gistId).toBe('g1')
  })

  it('pulls another device’s history, pushes the union, and is quiet when nothing changed', async () => {
    const gh = fakeGitHub()
    vi.stubGlobal('fetch', gh.fetchFn)
    await connect('good')
    // the phone wrote its history into the gist
    gh.gists.get('g1')!.content = JSON.stringify(otherDevice(await exportProgress()))

    const changed = await syncNow()
    expect(changed).toBeGreaterThan(0)
    expect((await allQState()).get('x#1')?.seen).toBe(1)
    expect((await (await db()).getAll('attempts')).length).toBe(1)
    const pushed = JSON.parse(gh.gists.get('g1')!.content) as Backup
    expect(pushed.studyTime?.phone).toEqual({ '2026-12-01': 600 })

    gh.calls.length = 0
    expect(await syncNow()).toBe(0)
    expect(gh.calls).not.toContain('PATCH /gists/g1')
  })

  it('keeps the error for the screen instead of throwing from the background', async () => {
    const gh = fakeGitHub()
    vi.stubGlobal('fetch', gh.fetchFn)
    await connect('good')
    const cfg = (await getMeta<SyncConfig>('sync'))!
    await (await db()).put('meta', { ...cfg, token: 'revoked' }, 'sync')
    await syncNow()
    expect((await getMeta<SyncConfig>('sync'))?.lastError).toContain('トークンが無効')
  })
})
