import { masthead, strip } from './candidate'
import { competitionName } from '../data/stationery'
import { numberText, outcome, total } from '../core/scoring'
import type { Result } from '../core/types'
import { merge, mergeValues, showChart, yearText } from './design'
import { dark, ink, lineText, muted, PrintJob, rule, Sheet, tint, W } from './page'

const margin = 38
const content = W - 2 * margin
const right = W - margin
const centre = W / 2

function header(p: Sheet, r: Result, kind: string, _accent: string) {
  const a = p.job.preset
  masthead(
    p,
    kind + '     /     ' + r.paper.code,
    competitionName(a.name),
    a.organisation || r.paper.title,
    a.season
  )
}
export function printOutcome(r: Result, i: number) {
  const q = r.paper.questions[i]
  if (q.voided === 'drop') return 'Dropped'
  if (q.voided === 'credit') return 'Credit'
  const answer = r.script.answers[i] || ''
  const state = outcome(q, answer)
  if (state === 'correct') return 'Correct'
  if (state === 'blank') return 'Blank'
  if (q.mode === 'written' && Number(answer) > 0 && Number(answer) < q.right) return 'Partial'
  if (q.mode === 'all' && q.partial) {
    const hits = [...answer].filter((c) => q.correct.includes(c)).length
    const extras = answer.length - hits
    if (q.partial === 'subset' ? hits > 0 && extras === 0 : hits > extras) return 'Partial'
  }
  return 'Wrong'
}

function adjustments(r: Result) {
  const parts: string[] = []
  const applied = (r.adjustments ?? []).filter((a) => a.points)
  const credit = r.paper.questions.filter((q) => q.voided === 'credit').length
  const dropped = r.paper.questions.filter((q) => q.voided === 'drop').length
  const best = r.paper.scoring?.best
  // The scorer only returns adjustments with a numerical effect. A zero sum
  // for the discarded questions does not mean every question counted.
  if (best && best < r.marks.length - dropped && !applied.some((a) => a.label.startsWith('Best ')))
    parts.push(best === 1 ? 'Only the best question counts' : 'Best ' + best + ' questions count')
  if (applied.length) {
    parts.push('Question total ' + numberText(total(r.marks)))
    for (const a of applied) parts.push(a.label + ' ' + markLabel(a.points))
    parts.push('Final score ' + numberText(r.score))
  }
  if (credit) parts.push(credit + ' given full credit')
  if (dropped) parts.push(dropped + ' dropped')
  return parts
}

function scoreNotes(p: Sheet, r: Result, y: number) {
  const parts = adjustments(r)
  if (!parts.length) return y
  const lines: string[] = []
  let current = ''
  for (const part of parts) {
    const combined = current ? current + ' · ' + part : part
    if (current && p.job.width(combined, 'sans', 9.4) > content) {
      lines.push(current)
      current = part
    } else current = combined
  }
  if (current) lines.push(current)
  lines.forEach((v, i) => p.text(v, margin, y + 16 + i * 13, { size: 9.4, width: content, colour: muted }))
  return y + 5 + lines.length * 13
}

function scoreLine(r: Result) {
  const maximum = numberText(r.maximum)
  return numberText(r.score) + (r.maximum > 0 ? ' / ' + maximum : ' (maximum ' + maximum + ')')
}

