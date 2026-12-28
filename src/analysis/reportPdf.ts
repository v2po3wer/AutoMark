import { maxScore, scoringSummary } from '../core/scoring'
import type { Paper, Project, Result, Rule } from '../core/types'
import { lineText, PrintJob, Sheet, W } from '../print/page'
import { reconcile } from '../workspace/counts'
import { count, histogram, marks, percent, questionsFor, scaleFor, summary } from './metrics'

// Distil the full paper before laying out pages. Nothing in the returned data
// refers back to a pupil, their answers, a question's key or a source file.
export function staffPaper(project: Project, results: Result[], paper: Paper) {
  const rows = results.filter((r) => r.paper.id === paper.id)
  const scripts = project.scripts.filter((s) => s.paperId === paper.id)
  const outcomes = new Map<string, { awarded: number; lowest: number }>()
  function add(rule: Rule, score: number) {
    const current = outcomes.get(rule.id)
    outcomes.set(rule.id, {
      awarded: (current?.awarded ?? 0) + 1,
      lowest: Math.min(current?.lowest ?? Infinity, score),
    })
  }
  for (const r of rows) {
    if (r.certificate) add(r.certificate, r.score)
    for (const round of r.invites) add(round, r.score)
  }
  const rules = (group: Rule[], round: boolean) =>
    group
      .filter((rule) => !rule.paperIds.length || rule.paperIds.includes(paper.id))
      .map((rule) => {
        const match = outcomes.get(rule.id)
        return { label: rule.label, round, awarded: match?.awarded ?? 0, lowest: match?.lowest ?? null }
      })
  const stats = rows.length ? summary(rows.map((r) => r.score)) : null
  const bins =
    stats && stats.max !== stats.min
      ? histogram(rows, scaleFor(rows), 7).bins.map((b) => ({ lo: b.lo, hi: b.hi, n: b.rows.length }))
      : []
  const items = rows.length
    ? questionsFor(paper, rows).map(({ index, n, correct, blank, mean, q }) => ({
        index,
        n,
        correct,
        blank,
        mean,
        voided: q.voided,
      }))
    : []
  return {
    code: paper.code,
    written: paper.questions.some((q) => q.mode === 'written'),
    title: paper.title,
    questions: paper.questions.length,
    maximum: maxScore(paper),
    scoring: scoringSummary(paper) || 'Sum of question marks',
    pending: scripts.filter((s) => s.status === 'pending').length,
    excluded: scripts.filter((s) => s.status === 'excluded').length,
    certified: rows.filter((r) => r.certificate).length,
    invited: rows.filter((r) => r.invites.length).length,
    awards: [...rules(project.preset.awards, false), ...rules(project.preset.rounds, true)],
    stats,
    bins,
    items,
  }
}
type Report = ReturnType<typeof staffPaper>
type Item = Report['items'][number]

const margin = 35,
  edge = W - margin,
  width = edge - margin
const ink = '#182F38',
  slate = '#4F626B',
  teal = '#086B5C',
  pale = '#ECF5F2',
  line = '#CFDCDE'
const bold = 'sansBold'
const caption = { size: 9, colour: slate }
const heading = { size: 13, font: bold, colour: ink } as const
const right = { align: 'right' } as const

// Avoid shrinking unusually long competition, paper or award names to tiny type.
function label(s: Sheet, value: string, w: number, pt = 8.5) {
  const text = lineText(value)
  if (s.job.width(text, bold, pt) <= w) return text
  const letters = Array.from(text)
  while (letters.length && s.job.width(letters.join('') + '...', bold, pt) > w) letters.pop()
  return letters.join('').trimEnd() + '...'
}

