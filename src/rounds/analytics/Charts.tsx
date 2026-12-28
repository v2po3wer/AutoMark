import { ChevronLeft, ChevronRight } from 'lucide-react'
import { count } from '../../analysis/metrics'
import { fraction } from './format'

export function MeasureBar({
  title,
  n,
  total,
  action,
  tone = 'teal',
}: {
  title: string
  n: number
  total: number
  action: () => void
  tone?: 'teal' | 'accent' | 'amber'
}) {
  return (
    <button
      type="button"
      className={'ra2-bar ra2-' + tone}
      onClick={action}
      disabled={!n}
      aria-label={
        'Show ' +
        count(n) +
        (n === 1 ? ' candidate · ' : ' candidates · ') +
        title +
        ' · ' +
        fraction(n, total)
      }
    >
      <span>{title}</span>
      <span className="ra2-track" aria-hidden="true">
        <i style={{ width: (total ? (100 * n) / total : 0) + '%' }} />
      </span>
      <b>{count(n)}</b>
      <span>{fraction(n, total)}</span>
    </button>
  )
}

export function Pager({
  page,
  step,
  total,
  setPage,
  what,
}: {
  page: number
  step: number
  total: number
  setPage: (next: number) => void
  what: string
}) {
  if (total <= step) return null
  return (
    <div className="ra2-pager">
      <button
        type="button"
        className="icon-btn"
        aria-label={'Previous ' + what}
        onClick={() => setPage(page - 1)}
        disabled={!page}
      >
        <ChevronLeft aria-hidden="true" />
      </button>
      <span aria-live="polite">
        {count(page * step + 1)}–{count(Math.min((page + 1) * step, total))} of {count(total)}
      </span>
      <button
        type="button"
        className="icon-btn"
        aria-label={'Next ' + what}
        onClick={() => setPage(page + 1)}
        disabled={(page + 1) * step >= total}
      >
        <ChevronRight aria-hidden="true" />
      </button>
    </div>
  )
}

export function pageOf(page: number, step: number, total: number) {
  return Math.max(0, Math.min(page, Math.ceil(total / step) - 1))
}
