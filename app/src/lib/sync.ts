// Automatic sync between devices through one PRIVATE GitHub repository the
// user owns (toeic-trainer-data). It holds both the content and the history:
//
//   books/<bookId>.json   one book and its items, as a pack would carry them
//   media/<name>          audio and images
//   progress.json         answers, review state, ★, memos, sessions, study time
//
// Every device holds a fine-grained token that can read and write only that
// repository. A sync reads HEAD's tree and downloads any book or media file
// whose blob changed since this device last saw it, merges progress.json (the
// same union merge as a backup import), then commits in ONE commit whatever
// this device has that the repository lacks: a pack imported here, newer
// progress. If another device moved HEAD in between, the ref update is refused
// and the sync starts over, so devices converge however their syncs interleave.
//
// The repository must be private; connect() refuses a public one, since the
// books are the user's own copies and must not be published.
import { useEffect, useState } from 'react'
import { exportProgress, importProgress, type Backup } from './backup'
import { addPending, db, getMeta, localChanges, setMeta } from './db'
import { mimeOf } from './importPack'
import type { Book, Item } from './types'

const API = 'https://api.github.com'
export const REPO_NAME = 'toeic-trainer-data'
const PROGRESS = 'progress.json'

export interface SyncConfig {
  token: string
  login: string
  /** owner/name */
  repo: string
  branch: string
  lastSync?: number
  lastError?: string
}

export interface SyncStep { label: string; done: number; total: number }

export type SyncState =
  | { kind: 'off'; notice?: string }
  | { kind: 'idle'; cfg: SyncConfig }
  | { kind: 'busy'; cfg: SyncConfig; step?: SyncStep }

const bus = new EventTarget()
let state: SyncState = { kind: 'off' }
const set = (s: SyncState) => { state = s; bus.dispatchEvent(new Event('state')) }

class Conflict extends Error {}

type GhInit = RequestInit & { raw?: boolean }

async function gh(token: string, path: string, init: GhInit = {}) {
  const { raw, ...rest } = init
  const r = await fetch(`${API}${path}`, {
    ...rest,
    headers: {
      Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(rest.body ? { 'Content-Type': 'application/json' } : {}),
    },
    cache: 'no-store',
  })
  if (r.status === 401) throw new Error('トークンが無効です（期限切れか、取り消された可能性があります）')
  if (r.status === 422 && path.includes('/git/refs/')) throw new Conflict('another device moved HEAD')
  if (r.status === 403 || r.status === 404) {
    const m = (await r.json().catch(() => ({}))) as { message?: string }
    throw new Error(`GitHub が拒否しました: ${m.message ?? r.status}（トークンで ${REPO_NAME} を選び、Contents を Read and write にしたか確認してください）`)
  }
  if (r.status === 409) throw new Error(`${REPO_NAME} が空です。README などを1つ入れてから、もう一度試してください`)
  if (!r.ok) throw new Error(`GitHub: ${r.status}`)
  return raw ? r : r.json()
}

// ---- git blob ids, so identical files on two devices are never uploaded twice

const enc = new TextEncoder()

async function gitSha(bytes: Uint8Array) {
  const head = enc.encode(`blob ${bytes.length}\0`)
  const buf = new Uint8Array(head.length + bytes.length)
  buf.set(head); buf.set(bytes, head.length)
  const d = new Uint8Array(await crypto.subtle.digest('SHA-1', buf))
  return [...d].map(b => b.toString(16).padStart(2, '0')).join('')
}

function base64(bytes: Uint8Array) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/** A book as stored in the repository. Items come in key order, so every device writes the same bytes. */
async function bookFile(bookId: string): Promise<Uint8Array | null> {
  const d = await db()
  const book = await d.get('books', bookId)
  if (!book) return null
  const items = await d.getAllFromIndex('items', 'book', bookId)
  return enc.encode(JSON.stringify({ book, items }))
}

async function localFile(path: string): Promise<Uint8Array | null> {
  if (path.startsWith('books/')) return bookFile(path.slice(6, -5))
  if (path.startsWith('media/')) {
    const b = await (await db()).get('media', path.slice(6))
    return b ? new Uint8Array(await b.arrayBuffer()) : null
  }
  return null
}

/** Paths of everything this device holds that the repository should have. */
async function everythingLocal() {
  const d = await db()
  const books = (await d.getAllKeys('books')).map(k => `books/${k}.json`)
  const media = (await d.getAllKeys('media')).map(k => `media/${k}`)
  return [...books, ...media]
}

/** Run `f` over `xs`, `n` at a time. */
async function pool<T>(xs: T[], n: number, f: (x: T) => Promise<void>) {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(n, xs.length) }, async () => {
    while (i < xs.length) await f(xs[i++])
  }))
}

