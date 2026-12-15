// The user's Google Drive is where everything lives; this device keeps a cache.
//
// Drive holds, in the app's hidden appDataFolder (only this app sees it):
//
//   books/<bookId>.json   one book and its items, as a pack carries them
//   media/<name>          audio and images
//   progress.json         answers, review state, ★, memos, sessions, study time
//
// and the app treats it the way an ordinary app treats its server:
//
// - Reading. Books are small and come down whenever Drive has a newer one, so
//   the library is always complete. Audio and images are fetched the first time
//   a question needs them and kept, so a question opened once works offline. A
//   practice session fetches its whole queue up front (prefetch), so it never
//   waits mid-way and a sign-in running out during it doesn't matter.
// - Writing. Answers, ★ and memos are written here first and to Drive a few
//   seconds later (offline: when the device is back). progress.json is merged
//   as a union before every write, so two devices never erase each other.
//   A pack imported here is uploaded in the background, resuming if closed.
//
// Each Drive file carries the git-style SHA-1 of its bytes in appProperties.sha,
// so nothing is downloaded or uploaded twice.
//
// Sign-in is Google's OAuth redirect: the page goes to accounts.google.com and
// comes back with an access token in the URL fragment. There is no server, so a
// token lasts an hour; after that the app goes back to Google with prompt=none,
// which returns a new token straight away while the device is still signed in
// to Google: the screen blinks and that's all. Only when Google wants the user
// (signed out, consent revoked) does a button come back.
import { useEffect, useState } from 'react'
import { exportProgress, importProgress, type Backup } from './backup'
import { db, getMedia, getMeta, localChanges, setMeta } from './db'
import { mimeOf } from './mime'
import { studying } from './route'
import type { Book, Item } from './types'

/** OAuth client ID of the Google Cloud project (public by design; it only works from the origins registered there). */
export const GOOGLE_CLIENT_ID: string = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? ''
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata'
const DRIVE = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3'
const PROGRESS = 'progress.json'

export interface Account {
  /** Google account, also the login_hint for silent sign-in */
  email: string
  name?: string
  token?: string
  /** ms epoch when the token stops working */
  expires?: number
}

export type CloudState =
  | { kind: 'off'; notice?: string }
  | {
      kind: 'on'
      account: Account
      /** the token ran out and Google needs a tap to give a new one */
      login?: boolean
      /** a pack imported here still going up to Drive */
      uploading?: { done: number; total: number }
      error?: string
      /** talking to Drive right now */
      syncing?: boolean
      /** when Drive last answered without an error (this session) */
      syncedAt?: number
    }

const bus = new EventTarget()
let state: CloudState = { kind: 'off' }
const set = (s: CloudState) => { state = s; bus.dispatchEvent(new Event('state')) }
const patch = (p: Partial<Extract<CloudState, { kind: 'on' }>>) => {
  if (state.kind === 'on') set({ ...state, ...p })
}

class SignedOut extends Error { constructor() { super('Google のログインが切れました') } }

