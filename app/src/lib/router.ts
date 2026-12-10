import { useEffect, useState } from 'react'

export interface Route {
  path: string
  params: URLSearchParams
}

function parse(): Route {
  const h = location.hash.replace(/^#/, '') || '/'
  const [path, qs] = h.split('?')
  return { path: path || '/', params: new URLSearchParams(qs ?? '') }
}

export function useRoute() {
  const [r, setR] = useState(parse)
  useEffect(() => {
    const on = () => setR(parse())
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return r
}

export function href(path: string, params: Record<string, string | number | undefined | null> = {}) {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') q.set(k, String(v))
  const s = q.toString()
  return `#${path}${s ? `?${s}` : ''}`
}

export function go(path: string, params: Record<string, string | number | undefined | null> = {}) {
  location.hash = href(path, params)
}

export function num(p: URLSearchParams, k: string): number | undefined {
  const v = p.get(k)
  return v == null || v === '' ? undefined : Number(v)
}
