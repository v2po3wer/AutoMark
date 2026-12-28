import { useMemo, useState } from 'react'
import { count, marks } from '../../analysis/metrics'
import { Labeled } from '../../ui/common'
import { type Candidate } from './cohort'
import { MeasureBar, Pager, pageOf } from './Charts'
import { correlation, empty, fraction, meanMark, rate } from './format'
import { slice } from './grouping'
import { modes, responseBins, type Item } from './items'
import type { OpenList } from './Trends'

function ResponseView({ rows, item, show }: { rows: Candidate[]; item: Item; show: OpenList }) {
  const [page, setPage] = useState(0)
  const bins = useMemo(() => responseBins(rows, item), [rows, item])
  const size = 8,
    p = pageOf(page, size, bins.length)
  return (
    <div className="ra2-section">
      <h4>
        Q{item.number} · {item.mode === 'written' ? 'Awarded marks' : 'Responses'}
      </h4>
      <p>
        {item.mode === 'written'
          ? 'An explicit zero is separate from a blank.'
          : 'Each distinct answer has its own bar.'}{' '}
        Choose a bar to see who gave that response.
      </p>
      <div className="ra2-bars">
        {bins.slice(p * size, (p + 1) * size).map((b) => (
          <MeasureBar
            key={b.answer}
            title={b.label}
            n={b.rows.length}
            total={item.count}
            tone={b.answer === '' ? 'amber' : 'teal'}
            action={() => show('scored', slice('Q' + item.number + ' · ' + b.label, b.rows))}
          />
        ))}
      </div>
      <Pager page={p} step={size} total={bins.length} setPage={setPage} what="responses" />
    </div>
  )
}

export function QuestionView({ rows, items, show }: { rows: Candidate[]; items: Item[]; show: OpenList }) {
  const [selected, pick] = useState<number>()
  const [order, sort] = useState('number')
  const active = items.filter((i) => !i.voided)
  const hasWritten = active.some((q) => q.mode === 'written')
  const priority = (item: Item) =>
    order === 'blanks'
      ? -item.blanks
      : order === 'full'
        ? item.full
        : order === 'mean'
          ? (item.mean ?? 0) / item.maximum
          : item.number
  const ordered =
    order === 'number'
      ? items
      : [
          ...active.sort((a, b) => priority(a) - priority(b) || a.number - b.number),
          ...items.filter((i) => i.voided),
        ]
  const item = active.find((i) => i.number === selected) || active[0]
  if (!item || !item.count)
    return (
      <div className="card ra2-pane">
        <h3>Question analysis</h3>
        <p>
          {!item
            ? 'Every item was dropped or credited to all.'
            : 'Complete at least one result in this group to view question statistics.'}
        </p>
      </div>
    )
  return (
    <section className="card ra2-pane">
      <div className="split wrap">
        <div>
          <h3>Question analysis</h3>
          <p>{count(item.count)} complete results. Part-marked scripts are excluded throughout.</p>
        </div>
        <Labeled label="Question order">
          <select
            className="input compact"
            value={order}
            onChange={(e) => {
              sort(e.target.value)
              pick(undefined)
            }}
          >
            <option value="number">Question number</option>
            <option value="full">Fewest correct or full</option>
            <option value="mean">Lowest mean %</option>
            <option value="blanks">Most blanks</option>
          </select>
        </Labeled>
      </div>
      <div className="ra2-scroll ra2-items">
        <table className="table" aria-label="Questions in this round">
          <thead>
            <tr>
              <th scope="col">Question</th>
              <th scope="col">Mean / Max</th>
              <th scope="col">Correct or full</th>
              <th scope="col">Partial</th>
              {hasWritten && <th scope="col">Zero</th>}
              <th scope="col">Blank</th>
              <th scope="col">Item-rest r</th>
            </tr>
          </thead>
          <tbody>
            {ordered.map((q) => (
              <tr key={q.number} data-selected={q.number === item.number}>
                <th scope="row">
                  {q.voided ? (
                    'Q' + q.number
                  ) : (
                    <button
                      className="link"
                      onClick={() => pick(q.number)}
                      aria-pressed={q.number === item.number}
                    >
                      Q{q.number} · {modes[q.mode]}
                    </button>
                  )}
                </th>
                {q.voided ? (
                  <td colSpan={hasWritten ? 6 : 5}>
                    {q.voided === 'drop' ? 'Dropped' : 'Full credit for all'}
                  </td>
                ) : (
                  <>
                    <td>
                      {meanMark(q.mean)} / {marks(q.maximum)}
                      <small>{rate(q.mean == null ? null : (100 * q.mean) / q.maximum)}</small>
                    </td>
                    <td>
                      {count(q.full)} · {fraction(q.full, q.count)}
                    </td>
                    <td>{q.mode === 'written' || q.mode === 'all' ? count(q.partial) : empty}</td>
                    {hasWritten && <td>{q.mode === 'written' ? count(q.writtenZeros) : empty}</td>}
                    <td>{count(q.blanks)}</td>
                    <td>{correlation(q.discrimination)}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <small>
        Correct answers count in full.{' '}
        {hasWritten &&
          'Written questions count as full at the maximum mark. Zero counts written answers explicitly marked zero and excludes blanks. '}{' '}
        Item-rest r is the correlation between this mark and the total for the other items. At least ten
        complete results and variation in both measures are required.
      </small>
      <ResponseView key={item.number} rows={rows} item={item} show={show} />
    </section>
  )
}
