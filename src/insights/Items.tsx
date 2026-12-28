import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, ArrowRight, ChevronLeft, ChevronRight, Eye, EyeOff } from 'lucide-react'
import { count, expectedLabel, marks } from '../analysis/metrics'
import { normaliseAnswer } from '../core/scoring'
import { isNumeric, normaliseResponse } from '../core/response'
import { decimal, difference, empty, part, strength } from './format'
import {
  flagNames,
  inBand,
  modeNames,
  percent,
  responsesFor,
  smallCohort,
  suspectBatches,
  type ItemStats,
  type PaperStats,
  type ResponseBin,
} from './statistics'
import { Pager, type Pick } from './Panels'

type Sequence = 'order' | 'success' | 'blanks' | 'association' | 'gap'
function ordered(items: ItemStats[], s: Sequence) {
  const values = (item: ItemStats) => {
    if (item.voided) return Infinity
    switch (s) {
      case 'order':
        return item.index
      case 'success':
        return item.full
      case 'blanks':
        return -item.blank
      case 'association':
        return item.association ?? Infinity
      case 'gap':
        return item.comparison?.gap ?? Infinity
    }
  }
  return s === 'order' ? items : [...items].sort((a, b) => values(a) - values(b) || a.index - b.index)
}
function RecordList({
  item,
  data,
  pick,
  reveal,
}: {
  item: ItemStats
  data: PaperStats
  pick: Pick
  reveal: boolean
}) {
  const { index, comparison: groups } = item
  const q = data.rows[0].paper.questions[index]
  const [each, setEach] = useState(false)
  const [page, setPage] = useState(0)
  const [filter, setFilter] = useState('')
  const bins = useMemo(() => {
    const all = responsesFor(data, item, each)
    if (reveal || each || q.mode === 'written' || q.mode === 'one') return all
    // An unchosen integer or exact-set key would otherwise be the only
    // response with a count of zero. Keep its identity hidden until requested.
    return all
      .filter((b) => !b.value || b.all)
      .sort((a, b) => {
        if (!a.value || !b.value) return Number(!a.value) - Number(!b.value)
        return (
          b.all - a.all ||
          (q.mode === 'integer' ? Number(a.value) - Number(b.value) : a.value.localeCompare(b.value, 'en'))
        )
      })
  }, [item, data, each, q, reveal])
  const filtered = useMemo(
    () =>
      filter
        ? bins.filter((b) => (b.value || 'blank').toLowerCase().includes(filter.trim().toLowerCase()))
        : bins,
    [bins, filter]
  )
  const size = 10
  const pageNo = Math.max(0, Math.min(page, Math.ceil(filtered.length / size) - 1))
  const written = q.mode === 'written'
  const choice = q.mode === 'all'
  const label = written
    ? 'Marks awarded'
    : q.mode === 'integer'
      ? 'Integer answers'
      : each
        ? 'Selections'
        : 'Responses'
  function inspect(bin: ResponseBin) {
    const matched = data.rows.filter(({ script }) => {
      const raw = script.answers[index] ?? ''
      const answer = isNumeric(q) ? normaliseResponse(q, raw) : normaliseAnswer(raw)
      return each && bin.value ? answer.includes(bin.value) : answer === bin.value
    })
    pick(
      'Q' +
        (index + 1) +
        ' · ' +
        (written ? 'Awarded ' : each && bin.value ? 'Includes ' : '') +
        (bin.value || 'Blank'),
      matched
    )
  }
  return (
    <section className="ix-responses">
      <div className="ix-head">
        <h3>{label}</h3>
        {choice && (
          <label className="check">
            <input
              type="checkbox"
              checked={each}
              onChange={(e) => {
                setEach(e.target.checked)
                setPage(0)
                setFilter('')
              }}
            />
            Each letter
          </label>
        )}
      </div>
      {(bins.length > size || filter) && (
        <input
          className="input"
          aria-label={'Search ' + label.toLowerCase()}
          placeholder="Find a value or blank"
          value={filter}
          onChange={(e) => {
            setPage(0)
            setFilter(e.target.value)
          }}
        />
      )}
      <div className="ix-response-grid ix-column-labels">
        <span>Value</span>
        <span>All</span>
        <span>Count</span>
        <span>Upper</span>
        <span>Lower</span>
      </div>
      {filtered.slice(pageNo * size, (pageNo + 1) * size).map((b) => {
        const main = part(b.all, item.n)
        const high = groups ? part(b.high, groups.high.n) : empty
        const low = groups ? part(b.low, groups.low.n) : empty
        const name = b.value || 'Blank'
        const indication = each ? 'Key letter' : written ? 'Full marks' : 'Correct'
        const treatment = b.category === 'full' ? indication : b.category === 'partial' ? 'Partial' : ''
        const tagged = !!treatment && (reveal || written)
        return (
          <button
            key={b.value}
            type="button"
            className={'ix-response-grid ix-response' + (tagged ? ' ix-' + b.category : '')}
            disabled={!b.all}
            onClick={() => inspect(b)}
            aria-label={
              name +
              (tagged ? ', ' + treatment : '') +
              ', ' +
              count(b.all) +
              ' of ' +
              count(item.n) +
              (groups ? ', upper ' + high + ', lower ' + low : '')
            }
          >
            <span>
              {name}
              {tagged && <small>{treatment}</small>}
            </span>
            <span>
              <span className="ix-track">
                <i style={{ width: (100 * b.all) / item.n + '%' }} />
              </span>
              {main}
            </span>
            <b>{count(b.all)}</b>
            <span title={groups ? b.high + ' of ' + groups.high.n : undefined}>{high}</span>
            <span title={groups ? b.low + ' of ' + groups.low.n : undefined}>{low}</span>
          </button>
        )
      })}
      {!filtered.length && <small>No matching responses.</small>}
      <Pager size={size} index={pageNo} count={filtered.length} onChange={setPage} label="responses" />
      <small>
        {each
          ? 'A script can appear under more than one letter. '
          : written
            ? 'Zero is an attempted response. Partial marks count towards the total. '
            : ''}
        Select a response to inspect its scripts.
      </small>
    </section>
  )
}

