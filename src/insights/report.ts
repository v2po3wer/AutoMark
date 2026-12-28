import { count, marks } from '../analysis/metrics'
import type { Preset } from '../core/types'
import { lineText, PrintJob, Sheet, W } from '../print/page'
import { compareWarnings, profileMean } from './cohorts'
import {
  reportNames,
  reportStatus,
  type AnalysisReport,
  type GroupData,
  type ItemData,
  type OverviewData,
  type SeriesData,
} from './export'
import { decimal, difference, empty, part, rate, statusLabel, strength } from './format'
import { flagNames, modeNames, type Cohort } from './statistics'

const navy = '#142F3F',
  teal = '#056B62',
  mint = '#E7F4F0',
  slate = '#455D6A',
  pale = '#F4F7F9',
  rule = '#D6E1E6',
  amber = '#904508'
const left = 35,
  right = W - left,
  width = right - left
const body = { size: 10, colour: navy }
const note = { size: 9.4, colour: slate }
const label = { ...note, font: 'sansBold' } as const
const bold = { ...body, font: 'sansBold' } as const
const title = { ...bold, size: 13 } as const
const end = { align: 'right' } as const

function clipped(s: Sheet, value: string, w: number, size: number) {
  const cleaned = lineText(value)
  if (s.job.width(cleaned, 'sansBold', size) <= w) return cleaned
  const chars = Array.from(cleaned)
  let l = 0,
    h = chars.length
  while (l + 1 < h) {
    const m = Math.floor((l + h) / 2)
    if (s.job.width(chars.slice(0, m).join('') + '…', 'sansBold', size) <= w) l = m
    else h = m
  }
  return chars.slice(0, l).join('').trimEnd() + '…'
}
function base(s: Sheet, doc: AnalysisReport) {
  const status = reportStatus(doc)
  const confirmed = status === 'Confirmed'
  for (let i = 0; i < 3; i++) s.box(left + i * 5, 39 - i * 3, 3.5, 5 + i * 3, teal)
  s.text('AutoMark', left + 19, 44, { ...bold, size: 11, colour: teal })
  s.line(114, 34, 114, 45, rule, 1)
  s.text('ANALYSIS   /   ' + reportNames[doc.data.kind].toUpperCase(), 126, 43, { ...label, width: 320 })
  s.box(right - 91, 30, 91, 19, confirmed ? mint : '#FFF3D9')
  s.text(status.toUpperCase(), right - 45.5, 43, {
    ...label,
    colour: confirmed ? teal : amber,
    align: 'center',
  })
  s.line(left, 56, right, 56, teal, 1.3)
  s.text(clipped(s, [doc.title, doc.season].filter(Boolean).join('   /   '), width, 15), left, 84, {
    ...title,
    size: 22,
    width,
  })
  s.text(clipped(s, doc.scope, width, 10), left, 105, { ...bold, size: 11.5, colour: teal, width })
}
function pageFooter(s: Sheet, i: number, n: number) {
  s.line(left, 788, right, 788, teal, 1)
  s.text('Staff use only. Small groups can reveal individual results.', left, 806, { ...note, width: 330 })
  const day = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  s.text(day + '    /    Page ' + (i + 1) + ' of ' + n, right, 806, { ...label, ...end, width: 180 })
}
function kpis(s: Sheet, stats: Cohort) {
  const { counts: c, scores: m } = stats
  const unit = stats.relative ? '%' : ''
  const data = [
    ['Scored scripts', count(c.scored)],
    ['Mean score', decimal(m.mean) + unit],
    ['Median', decimal(m.median) + unit],
    ['Population SD', decimal(m.deviation) + unit],
    ['Response rate', part(c.attempted, c.opportunities)],
  ]
  s.box(left, 122, width, 55, mint)
  const step = width / data.length
  data.forEach(([name, value], i) => {
    const x = left + step * i
    if (i) s.line(x, 131, x, 168, rule)
    s.text(name, x + 10, 140, { ...label, width: step - 20 })
    s.text(value, x + 10, 163, { ...bold, size: 17, colour: teal, width: step - 20 })
  })
  const basis = stats.relative
    ? 'Scores show percentages of each paper’s maximum.'
    : stats.maximum === null
      ? 'Scores in marks across papers with different maxima.'
      : 'Scores in marks out of ' + marks(stats.maximum) + '.'
  s.text(basis, left, 195, { ...note, width: width - 172 })
  s.text(c.scored < 20 ? 'Small group. Interpret with care.' : 'Scored scripts only', right, 195, {
    ...label,
    ...end,
    colour: c.scored < 20 ? amber : slate,
    width: 169,
  })
}
function overview(s: Sheet, data: OverviewData) {
  const {
      stats: { counts: c, scores: m, relative },
      bins,
    } = data,
    unit = relative ? '%' : ''
  s.text('Scores by band', left, 226, title)
  s.text('Count', right - 69, 226, { ...label, ...end })
  s.text('Share', right, 226, { ...label, ...end })
  const peak = Math.max(1, ...bins.map((b) => b.n))
  const pitch = Math.min(32, 335 / bins.length)
  bins.forEach(({ label: band, n }, i) => {
    const y = 241 + i * pitch
    s.text(band, left, y + 10, { ...body, width: 128 })
    s.box(left + 138, y, 267, 10, pale)
    if (n) s.box(left + 138, y, (267 * n) / peak, 10, teal)
    s.text(count(n), right - 69, y + 10, { ...bold, ...end, width: 41 })
    s.text(part(n, c.scored), right, y + 10, { ...body, ...end, width: 58 })
  })
  const y = Math.min(605, 255 + pitch * bins.length)
  s.line(left, y - 7, right, y - 7, rule)
  const pairs = [
    ['Lowest', marks(m.min) + unit],
    ['Lower quartile', decimal(m.lower) + unit],
    ['Upper quartile', decimal(m.upper) + unit],
    ['Highest', marks(m.max) + unit],
    ['Complete scripts', count(c.complete) + ' / ' + count(c.eligible)],
    ['Fully correct', part(c.full, c.opportunities)],
    ['Certificates', count(c.certified)],
    ['Invited', count(c.invited)],
  ]
  pairs.forEach(([name, value], i) => {
    const x = left + (width / 4) * (i % 4),
      top = y + 14 + Math.floor(i / 4) * 47
    s.text(name, x, top, label)
    s.text(value, x, top + 19, { ...bold, size: 14, width: width / 4 - 10 })
  })
  footnotes(s, [
    'Response rate counts attempts on active questions, including a written mark of zero. Blank responses are excluded from attempts.',
    'A complete script has an answer for every active question. Papers with no active questions do not count towards completion.',
    'Compare papers with care. Scores can reflect differences in question difficulty, marking rules and participation.',
  ])
}
function footnotes(s: Sheet, lines: string[]) {
  s.line(left, 714, right, 714, rule)
  lines.forEach((v, i) => s.text(v, left, 732 + i * 14, { ...note, width }))
}
function rowBand(
  s: Sheet,
  n: number,
  pageSize: number,
  headings: { x: number; name: string; right?: boolean }[]
) {
  const top = 242
  s.box(left, top - 17, width, 23, '#E5EEF0')
  headings.forEach((h) => s.text(h.name, h.x, top - 2, { ...label, align: h.right ? 'right' : 'left' }))
  const pitch = 453 / pageSize
  for (let i = 0; i < n; i++) if (i % 2) s.box(left, top + 6 + pitch * i, width, pitch, pale)
  s.line(left, top + 6 + pitch * n, right, top + 6 + pitch * n, rule)
  return (i: number) => top + 6 + pitch * (i + 0.5) + 3.5
}
function questions(s: Sheet, data: ItemData, first: number, size: number) {
  const items = data.items.slice(first, first + size)
  s.text('Item performance', left, 218, title)
  s.text(
    'Q' + (first + 1) + ' to Q' + (first + items.length) + '   /   ' + data.items.length + ' questions',
    right,
    217,
    { ...label, ...end }
  )
  const yFor = rowBand(s, items.length, size, [
    { name: 'No.', x: 41 },
    { name: 'Mode', x: 71 },
    { name: 'Full', x: 205, right: true },
    { name: 'Blank', x: 259, right: true },
    { name: 'Mean', x: 322, right: true },
    { name: 'r', x: 360, right: true },
    { name: 'Gap', x: 419, right: true },
    { name: 'Check', x: 438 },
  ])
  items.forEach((item, i) => {
    const y = yFor(i)
    s.text('Q' + (item.index + 1), 41, y, { ...bold, width: 26 })
    s.text(modeNames[item.mode], 71, y, { ...body, width: 77 })
    if (item.voided) {
      s.text(item.voided === 'drop' ? 'Dropped from score' : 'Full credit for everyone', 169, y, note)
      return
    }
    s.text(part(item.full, item.n), 205, y, { ...bold, ...end, colour: teal, width: 49 })
    s.text(part(item.blank, item.n), 259, y, { ...body, ...end, width: 49 })
    s.text(decimal(item.mean), 322, y, { ...body, ...end, width: 57 })
    s.text(strength(item.association), 360, y, { ...body, ...end, width: 35 })
    s.text(difference(item.comparison?.gap ?? null), 419, y, { ...body, ...end, width: 56 })
    const prompt = item.prompts[0]
    const name = prompt
      ? flagNames[prompt] + (item.prompts.length > 1 ? ' + ' + (item.prompts.length - 1) : '')
      : empty
    s.text(name, 438, y, { ...note, width: 116, colour: prompt ? amber : slate })
  })
  footnotes(s, [
    'Full means fully correct or full written marks. Blank means no response. Mean includes partial marks and penalties.',
    'Corrected item–total correlation (r) relates the question mark to the sum for all other active questions before adjustments.',
    'Gap compares full-credit rates for the upper and lower quarters on the other questions. Ties stay together. pp means percentage points.',
    'A dash marks unavailable values. Prompts suggest checks only. See the CSV for all prompts, cut-offs and group sizes.',
  ])
}
function groupTable(s: Sheet, data: GroupData, first: number, size: number) {
  const groups = data.groups.slice(first, first + size)
  s.text(clipped(s, 'By ' + data.by, 302, 11), left, 218, { ...title, width: 302 })
  s.text('Groups ' + (first + 1) + '–' + (first + groups.length) + ' of ' + data.groups.length, right, 217, {
    ...label,
    ...end,
  })
  const cols = [211, 276, 340, 398, 475, 554]
  const yFor = rowBand(s, groups.length, size, [
    { name: 'Group', x: 41 },
    ...['Scored', 'Mean', 'Median', 'SD', 'Answered', 'Full credit'].map((name, i) => ({
      name,
      x: cols[i],
      right: true,
    })),
  ])
  groups.forEach(({ name, stats: { scores: m, counts: c, relative } }, i) => {
    const y = yFor(i)
    s.text(clipped(s, name, 125, 9.5), 41, y, { ...bold, width: 125 })
    const unit = relative ? '%' : ''
    ;[
      count(m.count),
      decimal(m.mean) + unit,
      decimal(m.median) + unit,
      decimal(m.deviation) + unit,
      part(c.attempted, c.opportunities),
      part(c.full, c.opportunities),
    ].forEach((value, j) =>
      s.text(value, cols[j], y, {
        ...body,
        ...end,
        width: j === 0 ? 38 : cols[j] - cols[j - 1] - 6,
        colour: j === 1 ? teal : navy,
      })
    )
  })
  footnotes(s, [
    count(data.omitted) +
      ' scored scripts have no applicable field. Unrecorded covers an applicable field left blank.',
    'Answered and full-credit rates use the active questions on each scored script. A written mark of zero counts as an attempt.',
    'Compare small groups cautiously. Different papers, participation and scoring can affect comparisons.',
    'SD is the population standard deviation. A dash means no applicable data.',
  ])
}
function previous(s: Sheet, data: SeriesData, first: number, size: number) {
  const profiles = data.series.slice(first, first + size)
  s.text('Mean as a percentage of the available marks', left, 135, title)
  s.text('In comparison order', right, 135, { ...label, ...end })
  for (const [i, p] of profiles.entries()) {
    const y = 155 + i * 91
    const mean = profileMean(p)
    const prev = i + first > 0 ? profileMean(data.series[i + first - 1]) : null
    const position = i + first + 1
    s.line(left, y - 7, right, y - 7, rule)
    const name = [position + '. ' + p.title, p.season, p.paper].filter(Boolean).join('   /   ')
    s.text(clipped(s, name, width - 105, 10), left, y + 10, { ...bold, size: 11, width: width - 105 })
    s.text(statusLabel(p.confirmed), right, y + 10, { ...label, ...end, colour: p.confirmed ? teal : amber })
    const details = [
      count(p.counts.scored) + ' scored',
      count(p.pending) + ' pending',
      count(p.excluded) + ' excluded',
      'Mean ' +
        decimal(p.scores.mean) +
        (p.relative ? '%' : p.maximum === null ? ' marks' : ' / ' + marks(p.maximum)),
      'Median ' + decimal(p.scores.median) + (p.relative ? '%' : ''),
    ]
    s.text(details.join('    ·    '), left, y + 28, { ...body, width })
    const notes = [p.modes, p.rules].filter(Boolean).join('   /   ')
    s.text(clipped(s, notes, width, 9.4), left, y + 44, note)
    if (mean !== null) {
      s.box(left, y + 56, 352, 8, '#E8EFF2')
      if (mean > 0) s.box(left, y + 56, Math.min(mean, 100) * 3.52, 8, teal)
    }
    s.text(rate(mean), right - 103, y + 64, { ...bold, ...end, colour: teal, width: 62 })
    s.text(difference(mean !== null && prev !== null ? mean - prev : null), right, y + 64, {
      ...body,
      ...end,
      width: 92,
    })
  }
  const issues = compareWarnings(data.series)
  footnotes(s, [
    'Changes in percentage points (pp) compare each row to the preceding row. The bar represents 0 to 100%. Read the labels for negatives.',
    'Rows show scored entries across whole papers without matching individual pupils. Question difficulty may change from year to year.',
    issues.slice(0, 2).join(' '),
    issues.slice(2, 4).join(' '),
  ])
}
/** The document generator needs the preset for font/layout support. Omit its
 * organisation, private artwork and project-local metadata from output. */
