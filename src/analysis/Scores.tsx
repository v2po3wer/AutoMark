import { useMemo, useState } from 'react'
import type { KeyboardEvent } from 'react'
import type { Result } from '../core/types'
import { barKey, ChartSave, ink, Plot, Tip, useWidth } from './Chart'
import type { PickRows } from './Chart'
import { axis, compareGroups, count, cutoffs, histogram, marks, number, percent, valueFor } from './metrics'
import type { Group, Scale, Summary } from './metrics'

type ScoreProps = {
  rows: Result[]
  scale: Scale
  stats: Summary
  pick: PickRows
  context: string
}

export function Scores({ rows, scale, stats, pick, context }: ScoreProps) {
  const { width, ref } = useWidth()
  const [curve, setCurve] = useState(false)
  const [hover, setHover] = useState<number>()
  const target = width < 475 ? 11 : 16
  const { bins, width: step, integer } = useMemo(() => histogram(rows, scale, target), [rows, scale, target])
  const points = useMemo(() => cutoffs(rows, scale), [rows, scale])
  const countAxis = axis(0, curve ? rows.length : Math.max(...bins.map((b) => b.rows.length)), 4, true)
  const h = 195,
    left = Math.max(34, 12 + count(countAxis.hi).length * 7),
    top = 16,
    bottom = h - 29,
    right = width - 9
  const y = (n: number) => bottom - ((bottom - top) * n) / countAxis.hi
  const barW = (right - left) / bins.length
  const padding = Math.max(2, (barW - Math.min(barW * 0.85, 72)) / 2)
  const origin = bins[0].lo - (integer ? 0.5 : 0)
  const x = (value: number) => left + (barW * (value - origin)) / step
  const medianX = x(stats.median)
  const title = curve ? 'Score cut-offs' : 'Score distribution'
  const note = curve
    ? 'Pupils scoring at least the mark shown, including all ties.'
    : `Pupils by score · Median ${marks(stats.median)}${scale.unit} · Band width ${marks(step)}${scale.unit}`
  const b = hover !== undefined ? bins[hover] : undefined
  const p = hover !== undefined ? points[hover] : undefined
  const labelW = 10 + Math.max(...bins.map((b) => marks(b.lo).length + scale.unit.length)) * 6.75
  const skip = Math.max(1, Math.ceil(labelW / barW))
  function selectBin(i: number) {
    const b = bins[i]
    if (b.rows.length) pick('Score ' + b.label, b.rows)
  }
  function selectCutoff(i: number) {
    const p = points[i]
    if (p)
      pick(
        'Score ≥ ' + marks(p.score) + scale.unit,
        rows.filter((r) => scale.score(r) >= p.score)
      )
  }
  function curveKey(e: KeyboardEvent<SVGRectElement>) {
    if (!['ArrowLeft', 'ArrowUp', 'ArrowDown', 'ArrowRight', 'Home', 'End', ' ', 'Enter'].includes(e.key))
      return
    e.preventDefault()
    if (e.key === 'Home') setHover(0)
    else if (e.key === 'End') setHover(points.length - 1)
    else if (e.key === 'Enter' || e.key === ' ') selectCutoff(hover ?? 0)
    else
      setHover(
        Math.max(
          0,
          Math.min(points.length - 1, (hover ?? 0) + (['ArrowRight', 'ArrowUp'].includes(e.key) ? 1 : -1))
        )
      )
  }
  function nearest(clientX: number, svg: SVGSVGElement) {
    const rect = svg.getBoundingClientRect()
    const pos = ((clientX - rect.x) * width) / rect.width
    let lo = 0,
      hi = points.length - 1
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2)
      if (pos > (x(points[mid].score) + x(points[mid + 1].score)) / 2) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  const path = useMemo(
    () =>
      curve
        ? `M${left} ${y(rows.length)}` +
          points.map((point) => `H${x(point.score)}V${y(point.qualify - point.tied)}`).join('') +
          `H${right}`
        : '',
    [curve, left, right, points, origin, barW, step, countAxis.hi, rows.length]
  )
  return (
    <section className="ar-card ar-scores">
      <div className="ar-head">
        <h3>{title}</h3>
        <div className="ar-tools">
          <div className="ar-switch" aria-label="Score chart">
            <button
              aria-pressed={!curve}
              onClick={() => {
                setCurve(false)
                setHover(undefined)
              }}
            >
              Bands
            </button>
            <button
              aria-pressed={curve}
              onClick={() => {
                setCurve(true)
                setHover(undefined)
              }}
            >
              Cut-offs
            </button>
          </div>
          <ChartSave title={title} context={context} note={note} />
        </div>
      </div>
      <div className="ar-caption">
        <span>
          {curve ? 'Pupils at or above each score' : 'Pupils by ' + (scale.relative ? 'score (%)' : 'score')}
        </span>
        {!curve && (
          <span className="ar-marker">
            <i />
            Median {number(stats.median)}
            {scale.unit}
          </span>
        )}
      </div>
      <div ref={ref} className="ar-scroll-plot">
        <Plot title={title} width={width} height={h}>
          {countAxis.ticks.map((t) => (
            <g key={t}>
              <line
                x1={left}
                x2={right}
                y1={y(t)}
                y2={y(t)}
                stroke={ink.line}
                strokeDasharray={t ? '3 3' : 'none'}
              />
              <text x={left - 9} y={y(t) + 3} textAnchor="end">
                {count(t)}
              </text>
            </g>
          ))}
          {bins.map(
            (bin, i) =>
              i % skip === 0 && (
                <text
                  key={i}
                  x={x(bin.lo)}
                  y={bottom + 18}
                  textAnchor={
                    x(bin.lo) < labelW / 2 ? 'start' : x(bin.lo) > width - labelW / 2 ? 'end' : 'middle'
                  }
                >
                  {marks(bin.lo)}
                  {scale.unit}
                </text>
              )
          )}
          {!curve ? (
            <>
              {bins.map((bin, i) => (
                <rect
                  key={i}
                  x={left + i * barW + padding}
                  y={y(bin.rows.length)}
                  width={Math.max(1, barW - 2 * padding)}
                  height={bottom - y(bin.rows.length)}
                  rx={Math.min(4, barW / 5)}
                  fill={hover === i ? ink.dark : ink.correct}
                />
              ))}
              <line
                stroke={ink.gold}
                strokeWidth="1.8"
                strokeDasharray="4 3"
                x1={medianX}
                x2={medianX}
                y1={top - 7}
                y2={bottom + 2}
              />
              <path d={`M${medianX - 4} 6 h8 l-4 6 Z`} fill={ink.gold} />
              {bins.map((bin, i) => (
                <rect
                  key={i}
                  className={bin.rows.length ? 'ar-hit' : 'ar-empty-bin'}
                  role={bin.rows.length ? 'button' : 'img'}
                  aria-label={`Score ${bin.label}, ${bin.rows.length} pupils`}
                  x={left + i * barW}
                  y={top}
                  width={barW}
                  height={bottom - top}
                  fill="transparent"
                  tabIndex={!i ? 0 : -1}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(undefined)}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(undefined)}
                  onKeyDown={(e) => barKey(e, () => selectBin(i))}
                  onClick={() => selectBin(i)}
                />
              ))}
              {b && hover !== undefined && (
                <Tip
                  x={left + (hover + 0.5) * barW}
                  y={y(b.rows.length)}
                  width={width}
                  height={h}
                  lines={[
                    'Score ' + b.label,
                    count(b.rows.length) +
                      ' of ' +
                      count(rows.length) +
                      ' · ' +
                      percent(b.rows.length, rows.length),
                  ]}
                />
              )}
            </>
          ) : (
            <>
              <path d={path + `V${bottom}H${left}Z`} fill={ink.pale} />
              <path d={path} stroke={ink.teal} strokeWidth="2.1" fill="none" strokeLinejoin="round" />
              {p && (
                <g data-transient="">
                  <line
                    x1={x(p.score)}
                    x2={x(p.score)}
                    y1={y(p.qualify)}
                    y2={bottom}
                    stroke={ink.dark}
                    strokeDasharray="3 2"
                  />
                  <circle
                    cx={x(p.score)}
                    cy={y(p.qualify)}
                    r="5"
                    fill={ink.teal}
                    stroke="white"
                    strokeWidth="2"
                  />
                </g>
              )}
              <rect
                className="ar-hit"
                role="slider"
                aria-label="Score cut-off. Press Enter to view pupils."
                aria-valuemin={0}
                aria-valuemax={points.length - 1}
                aria-valuenow={hover ?? 0}
                aria-valuetext={
                  p ? `${p.qualify} pupils scored at least ${marks(p.score)}${scale.unit}` : undefined
                }
                x={left}
                y={top - 5}
                width={right - left}
                height={bottom - top + 5}
                tabIndex={0}
                fill="transparent"
                onFocus={() => setHover(hover ?? 0)}
                onBlur={() => setHover(undefined)}
                onMouseMove={(e) => setHover(nearest(e.clientX, e.currentTarget.ownerSVGElement!))}
                onMouseLeave={() => setHover(undefined)}
                onKeyDown={curveKey}
                onClick={(e) => selectCutoff(nearest(e.clientX, e.currentTarget.ownerSVGElement!))}
              />
              {p && (
                <Tip
                  x={x(p.score)}
                  y={y(p.qualify)}
                  width={width}
                  height={h}
                  lines={[
                    'Score ≥ ' + marks(p.score) + scale.unit,
                    count(p.qualify) + ' of ' + count(rows.length) + ' · ' + percent(p.qualify, rows.length),
                    count(p.tied) + ' on this score',
                  ]}
                />
              )}
            </>
          )}
        </Plot>
      </div>
      <div className="ar-hint">
        {curve
          ? 'Choose a point to see everyone who qualifies.'
          : 'Select a bar to see the pupils in that band.'}
      </div>
    </section>
  )
}

