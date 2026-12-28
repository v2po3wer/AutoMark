import { useId } from 'react'
import { Check, Undo2 } from 'lucide-react'
import type { Question } from '../core/types'
import { letters } from '../core/scoring'
import { isNumeric, responseHint } from '../core/response'
import { parseDraft, toggleLetter } from './logic'

export type Edit = 'type' | 'choose' | 'blank' | 'restore'

export function AnswerControl({
  question: q,
  index,
  options,
  raw,
  waiting,
  ink,
  original,
  onEdit,
  onNext,
  disabled,
}: {
  question: Question
  index: number
  options: number
  raw: string
  waiting?: boolean
  ink?: number[]
  original?: string
  onEdit: (raw: string, action: Edit) => void
  onNext?: (value: string) => void
  disabled?: boolean
}) {
  const prefix = 'Q' + (index + 1)
  const numeric = isNumeric(q)
  const hintId = useId()
  const { error, value } = parseDraft(q, options, raw)
  return (
    <>
      {numeric ? (
        <div className="rv-number">
          <div className="row gap6">
            <input
              disabled={disabled}
              className="input rv-entry"
              type="text"
              inputMode={q.mode === 'written' ? 'decimal' : q.integerSigned ? 'text' : 'numeric'}
              maxLength={24}
              autoComplete="off"
              spellCheck={false}
              aria-label={prefix + (q.mode === 'written' ? ' written mark' : ' integer response')}
              aria-describedby={hintId}
              aria-invalid={!!error}
              placeholder={q.mode === 'written' ? 'Mark' : 'Integer'}
              title={responseHint(q)}
              value={raw}
              onChange={(e) => onEdit(e.target.value, 'type')}
              onKeyDown={(e) => {
                if (
                  e.key === 'Enter' &&
                  !e.nativeEvent.isComposing &&
                  !e.repeat &&
                  !e.shiftKey &&
                  !e.ctrlKey &&
                  !e.metaKey &&
                  !e.altKey
                ) {
                  e.preventDefault()
                  if (!error && value !== undefined && value !== '') {
                    onNext?.(value)
                  }
                }
              }}
            />
            {q.mode === 'written' && <small className="nowrap">/ {q.right}</small>}
            {waiting && !!raw && !error && (
              <button
                type="button"
                aria-label={'Keep ' + prefix + ' reading'}
                className="icon-btn"
                disabled={disabled}
                title="Keep this reading"
                onClick={() => onEdit(raw, 'choose')}
              >
                <Check />
              </button>
            )}
          </div>
          <small id={hintId} className={error ? 'error' : waiting ? 'gold' : ''}>
            {error || (waiting && !value ? 'Enter a value or choose Blank' : responseHint(q))}
          </small>
        </div>
      ) : (
        <div className="keys">
          {letters(options).map((letter, k) => (
            <button
              type="button"
              key={letter}
              className="key-letter"
              disabled={disabled}
              aria-pressed={raw.includes(letter)}
              aria-label={prefix + ' ' + letter}
              onClick={() => onEdit(toggleLetter(q, raw, letter), 'choose')}
              title={ink?.[k] !== undefined ? 'Shading ' + Math.round(ink[k] * 100) + '%' : letter}
            >
              {letter}
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        className="rv-blank"
        disabled={disabled}
        aria-pressed={!raw && !waiting}
        onClick={() => onEdit('', 'blank')}
      >
        Blank
      </button>
      {original !== undefined && (
        <button
          type="button"
          className="icon-btn"
          title="Restore original reading"
          aria-label={'Restore original reading for ' + prefix}
          disabled={disabled || original === raw}
          onClick={() => onEdit(original, 'restore')}
        >
          <Undo2 size={14} />
        </button>
      )}
    </>
  )
}
