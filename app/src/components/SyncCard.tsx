import { useState } from 'react'
import { connect, disconnect, REPO_NAME, syncNow, TOKEN_URL, useSyncState } from '../lib/sync'
import { Icon } from './Icons'

const ago = (t?: number) => {
  if (!t) return 'まだ'
  const m = Math.round((Date.now() - t) / 60000)
  return m < 1 ? 'たった今' : m < 60 ? `${m}分前` : m < 1440 ? `${Math.round(m / 60)}時間前` : new Date(t).toLocaleDateString()
}

/** Turn on automatic sync with a GitHub token, and show how it is going. */
export function SyncCard({ onPulled }: { onPulled: () => void | Promise<void> }) {
  const s = useSyncState()
  const [token, setToken] = useState('')
  const [err, setErr] = useState('')
  const [working, setWorking] = useState(false)

  const run = async (f: () => Promise<number>) => {
    setErr(''); setWorking(true)
    try { if (await f()) await onPulled() } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
    setWorking(false)
  }

  if (s.kind === 'off') {
    return (
      <div className="card">
        <h2>端末どうしの自動同期</h2>
        {s.notice && <p className="sub" style={{ marginTop: 0, color: 'var(--accent)' }}>{s.notice}</p>}
        <p className="sub" style={{ marginTop: 0 }}>
          あなたの GitHub の非公開リポジトリ <code>{REPO_NAME}</code> を使って、問題・音声・画像と、解答履歴・★・メモ・学習時間を、すべての端末で自動的にそろえます。どこかの端末でパックを読み込めば、ほかの端末にも届きます。
        </p>
        <ol className="sub steps">
          <li><a href={TOKEN_URL} target="_blank" rel="noreferrer">GitHub のトークン作成ページ</a>を開く（名前・有効期限・Contents の Read and write は入力済み）</li>
          <li>「Repository access」で「Only select repositories」を選び、<code>{REPO_NAME}</code> だけを選ぶ</li>
          <li>いちばん下の「Generate token」を押し、<code>github_pat_</code> で始まる文字列をコピーして、下に貼る</li>
        </ol>
        <input type="password" autoComplete="off" placeholder="github_pat_…" value={token} onChange={e => setToken(e.target.value)} />
        <button className="btn primary block" style={{ marginTop: 10 }} disabled={working || !token.trim()}
                onClick={() => void run(async () => { const n = await connect(token); setToken(''); return n })}>
          <Icon name="repeat" size={16} />{working ? '接続中…' : '同期をはじめる'}
        </button>
        {err && <p className="sub" style={{ color: 'var(--ng)' }}>{err}</p>}
        <p className="faint" style={{ fontSize: 11, margin: '10px 0 0' }}>
          2台目以降の端末にも同じトークンを貼ると、同じリポジトリにつながり、問題も自動で受け取ります。トークンはこの端末の中にだけ保存されます。
        </p>
      </div>
    )
  }

  const cfg = s.cfg
  return (
    <div className="card">
      <h2>端末どうしの自動同期</h2>
      <div className="row" style={{ gap: 12, marginBottom: 10 }}>
        <span className={`tile ${cfg.lastError ? 'o' : 'g'}`}><Icon name={cfg.lastError ? 'x' : 'check'} size={20} /></span>
        <div className="grow">
          <b>{s.kind === 'busy' ? '同期中…' : cfg.lastError ? '同期できませんでした' : '同期オン'}</b>
          <div className="sub">{cfg.repo} ・ 最終同期 {ago(cfg.lastSync)}</div>
        </div>
      </div>
      {s.kind === 'busy' && s.step && (
        <div style={{ marginBottom: 10 }}>
          <div className="sub">{s.step.label} {s.step.done}/{s.step.total}</div>
          <div className="bar" style={{ marginTop: 6 }}><i className="g" style={{ width: `${(s.step.done / Math.max(1, s.step.total)) * 100}%` }} /></div>
          <div className="faint" style={{ fontSize: 11, marginTop: 4 }}>最初の1回は数分かかります。アプリを開いたままにしてください（途中で閉じても、次に開いたとき続きから再開します）。</div>
        </div>
      )}
      {(cfg.lastError || err) && <p className="sub" style={{ color: 'var(--ng)', marginTop: 0 }}>{err || cfg.lastError}</p>}
      <p className="faint" style={{ fontSize: 11, margin: '0 0 10px' }}>アプリを開いたとき・表示している間は2分おき・解き終わったとき・メモや★を変えたとき・パックを読み込んだときに自動で同期します。</p>
      <div className="row">
        <button className="btn small" disabled={working || s.kind === 'busy'} onClick={() => void run(syncNow)}>
          <Icon name="repeat" size={16} />今すぐ同期
        </button>
        <button className="btn small ghost" onClick={() => { if (confirm('この端末の同期を止めますか？（この端末のデータとリポジトリはそのまま残ります）')) void disconnect() }}>
          同期を止める
        </button>
      </div>
    </div>
  )
}
