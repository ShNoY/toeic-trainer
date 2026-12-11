import { Icon } from './Icons'
import { isSpoken } from '../lib/meta'
import type { Item, Label, Question } from '../lib/types'

interface Props {
  item: Item
  q: Question
  choice: Label | null | undefined
  onPick?: (l: Label) => void
  reveal: boolean
  /** show the explanation under a revealed question */
  explain?: boolean
}

/**
 * One question. While answering it shows only what the real test prints:
 * Part 1 and 2 choices are spoken, so they appear as bare letters; Part 2's
 * question is spoken too. Everything comes back once the answer is revealed.
 */
export function QuestionBlock({ item, q, choice, onPick, reveal, explain = true }: Props) {
  const spoken = isSpoken(item)
  const lettersOnly = spoken && !reveal
  const showStem = reveal ? Boolean(q.stem) : !spoken && Boolean(q.stem)
  const correct = choice === q.answer

  return (
    <div className="q">
      {(showStem || item.questions.length > 1) && (
        <div className="stem">
          <span className="no">{q.no}.</span>
          {showStem ? q.stem : ''}
          {reveal && q.stemJa && <div className="ja">{q.stemJa}</div>}
        </div>
      )}
      {reveal && (
        <div className={`verdict ${correct ? 'ok' : 'ng'}`}>
          <span className="badge"><Icon name={correct ? 'check' : 'x'} size={16} stroke={2.6} />
            {choice == null ? '未回答' : correct ? '正解' : '不正解'}</span>
          <span className="ans">正解 {q.answer}</span>
          {q.rate && <span className="chip right">正答率 {q.rate}</span>}
        </div>
      )}
      <div className={`opts ${lettersOnly ? `letters ${q.choices.length === 3 ? 'three' : ''}` : ''}`}>
        {q.choices.map(c => {
          const cls = reveal
            ? c.label === q.answer ? 'right' : c.label === choice ? 'wrong' : ''
            : c.label === choice ? 'sel' : ''
          return (
            <button key={c.label} className={`opt ${cls}`} disabled={reveal || !onPick}
                    onClick={() => onPick?.(c.label)}>
              <span className="lt">{c.label}</span>
              {!lettersOnly && (
                <span>
                  {c.text}
                  {reveal && c.ja && <div className="ja">{c.ja}</div>}
                </span>
              )}
            </button>
          )
        })}
      </div>
      {reveal && explain && q.explanation && (
        <details className="sec" open={!correct}>
          <summary>解説</summary>
          <div className="expl" dangerouslySetInnerHTML={{ __html: q.explanation }} />
        </details>
      )}
    </div>
  )
}
