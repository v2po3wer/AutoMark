import { PDFHexString, PDFName, PDFOperator, PDFOperatorNames as Ops, type PDFRef } from 'pdf-lib'
import { count, marks } from '../../analysis/metrics'
import type { Preset } from '../../core/types'
import { lineText, PrintJob, W, type Sheet } from '../../print/page'
import { cautionN } from './cohort'
import { bandLabel, correlation, empty, fraction, meanMark, metric, pp, rate } from './format'
import { modes, type Item } from './items'
import type { StaffSummary } from './summary'

const ink = '#173049',
  teal = '#08695E',
  amber = '#8F5318',
  slate = '#465D6C',
  pale = '#EBF6F4'
const margin = 36,
  right = W - margin,
  width = right - margin
const bold = { font: 'sansBold', colour: ink } as const
const caption = { size: 9.5, colour: slate } as const
const end = { align: 'right' } as const
type Format = NonNullable<Parameters<Sheet['text']>[3]>
type Parent = { ref: PDFRef; children: PDFRef[] }
type Role = 'P' | 'H1' | 'H2' | 'TH' | 'TD'

/** Keep the reading order and header cells explicit. Use only static
 * operator names, generated indices and hex-encoded text in PDF operators. */
class ReportPage {
  private parent: Parent
  private readonly byMCID: PDFRef[] = []
  constructor(
    readonly sheet: Sheet,
    page: number,
    document: Parent
  ) {
    const { context } = sheet.job.pdf
    const ref = context.nextRef()
    document.children.push(ref)
    this.parent = { ref, children: [] }
    sheet.page.node.set(PDFName.of('StructParents'), context.obj(page))
    sheet.page.node.set(PDFName.of('Tabs'), PDFName.of('S'))
  }
  finish(document: Parent) {
    const { context } = this.sheet.job.pdf
    context.assign(
      this.parent.ref,
      context.obj({ Type: 'StructElem', S: 'Sect', P: document.ref, K: this.parent.children })
    )
    return context.obj(this.byMCID)
  }
  section(role: 'Table' | 'TR', fn: () => void) {
    const { context } = this.sheet.job.pdf
    const outer = this.parent
    const ref = context.nextRef()
    outer.children.push(ref)
    this.parent = { ref, children: [] }
    fn()
    context.assign(ref, context.obj({ Type: 'StructElem', P: outer.ref, S: role, K: this.parent.children }))
    this.parent = outer
  }
  text(text: string, x: number, y: number, style: Format = {}, role: Role = 'P') {
    const { context } = this.sheet.job.pdf
    const mcid = this.byMCID.length
    const props = { MCID: mcid, ActualText: PDFHexString.fromText(lineText(text)) }
    const ref = context.register(
      context.obj({
        Type: 'StructElem',
        P: this.parent.ref,
        S: role,
        Pg: this.sheet.page.ref,
        K: mcid,
        ...(role === 'TH' ? { A: { O: 'Table', Scope: 'Column' } } : {}),
      })
    )
    this.parent.children.push(ref)
    this.byMCID.push(ref)
    this.sheet.page.pushOperators(
      PDFOperator.of(Ops.BeginMarkedContentSequence, [PDFName.of(role), context.obj(props).toString()])
    )
    this.sheet.text(text, x, y, { colour: ink, ...style })
    this.sheet.page.pushOperators(PDFOperator.of(Ops.EndMarkedContent))
  }
  box(x: number, y: number, w: number, h: number, tone: string) {
    this.sheet.page.pushOperators(PDFOperator.of(Ops.BeginMarkedContent, [PDFName.of('Artifact')]))
    this.sheet.box(x, y, w, h, tone)
    this.sheet.page.pushOperators(PDFOperator.of(Ops.EndMarkedContent))
  }
}

