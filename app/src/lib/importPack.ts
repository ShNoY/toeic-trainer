import { Unzip, UnzipInflate } from 'fflate'
import { addPending, db, markChanged } from './db'
import type { Pack } from './types'

export interface ImportProgress {
  bytes: number
  total: number
  files: number
  phase: 'reading' | 'saving' | 'done'
}

export interface ImportResult {
  books: number
  items: number
  questions: number
  media: number
}

/**
 * Stream a pack zip into IndexedDB.
 *
 * The pack is ~200 MB of audio and images. Reading it whole into memory before
 * unzipping is what crashes a phone browser, so it is unzipped as it streams
 * and each file is written as soon as it is complete. Items are replaced by id,
 * so importing a newer export keeps every answer, flag and memo.
 */
export async function importPack(stream: ReadableStream<Uint8Array>, total: number,
                                 onProgress?: (p: ImportProgress) => void): Promise<ImportResult> {
  const d = await db()
  let pack: Pack | null = null
  let media = 0
  const names: string[] = []
  let bytes = 0
  const writes: Promise<unknown>[] = []
  let failure: unknown = null

  const uz = new Unzip()
  uz.register(UnzipInflate)
  uz.onfile = file => {
    const chunks: Uint8Array[] = []
    file.ondata = (err, data, final) => {
      if (err) { failure = err; return }
      if (data.length) chunks.push(data)
      if (!final) return
      if (file.name === 'pack.json') {
        const buf = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0))
        let o = 0
        for (const c of chunks) { buf.set(c, o); o += c.length }
        pack = JSON.parse(new TextDecoder().decode(buf)) as Pack
      } else if (file.name.startsWith('media/') && !file.name.endsWith('/')) {
        const name = file.name.slice('media/'.length)
        const blob = new Blob(chunks as BlobPart[], { type: mimeOf(name) })
        names.push(name)
        writes.push(d.put('media', blob, name).then(() => { media += 1 }))
      }
    }
    file.start()
  }

  const reader = stream.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) { uz.push(new Uint8Array(0), true); break }
    uz.push(value)
    bytes += value.length
    onProgress?.({ bytes, total, files: media, phase: 'reading' })
    if (failure) throw failure
  }
  onProgress?.({ bytes, total, files: media, phase: 'saving' })
  await Promise.all(writes)
  if (failure) throw failure
  const p = pack as Pack | null
  if (!p || !p.format?.startsWith('toeic-pack/')) {
    throw new Error('pack.json が見つからないか、形式が違います')
  }

  const tx = d.transaction(['books', 'items'], 'readwrite')
  for (const b of p.books) await tx.objectStore('books').put(b)
  for (const it of p.items) await tx.objectStore('items').put(it)
  await tx.done
  // hand the new content to sync, which uploads whatever the repository lacks
  await addPending([...p.books.map(b => `books/${b.id}.json`), ...names.map(n => `media/${n}`)])
  markChanged(true)
  onProgress?.({ bytes, total, files: media, phase: 'done' })
  return {
    books: p.books.length,
    items: p.items.length,
    questions: p.items.reduce((n, i) => n + i.questions.length, 0),
    media,
  }
}

export function importFile(f: File, onProgress?: (p: ImportProgress) => void) {
  return importPack(f.stream(), f.size, onProgress)
}

export async function importUrl(url: string, onProgress?: (p: ImportProgress) => void) {
  const r = await fetch(url)
  if (!r.ok || !r.body) throw new Error(`${url}: ${r.status}`)
  return importPack(r.body, Number(r.headers.get('content-length') ?? 0), onProgress)
}

export function mimeOf(name: string) {
  const ext = name.split('.').pop()?.toLowerCase()
  return ({ mp3: 'audio/mpeg', m4a: 'audio/mp4', png: 'image/png', jpg: 'image/jpeg',
            jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' } as Record<string, string>)[ext ?? '']
    ?? 'application/octet-stream'
}