function header(s: Sheet, p: Report, confirmed: boolean, continuing: boolean) {
  const { name, season } = s.job.preset
  for (let i = 0; i < 3; i++) s.box(margin + i * 5, 39 - i * 3, 3.5, 5 + i * 3, teal)
  s.text('AutoMark', margin + 19, 44, { font: bold, size: 11, colour: teal })
  s.line(114, 34, 114, 45, line, 1)
  s.text('ANNUAL STAFF REPORT' + (season ? '   /   ' + season : ''), 126, 43, {
    font: bold,
    size: 9,
    colour: slate,
    width: 320,
  })
  s.box(edge - 91, 30, 91, 19, confirmed ? pale : '#FFF3D9')
  s.text(confirmed ? 'CONFIRMED' : 'PROVISIONAL', edge - 45.5, 43, {
    font: bold,
    size: 9,
    colour: confirmed ? teal : '#905316',
    align: 'center',
  })
  s.line(margin, 56, edge, 56, teal, 1.3)
  s.text(label(s, name, width, 15), margin, 83, { font: bold, size: 23, width, colour: ink })
  s.text(label(s, p.code + '   /   ' + p.title, width - 151, 10), margin, 103, {
    font: bold,
    size: 12.5,
    width: width - 151,
    colour: teal,
  })
  const questionCount = count(p.questions) + (p.questions === 1 ? ' question' : ' questions')
  s.text(continuing ? 'Question analysis continued' : questionCount, edge, 103, {
    ...right,
    size: 10.5,
    colour: slate,
  })
}

function totals(s: Sheet, p: Report, unassigned: number) {
  const a = p.stats
  const data = [
    ['Scored scripts', count(a?.count ?? 0)],
    ['Marks available', marks(p.maximum)],
    ['Mean score', a ? marks(a.mean) : '-'],
    ['Median', a ? marks(a.median) : '-'],
    ['Middle 50%', a ? marks(a.lower) + ' to ' + marks(a.upper) : '-'],
  ]
  s.box(margin, 117, width, 54, pale)
  const step = (width - 130) / 4
  data.forEach(([text, value], i) => {
    const x = margin + step * i
    if (i) s.line(x, 128, x, 160, line, 1)
    s.text(text, x + 11, 135, { ...caption, font: bold })
    s.text(value, x + 11, 158, { font: bold, size: 18, colour: teal, width: (i === 4 ? 130 : step) - 21 })
  })
  const pending = [count(p.pending) + ' awaiting review', count(p.excluded) + ' excluded']
  if (unassigned) pending.push(count(unassigned) + ' unassigned in project')
  s.text(pending.join('   ·   '), margin, 187, { ...caption, width: 292 })
  s.text(count(p.certified) + ' with a certificate   ·   ' + count(p.invited) + ' invited', edge, 187, {
    ...caption,
    ...right,
    width: 226,
  })
}

function distribution(s: Sheet, p: Report) {
  const stats = p.stats!
  s.text('Score distribution', margin, 217, heading)
  const x = margin + 16,
    w = 250
  if (p.bins.length) {
    const peak = Math.max(...p.bins.map((b) => b.n))
    const step = w / p.bins.length
    const base = 303
    const ticks = [...p.bins.map((b) => b.lo), p.bins.at(-1)!.hi]
    for (const [i, b] of p.bins.entries()) {
      const bar = (63 * b.n) / peak
      const left = x + i * step
      if (bar) s.box(left + 1, base - bar, step - 2, bar, teal)
      s.text(count(b.n), left + step / 2, base - bar - 5, {
        font: bold,
        size: 9.5,
        colour: ink,
        align: 'center',
        width: step - 2,
      })
    }
    s.line(x, base, x + w, base, slate)
    ticks.forEach((v, i) => {
      const pos = x + i * step
      s.line(pos, base, pos, base + 3, slate)
      s.text(marks(v), pos, base + 14, { ...caption, align: 'center', width: step - 2 })
    })
    s.text('Scripts by score. Each bar excludes its upper boundary.', margin, 332, caption)
  } else {
    s.box(margin, 232, 282, 99, '#F4F7F8')
    s.text(marks(stats.min), margin + 141, 278, {
      font: bold,
      size: 22,
      align: 'center',
      colour: teal,
      width: 260,
    })
    s.text(
      stats.count === 1 ? 'One scored script' : 'All scripts received the same score',
      margin + 141,
      301,
      { size: 11, align: 'center', colour: slate }
    )
  }
  s.text(
    'Lowest  ' +
      marks(stats.min) +
      ' · Highest  ' +
      marks(stats.max) +
      ' · Standard deviation  ' +
      marks(stats.deviation),
    margin,
    351,
    { font: bold, size: 9, colour: ink, width: 285 }
  )
}