function summary(p: Sheet, r: Result, accent: string, shared: boolean) {
  const code = r.script.studentCode
  p.personName(r.student, margin, 126, { font: 'serifBold', size: 22, width: code ? content - 105 : content })
  if (code) p.text('Pupil ' + code, right, 125, { align: 'right', size: 10.5, colour: muted, width: 98 })
  const year = yearText(r.paper.year)
  const tags = [year, r.paper.title !== year ? r.paper.title : ''].filter(Boolean)
  // Leave unrelated free-text and email fields off pupil-facing reports.
  const choices = r.paper.fields.filter((f) => f.kind === 'choice' && r.script.fields[f.id])
  const labels = choices.map((f) => f.label + ' ' + r.script.fields[f.id])
  const wrapTags = (details: string[]) =>
    p.wrap(lineText([...tags, ...details].join(' · ')), 'sans', 10.8, content)
  const allLines = wrapTags(labels)
  // Up to twelve 64-character labels and their values can otherwise push the
  // graph into the footer. Give lengthy pupil details a dedicated page.
  const separate = allLines.length > 8
  const lines = separate ? wrapTags(['Pupil details follow']) : allLines
  lines.forEach((v, i) => p.text(v, margin, 146 + 14 * i, { size: 10.8, colour: muted, width: content }))
  const top = 163 + (lines.length - 1) * 14
  const partial = r.paper.questions.filter(
    (q, i) => (q.partial || q.mode === 'written') && printOutcome(r, i) === 'Partial'
  ).length
  const scoreWidth = partial ? 0.26 : 0.28
  const separateMax = r.maximum <= 0 || p.job.width(scoreLine(r), 'serifBold', 12) > content * scoreWidth - 24
  const rankLabel = shared
    ? 'Shared rank'
    : r.tieNotes?.length
      ? 'Rank (tie-break)'
      : year.toLowerCase().startsWith('year ')
        ? 'Year rank'
        : 'Rank'
  const row: [string, string | number, number][] = [
    [
      separateMax ? 'Score · Max ' + numberText(r.maximum) : 'Score',
      separateMax ? numberText(r.score) : scoreLine(r),
      scoreWidth,
    ],
    [rankLabel, r.rank + ' of ' + r.size, partial ? 0.22 : 0.25],
    ['Correct', r.correct, partial ? 0.135 : 0.16],
  ]
  if (partial) row.push(['Partial', partial, 0.13])
  row.push(
    [partial ? 'Wrong' : 'Incorrect', r.wrong - partial, partial ? 0.13 : 0.16],
    ['Blank', r.blank, partial ? 0.125 : 0.15]
  )
  p.box(margin, top, content, 60, tint(accent, 0.055))
  let x = margin
  row.forEach(([label, value, fraction], i) => {
    const span = content * fraction
    if (i > 0) p.line(x, top + 11, x, top + 49, tint(accent, 0.24))
    p.text(label.toUpperCase(), x + 13, top + 19, {
      font: 'sansBold',
      size: 8.2,
      colour: muted,
      width: span - 23,
    })
    p.text(String(value), x + 13, top + 44, {
      font: 'serifBold',
      size: 20,
      colour: i < 2 ? accent : ink,
      width: span - 24,
    })
    x += span
  })
  return { lower: scoreNotes(p, r, top + 60), details: separate ? choices : [] }
}

function awards(p: Sheet, r: Result, top: number, accent: string) {
  const left = margin + content * 0.44
  const labels = [
    ['CERTIFICATE', r.certificate?.label || 'None', margin, left - margin - 12],
    [
      'INVITATION' + (r.invites.length > 1 ? 'S' : ''),
      r.invites.map((a) => a.label).join(' · ') || 'None',
      left,
      right - left,
    ],
  ] as const
  let bottom = top
  for (const [label, value, x, w] of labels) {
    p.text(label, x, top + 22, { font: 'sansBold', size: 8.2, colour: muted })
    const lines = p.wrap(lineText(value), 'sansBold', 11.5, w)
    if (lines.length > 5 && x === left) {
      p.text('See the full list on the following page.', x, top + 39, {
        font: 'sansBold',
        size: 10,
        width: w,
      })
      bottom = Math.max(bottom, top + 56)
      continue
    }
    lines.forEach((v, i) =>
      p.text(v, x, top + 39 + i * 14, { font: 'sansBold', size: 11.5, width: w, colour: accent })
    )
    bottom = Math.max(bottom, top + 56 + 14 * (lines.length - 1))
  }
  p.line(margin, bottom, right, bottom)
  return bottom
}

