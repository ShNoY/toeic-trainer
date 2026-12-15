import { useState } from 'react'
import { AudioPlayer } from '../components/AudioPlayer'
import { Img } from '../components/Img'
import { ItemExtras } from '../components/ItemExtras'
import { QuestionBlock } from '../components/QuestionBlock'
import { type Library } from '../lib/library'
import { href } from '../lib/router'
import { qkey } from '../lib/types'
import { Top } from './Practice'
import { coverColor, crumbsFor } from '../lib/shelf'

/** One item fully revealed, for going back over a mistake. */
export function ItemView({ lib, params, reload }: { lib: Library; params: URLSearchParams; reload: () => Promise<void> }) {
  const item = lib.byId.get(params.get('id') ?? '')
  const [showAnswers, setShowAnswers] = useState(true)
  if (!item) return <><Top title="問題" /><div className="empty">見つかりません。</div></>
  return (
    <>
      <Top title={item.title} color={coverColor(lib, item.book)} crumbs={crumbsFor(lib, { book: item.book, test: item.test, part: item.part })} />
      <div className="card">
        <div className="row" style={{ marginBottom: 8 }}>
          {item.questions.map(q => {
            const s = lib.qs.get(qkey(item.id, q.no))
            return s?.seen
              ? <span key={q.no} className={`chip ${s.lastCorrect ? 'ok' : 'ng'}`}>Q{q.no} {s.correct}/{s.seen}</span>
              : <span key={q.no} className="chip">Q{q.no} 未着手</span>
          })}
          <label className="toggle right"><input type="checkbox" checked={showAnswers} onChange={e => setShowAnswers(e.target.checked)} /> 答えを表示</label>
        </div>
        {item.images.map(im => <div key={im} style={{ marginBottom: 10 }}><Img name={im} photo={item.section === 'listening'} /></div>)}
        {item.audio[0] && <div style={{ marginBottom: 12 }}><AudioPlayer name={item.audio[0]} /></div>}
        {item.questions.map(q => (
          <QuestionBlock key={q.no} item={item} q={q} choice={showAnswers ? q.answer : null} reveal={showAnswers} />
        ))}
        <ItemExtras item={item} onChange={reload} />
        <a className="btn primary block" style={{ marginTop: 12 }} href={href('/practice', { ids: item.id, filter: 'all' })}>解き直す</a>
      </div>
    </>
  )
}