function awards(s: Sheet, p: Report) {
  const x = 338
  if (!p.awards.length) {
    s.text('Answer breakdown', x, 217, heading)
    const active = p.items.filter((q) => !q.voided)
    const total = active.length * p.stats!.count
    if (!total) {
      s.text('No active questions for this paper.', x, 242, caption)
      return
    }
    const correct = active.reduce((sum, item) => sum + item.correct, 0)
    const blank = active.reduce((sum, item) => sum + item.blank, 0)
    const groups = [
      [p.written ? 'Full credit' : 'Correct', correct],
      [p.written ? 'Below full' : 'Incorrect', total - correct - blank],
      ['Blank', blank],
    ] as const
    s.text(count(total) + ' responses across active questions', x, 235, caption)
    groups.forEach(([name, n], i) => {
      const y = 262 + i * 27
      s.text(name, x, y, { size: 10, colour: ink })
      s.box(x + 54, y - 7, 75, 7, '#DEE7EA')
      if (n) s.box(x + 54, y - 7, (75 * n) / total, 7, teal)
      s.text(count(n), edge - 40, y, { ...right, size: 10, colour: slate, width: 48 })
      s.text(percent(n, total), edge, y, { ...right, size: 10, colour: ink, font: bold })
    })
    s.text('No award or round rules for this paper.', x, 351, caption)
    return
  }
  s.text('Certificates and rounds', x, 217, heading)
  s.text('Award', x, 235, { ...caption, font: bold })
  s.text('Count', edge - 58, 235, { ...caption, font: bold, ...right })
  s.text('Low score', edge, 235, { ...caption, font: bold, ...right })
  s.line(x, 240, edge, 240, line)
  p.awards.slice(0, 7).forEach(({ label: name, awarded, round, lowest }, i) => {
    const y = 252 + 14 * i
    s.text(label(s, (round ? 'Round · ' : '') + name, 133), x, y, {
      size: 9.5,
      width: 133,
      colour: round ? teal : ink,
      font: round ? bold : 'sans',
    })
    s.text(count(awarded), edge - 58, y, { size: 9.5, font: bold, colour: ink, ...right, width: 29 })
    s.text(lowest == null ? '-' : marks(lowest), edge, y, { size: 9.5, colour: ink, ...right, width: 52 })
  })
  s.text(
    p.awards.length > 7
      ? 'First 7 of ' + count(p.awards.length) + '. See all rules in the CSV export.'
      : 'Low score is the lowest mark among recipients.',
    x,
    351,
    { ...caption, width: edge - x }
  )
}

function highlights(s: Sheet, p: Report) {
  const active = p.items.filter((q) => !q.voided)
  s.box(margin, 367, width, 46, pale)
  if (!active.length) {
    s.text('All questions were dropped or credited to everyone.', margin + 13, 394, {
      size: 11,
      font: bold,
      colour: teal,
    })
    return
  }
  const cards = [
    ['Highest success', 'correct', Math.max],
    ['Lowest success', 'correct', Math.min],
    ['Most blanks', 'blank', Math.max],
  ] as const
  cards.forEach(([title, field, extreme], i) => {
    const value = extreme(...active.map((item) => item[field]))
    const tied = active.filter((item) => item[field] === value)
    const x = margin + (i * width) / 3
    if (i) s.line(x, 376, x, 404, line, 1)
    s.text(title, x + 12, 384, { ...caption, font: bold })
    const which =
      tied.length > 1 && tied.length === active.length
        ? 'All active questions'
        : 'Q' + (tied[0].index + 1) + (tied.length > 1 ? ' + ' + (tied.length - 1) + ' more' : '')
    const text =
      field === 'blank' && value === 0 ? 'No omissions' : which + '   ·   ' + percent(value, active[0].n)
    s.text(text, x + 12, 402, { font: bold, size: 12, colour: teal, width: width / 3 - 24 })
  })
}
function questions(s: Sheet, items: Item[], y: number) {
  const title =
    items.length === 1
      ? 'Q' + (items[0].index + 1)
      : 'Q' + (items[0].index + 1) + ' to Q' + (items.at(-1)!.index + 1)
  s.text('Question analysis', margin, y, heading)
  s.text(title + '   ·   ' + count(items[0].n) + ' scored', edge, y, { ...right, size: 10, colour: slate })
  const top = y + 30
  const wide = items.length * 19.5 <= 732 - top
  const split = wide ? items.length : Math.ceil(items.length / 2)
  const gap = 19,
    col = wide ? width : (width - gap) / 2
  const pitch = Math.min(wide ? 26 : 20.5, (732 - top) / split)
  const correctX = wide ? 327 : 134
  const blankX = wide ? 425 : col - 73
  const rate = (n: number, total: number) =>
    wide ? count(n) + ' (' + percent(n, total) + ')' : percent(n, total)
  const columns = [items.slice(0, split), items.slice(split)]
  columns.forEach((column, c) => {
    if (!column.length) return
    const x = margin + c * (col + gap)
    const end = x + col
    s.box(x, top - 19, col, 19, '#EAF0F2')
    const style = { ...caption, font: bold } as const
    s.text('Q', x + 6, top - 6, style)
    s.text('Correct', x + 32, top - 6, style)
    s.text('Blank', x + blankX, top - 6, { ...style, ...right })
    s.text('Mean mark', end - 6, top - 6, { ...style, ...right })
    column.forEach((item, i) => {
      const row = top + i * pitch,
        base = row + pitch / 2 + 3.3
      if (i % 2) s.box(x, row, col, pitch, '#F6F8F9')
      s.text(String(item.index + 1), x + 6, base, { font: bold, size: 9.5, colour: ink })
      const value = { size: 9.5, colour: ink, ...right }
      if (item.voided) {
        s.text(item.voided === 'drop' ? 'Dropped' : 'Full credit for all', x + 32, base, {
          size: 9.5,
          colour: slate,
        })
      } else {
        const bar = wide ? 208 : 69,
          barY = row + pitch / 2 - 3.1
        s.box(x + 32, barY, bar, 6.2, '#DEE7EA')
        if (item.correct) s.box(x + 32, barY, (bar * item.correct) / item.n, 6.2, teal)
        s.text(rate(item.correct, item.n), x + correctX, base, { ...value, font: bold })
        s.text(rate(item.blank, item.n), x + blankX, base, value)
      }
      s.text(marks(item.mean), end - 6, base, { ...value, width: 58 })
    })
    s.line(x, top + column.length * pitch, end, top + column.length * pitch, line)
  })
}