function footer(p: Sheet, r: Result, n: number, total: number) {
  p.line(margin, 793, right, 793)
  const full = [r.student, r.paper.code].join(' · ')
  const code = r.script.studentCode
  p.text(
    code && p.job.width(full, 'sans', 8) > content - 120 ? 'Pupil ' + code + ' · ' + r.paper.code : full,
    margin,
    809,
    {
      size: 8.8,
      width: content - 120,
      colour: muted,
    }
  )
  p.text('Page ' + n + ' of ' + total, right, 809, { align: 'right', size: 8.8, colour: muted })
}

/** Separate cohorts by paper ID even when codes, scores or year labels coincide. */
export function histogram(r: Result, all: Result[]) {
  const scores = all.filter((v) => v.paper.id === r.paper.id).map((v) => v.score)
  if (!scores.length) scores.push(r.score)
  let min = Math.min(0, r.score),
    max = Math.max(0, r.maximum, r.score)
  for (const value of scores) {
    min = Math.min(min, value)
    max = Math.max(max, value)
  }
  if (min === max) max = min + 1
  const span = max - min
  // Prefer integer boundaries and a readable number of bars. The final interval
  // includes the upper endpoint so that a perfect score remains on the chart.
  const scale = 10 ** Math.floor(Math.log10(span / 20))
  const step = Math.max(
    0.0001,
    (scale < 0.001 ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10]).map((v) => v * scale).find((v) => v >= span / 28) ??
      scale * 10
  )
  const low = Math.floor(min / step + 1e-8) * step
  const n = Math.max(1, Math.ceil((max - low) / step - 1e-8))
  const bins = Array<number>(n).fill(0)
  const bin = (v: number) => Math.min(n - 1, Math.max(0, Math.floor((v - low) / step + 1e-8)))
  for (const score of scores) bins[bin(score)]++
  return { low, step, bins, highlight: bin(r.score) }
}

// A complete batch shares one distribution per paper. Cache only for this
// job so a later project edit cannot reuse an obsolete chart.
const distributions = new WeakMap<
  PrintJob,
  { data: Result[]; papers: Map<string, ReturnType<typeof histogram>> }
>()
function chart(p: Sheet, r: Result, all: Result[], top: number, accent: string) {
  let cache = distributions.get(p.job)
  if (!cache || cache.data !== all) {
    cache = { data: all, papers: new Map() }
    distributions.set(p.job, cache)
  }
  const previous = cache.papers.get(r.paper.id)
  const distribution = previous ?? histogram(r, all)
  if (!previous) cache.papers.set(r.paper.id, distribution)
  const { bins, step, low } = distribution
  const highlight = Math.min(bins.length - 1, Math.max(0, Math.floor((r.score - low) / step + 1e-8)))
  const high = Math.max(1, ...bins)
  const name = yearText(r.paper.year) || r.paper.title
  p.text(name + ' scores', margin, top + 24, { font: 'serifBold', size: 15.5, width: content - 180 })
  const legend = 'Your score  ' + numberText(r.score)
  const legendWidth = Math.min(145, p.job.width(legend.replace('  ', ' '), 'sansBold', 9.4))
  p.box(right - legendWidth - 14, top + 16, 8, 8, accent)
  p.text(legend, right, top + 23, { align: 'right', font: 'sansBold', size: 9.4, colour: accent, width: 145 })
  const x0 = margin + 44,
    x1 = right - 8
  const y0 = top + 43,
    y1 = top + 103
  const dx = (x1 - x0) / bins.length
  p.text('Pupils', margin, top + 36, { size: 7.8, colour: muted })
  for (const count of [0, ...(high >= 3 ? [Math.round(high / 2)] : []), high]) {
    const y = y1 - ((y1 - y0) * count) / high
    p.text(String(count), x0 - 7, y + 2.7, { size: 8.5, colour: muted, align: 'right', width: 25 })
    p.line(x0, y, x1, y, count ? rule : muted, count ? 0.4 : 0.55)
  }
  const gap = Math.min(2.6, 0.18 * dx)
  bins.forEach((count, i) => {
    const h = ((y1 - y0) * count) / high
    if (h > 0)
      p.box(x0 + i * dx + gap * 0.5, y1 - h, dx - gap, h, i === highlight ? accent : tint(accent, 0.32))
  })
  const interval = Math.ceil(bins.length / 6)
  for (let i = 0; i <= bins.length; i++) {
    if (i !== bins.length && (i % interval !== 0 || bins.length - i < Math.min(3, interval))) continue
    const x = x0 + i * dx
    p.line(x, y1, x, y1 + 3.3, muted, 0.55)
    p.text(numberText(low + i * step), x, y1 + 14, {
      size: 8.6,
      colour: muted,
      align: 'center',
      width: i === bins.length ? 50 : 60,
    })
  }
  p.text('Score', margin, y1 + 14, { size: 7.8, colour: muted })
  return top + 130
}

