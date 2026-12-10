import { useState } from 'react'
import { useMediaUrl } from '../lib/media'

/** A passage or photo from the pack. Tap to open full screen with pinch zoom. */
export function Img({ name, alt, photo }: { name: string; alt?: string; photo?: boolean }) {
  const url = useMediaUrl(name)
  const [zoom, setZoom] = useState(false)
  if (!url) return <div className="img" style={{ aspectRatio: '4 / 3' }} />
  return (
    <>
      <img className={`img ${photo ? 'photo' : ''}`} src={url} alt={alt ?? ''} onClick={() => setZoom(true)} />
      {zoom && (
        <div className="zoom" onClick={() => setZoom(false)}>
          <button className="x" aria-label="閉じる" onClick={() => setZoom(false)}>×</button>
          <img src={url} alt={alt ?? ''} onClick={e => e.stopPropagation()} />
        </div>
      )}
    </>
  )
}