function twoLines(text: string) {
  const letters = Array.from(text),
    mid = Math.floor(letters.length / 2)
  const space = letters.findIndex((v, i) => v === ' ' && i >= mid - 7 && i <= mid + 6)
  const cut = space > 0 ? space : mid
  return [letters.slice(0, cut).join(''), letters.slice(cut).join('')]
}
function heading(page: ReportPage, r: StaffSummary, i: number) {
  page.box(margin, 31, width, 2, teal)
  page.text('AUTOMARK     /     FOLLOW-ON PERFORMANCE', margin, 51, { ...bold, size: 9.5, colour: teal })
  page.text(r.state.toUpperCase(), right, 51, {
    ...bold,
    ...end,
    size: 9.5,
    colour: r.state === 'Confirmed' ? teal : amber,
  })
  // Two lines keep even the longest legal stage title legible.
  const title = lineText(r.title)
  const wide = page.sheet.job.width(title, 'sansBold', 16) > width
  if (wide) {
    const [first, second] = twoLines(title)
    page.text(first, margin, 70, { ...bold, size: 13, width }, i ? 'H2' : 'H1')
    page.text(second, margin, 85, { ...bold, size: 13, width })
  } else page.text(title, margin, 80, { ...bold, size: 20, width }, i ? 'H2' : 'H1')
  page.text(
    [r.mode, r.date, marks(r.maximum) + ' possible marks', 'All entries'].filter(Boolean).join('   /   '),
    margin,
    102,
    { ...caption, width }
  )
}

function measures(page: ReportPage, y: number, cells: [string, string][]) {
  const slot = width / cells.length
  page.box(margin, y, width, 54, pale)
  cells.forEach(([label, value], i) => {
    const x = margin + i * slot
    if (i) page.box(x, y + 10, 0.7, 34, '#B9D8D2')
    page.text(label, x + 10, y + 18, { ...caption, width: slot - 18 })
    page.text(value, x + 10, y + 40, { ...bold, size: 15, colour: teal, width: slot - 18 })
  })
}

function overview(page: ReportPage, r: StaffSummary) {
  const t = r.totals,
    s = t.statuses
  measures(page, 116, [
    ['Entries', count(t.entered)],
    ['Present / active', count(t.present) + ' / ' + count(t.active)],
    ['Scored', count(s.scored)],
    ['Mean mark', meanMark(t.marks?.mean)],
    ['Mean score', rate(t.percentages?.mean)],
  ])
  const line = t.marks
    ? 'Scores   /   Lowest ' +
      marks(t.marks.min) +
      ' · Median ' +
      marks(t.marks.median) +
      ' · Highest ' +
      marks(t.marks.max) +
      ' · Standard deviation ' +
      metric(t.marks.deviation)
    : 'No complete results are available. Unentered marks stay out of the scores.'
  page.text(line, margin, 188, { ...caption, width })
  page.text('Participation', margin, 215, { ...bold, size: 13 }, 'H2')
  const e = r.register
  if (e)
    page.text(
      (e.invited ? 'Invited' : 'Eligible') +
        ' candidates entered · ' +
        count(e.entered) +
        ' of ' +
        count(e.eligible) +
        ' · Other entries ' +
        count(e.extra),
      right,
      215,
      { ...caption, ...end, width: width - 110 }
    )
  page.text(
    'Present includes ' +
      count(s.unfinished) +
      ' unfinished.   Pending ' +
      count(s.pending) +
      ' · Absent ' +
      count(s.absent) +
      ' · Withdrawn ' +
      count(s.withdrawn),
    margin,
    232,
    { size: 10.5, width }
  )
  page.text(
    t.active
      ? 'Recorded attendance ' +
          fraction(t.present, t.active) +
          ' excludes withdrawals. Pending attendance is still unknown.'
      : 'No active entries. Withdrawals are excluded from the attendance rate.',
    margin,
    247,
    { ...caption, width }
  )
  page.text('Matched scores', margin, 274, { ...bold, size: 13 }, 'H2')
  const baseline = lineText('Earlier stage / ' + r.baseline)
  const wide = page.sheet.job.width(baseline, 'sans', 10.5) > width
  if (wide) {
    const [first, second] = twoLines(baseline)
    page.text(first, margin, 287, { size: 9.5, width })
    page.text(second, margin, 299, { size: 9.5, width })
  } else page.text(baseline, margin, 291, { size: 10.5, width })
  page.text(
    count(t.sourceMembers) +
      ' of ' +
      count(t.sourceCount) +
      ' earlier results linked to this register. ' +
      count(t.pairs) +
      ' matched pairs with positive maxima.',
    margin,
    wide ? 311 : 306,
    { ...caption, width }
  )
  measures(page, 318, [
    ['Earlier mean', rate(t.before?.mean)],
    ['Current mean', rate(t.after?.mean)],
    ['Mean change', pp(t.change?.mean)],
    ['Median change', pp(t.change?.median)],
    ['Pearson r', correlation(t.correlation)],
  ])
  page.text(
    'Higher ' +
      count(t.changes.higher) +
      ' · Unchanged ' +
      count(t.changes.equal) +
      ' · Lower ' +
      count(t.changes.lower) +
      ' · No comparison ' +
      count(t.changes.unpaired),
    margin,
    390,
    { ...bold, size: 10, width }
  )
  page.text(
    'Each pair uses the same candidate. Changes are percentage points (pp). Different papers and entry rules can affect scores.',
    margin,
    406,
    { ...caption, width }
  )
  page.text(
    t.pairs < cautionN
      ? 'Fewer than ten pairs. Interpret changes cautiously. Correlation is unavailable.'
      : 'Pearson r measures linear association. Correlation is unavailable when either set of percentages is constant.',
    margin,
    420,
    { ...caption, width }
  )
}