function key(r: Result, i: number) {
  const q = r.paper.questions[i]
  if (q.mode === 'written') return 'Max ' + numberText(q.right)
  return q.mode === 'one' ? q.correct.split('').join('/') : q.correct
}

function markLabel(n: number) {
  return (n > 0 ? '+' : '') + numberText(n).replace('-', '−')
}
function legend(r: Result) {
  const notes = ['A dash means no answer.']
  if (r.paper.questions.some((q) => q.mode === 'written'))
    notes.push('Max shows available marks for human marking.')
  if (r.paper.questions.some((q) => q.mode === 'one' && q.correct.length > 1))
    notes.push('A/B accepts A or B.')
  if (r.paper.questions.some((q) => q.mode === 'all')) notes.push('AB needs both choices for full marks.')
  return notes.join(' ')
}

function responseTable(
  p: Sheet,
  r: Result,
  first: number,
  end: number,
  top: number,
  bottom: number,
  accent: string
) {
  const count = end - first
  if (count <= 0) return
  const columns = count <= 12 && bottom - top - 50 >= count * 14 ? 1 : 2
  const gap = 17
  const width = columns === 1 ? content : (content - gap) / 2
  const per = Math.ceil(count / columns)
  const step = Math.min(columns === 1 ? 29 : 26, (bottom - top - 50) / per)
  const head = top + 28
  p.text(first === 0 ? 'Your answers' : 'Your answers continued', margin, top + 16, {
    font: 'serifBold',
    size: 15.5,
    width: 178,
  })
  const legendLines = p.wrap(legend(r), 'sans', 8.5, content - 185)
  for (const [i, line] of legendLines.entries())
    p.text(line, right, top + (legendLines.length === 1 ? 15 : 10 + i * 10), {
      size: 8.5,
      width: content - 185,
      align: 'right',
      colour: muted,
    })
  const fields = [
    { name: 'Q', fraction: 0.071, space: 0.1 },
    {
      name: r.paper.questions.some((q) => q.mode === 'written') ? 'Entry' : 'Your answer',
      fraction: 0.251,
      space: 0.245,
    },
    { name: 'Key', fraction: 0.51, space: 0.25 },
    { name: 'Marks', fraction: 0.728, space: 0.17 },
    { name: 'Result', fraction: 0.907, space: 0.176 },
  ]
  for (let c = 0; c < columns; c++) {
    const x = margin + c * (width + gap)
    p.box(x, head, width, 20, tint(accent, 0.11))
    fields.forEach(({ name, fraction, space }) => {
      p.text(name, x + width * fraction, head + 13.3, {
        size: 8.65,
        align: 'center',
        font: 'sansBold',
        colour: accent,
        width: width * space,
      })
    })
    for (let j = 0; j < per; j++) {
      const index = first + c * per + j
      if (index >= end) break
      const y = head + 20 + step * j
      const answer = r.script.answers[index]
      const result = printOutcome(r, index)
      if (j % 2) p.box(x, y, width, step, tint(accent, 0.027))
      const colour =
        result === 'Correct'
          ? '#215641'
          : result === 'Wrong'
            ? '#893F27'
            : result === 'Partial'
              ? '#8C5D00'
              : muted
      const values = [String(index + 1), answer || '—', key(r, index), markLabel(r.marks[index]), result]
      fields.forEach(({ fraction, space }, k) => {
        const size = Math.min(step * 0.62, k === 4 ? 8.85 : 10.4)
        p.text(values[k], x + width * fraction, y + step * 0.5 + size * 0.34, {
          width: width * space,
          align: 'center',
          size,
          font: k === 1 || k === 3 ? 'sansBold' : 'sans',
          colour: k === 4 ? colour : k === 0 ? muted : ink,
        })
      })
      p.line(x, y + step, x + width, y + step, tint(accent, 0.2), 0.34)
    }
  }
}