type Stored = Account & { repo?: string; gistId?: string }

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
  const known = prev?.email && !prev.repo && !prev.gistId ? prev : undefined
  if ('error' in r) {
    if (known) {
      // silent sign-in found no Google session on this device: the button it is
      set({ kind: 'on', account: { ...known, token: undefined }, login: true })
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
  if (known?.email !== email) {
    // new to this Drive: what was seen of another one means nothing here, and
    // whatever this device holds is offered (files Drive has are skipped by hash)
    await setMeta('syncFiles', undefined)
    await addPending(await everythingLocal())
  }
  const account: Account = { email, name: about.user.displayName, token: r.token, expires: r.expires }
  await setMeta('sync', account)
  set({ kind: 'on', account })
}

/** Stop using Drive on this device. What is cached here and the Drive copy stay. */
export async function signOut() {
  const a = await getMeta<Account>('sync')
  await setMeta('sync', undefined)
  set({ kind: 'off' })
  index = null
  if (a?.token) {
    void fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(a.token)}`, { method: 'POST' }).catch(() => {})
  }
}

/** A token good for at least another minute, or null (after starting a quiet renewal if that's safe now). */
async function token(): Promise<string | null> {
  if (state.kind !== 'on') return null
  const a = state.account
  if (a.token && (a.expires ?? 0) > Date.now() + 60_000) return a.token
  relogin()
  return null
}

/** The token ran out: go back to Google quietly, unless a question is on screen or that just failed. */
function relogin() {
  if (state.kind !== 'on') return
  patch({ login: true })
  const lastTry = Number(localStorage.getItem(SILENT) ?? 0)
  if (!studying() && document.visibilityState === 'visible' && Date.now() - lastTry > 10 * 60_000) {
    signIn(state.account.email, true)
  }
}

async function signedOut() {
  if (state.kind !== 'on') return
  const account = { ...state.account, token: undefined }
  await setMeta('sync', account)
  set({ ...state, account })
  relogin()
}

// ---- Drive

async function drive(t: string, url: string, init: RequestInit = {}) {
  const r = await fetch(url, { ...init, headers: { Authorization: `Bearer ${t}`, ...init.headers }, cache: 'no-store' })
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
async function listAll(t: string) {
  const out = new Map<string, DriveFile>()
  let page = ''
  do {
    const q = new URLSearchParams({
      spaces: 'appDataFolder', pageSize: '1000', orderBy: 'modifiedTime desc',
      fields: 'nextPageToken,files(id,name,appProperties)',
    })
    if (page) q.set('pageToken', page)
    const r = (await (await drive(t, `${DRIVE}/files?${q}`)).json()) as { files: DriveFile[]; nextPageToken?: string }
    for (const f of r.files) if (!out.has(f.name)) out.set(f.name, f)
    page = r.nextPageToken ?? ''
  } while (page)
  return out
}

/** Create or replace one file, its hash in appProperties. */
async function upload(t: string, name: string, bytes: Uint8Array, sha: string, id?: string) {
  const b = `toeic${crypto.randomUUID()}`
  const meta = id ? { appProperties: { sha } } : { name, parents: ['appDataFolder'], appProperties: { sha } }
  const body = new Blob([
    `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
    `--${b}\r\nContent-Type: ${name.startsWith('media/') ? mimeOf(name) : 'application/json'}\r\n\r\n`,
    bytes as BlobPart, `\r\n--${b}--`,
  ])
  const url = id ? `${UPLOAD}/files/${id}?uploadType=multipart&fields=id` : `${UPLOAD}/files?uploadType=multipart&fields=id`
  const r = (await (await drive(t, url, {
    method: id ? 'PATCH' : 'POST', body, headers: { 'Content-Type': `multipart/related; boundary=${b}` },
  })).json()) as { id: string }
  return r.id
}

const enc = new TextEncoder()

async function gitSha(bytes: Uint8Array) {
  const head = enc.encode(`blob ${bytes.length}\0`)
  const buf = new Uint8Array(head.length + bytes.length)
  buf.set(head); buf.set(bytes, head.length)
  const d = new Uint8Array(await crypto.subtle.digest('SHA-1', buf))
  return [...d].map(b => b.toString(16).padStart(2, '0')).join('')
}

/** Run `f` over `xs`, `n` at a time. */
async function pool<T>(xs: T[], n: number, f: (x: T) => Promise<void>) {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(n, xs.length) }, async () => {
    while (i < xs.length) await f(xs[i++])
  }))
}

let busy = 0

/** Run `job` with a token; a token Drive refuses starts a renewal. Errors go to the screen, not up. */
async function withToken<T>(job: (t: string) => Promise<T>): Promise<T | undefined> {
  const t = await token()
  if (!t) return undefined
  busy++
  patch({ syncing: true })
  try {
    const r = await job(t)
    patch({ error: undefined, syncedAt: Date.now() })
    return r
  } catch (e) {
    if (e instanceof SignedOut) await signedOut()
    else patch({ error: e instanceof Error ? e.message : String(e) })
    return undefined
  } finally {
    if (--busy === 0) patch({ syncing: false })
  }
}

// ---- what Drive has

/** Drive's files by name, as of the last look. */
let index: Map<string, DriveFile> | null = null
let looking: Promise<number> | null = null

/**
 * Look at Drive: note what it has, bring down books that are new or changed,
 * and merge history another device wrote. Returns how many records changed
 * here, so the caller can reload the library.
 */
export function refresh(): Promise<number> {
  looking ??= (async () => {
    const n = await withToken(async t => {
      index = await listAll(t)
      const known = (await getMeta<Record<string, string>>('syncFiles')) ?? {}
      const d = await db()
      let changed = 0
      for (const f of index.values()) {
        if (!f.name.startsWith('books/') || known[f.name] === sha(f)) continue
        const { book, items } = (await (await drive(t, `${DRIVE}/files/${f.id}?alt=media`)).json()) as { book: Book; items: Item[] }
        const tx = d.transaction(['books', 'items'], 'readwrite')
        await tx.objectStore('books').put(book)
        for (const it of items) await tx.objectStore('items').put(it)
        await tx.done
        known[f.name] = sha(f)
        changed++
      }
      changed += await pullProgress(t, known)
      await setMeta('syncFiles', known)
      return changed
    })
    return n ?? 0
  })().finally(() => { looking = null })
  return looking
}

