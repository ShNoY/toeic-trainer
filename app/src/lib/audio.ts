// Phrase segmentation for shadowing, from the audio itself.
//
// The book gives a script but no timings. The recordings, though, are studio
// clean: speech, then real silence. Splitting on silence gives phrase-sized
// pieces that line up with what a speaker says in one breath, which is the unit
// shadowing needs. Part 3/4 tracks also carry the spoken questions after the
// conversation, separated by the test's 8-second answer pauses; the first long
// silence marks where the conversation ends.

export interface Segment { start: number; end: number }

export interface Segmentation {
  duration: number
  segments: Segment[]
  /** where the conversation/talk ends and the read-out questions begin */
  talkEnd: number
}

const cache = new Map<string, Promise<Segmentation>>()

export function segment(url: string, opts: { minGap?: number; talkGap?: number } = {}) {
  const key = `${url}|${opts.minGap ?? ''}|${opts.talkGap ?? ''}`
  let p = cache.get(key)
  if (!p) {
    p = analyse(url, opts)
    cache.set(key, p)
  }
  return p
}

async function analyse(url: string, { minGap = 0.32, talkGap = 1.8 } = {}): Promise<Segmentation> {
  const buf = await (await fetch(url)).arrayBuffer()
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  const ac = new AC()
  const audio = await ac.decodeAudioData(buf)
  void ac.close()
  const data = audio.getChannelData(0)
  const sr = audio.sampleRate
  const win = Math.round(sr * 0.02) // 20 ms
  const rms: number[] = []
  for (let i = 0; i < data.length; i += win) {
    let s = 0
    const n = Math.min(win, data.length - i)
    for (let j = 0; j < n; j++) s += data[i + j] * data[i + j]
    rms.push(Math.sqrt(s / n))
  }
  // threshold relative to the loud part of this recording, not a fixed dB:
  // the books are mastered at different levels
  const sorted = [...rms].sort((a, b) => a - b)
  const loud = sorted[Math.floor(sorted.length * 0.9)] || 1e-4
  const thr = Math.max(loud * 0.06, 1e-4)
  return splitOnSilence(rms, 0.02, thr, minGap, talkGap, audio.duration)
}

/** Pure part of the analysis, kept separate so it can be tested without audio. */
export function splitOnSilence(rms: number[], step: number, thr: number,
                               minGap: number, talkGap: number, duration: number): Segmentation {
  const segments: Segment[] = []
  let talkEnd = duration
  let inSpeech = false
  let start = 0
  let silentFrom = -1
  for (let i = 0; i <= rms.length; i++) {
    const t = i * step
    const loud = i < rms.length && rms[i] > thr
    if (loud) {
      if (!inSpeech) { inSpeech = true; start = t }
      silentFrom = -1
      continue
    }
    if (!inSpeech) continue
    if (silentFrom < 0) silentFrom = t
    const gap = t - silentFrom
    if (gap >= minGap || i === rms.length) {
      segments.push({ start: Math.max(0, start - 0.08), end: Math.min(duration, silentFrom + 0.12) })
      inSpeech = false
    }
  }
  // the first long pause after a reasonable amount of speech ends the talk
  for (let i = 1; i < segments.length; i++) {
    const gap = segments[i].start - segments[i - 1].end
    if (gap >= talkGap && segments[i - 1].end > 10) { talkEnd = segments[i - 1].end; break }
  }
  // merge slivers (a breath, a click) into their neighbour
  const merged: Segment[] = []
  for (const s of segments) {
    const prev = merged[merged.length - 1]
    if (prev && s.end - s.start < 0.35 && s.start - prev.end < 0.6) prev.end = s.end
    else merged.push({ ...s })
  }
  return { duration, segments: merged, talkEnd }
}