function continuation(job: PrintJob, r: Result, kind: string, accent: string) {
  const p = job.page()
  header(p, r, kind, accent)
  p.personName(r.student, margin, 124, { font: 'serifBold', size: 18, width: content - 145 })
  p.text('Score ' + scoreLine(r), right, 124, {
    font: 'sansBold',
    size: 11.5,
    align: 'right',
    width: 135,
  })
  return p
}

function continueAnswers(
  job: PrintJob,
  r: Result,
  kind: string,
  accent: string,
  pages: Sheet[],
  start: number
) {
  for (let i = start; i < r.marks.length; i += 80) {
    const p = continuation(job, r, kind, accent)
    const top = kind !== 'Score report' && i === 0 ? scoreNotes(p, r, 130) + 15 : 145
    responseTable(p, r, i, Math.min(i + 80, r.marks.length), top, 771, accent)
    pages.push(p)
  }
}

export function report(job: PrintJob, r: Result, all: Result[], shared: boolean) {
  const d = job.preset.designs.report
  const accent = dark(d.colour)
  const p = job.page()
  const pages = [p]
  const kind = 'Score report'
  header(p, r, kind, accent)
  const { lower, details } = summary(p, r, accent, shared)
  const end = awards(p, r, lower, accent)
  let top = showChart(r, d.top) ? chart(p, r, all, end, accent) : end + 9
  if (r.paper.questions.length <= 35 && top < 633) {
    p.text('How you answered each question', margin, top + 16, {
      font: 'serifBold',
      size: 15.5,
      colour: '#1B2B4C',
    })
    strip(
      p,
      r.paper.questions.map((q, i) => ({ q, i, m: r.marks[i], a: r.script.answers[i] ?? '' })),
      top + 25
    )
    top += 72
  }
  const memo = merge(d.note, mergeValues(job.preset, r)).trim()
  const bottom = memo ? 731 : 771
  const capacity = Math.max(0, Math.floor((bottom - top - 50) / 15.1) * 2)
  const firstCount = r.marks.length <= capacity ? r.marks.length : Math.floor(capacity / 5) * 5
  if (firstCount > 0) responseTable(p, r, 0, firstCount, top, bottom, accent)
  if (memo) p.block(memo, margin, 741, content, 40, { font: 'italic', size: 10.7, colour: muted })
  const invitations = r.invites.map((a) => a.label).join(' · ')
  if (p.wrap(lineText(invitations), 'sansBold', 11.5, content * 0.56).length > 5) {
    let idx = 0
    while (idx < r.invites.length) {
      const extra = continuation(job, r, kind, accent)
      extra.text('Invitations', margin, 164, { font: 'serifBold', size: 17 })
      for (let j = 0; j < 28 && idx < r.invites.length; j++, idx++) {
        extra.text(r.invites[idx].label, margin, 191 + 21 * j, { font: 'sans', size: 11, width: content })
      }
      pages.push(extra)
    }
  }
  if (details.length) {
    const extra = continuation(job, r, kind, accent)
    extra.text('Pupil details', margin, 164, { font: 'serifBold', size: 17 })
    details.forEach((f, i) => {
      extra.text(f.label, margin, 193 + i * 47, {
        font: 'sansBold',
        size: 10,
        colour: accent,
        width: content,
      })
      extra.text(r.script.fields[f.id], margin, 210 + i * 47, { size: 11.5, width: content })
    })
    pages.push(extra)
  }
  continueAnswers(job, r, kind, accent, pages, firstCount)
  pages.forEach((s, i) => footer(s, r, i + 1, pages.length))
}

