/** The type a pack's media file is stored and served as, from its extension. */
export function mimeOf(name: string) {
  const ext = name.split('.').pop()?.toLowerCase()
  return ({ mp3: 'audio/mpeg', m4a: 'audio/mp4', png: 'image/png', jpg: 'image/jpeg',
            jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' } as Record<string, string>)[ext ?? '']
    ?? 'application/octet-stream'
}