export async function analysisPDF(preset: Preset, doc: AnalysisReport) {
  const job = await PrintJob.create({
    ...preset,
    name: doc.title,
    season: doc.season,
    organisation: 'AutoMark',
    logo: undefined,
  })
  const data = doc.data
  const size = data.kind === 'overview' ? 1 : data.kind === 'history' ? 6 : 21
  const total =
    data.kind === 'overview'
      ? 1
      : data.kind === 'questions'
        ? data.items.length
        : data.kind === 'groups'
          ? data.groups.length
          : data.series.length
  if (total === 0) throw new Error('Choose a group with scored scripts before exporting.')
  if (total > size * 100)
    throw new Error('This comparison exceeds 100 pages. Choose fewer groups or use the CSV export.')
  const pages = Math.ceil(total / size)
  for (let i = 0; i < pages; i++) {
    const s = job.page()
    base(s, doc)
    if (data.kind !== 'history') kpis(s, data.stats)
    switch (data.kind) {
      case 'overview':
        overview(s, data)
        break
      case 'questions':
        questions(s, data, i * size, size)
        break
      case 'groups':
        groupTable(s, data, i * size, size)
        break
      case 'history':
        previous(s, data, i * size, size)
        break
    }
    pageFooter(s, i, pages)
  }
  return job.finish()
}