// ---- connect / disconnect

/** Where to make the token: fine-grained, Contents read/write, a year. The repository is picked on the page. */
export const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new?' + new URLSearchParams({
  name: 'TOEIC Trainer sync',
  description: `TOEIC トレーナーの同期用。Repository access で ${REPO_NAME} だけを選ぶ`,
  expires_in: '366',
  contents: 'write',
})

/** Check the token and the repository, then sync. A second device given a token for the same repository joins it. */
export async function connect(token: string) {
  token = token.trim()
  if (!token) throw new Error('トークンを入力してください')
  const me = (await gh(token, '/user')) as { login: string }
  const repo = `${me.login}/${REPO_NAME}`
  let info: { private: boolean; default_branch: string }
  try {
    info = (await gh(token, `/repos/${repo}`)) as typeof info
  } catch {
    throw new Error(`${repo} が見つかりません。トークンの Repository access で ${REPO_NAME} を選んだか確認してください`)
  }
  if (!info.private) throw new Error(`${repo} が公開リポジトリになっています。本の内容を置くので、非公開（Private）にしてください`)
  // a device that never synced offers everything it has; identical files are skipped by hash
  if (!(await getMeta('syncFiles'))) await addPending(await everythingLocal())
  const cfg: SyncConfig = { token, login: me.login, repo, branch: info.default_branch }
  await setMeta('sync', cfg)
  set({ kind: 'idle', cfg })
  return syncNow()
}

export async function disconnect() {
  await setMeta('sync', undefined)
  set({ kind: 'off' })
}

// ---- sync

let running: Promise<number> | null = null
let again = false
/** blob shas this session already uploaded, so a retry after a conflict doesn't upload them again */
const uploaded = new Set<string>()

interface TreeEntry { path: string; sha: string; type: string }

async function syncOnce(cfg: SyncConfig, step: (s?: SyncStep) => void): Promise<number> {
  const t = cfg.token, base = `/repos/${cfg.repo}/git`
  const ref = (await gh(t, `${base}/ref/heads/${cfg.branch}`)) as { object: { sha: string } }
  const head = ref.object.sha
  const commit = (await gh(t, `${base}/commits/${head}`)) as { tree: { sha: string } }
  const tree = (await gh(t, `${base}/trees/${commit.tree.sha}?recursive=1`)) as { tree: TreeEntry[] }
  const remote = new Map(tree.tree.filter(e => e.type === 'blob').map(e => [e.path, e.sha]))
  const known = (await getMeta<Record<string, string>>('syncFiles')) ?? {}
  const d = await db()
  let changed = 0

  // 1. content another device added
  const fetchBlob = async (sha: string) => (await gh(t, `${base}/blobs/${sha}`, { raw: true })) as Response
  const books = [...remote].filter(([p, s]) => p.startsWith('books/') && p.endsWith('.json') && known[p] !== s)
  for (const [p, s] of books) {
    const { book, items } = (await (await fetchBlob(s)).json()) as { book: Book; items: Item[] }
    const tx = d.transaction(['books', 'items'], 'readwrite')
    await tx.objectStore('books').put(book)
    for (const it of items) await tx.objectStore('items').put(it)
    await tx.done
    known[p] = s
    changed++
  }
  const media = [...remote].filter(([p, s]) => p.startsWith('media/') && known[p] !== s)
  let got = 0
  await pool(media, 6, async ([p, s]) => {
    const name = p.slice(6)
    const buf = await (await fetchBlob(s)).arrayBuffer()
    await d.put('media', new Blob([buf], { type: mimeOf(name) }), name)
    known[p] = s
    if (++got % 20 === 0) await setMeta('syncFiles', known) // resume here if the app is closed midway
    step({ label: '問題の音声・画像を受け取り中', done: got, total: media.length })
  })
  if (books.length || media.length) { await setMeta('syncFiles', known); changed++ }

  // 2. history
  const remoteProgress = remote.get(PROGRESS)
  if (remoteProgress && known[PROGRESS] !== remoteProgress) {
    const b = (await (await fetchBlob(remoteProgress)).json()) as Backup
    changed += (await importProgress(b)).changed
  }

  // 3. what this device has that the repository lacks
  const out: { path: string; sha: string }[] = []
  const put = async (path: string, bytes: Uint8Array) => {
    const sha = await gitSha(bytes)
    if (remote.get(path) === sha) { known[path] = sha; return }
    if (!uploaded.has(sha)) {
      await gh(t, `${base}/blobs`, { method: 'POST', body: JSON.stringify({ content: base64(bytes), encoding: 'base64' }) })
      uploaded.add(sha)
    }
    out.push({ path, sha })
  }
  const pending = (await getMeta<string[]>('syncPending')) ?? []
  let sent = 0
  await pool(pending, 3, async path => {
    const bytes = await localFile(path)
    if (bytes) await put(path, bytes)
    step({ label: '問題をリポジトリに送信中', done: ++sent, total: pending.length })
  })
  step(undefined)
  const mine = await exportProgress()
  await put(PROGRESS, enc.encode(JSON.stringify({ ...mine, exportedAt: '' })))

  if (out.length) {
    const nt = (await gh(t, `${base}/trees`, { method: 'POST', body: JSON.stringify({
      base_tree: commit.tree.sha,
      tree: out.map(o => ({ path: o.path, mode: '100644', type: 'blob', sha: o.sha })),
    }) })) as { sha: string }
    const what = out.some(o => o.path !== PROGRESS) ? 'content and progress' : 'progress'
    const c = (await gh(t, `${base}/commits`, { method: 'POST', body: JSON.stringify({
      message: `sync ${what} from a device`, tree: nt.sha, parents: [head],
    }) })) as { sha: string }
    await gh(t, `${base}/refs/heads/${cfg.branch}`, { method: 'PATCH', body: JSON.stringify({ sha: c.sha, force: false }) })
    for (const o of out) known[o.path] = o.sha
  }
  await setMeta('syncFiles', known)
  if (pending.length) await setMeta('syncPending', ((await getMeta<string[]>('syncPending')) ?? []).filter(p => !pending.includes(p)))
  return changed
}

