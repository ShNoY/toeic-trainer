import { Icon } from '../components/Icons'
import { useState } from 'react'
import { importFile, importUrl, type ImportProgress, type ImportResult } from '../lib/importPack'
import { Top } from './Practice'

export function Import({ reload }: { reload: () => Promise<void> }) {
  const [p, setP] = useState<ImportProgress | null>(null)
  const [res, setRes] = useState<ImportResult | null>(null)
  const [err, setErr] = useState<string>()
  const busy = p != null && p.phase !== 'done' && !err

  const run = async (job: (cb: (p: ImportProgress) => void) => Promise<ImportResult>) => {
    setErr(undefined); setRes(null)
    try {
      // ask the browser not to evict ~200 MB of media under storage pressure
      await navigator.storage?.persist?.().catch(() => false)
      const r = await job(setP)
      setRes(r)
      await reload()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }

  const pct = p && p.total ? Math.round((p.bytes / p.total) * 100) : null
  return (
    <>
      <Top title="パックの読み込み" />
      <div className="card">
        <p style={{ marginTop: 0 }}>
          Ankiから書き出した <code>toeic-pack.zip</code> を選んでください。問題・音声・画像はこの端末に保存されます。自動同期がオンなら、あなたの Google ドライブにも送られ、ほかの端末に届きます。
        </p>
        <p className="sub">
          新しいパックを読み込み直しても、解答履歴・★・メモはそのまま残ります。スマホではファイルアプリ（iCloud Drive など）から選べます。
        </p>
        <label className="btn primary block" aria-disabled={busy} style={{ minHeight: 52 }}>
          <Icon name="upload" size={17} />ファイルを選ぶ
          <input type="file" accept=".zip,application/zip" hidden disabled={busy}
                 onChange={e => { const f = e.target.files?.[0]; if (f) void run(cb => importFile(f, cb)) }} />
        </label>
        {import.meta.env.DEV && (
          <button className="btn block" style={{ marginTop: 8 }} disabled={busy}
                  onClick={() => void run(cb => importUrl('/__dev/pack.zip', cb))}>
            開発用: ローカルのパックを読み込む
          </button>
        )}
      </div>
      {p && !res && !err && (
        <div className="card">
          <b>{p.phase === 'reading' ? '読み込み中' : '保存中'}</b>
          <div className="meter" style={{ height: 6, margin: '10px 0 6px' }}><i className="a" style={{ width: `${pct ?? 50}%` }} /></div>
          <div className="sub">{pct != null ? `${pct}% ・ ` : ''}{p.files} ファイル</div>
        </div>
      )}
      {res && (
        <div className="card">
          <b style={{ color: 'var(--ok)', display: 'flex', alignItems: 'center', gap: 6 }}><Icon name="check" size={18} stroke={2.6} />読み込みました</b>
          <p className="sub">{res.books}冊・{res.items}セット・{res.questions}問・メディア{res.media}件</p>
          <a className="btn primary block" href="#/">はじめる</a>
        </div>
      )}
      {err && <div className="card" style={{ color: 'var(--ng)' }}>読み込めませんでした: {err}</div>}
    </>
  )
}
