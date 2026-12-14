// Automatic sync between devices through the user's own Google Drive. Signing
// in with Google is all a device needs. Everything lives in the app's hidden
// folder in that Drive (appDataFolder: only this app can see it, it doesn't
// show up among the user's files, and it counts against their Drive storage):
//
//   books/<bookId>.json   one book and its items, as a pack would carry them
//   media/<name>          audio and images
//   progress.json         answers, review state, ★, memos, sessions, study time
//
// Each file carries the git-style SHA-1 of its bytes in appProperties.sha, so a
// device downloads only what changed since it last looked and never uploads a
// file Drive already has (two devices that imported the same pack). History is
// merged as a union (the same merge as a backup import), so when two devices
// write progress.json at once and one overwrites the other, the next sync on
// the overwritten device puts its part back: they converge anyway.
//
// Sign-in is Google's OAuth redirect: the page goes to accounts.google.com and
// comes back with an access token in the URL fragment. There is no server, so a
// token lasts an hour; after that, the app goes back to Google with
// prompt=none, which returns a new token straight away while the device is
// still signed in to Google: the screen blinks and that's all. Only when Google
// wants the user (signed out, consent revoked) does the button come back.
import { useEffect, useState } from 'react'
import { exportProgress, importProgress, type Backup } from './backup'
import { addPending, db, getMeta, localChanges, setMeta } from './db'
import { mimeOf } from './importPack'
import { studying } from './route'
import type { Book, Item } from './types'

/** OAuth client ID of the Google Cloud project (public by design; it only works from the origins registered there). */
export const GOOGLE_CLIENT_ID: string = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? ''
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata'
const DRIVE = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3'
const PROGRESS = 'progress.json'

export interface SyncConfig {
  /** Google account, also the login_hint for silent sign-in */
  email: string
  name?: string
  token?: string
  /** ms epoch when the token stops working */
  expires?: number
  lastSync?: number
  lastError?: string
}

export interface SyncStep { label: string; done: number; total: number }

export type SyncState =
  | { kind: 'off'; notice?: string }
  /** `login`: the token ran out and Google needs a tap to give a new one */
  | { kind: 'idle'; cfg: SyncConfig; login?: boolean }
  | { kind: 'busy'; cfg: SyncConfig; step?: SyncStep }

const bus = new EventTarget()
let state: SyncState = { kind: 'off' }
const set = (s: SyncState) => { state = s; bus.dispatchEvent(new Event('state')) }

class SignedOut extends Error { constructor() { super('Google のログインが切れました') } }

type Stored = SyncConfig & { repo?: string }

// ---- sign-in

const RETURN = 'toeic-auth-return'
const STATE = 'toeic-auth-state'
const SILENT = 'toeic-auth-silent'

const redirectUri = () => location.origin + import.meta.env.BASE_URL

/**
 * Go to Google to sign in. With `hint` (the account already used here) and
 * `silent`, Google answers without showing anything if it can.
 */
export function signIn(hint?: string, silent = false) {
  if (!GOOGLE_CLIENT_ID) throw new Error('Google ログインの設定がまだです')
  const nonce = crypto.randomUUID()
  sessionStorage.setItem(STATE, nonce)
  sessionStorage.setItem(RETURN, location.hash)
  if (silent) localStorage.setItem(SILENT, String(Date.now()))
  const p = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri(),
    response_type: 'token',
    scope: SCOPE,
    include_granted_scopes: 'true',
    state: nonce,
  })
  if (silent) p.set('prompt', 'none')
  else if (!hint) p.set('prompt', 'select_account')
  if (hint) p.set('login_hint', hint)
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${p}`)
}

type Returned = { token: string; expires: number } | { error: string }
let returned: Returned | null = null

/**
 * Pick up Google's answer from the URL fragment before the router sees it, and
 * put back the screen the user was on. Call once, before rendering.
 */
export function takeRedirect() {
  const h = location.hash.slice(1)
  if (!/(^|&)(access_token|error)=/.test(h)) return
  const p = new URLSearchParams(h)
  const ok = !!p.get('state') && p.get('state') === sessionStorage.getItem(STATE)
  const back = sessionStorage.getItem(RETURN) ?? ''
  sessionStorage.removeItem(STATE)
  sessionStorage.removeItem(RETURN)
  history.replaceState(null, '', location.pathname + location.search + back)
  if (!ok) return
  const token = p.get('access_token')
  if (token && !(p.get('scope') ?? '').split(' ').includes(SCOPE)) returned = { error: 'scope' }
  else if (token) returned = { token, expires: Date.now() + (Number(p.get('expires_in')) || 3600) * 1000 }
  else returned = { error: p.get('error') ?? 'unknown' }
}

/** Use a token Google just gave, or report why it didn't. */
async function takeReturned() {
  const r = returned
  returned = null
  if (!r) return
  const prev = await getMeta<Stored>('sync')
  if ('error' in r) {
    if (prev?.email && !prev.repo) {
      // silent sign-in found no Google session on this device: the button it is
      set({ kind: 'idle', cfg: prev, login: true })
    } else {
      set({ kind: 'off', notice: r.error === 'scope'
        ? '「Google ドライブのアプリデータ」へのアクセスにチェックを入れて、もう一度ログインしてください'
        : r.error === 'access_denied' ? 'ログインがキャンセルされました' : `Google ログインに失敗しました（${r.error}）` })
    }
    return
  }
  const about = (await (await drive(r.token, `${DRIVE}/about?fields=user(emailAddress,displayName)`)).json()) as
    { user: { emailAddress: string; displayName?: string } }
  const email = about.user.emailAddress
  const same = !!prev?.email && prev.email === email && !prev.repo
  if (!same) {
    // a device new to this Drive offers everything it has; files Drive already holds are skipped by hash
    await setMeta('syncFiles', undefined)
    await addPending(await everythingLocal())
  }
  const cfg: SyncConfig = {
    ...(same ? prev : {}), email, name: about.user.displayName, token: r.token, expires: r.expires,
  }
  await setMeta('sync', cfg)
  set({ kind: 'idle', cfg })
}

/** Stop syncing on this device. Its data and the Drive copy stay. */
export async function disconnect() {
  const cfg = await getMeta<SyncConfig>('sync')
  await setMeta('sync', undefined)
  set({ kind: 'off' })
  if (cfg?.token) {
    void fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(cfg.token)}`, { method: 'POST' }).catch(() => {})
  }
}

