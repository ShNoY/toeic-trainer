import { isSpoken, isTalk } from '../lib/meta'
import { Icon } from './Icons'
import { useEffect, useState } from 'react'
import { getNote, putNote } from '../lib/db'
import { href } from '../lib/router'
import type { Item, ItemNote } from '../lib/types'

/** Split a script on its speaker labels (W:, M2:, Mi:) into one turn per line. */
export function scriptTurns(s: string): { spk: string; text: string }[] {
  if (!s) return []
  const parts = s.split(/(?:^|\s)((?:[WM][12i]?|Woman|Man|Narrator)\s?:)\s*/)
  const out: { spk: string; text: string }[] = []
  if (parts[0].trim()) out.push({ spk: '', text: parts[0].trim() })
  for (let i = 1; i < parts.length; i += 2) {
    out.push({ spk: parts[i].replace(/\s?:$/, ''), text: (parts[i + 1] ?? '').trim() })
  }
  return out
}

export function Script({ text }: { text: string }) {
  const turns = scriptTurns(text)
  return (
    <div className="script">
      {turns.map((t, i) => (
        <div key={i} style={{ marginBottom: 6 }}>
          {t.spk && <span className="spk">{t.spk}: </span>}
          {t.text}
        </div>
      ))}
    </div>
  )
}

export function ItemExtras({ item, onChange }: { item: Item; onChange?: () => void }) {
  const [note, setNote] = useState<ItemNote | null>(null)
  const [draft, setDraft] = useState('')
  useEffect(() => {
    void getNote(item.id).then(n => { setNote(n); setDraft(n.memo) })
  }, [item.id])

  const save = async (patch: Partial<ItemNote>) => {
    if (!note) return
    const n = { ...note, ...patch }
    setNote(n)
    await putNote(n)
    onChange?.()
  }

  // Part 1/2 have no separate script: the spoken text is the stem and choices
  const spoken = isSpoken(item)
  const p12 = spoken
    ? item.questions.flatMap(q => [q.stem, ...q.choices.map(c => `(${c.label}) ${c.text}`)]).filter(Boolean).join('\n')
    : ''

  return (
    <>
      {(item.script || p12) && (
        <details className="sec" open={isTalk(item)}>
          <summary>スクリプト</summary>
          {item.script ? <Script text={item.script} /> : <div className="script">{p12}</div>}
        </details>
      )}
      {item.translation.length > 0 && (
        <details className="sec">
          <summary>{item.section === 'reading' ? '訳・語注' : '訳'}</summary>
          <div className="expl">{item.translation.map((t, i) => <p key={i}>{t}</p>)}</div>
        </details>
      )}
      {item.vocab.length > 0 && (
        <details className="sec">
          <summary>Vocab.</summary>
          <div className="expl">{item.vocab.map((t, i) => <p key={i}>{t}</p>)}</div>
        </details>
      )}
      <details className="sec" open={Boolean(note?.memo)}>
        <summary>メモ（なぜ間違えたか）{note?.memo && <Icon name="pen" size={14} />}</summary>
        <textarea value={draft} placeholder="例: 'in charge of' を聞き逃した／選択肢の言い換えに気づかなかった"
                  onChange={e => setDraft(e.target.value)}
                  onBlur={() => { if (note && draft !== note.memo) void save({ memo: draft }) }} />
      </details>
      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn small" style={note?.flagged ? { color: 'var(--warn)', borderColor: 'rgb(217 119 6 / .5)', background: 'rgb(217 119 6 / .1)' } : undefined}
                onClick={() => void save({ flagged: !note?.flagged })}>
          <Icon name={note?.flagged ? 'starFill' : 'star'} size={16} />{note?.flagged ? '苦手に登録済み' : '苦手に登録'}
        </button>
        {item.section === 'listening' && item.audio.length > 0 && (
          <a className="btn small" href={href('/shadow', { id: item.id })}><Icon name="wave" size={16} />シャドーイング</a>
        )}
      </div>
    </>
  )
}