const sha = (f: DriveFile) => f.appProperties?.sha ?? f.id

async function pullProgress(t: string, known: Record<string, string>) {
  const f = index?.get(PROGRESS)
  if (!f || known[PROGRESS] === sha(f)) return 0
  const b = (await (await drive(t, `${DRIVE}/files/${f.id}?alt=media`)).json()) as Backup
  const { changed } = await importProgress(b)
  known[PROGRESS] = sha(f)
  return changed
}

// ---- reading media

const fetching = new Map<string, Promise<Blob | undefined>>()

/**
 * An audio or image file: from this device if it has it, otherwise from Drive,
 * kept here afterwards. Undefined when neither has it (offline and never opened).
 */
export function loadMedia(name: string): Promise<Blob | undefined> {
  let p = fetching.get(name)
  if (!p) {
    p = (async () => {
      const here = await getMedia(name)
      if (here || state.kind !== 'on') return here
      if (!index) await refresh()
      const f = index?.get(`media/${name}`)
      if (!f) return undefined
      return withToken(async t => {
        const buf = await (await drive(t, `${DRIVE}/files/${f.id}?alt=media`)).arrayBuffer()
        const blob = new Blob([buf], { type: mimeOf(name) })
        await (await db()).put('media', blob, name)
        return blob
      })
    })().finally(() => fetching.delete(name))
    fetching.set(name, p)
  }
  return p
}

export const mediaOf = (i: Item) => [...i.audio, ...i.images]

/** Fetch what a session will need now, while the sign-in is fresh, so it never waits mid-way. */
export function prefetch(items: Item[]) {
  if (state.kind !== 'on') return
  void pool(items.flatMap(mediaOf), 4, async n => { await loadMedia(n) })
}

// ---- writing

let pushing: Promise<void> | null = null
let pushAgain = false