// ---- Drive

async function drive(token: string, url: string, init: RequestInit = {}) {
  const r = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...init.headers }, cache: 'no-store' })
  if (r.status === 401) throw new SignedOut()
  if (r.status === 403) {
    const m = (await r.json().catch(() => ({}))) as { error?: { message?: string } }
    throw new Error(`Google ドライブが拒否しました: ${m.error?.message ?? 403}`)
  }
  if (r.status === 507 || r.status === 413) throw new Error('Google ドライブの空き容量が足りません')
  if (!r.ok) throw new Error(`Google ドライブ: ${r.status}`)
  return r
}

interface DriveFile { id: string; name: string; appProperties?: { sha?: string } }

/** Every file in the app folder, by name. If two devices created the same name at once, the newest wins. */
async function listAll(token: string) {
  const out = new Map<string, DriveFile>()
  let page = ''
  do {
    const q = new URLSearchParams({
      spaces: 'appDataFolder', pageSize: '1000', orderBy: 'modifiedTime desc',
      fields: 'nextPageToken,files(id,name,appProperties)',
    })
    if (page) q.set('pageToken', page)
    const r = (await (await drive(token, `${DRIVE}/files?${q}`)).json()) as { files: DriveFile[]; nextPageToken?: string }
    for (const f of r.files) if (!out.has(f.name)) out.set(f.name, f)
    page = r.nextPageToken ?? ''
  } while (page)
  return out
}

