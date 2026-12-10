import { useEffect, useState } from 'react'
import { getMedia } from './db'

const urls = new Map<string, Promise<string | undefined>>()

/** An object URL for a media file stored in IndexedDB, cached for the session. */
export function mediaUrl(name: string): Promise<string | undefined> {
  let p = urls.get(name)
  if (!p) {
    p = getMedia(name).then(b => (b ? URL.createObjectURL(b) : undefined))
    urls.set(name, p)
  }
  return p
}

export function useMediaUrl(name: string | undefined) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    let live = true
    setUrl(undefined)
    if (name) mediaUrl(name).then(u => { if (live) setUrl(u) })
    return () => { live = false }
  }, [name])
  return url
}