function notes(s: Sheet, p: Report) {
  s.line(margin, 742, edge, 742, line)
  s.text(
    p.written
      ? 'Written questions count as correct for full marks only. Zero and partial marks count as attempts.'
      : 'Correct and blank rates use all scored scripts. Partial answers may earn marks but do not count as correct.',
    margin,
    757,
    { ...caption, width }
  )
  s.text(
    'Mean marks precede total adjustments. Highlights exclude questions dropped or credited to everyone.',
    margin,
    770,
    { ...caption, width }
  )
  s.text('Scoring   /   ' + p.scoring, margin, 783, { ...caption, width, font: bold })
}

function footer(s: Sheet, index: number, total: number, date: string) {
  s.line(margin, 794, edge, 794, teal, 1.1)
  s.text('For staff use only. Small groups may reveal individual results.', margin, 809, {
    ...caption,
    width: 332,
  })
  s.text(date + '    /    Page ' + index + ' of ' + total, edge, 809, {
    ...caption,
    ...right,
    font: bold,
    width: 183,
  })
}

/** Each paper starts on a new sheet. A standard 25-question paper fits one
 * side of A4. At most 74 further questions share a continuation page. */
export async function staffReportPdf(project: Project, results: Result[], paperId = '') {
  const papers = project.preset.papers.filter((p) => !paperId || p.id === paperId)
  if (!papers.length) throw new Error('Choose a paper in this project.')
  const job = await PrintJob.create({ ...project.preset, organisation: 'AutoMark', logo: undefined })
  const pages: Sheet[] = []
  const unassigned = reconcile(project).unknown
  for (const paper of papers) {
    const p = staffPaper(project, results, paper)
    const s = job.page()
    pages.push(s)
    header(s, p, project.confirmed, false)
    totals(s, p, unassigned)
    if (!p.stats) {
      s.text('No scored scripts for this paper', margin, 242, heading)
      s.text('Import scans or review any pending scripts to include them in the next report.', margin, 264, {
        size: 11,
        colour: slate,
        width,
      })
      continue
    }
    distribution(s, p)
    awards(s, p)
    highlights(s, p)
    const first = p.questions <= 30 ? p.questions : Math.min(26, p.questions - 10)
    questions(s, p.items.slice(0, first), 439)
    notes(s, p)
    if (p.questions > first) {
      const next = job.page()
      pages.push(next)
      header(next, p, project.confirmed, true)
      questions(next, p.items.slice(first), 136)
      notes(next, p)
    }
  }
  const date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  pages.forEach((s, i) => footer(s, i + 1, pages.length, date))
  return job.finish()
}
