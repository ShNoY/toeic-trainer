import { useEffect, useState } from 'react'
import { loadMedia } from './cloud'

const urls = new Map<string, Promise<string | undefined>>()

/**
 * An object URL for a media file: from this device, or fetched from Drive the
 * first time and kept. A miss (offline, never opened) is not remembered, so
 * the next try fetches again.
 */
export function mediaUrl(name: string): Promise<string | undefined> {
  let p = urls.get(name)
  if (!p) {
    p = loadMedia(name).then(b => {
      if (!b) { urls.delete(name); return undefined }
      return URL.createObjectURL(b)
    })
    urls.set(name, p)
  }
  return p
}

export function useMediaUrl(name: string | undefined) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    let live = true
    setUrl(undefined)
    if (name) void mediaUrl(name).then(u => { if (live) setUrl(u) })
    return () => { live = false }
  }, [name])
  return url
}