/**
 * Pull, merge, push. Returns how many records the merge changed here, so the
 * caller can reload the library when another device brought something new.
 */
export function syncNow(): Promise<number> {
  if (running) { again = true; return running }
  running = (async () => {
    let total = 0
    let conflicts = 0
    do {
      again = false
      const cfg = await getMeta<SyncConfig>('sync')
      if (!cfg?.token || !cfg.repo) { set({ kind: 'off' }); return total }
      set({ kind: 'busy', cfg })
      try {
        total += await syncOnce(cfg, step => set({ kind: 'busy', cfg, step }))
        const ok: SyncConfig = { ...cfg, lastSync: Date.now(), lastError: undefined }
        await setMeta('sync', ok)
        set({ kind: 'idle', cfg: ok })
      } catch (e) {
        if (e instanceof Conflict && ++conflicts < 5) { again = true; continue }
        const bad: SyncConfig = { ...cfg, lastError: e instanceof Error ? e.message : String(e) }
        await setMeta('sync', bad)
        set({ kind: 'idle', cfg: bad })
        break
      }
    } while (again)
    return total
  })().finally(() => { running = null })
  return running
}

let timer: ReturnType<typeof setTimeout> | undefined
/** Sync soon: a few seconds after a finished session, a memo or an imported pack, half a minute after single answers. */
function schedule(ms: number, onPulled: () => void) {
  clearTimeout(timer)
  timer = setTimeout(() => { void syncNow().then(n => { if (n) onPulled() }) }, ms)
}

/**
 * Keep this device in sync while the app runs: on start, when it comes back to
 * the foreground, after local changes, and every couple of minutes while on
 * screen. `onPulled` reloads the library when another device brought something.
 */
export function useAutoSync(onPulled: () => void) {
  useEffect(() => {
    let last = 0
    const pull = () => { last = Date.now(); void syncNow().then(n => { if (n) onPulled() }) }
    void getMeta<SyncConfig & { gistId?: string }>('sync').then(async cfg => {
      if (!cfg?.token) return
      if (!cfg.repo) {
        // the first version synced through a gist and only the history
        await setMeta('sync', undefined)
        set({ kind: 'off', notice: '同期の仕組みが新しくなり、問題そのものも同期できるようになりました。お手数ですが、下の手順でトークンを作り直してください。' })
        return
      }
      set({ kind: 'idle', cfg })
      pull()
    })
    const onChange = (e: Event) => {
      if (state.kind === 'off') return
      schedule((e as CustomEvent<{ urgent: boolean }>).detail?.urgent ? 3000 : 30000, onPulled)
    }
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || state.kind === 'off') return
      if (Date.now() - last >= 30000) pull()
    }
    const tick = setInterval(() => {
      if (document.visibilityState === 'visible' && state.kind === 'idle' && Date.now() - last >= 120000) pull()
    }, 30000)
    localChanges.addEventListener('change', onChange)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(tick)
      localChanges.removeEventListener('change', onChange)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [onPulled])
}

export function useSyncState() {
  const [s, setS] = useState(state)
  useEffect(() => {
    const on = () => setS(state)
    bus.addEventListener('state', on)
    on()
    return () => bus.removeEventListener('state', on)
  }, [])
  return s
}