/** Write this device's history to Drive, merged with whatever another device wrote since. */
function pushProgress(): Promise<void> {
  if (pushing) { pushAgain = true; return pushing }
  pushing = (async () => {
    do {
      pushAgain = false
      await withToken(async t => {
        const known = (await getMeta<Record<string, string>>('syncFiles')) ?? {}
        let f = index?.get(PROGRESS)
        if (f) {
          // what Drive holds now, not as of the last look
          const cur = (await (await drive(t, `${DRIVE}/files/${f.id}?fields=id,name,appProperties`)).json()) as DriveFile
          index?.set(PROGRESS, (f = cur))
          await pullProgress(t, known)
        } else if (!index) {
          index = await listAll(t)
          f = index.get(PROGRESS)
          await pullProgress(t, known)
        }
        const bytes = enc.encode(JSON.stringify({ ...(await exportProgress()), exportedAt: '' }))
        const s = await gitSha(bytes)
        if (f?.appProperties?.sha !== s) {
          const id = await upload(t, PROGRESS, bytes, s, f?.id)
          index?.set(PROGRESS, { id, name: PROGRESS, appProperties: { sha: s } })
        }
        known[PROGRESS] = s
        await setMeta('syncFiles', known)
      })
    } while (pushAgain)
  })().finally(() => { pushing = null })
  return pushing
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
    const b = await getMedia(path.slice(6))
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

/** Remember files to put on Drive (a pack imported on this device), and start on them. */
export async function addPending(paths: string[]) {
  const cur = (await getMeta<string[]>('syncPending')) ?? []
  await setMeta('syncPending', [...new Set([...cur, ...paths])])
  void uploadPending()
}

let uploadingNow: Promise<void> | null = null

/** Upload what is waiting, in the background; a closed app resumes next time. */
function uploadPending(): Promise<void> {
  uploadingNow ??= (async () => {
    for (;;) {
      const pending = (await getMeta<string[]>('syncPending')) ?? []
      if (!pending.length || state.kind !== 'on') break
      const done: string[] = []
      const ok = await withToken(async t => {
        if (!index) index = await listAll(t)
        const known = (await getMeta<Record<string, string>>('syncFiles')) ?? {}
        patch({ uploading: { done: 0, total: pending.length } })
        await pool(pending, 4, async path => {
          const bytes = await localFile(path)
          if (bytes) {
            const s = await gitSha(bytes)
            const f = index!.get(path)
            if (f?.appProperties?.sha !== s) {
              const id = await upload(t, path, bytes, s, f?.id)
              index!.set(path, { id, name: path, appProperties: { sha: s } })
            }
            if (path.startsWith('books/')) known[path] = s
          }
          done.push(path)
          if (state.kind === 'on') patch({ uploading: { done: done.length, total: pending.length } })
        })
        await setMeta('syncFiles', known)
        return true
      }).finally(async () => {
        // keep what went up even if the rest failed
        const left = ((await getMeta<string[]>('syncPending')) ?? []).filter(p => !done.includes(p))
        await setMeta('syncPending', left)
      })
      if (!ok) break
    }
    patch({ uploading: undefined })
  })().finally(() => { uploadingNow = null })
  return uploadingNow
}

// ---- running it

let timer: ReturnType<typeof setTimeout> | undefined

/**
 * Keep this device and Drive together while the app runs: look at Drive on
 * start, when the app comes back to the foreground and every couple of minutes
 * on screen; write history a few seconds after it changes; carry on any upload.
 * `onPulled` reloads the library when Drive brought something new.
 */
export function useCloud(onPulled: () => void) {
  useEffect(() => {
    let last = 0
    const look = () => {
      last = Date.now()
      void refresh().then(n => { if (n) onPulled() })
      void uploadPending()
    }
    void (async () => {
      await takeReturned().catch(e => set({ kind: 'off', notice: e instanceof Error ? e.message : String(e) }))
      const a = await getMeta<Stored>('sync')
      if (!a) return
      if (a.repo || a.gistId || !a.email) {
        // an earlier version synced through GitHub
        await setMeta('sync', undefined)
        set({ kind: 'off', notice: 'Google ドライブに保存するようになりました。下のボタンから Google でログインしてください（GitHub のトークンはもう要りません）。' })
        return
      }
      if (state.kind === 'off') set({ kind: 'on', account: a, login: !a.token })
      look()
    })()
    const onChange = (e: Event) => {
      if (state.kind === 'off') return
      clearTimeout(timer)
      timer = setTimeout(() => void pushProgress(), (e as CustomEvent<{ urgent: boolean }>).detail?.urgent ? 2000 : 10000)
    }
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || state.kind === 'off') return
      if (Date.now() - last >= 30000) look()
    }
    // a sign-in that ran out while a question was on screen: renew it once the user moves off
    const onRoute = () => { if (state.kind === 'on' && state.login && !studying()) look() }
    const onOnline = () => { if (state.kind === 'on') { look(); void pushProgress() } }
    const onSync = () => { if (state.kind === 'on') { look(); void pushProgress(); void uploadPending() } }
    const tick = setInterval(() => {
      if (document.visibilityState === 'visible' && state.kind === 'on' && Date.now() - last >= 120000) look()
    }, 30000)
    localChanges.addEventListener('change', onChange)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('hashchange', onRoute)
    window.addEventListener('online', onOnline)
    bus.addEventListener('sync', onSync)
    return () => {
      bus.removeEventListener('sync', onSync)
      clearInterval(tick)
      localChanges.removeEventListener('change', onChange)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('hashchange', onRoute)
      window.removeEventListener('online', onOnline)
    }
  }, [onPulled])
}

/** Look at Drive and write this device's history now (the 今すぐ同期 button). */
export const syncNow = () => { bus.dispatchEvent(new Event('sync')) }

export function useCloudState() {
  const [s, setS] = useState(state)
  useEffect(() => {
    const on = () => setS(state)
    bus.addEventListener('state', on)
    on()
    return () => bus.removeEventListener('state', on)
  }, [])
  return s
}

// ---- for tests

/** Hand a token straight in, as if Google had just redirected back with it. */
export async function _signedIn(t: string, expires = Date.now() + 3600_000) {
  returned = { token: t, expires }
  await takeReturned()
  const n = await refresh()
  await uploadPending()
  await pushProgress()
  return n
}

/** Write history now instead of after the usual short wait. */
export const _push = () => pushProgress()

/** Forget everything held in memory, as a fresh app start would. */
export function _reset() {
  state = { kind: 'off' }
  index = null
  fetching.clear()
}

/** What the screen would show. */
export const _state = () => state
