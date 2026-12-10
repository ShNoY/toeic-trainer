import { useEffect, useState } from 'react'
import { allSessions } from '../lib/db'
import { exportProgress, importProgress, type Backup } from '../lib/backup'
import { PART_NAMES, type Library } from '../lib/library'
import { href } from '../lib/router'
import { qkey, type SessionRecord } from '../lib/types'

const MODE: Record<string, string> = { practice: '練習', review: '復習', nonstop: '本番' }

export function Records({ lib, reload }: { lib: Library; reload: () => Promise<void> }) {
  const [sessions, setSessions] = useState<SessionRecord[]>([])
  const [msg, setMsg] = useState<string>()
  useEffect(() => { void allSessions().then(setSessions) }, [lib])

  // accuracy by part over every question's latest answer
  const parts = new Map<number, { seen: number; ok: number; total: number }>()
  for (const i of lib.items) for (const q of i.questions) {
    const r = parts.get(i.part) ?? { seen: 0, ok: 0, total: 0 }
    const s = lib.qs.get(qkey(i.id, q.no))
    r.total++
    if (s?.seen) { r.seen++; if (s.lastCorrect) r.ok++ }
    parts.set(i.part, r)
  }
  const memos = lib.items.filter(i => lib.notes.get(i.id)?.memo)
  const flagged = lib.items.filter(i => lib.notes.get(i.id)?.flagged)

  const download = async () => {
    const b = await exportProgress()
    const blob = new Blob([JSON.stringify(b)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `toeic-progress-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
  }
  const upload = async (f: File) => {
    try {
      const r = await importProgress(JSON.parse(await f.text()) as Backup)
      await reload()
      setMsg(`進捗を取り込みました（解答 ${r.attempts} 件を追加）`)
    } catch (e) {
      setMsg(`取り込めませんでした: ${e instanceof Error ? e.message : e}`)
    }
  }

  return (
    <>
      <div className="top"><h1>記録</h1></div>
      <div className="card">
        <h2>Part別の正答率（各問の最新の解答）</h2>
        <div className="stat">
          {[...parts.entries()].sort((a, b) => a[0] - b[0]).map(([p, r]) => (
            <div key={p}>
              <span className="sub">Part {p} {PART_NAMES[p]}</span>
              <b>{r.seen ? Math.round((r.ok / r.seen) * 100) : '–'}%</b>
              <span className="sub">{r.seen}/{r.total}問</span>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h2>メモ（なぜ間違えたか） {memos.length}</h2>
        {!memos.length && <p className="sub">問題の解説画面でメモを書くと、ここに一覧で出ます。</p>}
        {memos.map(i => (
          <div key={i.id} style={{ padding: '6px 0', borderTop: '1px solid var(--line)' }}>
            <a href={href('/item', { id: i.id })}>{i.title}</a>
            <div style={{ whiteSpace: 'pre-wrap', fontSize: 14 }}>{lib.notes.get(i.id)?.memo}</div>
          </div>
        ))}
      </div>

      <div className="card">
        <h2>苦手 ★ {flagged.length}</h2>
        {flagged.map(i => (
          <div key={i.id} style={{ padding: '3px 0' }}><a href={href('/item', { id: i.id })}>{i.title}</a></div>
        ))}
        {flagged.length > 0 && <a className="btn small" style={{ marginTop: 6 }} href={href('/start', { filter: 'flag' })}>苦手をまとめて解く</a>}
      </div>

      <div className="card">
        <h2>履歴</h2>
        {!sessions.length && <p className="sub">まだありません。</p>}
        {sessions.slice(0, 50).map(s => (
          <div key={s.id} className="row" style={{ padding: '5px 0', borderTop: '1px solid var(--line)' }}>
            <span className="chip">{MODE[s.mode]}</span>
            <span className="grow" style={{ fontSize: 14 }}>{s.label}</span>
            <b>{s.correct}/{s.total}</b>
            <span className="sub">{new Date(s.endedAt).toLocaleDateString()}</span>
          </div>
        ))}
      </div>

      <div className="card">
        <h2>進捗のバックアップ</h2>
        <p className="sub" style={{ marginTop: 0 }}>
          解答履歴は端末ごとに保存されます。PCとスマホで続きをやるときは、書き出したファイルをもう一方で取り込んでください（重複は自動で除かれます）。
        </p>
        <div className="row">
          <button className="btn" onClick={() => void download()}>書き出す</button>
          <label className="btn">取り込む
            <input type="file" accept=".json,application/json" hidden
                   onChange={e => { const f = e.target.files?.[0]; if (f) void upload(f) }} />
          </label>
        </div>
        {msg && <p className="sub">{msg}</p>}
      </div>
      <a className="btn block" href="#/import">パックを読み込み直す</a>
    </>
  )
}
