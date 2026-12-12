// Automatic sync of the learning history between devices through one secret
// GitHub Gist. Every device holds a token that may only touch gists; a sync
// downloads the gist, merges it into this device (the same union merge as a
// backup import, so order and repetition don't matter), then uploads the
// merged result. Devices converge however their syncs interleave.
//
// The gist holds answers, review state, ★, memos, sessions and study time —
// never the book's content, which stays in each device's imported pack.
import { useEffect, useState } from 'react'
import { exportProgress, importProgress, type Backup } from './backup'
import { getMeta, localChanges, setMeta } from './db'

const API = 'https://api.github.com'
const FILE = 'toeic-progress.json'
const DESCRIPTION = 'TOEIC トレーナー 学習履歴（自動同期・アプリが書き込みます）'

export interface SyncConfig {
  token: string
  gistId: string
  login: string
  lastSync?: number
  lastError?: string
}

export type SyncState =
  | { kind: 'off' }
  | { kind: 'idle'; cfg: SyncConfig }
  | { kind: 'busy'; cfg: SyncConfig }

const bus = new EventTarget()
let state: SyncState = { kind: 'off' }
const set = (s: SyncState) => { state = s; bus.dispatchEvent(new Event('state')) }

async function gh(token: string, path: string, init: RequestInit = {}) {
  const r = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
    cache: 'no-store',
  })
  if (r.status === 401) throw new Error('トークンが無効です（期限切れか、取り消された可能性があります）')
  if (r.status === 403 || r.status === 404) {
    const m = (await r.json().catch(() => ({}))) as { message?: string }
    throw new Error(`GitHub が拒否しました: ${m.message ?? r.status}（トークンに gist の権限があるか確認してください）`)
  }
  if (!r.ok) throw new Error(`GitHub: ${r.status}`)
  return r.json()
}

interface Gist {
  id: string
  description: string | null
  files: Record<string, { content?: string; truncated?: boolean; raw_url?: string } | null>
}

/** The gist's progress file, following raw_url when the API truncates a large file. */
async function readGist(token: string, id: string): Promise<Backup | null> {
  const g = (await gh(token, `/gists/${id}`)) as Gist
  const f = g.files[FILE]
  if (!f) return null
  const text = f.truncated && f.raw_url ? await (await fetch(f.raw_url, { cache: 'no-store' })).text() : f.content ?? ''
  if (!text.trim()) return null
  return JSON.parse(text) as Backup
}

const body = (b: Backup) => JSON.stringify({ files: { [FILE]: { content: JSON.stringify(b) } } })
/** what a backup holds, without the timestamp of when it was written */
const essence = (b: Backup | null) => (b ? JSON.stringify({ ...b, exportedAt: '' }) : '')

/**
 * Check the token and find this user's sync gist, creating it on first use.
 * A second device given a token of the same account finds the same gist.
 */
export async function connect(token: string) {
  token = token.trim()
  if (!token) throw new Error('トークンを入力してください')
  const me = (await gh(token, '/user')) as { login: string }
  let gistId = ''
  for (let page = 1; page <= 10 && !gistId; page++) {
    const list = (await gh(token, `/gists?per_page=100&page=${page}`)) as Gist[]
    gistId = list.find(g => g.files[FILE] && g.description === DESCRIPTION)?.id ?? ''
    if (list.length < 100) break
  }
  if (!gistId) {
    const g = (await gh(token, '/gists', {
      method: 'POST',
      body: JSON.stringify({ description: DESCRIPTION, public: false,
                             files: { [FILE]: { content: JSON.stringify(await exportProgress()) } } }),
    })) as Gist
    gistId = g.id
  }
  const cfg: SyncConfig = { token, gistId, login: me.login }
  await setMeta('sync', cfg)
  set({ kind: 'idle', cfg })
  return syncNow()
}

export async function disconnect() {
  await setMeta('sync', undefined)
  set({ kind: 'off' })
}

let running: Promise<number> | null = null
let again = false

/**
 * Pull, merge, push. Returns how many records the merge changed here, so the
 * caller can reload the library when another device brought something new.
 */
export function syncNow(): Promise<number> {
  if (running) { again = true; return running }
  running = (async () => {
    let total = 0
    do {
      again = false
      const cfg = await getMeta<SyncConfig>('sync')
      if (!cfg?.token) { set({ kind: 'off' }); return total }
      set({ kind: 'busy', cfg })
      try {
        const remote = await readGist(cfg.token, cfg.gistId)
        if (remote) total += (await importProgress(remote)).changed
        const mine = await exportProgress()
        if (essence(mine) !== essence(remote)) {
          await gh(cfg.token, `/gists/${cfg.gistId}`, { method: 'PATCH', body: body(mine) })
        }
        const ok: SyncConfig = { ...cfg, lastSync: Date.now(), lastError: undefined }
        await setMeta('sync', ok)
        set({ kind: 'idle', cfg: ok })
      } catch (e) {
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
/** Sync soon: a few seconds after a finished session or a memo, half a minute after single answers. */
function schedule(ms: number, onPulled: () => void) {
  clearTimeout(timer)
  timer = setTimeout(() => { void syncNow().then(n => { if (n) onPulled() }) }, ms)
}

/**
 * Keep this device in sync while the app runs: on start, when it comes back to
 * the foreground, and after local changes. `onPulled` reloads the library when
 * another device's history arrived.
 */
export function useAutoSync(onPulled: () => void) {
  useEffect(() => {
    let lastVisible = 0
    void getMeta<SyncConfig>('sync').then(cfg => {
      if (!cfg?.token) return
      set({ kind: 'idle', cfg })
      lastVisible = Date.now()
      void syncNow().then(n => { if (n) onPulled() })
    })
    const onChange = (e: Event) => {
      if (state.kind === 'off') return
      schedule((e as CustomEvent<{ urgent: boolean }>).detail?.urgent ? 3000 : 30000, onPulled)
    }
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || state.kind === 'off') return
      if (Date.now() - lastVisible < 60000) return
      lastVisible = Date.now()
      void syncNow().then(n => { if (n) onPulled() })
    }
    localChanges.addEventListener('change', onChange)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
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

/** Where to make the token: a classic token with only the gist scope, prefilled. */
export const TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=gist&description=TOEIC%20Trainer%20sync'