/** The data column reflects any human corrections. The original scan stays visible. */
export async function markedScript(job: PrintJob, r: Result) {
  if (r.script.manual && !r.script.image) {
    // A transcript is meaningful for manual entries. Never manufacture a scan.
    const pages: Sheet[] = []
    const accent = dark(job.preset.designs.report.colour)
    continueAnswers(job, r, 'Manual entry', accent, pages, 0)
    pages.forEach((s, i) => footer(s, r, i + 1, pages.length))
    return
  }
  if (!r.script.image)
    throw new Error(
      'The scan for ' + r.student + ' is missing. Remove the script from this selection or upload it again.'
    )
  const p = job.page()
  const pages = [p]
  const accent = dark(job.preset.designs.report.colour)
  const kind = 'Marked script'
  header(p, r, kind, accent)
  const score = 'Score ' + scoreLine(r) + ' · Rank ' + r.rank + ' of ' + r.size
  const scoreWidth = Math.min(248, p.job.width(score, 'sansBold', 11.3))
  p.personName(r.student, margin, 124, { font: 'serifBold', size: 18, width: content - scoreWidth - 12 })
  p.text(score, right, 124, { font: 'sansBold', size: 11.3, width: 248, align: 'right', colour: accent })
  const compact =
    adjustments(r).join(' · ').length < 174 &&
    r.paper.questions.length <= 38 &&
    r.paper.questions.every(
      (q, i) =>
        q.mode !== 'written' &&
        !q.voided &&
        !q.partial &&
        key(r, i).length <= 4 &&
        (r.script.answers[i] || '').length <= 4 &&
        markLabel(r.marks[i]).length <= 5
    )
  const w = compact ? 393 : 442
  const h = w * 1.414
  const x = compact ? margin : centre - w * 0.5
  const y = 144
  p.box(x - 1, y - 1, w + 2, h + 2, rule)
  p.box(x, y, w, h, '#FFFFFF')
  p.image(await job.image(r.script.image), x, y, w, h)
  if (compact) {
    const start = x + w + 12,
      width = right - start
    const indexes = [0.084, 0.345, 0.599, 0.862]
    const step = Math.min(22, (h - 20) / r.marks.length)
    p.box(start, y, width, 20, tint(accent, 0.085))
    ;['Q', 'You', 'Key', 'Marks'].forEach((value, i) => {
      p.text(value, start + width * indexes[i], y + 13.8, {
        size: 8.1,
        font: 'sansBold',
        align: 'center',
        colour: accent,
        width: 26,
      })
    })
    r.marks.forEach((mark, i) => {
      const state = outcome(r.paper.questions[i], r.script.answers[i])
      const tone = state === 'correct' ? '#215641' : state === 'wrong' ? '#893F27' : muted
      const yi = y + 20 + i * step
      if (i % 2) p.box(start, yi, width, step, tint(accent, 0.032))
      const cells = [String(i + 1), r.script.answers[i] || '—', key(r, i), markLabel(mark)]
      cells.forEach((v, k) => {
        p.text(v, start + width * indexes[k], yi + step * 0.5 + 3.1, {
          font: k === 0 ? 'sans' : 'sansBold',
          size: 8.9,
          align: 'center',
          width: k === 0 ? 18 : 26,
          colour: k === 0 ? muted : k === 2 ? ink : tone,
        })
      })
      p.line(start, yi + step, right, yi + step, rule, 0.36)
    })
    p.text(r.correct + ' correct   ·   ' + r.wrong + ' incorrect   ·   ' + r.blank + ' blank', margin, 730, {
      font: 'serifBold',
      size: 14.5,
      width: content,
    })
    const end = scoreNotes(p, r, 734)
    p.text('Marked answers include review corrections. ' + legend(r), margin, Math.min(783, end + 20), {
      size: 9.5,
      width: content,
      colour: muted,
    })
  } else {
    continueAnswers(job, r, kind, accent, pages, 0)
  }
  pages.forEach((s, i) => footer(s, r, i + 1, pages.length))
}