/** Create or replace one file, its hash in appProperties. */
async function upload(token: string, name: string, bytes: Uint8Array, sha: string, id?: string) {
  const b = `toeic${crypto.randomUUID()}`
  const meta = id ? { appProperties: { sha } } : { name, parents: ['appDataFolder'], appProperties: { sha } }
  const body = new Blob([
    `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
    `--${b}\r\nContent-Type: ${name.startsWith('media/') ? mimeOf(name) : 'application/json'}\r\n\r\n`,
    bytes as BlobPart, `\r\n--${b}--`,
  ])
  const url = id ? `${UPLOAD}/files/${id}?uploadType=multipart&fields=id` : `${UPLOAD}/files?uploadType=multipart&fields=id`
  const r = (await (await drive(token, url, {
    method: id ? 'PATCH' : 'POST', body, headers: { 'Content-Type': `multipart/related; boundary=${b}` },
  })).json()) as { id: string }
  return r.id
}

// ---- hashes, so identical files on two devices are never uploaded twice

const enc = new TextEncoder()

async function gitSha(bytes: Uint8Array) {
  const head = enc.encode(`blob ${bytes.length}\0`)
  const buf = new Uint8Array(head.length + bytes.length)
  buf.set(head); buf.set(bytes, head.length)
  const d = new Uint8Array(await crypto.subtle.digest('SHA-1', buf))
  return [...d].map(b => b.toString(16).padStart(2, '0')).join('')
}

/** A book as stored in Drive. Items come in key order, so every device writes the same bytes. */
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

/** Paths of everything this device holds that Drive should have. */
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

// ---- sync

let running: Promise<number> | null = null
let again = false

async function syncOnce(token: string, step: (s?: SyncStep) => void): Promise<number> {
  const remote = await listAll(token)
  const known = (await getMeta<Record<string, string>>('syncFiles')) ?? {}
  const d = await db()
  const get = (f: DriveFile) => drive(token, `${DRIVE}/files/${f.id}?alt=media`)
  const sha = (f: DriveFile) => f.appProperties?.sha ?? f.id
  let changed = 0

  // 1. content another device added
  const books = [...remote.values()].filter(f => f.name.startsWith('books/') && known[f.name] !== sha(f))
  for (const f of books) {
    const { book, items } = (await (await get(f)).json()) as { book: Book; items: Item[] }
    const tx = d.transaction(['books', 'items'], 'readwrite')
    await tx.objectStore('books').put(book)
    for (const it of items) await tx.objectStore('items').put(it)
    await tx.done
    known[f.name] = sha(f)
    changed++
  }
  const media = [...remote.values()].filter(f => f.name.startsWith('media/') && known[f.name] !== sha(f))
  let got = 0
  await pool(media, 6, async f => {
    const name = f.name.slice(6)
    const buf = await (await get(f)).arrayBuffer()
    await d.put('media', new Blob([buf], { type: mimeOf(name) }), name)
    known[f.name] = sha(f)
    if (++got % 20 === 0) await setMeta('syncFiles', known) // resume here if the app is closed midway
    step({ label: '問題の音声・画像を受け取り中', done: got, total: media.length })
  })
  if (books.length || media.length) { await setMeta('syncFiles', known); changed++ }

  // 2. history
  const rp = remote.get(PROGRESS)
  if (rp && known[PROGRESS] !== sha(rp)) {
    const b = (await (await get(rp)).json()) as Backup
    changed += (await importProgress(b)).changed
  }

  // 3. what this device has that Drive lacks
  const put = async (path: string, bytes: Uint8Array) => {
    const s = await gitSha(bytes)
    const f = remote.get(path)
    if (f?.appProperties?.sha !== s) {
      const id = await upload(token, path, bytes, s, f?.id)
      remote.set(path, { id, name: path, appProperties: { sha: s } })
    }
    known[path] = s
  }
  const pending = (await getMeta<string[]>('syncPending')) ?? []
  let sent = 0
  await pool(pending, 4, async path => {
    const bytes = await localFile(path)
    if (bytes) await put(path, bytes)
    if (++sent % 20 === 0) await setMeta('syncFiles', known)
    step({ label: '問題を Google ドライブに送信中', done: sent, total: pending.length })
  })
  step(undefined)
  const mine = await exportProgress()
  await put(PROGRESS, enc.encode(JSON.stringify({ ...mine, exportedAt: '' })))

  await setMeta('syncFiles', known)
  if (pending.length) await setMeta('syncPending', ((await getMeta<string[]>('syncPending')) ?? []).filter(p => !pending.includes(p)))
  return changed
}

/** The token ran out: go back to Google quietly, unless a question is on screen or that just failed. */
function relogin(cfg: SyncConfig) {
  set({ kind: 'idle', cfg, login: true })
  const lastTry = Number(localStorage.getItem(SILENT) ?? 0)
  if (!studying() && document.visibilityState === 'visible' && Date.now() - lastTry > 10 * 60_000) signIn(cfg.email, true)
}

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
      const cfg = await getMeta<Stored>('sync')
      if (!cfg?.email || cfg.repo) { set({ kind: 'off' }); return total }
      if (!cfg.token || (cfg.expires ?? 0) < Date.now() + 60_000) { relogin(cfg); return total }
      set({ kind: 'busy', cfg })
      try {
        total += await syncOnce(cfg.token, step => set({ kind: 'busy', cfg, step }))
        const ok: SyncConfig = { ...cfg, lastSync: Date.now(), lastError: undefined }
        await setMeta('sync', ok)
        set({ kind: 'idle', cfg: ok })
      } catch (e) {
        if (e instanceof SignedOut) {
          const out: SyncConfig = { ...cfg, token: undefined }
          await setMeta('sync', out)
          relogin(out)
          break
        }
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
    void (async () => {
      await takeReturned().catch(e => set({ kind: 'off', notice: e instanceof Error ? e.message : String(e) }))
      const cfg = await getMeta<Stored>('sync')
      if (!cfg) return
      if (cfg.repo) {
        // the previous version synced through a GitHub repository
        await setMeta('sync', undefined)
        set({ kind: 'off', notice: '同期が Google ログインだけで使えるようになりました。下のボタンから Google でログインしてください（GitHub のトークンはもう要りません）。' })
        return
      }
      if (state.kind === 'off') set({ kind: 'idle', cfg })
      pull()
    })()
    const onChange = (e: Event) => {
      if (state.kind === 'off') return
      schedule((e as CustomEvent<{ urgent: boolean }>).detail?.urgent ? 3000 : 30000, onPulled)
    }
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || state.kind === 'off') return
      if (Date.now() - last >= 30000) pull()
    }
    // a token that ran out while a question was on screen: renew it once the user moves off
    const onRoute = () => { if (state.kind === 'idle' && state.login && !studying()) pull() }
    const tick = setInterval(() => {
      if (document.visibilityState === 'visible' && state.kind === 'idle' && Date.now() - last >= 120000) pull()
    }, 30000)
    localChanges.addEventListener('change', onChange)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('hashchange', onRoute)
    return () => {
      clearInterval(tick)
      localChanges.removeEventListener('change', onChange)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('hashchange', onRoute)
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

/** For tests: hand a token straight in, as if Google had just redirected back with it. */
export async function _signedIn(token: string, expires = Date.now() + 3600_000) {
  returned = { token, expires }
  await takeReturned()
  return syncNow()
}