function Detail({ item, data, pick }: { item: ItemStats; data: PaperStats; pick: Pick }) {
  const { comparison: comp, index } = item
  const q = data.rows[0].paper.questions[index]
  const [reveal, showKey] = useState(false)
  const written = q.mode === 'written'
  const concerns = useMemo(() => suspectBatches(data, item), [item, data])
  const [showAll, setAll] = useState(false)
  if (item.voided)
    return (
      <div className="ix-part">
        <p>
          {item.voided === 'drop' ? 'This question was dropped.' : 'All candidates received credit.'}{' '}
          Cancelled questions are omitted from analysis and from the scores used to compare other questions.
        </p>
      </div>
    )
  const why =
    item.n < 8
      ? 'Select at least eight scored scripts to compare groups.'
      : 'The group boundaries coincide. Tied candidates stay together.'
  return (
    <>
      <div className="ix-part">
        <div className="ix-head">
          {written ? (
            <b>Written · {marks(q.right)} available</b>
          ) : (
            <>
              <button className="link" aria-pressed={reveal} onClick={() => showKey(!reveal)}>
                {reveal ? <EyeOff /> : <Eye />}
                {reveal ? 'Hide key' : 'Show key'}
              </button>
              {reveal && <b>{expectedLabel(q)}</b>}
            </>
          )}
          <small>
            {count(item.n - item.blank)} of {count(item.n)} answered
          </small>
        </div>
        <div className="ix-key-data">
          <div>
            <small>Full credit</small>
            <strong>{part(item.full, item.n)}</strong>
            <small>{count(item.full)} scripts</small>
          </div>
          <div>
            <small>Blank</small>
            <strong>{part(item.blank, item.n)}</strong>
            <small>{count(item.blank)} scripts</small>
          </div>
          <div>
            <small>Mean mark</small>
            <strong>{decimal(item.mean)}</strong>
            <small>SD {decimal(item.deviation)}</small>
          </div>
          <div>
            <small>Item–total r</small>
            <strong>{strength(item.association)}</strong>
            <small>Corrected</small>
          </div>
        </div>
        {!!item.prompts.length && (
          <div className="ix-concerns">
            <h3>
              <AlertCircle size={15} /> Checks to consider
            </h3>
            {item.prompts.includes('inverse') && (
              <p>
                The question mark tends to fall as other marks rise. Check{' '}
                {written ? 'marking consistency' : 'the key and scoring'}, then review the question.
              </p>
            )}
            {item.prompts.includes('alternative') && (
              <p>
                One unaccepted response is more common than a fully correct answer in the upper group. Compare
                it with the key.
              </p>
            )}
            {item.prompts.includes('omissions') && (
              <p>At least 30% left this blank. Check the instructions, time available and page layout.</p>
            )}
            {!!concerns.length && (
              <>
                <p>
                  One or more scan batches have at least 20 percentage points more blanks than the other
                  scans. Check alignment.
                </p>
                {concerns.slice(0, showAll ? concerns.length : 3).map((b) => (
                  <button
                    key={b.id}
                    className="ix-batch"
                    onClick={() =>
                      pick(
                        'Q' + (index + 1) + ' blanks · Batch ' + b.number,
                        data.rows.filter(
                          (r) => !r.script.manual && r.script.batchId === b.id && !r.script.answers[index]
                        )
                      )
                    }
                  >
                    Batch {b.number} · {count(b.blank)} of {count(b.n)} blank ({part(b.blank, b.n)}) · Others{' '}
                    {part(b.otherBlank, b.other)} <ArrowRight size={14} />
                  </button>
                ))}
                {concerns.length > 3 && (
                  <button className="link" onClick={() => setAll(!showAll)}>
                    {showAll ? 'Show fewer batches' : 'Show all ' + count(concerns.length) + ' batches'}
                  </button>
                )}
                <small>Batch numbers refer to this selection. Open a matching script for its source.</small>
              </>
            )}
          </div>
        )}
      </div>
      <div className="ix-part">
        <div className="ix-head">
          <h3>Upper and lower groups</h3>
          <b>{difference(comp?.gap ?? null)}</b>
        </div>
        {comp ? (
          <>
            <p>Full credit rates grouped by marks on the other active questions.</p>
            {(['high', 'low'] as const).map((group) => {
              const g = comp[group],
                name = group === 'high' ? 'Upper' : 'Lower'
              return (
                <button
                  className="ix-band"
                  key={group}
                  onClick={() =>
                    pick(
                      'Q' + (index + 1) + ' · ' + name + ' group',
                      data.rows.filter((_, i) => inBand(data, item, i) === group)
                    )
                  }
                >
                  <span>
                    {name}{' '}
                    <small>
                      {group === 'high' ? '≥' : '≤'} {marks(g.boundary)} other marks
                    </small>
                  </span>
                  <span className="ix-track">
                    <i style={{ width: (100 * g.full) / g.n + '%' }} />
                  </span>
                  <span>
                    {part(g.full, g.n)}{' '}
                    <small>
                      {count(g.full)} of {count(g.n)}
                    </small>
                  </span>
                </button>
              )
            })}
            <small>
              Mean mark on Q{index + 1} · Upper {decimal(comp.high.mean)} · Lower {decimal(comp.low.mean)}
            </small>
          </>
        ) : (
          <p>{why}</p>
        )}
      </div>
      <div className="ix-part">
        <RecordList data={data} item={item} pick={pick} reveal={reveal} />
      </div>
    </>
  )
}

