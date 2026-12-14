import { useState } from 'react'
import { disconnect, GOOGLE_CLIENT_ID, signIn, syncNow, useSyncState } from '../lib/sync'
import { Icon } from './Icons'

const ago = (t?: number) => {
  if (!t) return 'まだ'
  const m = Math.round((Date.now() - t) / 60000)
  return m < 1 ? 'たった今' : m < 60 ? `${m}分前` : m < 1440 ? `${Math.round(m / 60)}時間前` : new Date(t).toLocaleDateString()
}

/** Turn on automatic sync by signing in with Google, and show how it is going. */
export function SyncCard({ onPulled }: { onPulled: () => void | Promise<void> }) {
  const s = useSyncState()
  const [err, setErr] = useState('')
  const [working, setWorking] = useState(false)

  const go = (hint?: string) => { try { signIn(hint) } catch (e) { setErr(e instanceof Error ? e.message : String(e)) } }
  const run = async () => {
    setErr(''); setWorking(true)
    try { if (await syncNow()) await onPulled() } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
    setWorking(false)
  }

  if (s.kind === 'off') {
    return (
      <div className="card">
        <h2>端末どうしの自動同期</h2>
        {s.notice && <p className="sub" style={{ marginTop: 0, color: 'var(--accent)' }}>{s.notice}</p>}
        <p className="sub" style={{ marginTop: 0 }}>
          Google でログインすると、問題・音声・画像と、解答履歴・★・メモ・学習時間が、あなたの Google ドライブを通してすべての端末でそろいます。どこかの端末でパックを読み込めば、ほかの端末にも届きます。
        </p>
        <button className="btn primary block" disabled={!GOOGLE_CLIENT_ID} onClick={() => go()}>
          <Icon name="repeat" size={16} />Google でログインして同期
        </button>
        {!GOOGLE_CLIENT_ID && <p className="sub" style={{ color: 'var(--ng)' }}>Google ログインの設定がまだです</p>}
        {err && <p className="sub" style={{ color: 'var(--ng)' }}>{err}</p>}
        <p className="faint" style={{ fontSize: 11, margin: '10px 0 0' }}>
          データは Google ドライブの中の、このアプリ専用の隠しフォルダに入ります（ドライブのファイル一覧には出ず、ほかのアプリからは見えません）。容量はドライブの空きを使います。
        </p>
      </div>
    )
  }

  const cfg = s.cfg
  const login = s.kind === 'idle' && !!s.login
  const bad = login || !!cfg.lastError
  return (
    <div className="card">
      <h2>端末どうしの自動同期</h2>
      <div className="row" style={{ gap: 12, marginBottom: 10 }}>
        <span className={`tile ${bad ? 'o' : 'g'}`}><Icon name={bad ? 'x' : 'check'} size={20} /></span>
        <div className="grow">
          <b>{s.kind === 'busy' ? '同期中…' : login ? 'ログインが切れています' : cfg.lastError ? '同期できませんでした' : '同期オン'}</b>
          <div className="sub">{cfg.email} ・ 最終同期 {ago(cfg.lastSync)}</div>
        </div>
      </div>
      {s.kind === 'busy' && s.step && (
        <div style={{ marginBottom: 10 }}>
          <div className="sub">{s.step.label} {s.step.done}/{s.step.total}</div>
          <div className="bar" style={{ marginTop: 6 }}><i className="g" style={{ width: `${(s.step.done / Math.max(1, s.step.total)) * 100}%` }} /></div>
          <div className="faint" style={{ fontSize: 11, marginTop: 4 }}>最初の1回は数分かかります。アプリを開いたままにしてください（途中で閉じても、次に開いたとき続きから再開します）。</div>
        </div>
      )}
      {login && (
        <button className="btn primary block" style={{ marginBottom: 10 }} onClick={() => go(cfg.email)}>
          Google にログインし直す
        </button>
      )}
      {!login && (cfg.lastError || err) && <p className="sub" style={{ color: 'var(--ng)', marginTop: 0 }}>{err || cfg.lastError}</p>}
      <p className="faint" style={{ fontSize: 11, margin: '0 0 10px' }}>アプリを開いたとき・表示している間は2分おき・解き終わったとき・メモや★を変えたとき・パックを読み込んだときに自動で同期します。</p>
      <div className="row">
        <button className="btn small" disabled={working || s.kind === 'busy' || login} onClick={() => void run()}>
          <Icon name="repeat" size={16} />今すぐ同期
        </button>
        <button className="btn small ghost" onClick={() => { if (confirm('この端末の同期を止めますか？（この端末のデータと Google ドライブのデータはそのまま残ります）')) void disconnect() }}>
          同期を止める
        </button>
      </div>
    </div>
  )
}