function itemTable(page: ReportPage, items: Item[], start: number) {
  const hasWritten = items.some((q) => q.mode === 'written' && !q.voided)
  const columns = [
    'Item',
    'Type',
    'Mean',
    'Max',
    'Right / full',
    'Partial',
    ...(hasWritten ? ['Zero'] : []),
    'Blank',
    'Item-rest r',
  ]
  const edges = hasWritten
    ? [0, 36, 130, 191, 246, 327, 372, 417, 462, width]
    : [0, 37, 152, 214, 265, 351, 406, 462, width]
  page.text('Question analysis', margin, start, { ...bold, size: 13 }, 'H2')
  page.text(
    'Q' +
      items[0].number +
      ' to Q' +
      items.at(-1)!.number +
      '     /     ' +
      count(items[0].count) +
      ' scored',
    right,
    start,
    { ...caption, ...end }
  )
  const top = start + 12,
    step = Math.min(24, (735 - top) / (items.length + 1))
  function row(cells: string[], idx: number) {
    const y = top + idx * step
    if (!idx || idx % 2 === 0) page.box(margin, y, width, step, idx ? '#F2F6F7' : '#E7EEF2')
    page.section('TR', () => {
      cells.forEach((text, i) => {
        const x = i < 2 ? edges[i] + 5 : edges[i + 1] - 5
        page.text(
          text,
          margin + x,
          y + step / 2 + 3.3,
          {
            ...(i >= 2 ? end : {}),
            ...(!idx || !i ? bold : {}),
            size: 9.5,
            width: edges[i + 1] - edges[i] - 9,
          },
          idx ? 'TD' : 'TH'
        )
      })
    })
  }
  page.section('Table', () => {
    row(columns, 0)
    items.forEach((item, i) => {
      const omit = item.voided || !item.count
      row(
        [
          'Q' + item.number,
          item.voided === 'credit' ? 'Full credit for all' : item.voided ? 'Dropped' : modes[item.mode],
          meanMark(item.mean),
          marks(item.maximum),
          omit ? empty : count(item.full) + ' (' + fraction(item.full, item.count) + ')',
          omit || !['written', 'all'].includes(item.mode) ? empty : count(item.partial),
          ...(hasWritten ? [omit || item.mode !== 'written' ? empty : count(item.writtenZeros)] : []),
          omit ? empty : count(item.blanks),
          correlation(item.discrimination),
        ],
        i + 1
      )
    })
  })
  const notes = top + (items.length + 1) * step + 20
  page.text(
    hasWritten
      ? 'Right / full counts correct answers or full written marks. Zero counts written answers marked zero, excluding blanks.'
      : 'Right / full counts correct answers. Partial and blank are counts. Only complete entrants contribute.',
    margin,
    notes,
    { ...caption, width }
  )
  page.text(
    'Item-rest r relates the item mark to the remaining total. It needs at least ten scores and variation in both. A dash means unavailable.',
    margin,
    notes + 15,
    { ...caption, width }
  )
}