export function Comparisons({ rows, scale, pick, context, groups }: ScoreProps & { groups: Group[] }) {
  const { width, ref } = useWidth()
  const [hover, setHover] = useState<number>()
  const options = useMemo(() => {
    const paper = { id: 'paper', label: 'Paper', value: (r: Result) => r.paper.code }
    const fields = groups
      .map((g) => ({
        id: 'field-' + g.key,
        label: g.label,
        value: (r: Result) => valueFor(r, g),
      }))
      .filter((g) => rows.some((r) => g.value(r) !== null))
    const award = { id: 'award', label: 'Certificate', value: (r: Result) => r.certificate?.label ?? 'None' }
    return new Set(rows.map((r) => r.paper.id)).size > 1
      ? [paper, ...fields, award]
      : [...fields, award, paper]
  }, [groups, rows])
  const [by, setBy] = useState(options[0].id)
  const comparator = options.find((o) => o.id === by) ?? options[0]
  const sets = useMemo(() => compareGroups(rows, scale, comparator), [rows, scale, comparator])
  const shown = sets.reduce((n, g) => n + g.count, 0)
  const low = Math.min(...sets.map((g) => g.min)),
    high = Math.max(...sets.map((g) => g.max))
  const grid = axis(low === high ? low - 1 : low, low === high ? high + 1 : high, width > 440 ? 5 : 4)
  const left = Math.round(Math.min(width * 0.29, 122)),
    right =
      width - Math.max(47, 11 + Math.max(...sets.map((s) => (number(s.mean) + scale.unit).length)) * 7.5)
  const x = (v: number) => left + ((right - left) * (v - grid.lo)) / (grid.hi - grid.lo)
  const rowHeight = Math.min(53, Math.max(31, 156 / sets.length))
  const top = (sets.length < 3 ? (156 - rowHeight * sets.length) / 2 : 0) + 10
  const h = Math.max(195, top + rowHeight * sets.length + 29),
    bottom = h - 29
  const tip = hover === undefined ? undefined : sets[hover]
  const title = 'Score comparison'
  const labelLimit = Math.max(4, Math.floor((left - 9) / 7.4))
  const note =
    'Line = range, box = middle 50%, dot = mean' +
    (scale.relative ? ' (%).' : '.') +
    (shown < rows.length ? ' Field available for ' + count(shown) + ' pupils.' : '')
  return (
    <section className="ar-card ar-compare">
      <div className="ar-head">
        <h3>{title}</h3>
        <div className="ar-tools">
          <select
            className="ar-select ar-compact"
            value={comparator.id}
            aria-label="Compare scores by"
            title={comparator.label}
            onChange={(event) => {
              setBy(event.target.value)
              setHover(undefined)
              if (ref.current) ref.current.scrollTop = 0
            }}
          >
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
          <ChartSave title={title} context={context + ' · ' + comparator.label} note={note} />
        </div>
      </div>
      <div className="ar-caption ar-legend">
        <span>
          <i className="ar-range" />
          Range
        </span>
        <span>
          <i className="ar-middle" />
          Middle 50%
        </span>
        <span>
          <i className="ar-mean" />
          Mean
        </span>
      </div>
      <div className="ar-scroll-plot" ref={ref}>
        <Plot title={title + ' by ' + comparator.label} width={width} height={h}>
          {grid.ticks.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={9} y2={bottom} stroke={ink.line} strokeDasharray="3 3" />
              <text x={x(t)} y={bottom + 18} textAnchor="middle">
                {marks(t)}
                {scale.unit}
              </text>
            </g>
          ))}
          {sets.map((set, i) => {
            const y = top + rowHeight * (i + 0.5)
            const line = ink.teal
            const label =
              set.label.length <= labelLimit ? set.label : set.label.slice(0, labelLimit - 1) + '…'
            const select = () => pick([comparator.label, set.label].join(' · '), set.rows)
            return (
              <g key={set.key}>
                <text x={0} y={y - 2} fill={ink.text} fontSize={12} fontWeight={600}>
                  {label}
                </text>
                <text x={0} y={y + 12} fontSize={10.5}>
                  {count(set.count)} {set.count === 1 ? 'pupil' : 'pupils'}
                </text>
                <text x={width - 2} y={y + 4} fill={ink.text} fontSize="12" fontWeight={590} textAnchor="end">
                  {number(set.mean)}
                  {scale.unit}
                </text>
                <line x1={x(set.min)} y1={y} x2={x(set.max)} y2={y} stroke={line} strokeWidth="1.3" />
                {[set.min, set.max].map((t, j) => (
                  <line
                    key={j}
                    x1={x(t)}
                    y1={y - 4.5}
                    x2={x(t)}
                    y2={y + 4.5}
                    stroke={line}
                    strokeWidth="1.3"
                  />
                ))}
                <rect
                  x={x(set.lower)}
                  y={y - 8}
                  height={16}
                  width={Math.max(1, x(set.upper) - x(set.lower))}
                  rx="3"
                  fill={i === hover ? ink.light : '#b1ded1'}
                />
                <circle cx={x(set.mean)} cy={y} fill={ink.teal} r={5} stroke="white" strokeWidth={1.6} />
                <rect
                  className="ar-hit"
                  x={0}
                  y={y - rowHeight / 2 + 1}
                  width={width}
                  height={rowHeight - 2}
                  fill="transparent"
                  tabIndex={i === 0 ? 0 : -1}
                  role="button"
                  aria-label={`${set.label}, ${set.count} pupils. Mean ${number(set.mean)}${scale.unit}, median ${number(set.median)}${scale.unit}`}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(undefined)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(undefined)}
                  onKeyDown={(e) => barKey(e, select)}
                  onClick={select}
                />
              </g>
            )
          })}
          {tip && hover !== undefined && (
            <Tip
              width={width}
              height={195}
              scrollY={ref.current?.scrollTop ?? 0}
              x={x(tip.mean)}
              y={top + rowHeight * (hover + 0.5)}
              lines={[
                tip.label + ' · ' + count(tip.count),
                'Mean ' + number(tip.mean) + scale.unit + ' · Median ' + number(tip.median) + scale.unit,
                'Range ' + marks(tip.min) + ' to ' + marks(tip.max) + scale.unit,
                'Middle 50% ' + number(tip.lower) + ' to ' + number(tip.upper) + scale.unit,
              ]}
            />
          )}
        </Plot>
      </div>
      <div className="ar-hint">
        {shown === rows.length
          ? 'Select a group to view its rankings.'
          : count(shown) + ' pupils had this field on their paper.'}
      </div>
    </section>
  )
}
