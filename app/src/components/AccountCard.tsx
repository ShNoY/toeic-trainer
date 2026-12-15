import { useState } from 'react'
import { GOOGLE_CLIENT_ID, signIn, signOut, syncNow, useCloudState } from '../lib/cloud'
import { Icon } from './Icons'

/** Sign in with Google so the books and history live in the user's Drive, and show the account. */
export function AccountCard() {
  const s = useCloudState()
  const [err, setErr] = useState('')
  const go = (hint?: string) => { try { signIn(hint) } catch (e) { setErr(e instanceof Error ? e.message : String(e)) } }

  if (s.kind === 'off') {
    return (
      <div className="card">
        <h2>Google アカウント</h2>
        {s.notice && <p className="sub" style={{ marginTop: 0, color: 'var(--accent)' }}>{s.notice}</p>}
        <p className="sub" style={{ marginTop: 0 }}>
          ログインすると、問題・音声・画像と、解答履歴・★・メモ・学習時間があなたの Google ドライブに保存され、どの端末でもログインするだけで同じ状態から使えます。
        </p>
        <button className="btn primary block" disabled={!GOOGLE_CLIENT_ID} onClick={() => go()}>
          Google でログイン
        </button>
        {!GOOGLE_CLIENT_ID && <p className="sub" style={{ color: 'var(--ng)' }}>Google ログインの設定がまだです</p>}
        {err && <p className="sub" style={{ color: 'var(--ng)' }}>{err}</p>}
        <p className="faint" style={{ fontSize: 11, margin: '10px 0 0' }}>
          保存先は Google ドライブの中の、このアプリ専用の隠しフォルダです（ドライブのファイル一覧には出ず、ほかのアプリからは見えません）。
        </p>
      </div>
    )
  }

  const { account, login, uploading, error, syncing, syncedAt } = s
  const status = login ? 'ログインが切れています' : syncing ? 'ドライブと同期中…' : error ? '同期できませんでした' : 'ドライブと同期済み'
  const when = syncedAt ? new Date(syncedAt).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }) : ''
  return (
    <div className="card">
      <h2>Google アカウント</h2>
      <div className="row" style={{ gap: 12 }}>
        <span className={`tile ${login || error ? 'o' : 'g'}`}><Icon name={login || error ? 'x' : 'check'} size={20} /></span>
        <div className="grow">
          <b>{status}</b>
          <div className="sub">{account.email}{when && !login ? `・最終同期 ${when}` : ''}</div>
        </div>
      </div>
      {login && (
        <button className="btn primary block" style={{ marginTop: 10 }} onClick={() => go(account.email)}>
          Google にログインし直す
        </button>
      )}
      {uploading && (
        <div style={{ marginTop: 10 }}>
          <div className="sub">読み込んだパックをドライブに送信中 {uploading.done}/{uploading.total}</div>
          <div className="bar" style={{ marginTop: 6 }}><i className="g" style={{ width: `${(uploading.done / Math.max(1, uploading.total)) * 100}%` }} /></div>
        </div>
      )}
      {!login && error && <p className="sub" style={{ color: 'var(--ng)', marginBottom: 0 }}>{error}</p>}
      <div className="row" style={{ marginTop: 10 }}>
        {!login && (
          <button className="btn small" disabled={syncing} onClick={syncNow}>
            <Icon name="repeat" size={14} />今すぐ同期
          </button>
        )}
        <button className="btn small ghost" onClick={() => { if (confirm('この端末で Google からログアウトしますか？（ドライブのデータはそのまま残ります）')) void signOut() }}>
          ログアウト
        </button>
      </div>
    </div>
  )
}