function writtenTotal(page: ReportPage, r: StaffSummary) {
  page.text('Written total', margin, 453, { ...bold, size: 13 }, 'H2')
  page.text('Only the overall mark was recorded. Question-level analysis is unavailable.', margin, 473, {
    ...caption,
    width,
  })
  const { bands, marks: stats } = r.totals
  if (!stats) return
  page.text('Mark distribution', margin, 505, { ...bold, size: 13 }, 'H2')
  page.text('Range in marks / Share of scored entries', right, 505, { ...caption, ...end })
  const step = Math.min(30, 211 / bands.length)
  bands.forEach((band, i) => {
    const y = 528 + step * i
    page.text(bandLabel(band), margin, y, { size: 10.5, width: 178 })
    page.box(margin + 185, y - 8, 242, 9, '#E7EEF2')
    if (band.n) page.box(margin + 185, y - 8, (242 * band.n) / stats.count, 9, teal)
    page.text(count(band.n) + ' (' + fraction(band.n, stats.count) + ')', right, y, {
      ...bold,
      ...end,
      width: 89,
      size: 10.5,
    })
  })
  page.text(
    'Lower quartile ' +
      marks(stats.lower) +
      ' · Median ' +
      marks(stats.median) +
      ' · Upper quartile ' +
      marks(stats.upper),
    margin,
    528 + step * bands.length + 8,
    { ...caption, width }
  )
}

export async function performancePdf(preset: Preset, report: StaffSummary) {
  const job = await PrintJob.create({
    ...preset,
    name: 'Follow-on performance',
    season: '',
    organisation: 'AutoMark',
    logo: undefined,
  })
  const { context, catalog } = job.pdf
  job.pdf.setTitle('Follow-on performance', { showInWindowTitleBar: true })
  job.pdf.setLanguage('en-GB')
  const structure = context.nextRef()
  const doc: Parent = { ref: context.nextRef(), children: [] }
  const pages = [report.items.slice(0, 15)]
  for (let i = 15; i < report.items.length; i += 32) pages.push(report.items.slice(i, i + 32))
  const parents = pages.flatMap((row, i) => {
    const p = new ReportPage(job.page(), i, doc)
    heading(p, report, i)
    if (!i) overview(p, report)
    if (row.length) itemTable(p, row, i ? 132 : 449)
    else writtenTotal(p, report)
    p.box(margin, 785, width, 1, teal)
    p.text('Staff use only. Small groups may reveal individual results.', margin, 804, caption)
    p.text('Page ' + (i + 1) + ' of ' + pages.length, right, 804, { ...caption, ...bold, ...end })
    return [i, p.finish(doc)]
  })
  context.assign(doc.ref, context.obj({ Type: 'StructElem', S: 'Document', P: structure, K: doc.children }))
  context.assign(
    structure,
    context.obj({
      Type: 'StructTreeRoot',
      K: doc.ref,
      ParentTree: { Nums: parents },
      ParentTreeNextKey: pages.length,
    })
  )
  catalog.set(PDFName.of('StructTreeRoot'), structure)
  catalog.set(PDFName.of('MarkInfo'), context.obj({ Marked: true }))
  return job.finish()
}