export function Items({
  data,
  index,
  choose,
  pick,
}: {
  data: PaperStats
  index: number
  choose: (i: number) => void
  pick: Pick
}) {
  const [mode, sort] = useState<Sequence>('order')
  const [checks, only] = useState(false)
  const flagged = data.items.filter((i) => i.prompts.length)
  const candidates = checks && flagged.length ? flagged : data.items
  const list = ordered(candidates, mode)
  const item = list.find((i) => i.index === index) ?? list[0]
  const pos = list.indexOf(item)
  const selected = useRef<HTMLButtonElement>(null)
  const detail = useRef<HTMLElement>(null)
  useEffect(() => {
    const node = selected.current,
      area = node?.parentElement
    if (!node || !area) return
    if (
      node.offsetTop < area.scrollTop ||
      node.offsetTop + node.offsetHeight > area.scrollTop + area.clientHeight
    )
      area.scrollTop = Math.max(0, node.offsetTop - area.clientHeight / 2)
  }, [item, mode, checks])
  function open(i: number, jump = false) {
    choose(i)
    if (
      jump &&
      detail.current &&
      detail.current.offsetWidth > detail.current.parentElement!.clientWidth * 0.8
    ) {
      detail.current.focus({ preventScroll: true })
      detail.current.scrollIntoView({ block: 'start', behavior: 'instant' })
    }
  }
  return (
    <>
      <div className="ix-item-layout">
        <section className="card ix-card ix-items">
          <div className="ix-head">
            <h2>Questions</h2>
            <select
              className="input compact"
              aria-label="Sort questions"
              value={mode}
              onChange={(e) => sort(e.target.value as Sequence)}
            >
              <option value="order">Paper order</option>
              <option value="success">Least full credit</option>
              <option value="blanks">Most blanks</option>
              <option value="association">Lowest correlation</option>
              <option value="gap">Smallest gap</option>
            </select>
          </div>
          <label className="check">
            <input
              type="checkbox"
              disabled={!flagged.length}
              checked={checks && !!flagged.length}
              onChange={(e) => only(e.target.checked)}
            />
            Only questions with prompts ({flagged.length})
          </label>
          <div className="ix-item ix-column-labels">
            <span>No.</span>
            <span>Full credit</span>
            <span>Blank</span>
            <span>r</span>
          </div>
          <div className="ix-list">
            {list.map((i) => (
              <button
                type="button"
                key={i.index}
                className="ix-item"
                aria-label={
                  'Q' +
                  (i.index + 1) +
                  ', ' +
                  modeNames[i.mode] +
                  (i.voided
                    ? ', cancelled'
                    : ', ' +
                      part(i.full, i.n) +
                      ' full credit, ' +
                      part(i.blank, i.n) +
                      ' blank' +
                      (i.prompts.length ? ', ' + i.prompts.map((f) => flagNames[f]).join(', ') : ''))
                }
                aria-pressed={i === item}
                ref={i === item ? selected : undefined}
                onClick={() => open(i.index, true)}
              >
                <b>
                  Q{i.index + 1}
                  {!!i.prompts.length && <AlertCircle size={13} />}
                </b>
                {i.voided ? (
                  <small>{i.voided === 'drop' ? 'Dropped' : 'Credited'}</small>
                ) : (
                  <>
                    <span>
                      <span className="ix-track">
                        <i style={{ width: percent(i.full, i.n) + '%' }} />
                      </span>
                      {part(i.full, i.n)}
                    </span>
                    <span>{part(i.blank, i.n)}</span>
                    <span>{strength(i.association)}</span>
                  </>
                )}
              </button>
            ))}
          </div>
          <small>
            {item.n < smallCohort ? 'Prompts need at least 20 scored scripts.' : ''} Full credit means the
            accepted answer or full marks on written work. Lower rates suggest harder questions.
          </small>
        </section>
        <section ref={detail} tabIndex={-1} className="card ix-detail" aria-label="Selected question">
          <div className="ix-head">
            <h2 aria-live="polite">
              Q{item.index + 1} <span className="ix-label">{modeNames[item.mode]}</span>
            </h2>
            <div className="row gap6">
              <button
                className="icon-btn"
                disabled={pos === 0}
                onClick={() => open(list[pos - 1].index)}
                aria-label="Earlier question"
              >
                <ChevronLeft />
              </button>
              <span>
                {pos + 1} / {list.length}
              </span>
              <button
                className="icon-btn"
                disabled={pos === list.length - 1}
                onClick={() => open(list[pos + 1].index)}
                aria-label="Later question"
              >
                <ChevronRight />
              </button>
            </div>
          </div>
          <Detail key={item.index} data={data} item={item} pick={pick} />
        </section>
      </div>
    </>
  )
}
