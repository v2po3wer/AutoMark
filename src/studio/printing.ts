import type { PDFImage } from 'pdf-lib'
import { PrintJob, Sheet, tint } from '../print/page'
import type { Preset, Result, Rule } from '../core/types'
import { listInfo, resultRow, shown, tableCapacity, type DataSet, type RecordRow } from './records'
import {
  mmPoint,
  pageMM,
  selectDesign,
  type Layout,
  type ListBlock,
  type PrintSlot,
  type TextBlock,
} from './model'
import { colourFor, fitText, inspect, tableCells, type LineLayout, type Problem, type Stats } from './fit'
import { filename } from '../core/io'

export type Panel = { row: RecordRow; table?: RecordRow[] }
export type PageSpec = { group: string; panels: Panel[]; divider?: number }
export type Flag = Problem & { row: string; page: number }
export type Report = {
  errors: number
  warnings: number
  total: number
  issues: Flag[]
  smallest: { ratio: number; label: string; page: number; length: number }[]
}
export type Status = (completed: number, total: number) => void
export function plansFor(p: Preset, t: Layout, data: DataSet, dividers: boolean) {
  const pages: PageSpec[] = []
  const list = t.blocks.find((b) => b.type === 'table')
  for (const packet of data.packets) {
    const { group, rows } = packet
    if (!rows.length) continue
    if (dividers) pages.push({ group, panels: [], divider: rows.length })
    if (list) {
      const per = tableCapacity(list)
      for (let i = 0; i < rows.length; i += per) {
        const table = rows.slice(i, i + per)
        pages.push({
          group,
          panels: [
            {
              row: { id: 'table-' + pages.length, label: group, values: listInfo(p, packet, i, per) },
              table,
            },
          ],
        })
      }
    } else if (t.kind === 'labels') {
      for (let i = 0; i < rows.length; i += 14)
        pages.push({ group, panels: rows.slice(i, i + 14).map((row) => ({ row })) })
    } else for (const row of rows) pages.push({ group, panels: [{ row }] })
  }
  return pages
}
function checkTable(
  job: PrintJob,
  b: ListBlock,
  rows: RecordRow[],
  add: (message: string, stop: boolean, row?: string) => void
) {
  let ratio = 1
  if (tableCells(job, b).some((c) => !c.fit.fits))
    add('The column headings do not fit. Shorten a heading or make the table wider.', true)
  for (const row of rows) {
    const cells = tableCells(job, b, row)
    ratio = Math.min(ratio, ...cells.map((c) => c.fit.size / 10))
    if (cells.some((c) => c.fit.size < 8 && c.fit.fits))
      add('A table entry becomes smaller than 8 pt. Inspect this page.', false, row.label)
    if (cells.some((c) => c.missing))
      add('A column is unavailable on this paper. Check the table fields.', true, row.label)
    if (cells.some((c) => !c.fit.fits))
      add('A table entry does not fit. Widen the column or increase row height.', true, row.label)
    if (row.missingName && cells.some((c) => c.token === 'name'))
      add('A name is missing. Review the original entry.', true, row.label)
  }
  return ratio
}
export async function printJob(p: Preset, t: Layout) {
  const job = await PrintJob.create(p)
  for (const b of t.blocks) if (b.type === 'image') await job.image(b.data, true)
  return job
}
function analyse(job: PrintJob, t: Layout, panel: Panel, add: (p: Problem, row: string) => void) {
  const stats = inspect(job, t, panel.row)
  for (const problem of stats.problems) add(problem, panel.row.label)
  const table = t.blocks.find((b) => b.type === 'table')
  if (table && panel.table)
    stats.ratio = Math.min(
      stats.ratio,
      checkTable(job, table, panel.table, (message, stop, label) =>
        add({ message, stop }, label ?? panel.row.label)
      )
    )
  return stats
}
async function yieldToScreen() {
  if (typeof window !== 'undefined') await new Promise<void>((r) => setTimeout(r, 0))
}
export async function preflight(p: Preset, t: Layout, pages: PageSpec[], progress?: Status): Promise<Report> {
  const job = await printJob(p, t)
  const report: Report = { errors: 0, warnings: 0, total: pages.length, issues: [], smallest: [] }
  if (!pages.length) throw new Error('There are no pages for this selection.')
  const filings = new Set<string>()
  for (const [j, page] of pages.entries()) {
    const seen = new Set<string>()
    function add(problem: Problem, row: string) {
      if (seen.has(problem.message)) return
      seen.add(problem.message)
      if (problem.stop) report.errors++
      else report.warnings++
      if (report.issues.length < 40 || (problem.stop && !report.issues.some((p) => p.stop)))
        report.issues.push({ ...problem, row, page: j })
    }
    if (
      page.divider &&
      !fitText(job, page.group, 'serifBold', 40, (t.landscape ? 297 : 210) * mmPoint - 104, 181).fits
    )
      add({ message: 'A packet label is too long. Shorten the group value.', stop: true }, page.group)
    for (const panel of page.panels) {
      const { ratio } = analyse(job, t, panel, add)
      if (!panel.table) {
        if (filings.has(panel.row.id))
          add(
            { message: 'Duplicate candidate or invitation. Check the project before printing.', stop: true },
            panel.row.label
          )
        filings.add(panel.row.id)
      }
      const found = report.smallest.find((p) => p.page === j)
      const label =
        panel.table?.reduce((longest, r) => (r.label.length > longest.length ? r.label : longest), '') ||
        panel.row.label
      const length = label.length
      if (!found || found.ratio > ratio || (found.ratio === ratio && found.length < length)) {
        if (found) {
          found.label = label
          found.ratio = ratio
          found.length = length
        } else report.smallest.push({ ratio, label, page: j, length })
        report.smallest.sort((a, b) => a.ratio - b.ratio || b.length - a.length)
        report.smallest.length = Math.min(report.smallest.length, 6)
      }
    }
    if (j % 20 === 19 || j === pages.length - 1) {
      progress?.(j + 1, pages.length)
      await yieldToScreen()
    }
  }
  return report
}
function drawLines(
  sheet: Sheet,
  fit: LineLayout,
  x: number,
  y: number,
  width: number,
  font: TextBlock['font'],
  colour: string,
  align: TextBlock['align']
) {
  // An invalid layout may be previewed (with an error flag), never issued.
  if (!fit.fits) return
  const left = align === 'left' ? x : align === 'right' ? x + width : x + width / 2
  for (const [i, line] of fit.lines.entries()) {
    sheet.text(line, left, y + fit.baseline + i * fit.spacing, { size: fit.size, font, width, colour, align })
  }
}
function drawTable(
  s: Sheet,
  b: ListBlock,
  rows: RecordRow[],
  x: number,
  y: number,
  w: number,
  tone: string,
  ink: string,
  paper: string
) {
  const h = b.rowHeight * mmPoint
  for (let i = 0; i <= rows.length; i++) {
    const top = y + i * h
    if (i === 0 || i % 2 === 0) s.box(x, top, w, h, tint(tone, i === 0 ? 0.16 : 0.045, paper))
    const record = i === 0 ? undefined : rows[i - 1]
    for (const cell of tableCells(s.job, b, record)) {
      const x0 = x + cell.offset
      if (record && cell.token === 'tick') {
        const side = Math.min(10, h - 6, cell.width - 2)
        if (side > 0)
          outline(
            s,
            x0 + (cell.width - side) / 2,
            top + (h - side) / 2,
            side,
            side,
            tint(ink, 0.65, paper),
            0.6
          )
      } else {
        drawLines(s, cell.fit, x0 + 4.5, top + 2, cell.width - 9, i === 0 ? 'sansBold' : 'sans', ink, 'left')
      }
      if (cell.offset) s.line(x0, top, x0, top + h, tint(tone, 0.22, paper), 0.5)
    }
    s.line(x, top + h, x + w, top + h, tint(tone, 0.26, paper), 0.5)
  }
}
function outline(s: Sheet, x: number, y: number, w: number, h: number, ink: string, weight = 0.95) {
  const a = x + weight / 2,
    b = y + weight / 2,
    c = x + w - weight / 2,
    d = y + h - weight / 2
  s.line(a, b, c, b, ink, weight)
  s.line(c, b, c, d, ink, weight)
  s.line(a, d, c, d, ink, weight)
  s.line(a, b, a, d, ink, weight)
}
function medal(s: Sheet, x: number, y: number, w: number, h: number, ink: string, paper: string) {
  const cx = x + w / 2,
    cy = y + h / 2,
    r = Math.min(w, h) / 2
  const ring = (a: number, b: number, n: number) => {
    const points: [number, number][] = []
    for (let i = 0; i < 2 * n; i++) {
      const angle = (Math.PI * i) / n,
        step = (i % 2 ? b : a) * r
      points.push([cx + Math.sin(angle) * step, cy - Math.cos(angle) * step])
    }
    return points
  }
  s.polygon(ring(1, 0.88, 32), ink)
  s.circle(cx, cy, r * 0.78, paper)
  s.circle(cx, cy, r * 0.74, ink)
  s.polygon(ring(0.54, 0.21, 8), paper)
  s.circle(cx, cy, r * 0.12, ink)
}
function contain(sheet: Sheet, image: PDFImage, x: number, y: number, w: number, h: number) {
  sheet.image(image, x, y, w, h)
}
async function renderPanel(s: Sheet, t: Layout, panel: Panel, stats: Stats, left = 0, top = 0) {
  const { w: width, h: height } = pageMM(t.kind, t.landscape)
  s.box(left, top, width * mmPoint, height * mmPoint, t.paper)
  for (const [i, b] of t.blocks.entries()) {
    if (!shown(b, panel.row.values)) continue
    const x = left + b.x * mmPoint,
      y = top + b.y * mmPoint,
      w = b.w * mmPoint,
      h = b.h * mmPoint
    const ink = colourFor(t, b.colour, panel.row.accent)
    switch (b.type) {
      case 'text': {
        const fitted = stats.lines.get(i)
        if (fitted) drawLines(s, fitted, x, y, w, b.font, ink, b.align)
        break
      }
      case 'shape':
        if (b.shape === 'box') s.box(x, y, w, h, ink)
        if (b.shape === 'circle') s.circle(x + w / 2, y + h / 2, Math.min(w, h) / 2, ink)
        if (b.shape === 'outline') outline(s, x, y, w, h, ink, 1.5)
        if (b.shape === 'medal') medal(s, x, y, w, h, ink, t.paper)
        if (b.shape === 'band') {
          s.polygon(
            [
              [x, y],
              [x + w, y],
              [x + 0.46 * w, y + 0.63 * h],
              [x + 0.66 * w, y + h],
              [x, y + h],
            ],
            tint(ink, 0.23, t.paper)
          )
          s.polygon(
            [
              [x, y],
              [x + 0.67 * w, y],
              [x + 0.31 * w, y + 0.59 * h],
              [x + 0.55 * w, y + h],
              [x, y + h],
            ],
            ink
          )
          s.polygon(
            [
              [x, y + 0.31 * h],
              [x + 0.47 * w, y + 0.66 * h],
              [x, y + h],
            ],
            tint(ink, 0.76, t.paper)
          )
        }
        break
      case 'image':
        contain(s, await s.job.image(b.data, true), x, y, w, h)
        break
      case 'logo':
        if (s.job.logo) contain(s, s.job.logo, x, y, w, h)
        break
      case 'table':
        drawTable(s, b, panel.table ?? [], x, y, w, ink, t.ink, t.paper)
        break
    }
  }
}
function divider(s: Sheet, t: Layout, page: PageSpec) {
  const w = s.w - 104
  s.box(0, 0, 14, s.h, t.accent)
  s.text('DISTRIBUTION PACKET', 52, 84, { font: 'sansBold', size: 11, colour: t.accent, width: w })
  s.text(s.job.preset.name, 52, 118, { size: 17, width: w })
  s.text(t.title, 52, 170, { font: 'serifBold', size: 24, width: w })
  const label = fitText(s.job, page.group, 'serifBold', 40, w, 181)
  if (!label.fits) throw new Error('A packet label is too long. Shorten the group value.')
  drawLines(s, label, 52, 184, w, 'serifBold', t.ink, 'left')
  s.line(52, 384, s.w - 52, 384, t.accent, 1)
  s.text(page.divider + ' ' + (page.divider === 1 ? 'entry' : 'entries'), 52, 428, { size: 17, width: w })
  s.text('Checked by', 52, s.h - 79, { font: 'sansBold', size: 11 })
  s.line(132, s.h - 76, s.w - 52, s.h - 76, t.ink, 0.6)
}
function labelMarks(s: Sheet) {
  // Cut marks live outside the 2 x 7 grid so every label remains unmarked.
  for (let i = 0; i < 8; i++) {
    const y = (15.5 + i * 38) * mmPoint
    for (const x of [5, 202]) s.line(x * mmPoint, y, (x + 3) * mmPoint, y, '#808A8C', 0.45)
  }
  for (const x of [9, 105, 201]) {
    s.line(x * mmPoint, 10 * mmPoint, x * mmPoint, 14 * mmPoint, '#808A8C', 0.45)
    s.line(x * mmPoint, 283 * mmPoint, x * mmPoint, 287 * mmPoint, '#808A8C', 0.45)
  }
}
function stamp(s: Sheet, text: string) {
  const compact = s.h < 120
  s.box(0, 0, s.w, compact ? 10 : 17, '#F5CE79')
  s.text(text, s.w / 2, compact ? 7.5 : 12, {
    font: 'sansBold',
    size: compact ? 7 : 9,
    width: s.w - 25,
    align: 'center',
    colour: '#32291B',
  })
}
async function addPage(
  job: PrintJob,
  t: Layout,
  page: PageSpec,
  preview: boolean,
  single = false,
  watermark = ''
) {
  const { w, h } = pageMM(t.kind, t.landscape)
  const labels = t.kind === 'labels' && !page.divider
  const s =
    labels && single ? new Sheet(job, job.pdf.addPage([w * mmPoint, h * mmPoint])) : job.page(t.landscape)
  const problems: Problem[] = []
  if (page.divider) divider(s, t, page)
  if (labels && !single) labelMarks(s)
  for (const [i, panel] of page.panels.entries()) {
    const check = analyse(job, t, panel, (p) => problems.push(p))
    const error = problems.find((p) => p.stop)
    if (!preview && error) throw new Error(panel.row.label + ' · ' + error.message)
    const x = labels && !single ? (9 + (i % 2) * 96) * mmPoint : 0
    const y = labels && !single ? (15.5 + Math.floor(i / 2) * 38) * mmPoint : 0
    await renderPanel(s, t, panel, check, x, y)
  }
  if (watermark) stamp(s, watermark)
  return problems
}

/** True PDF preview with no persistent state and no ability to save a sample
 * as a final results packet. Single label editing is at its physical size. */
export async function previewBytes(
  preset: Preset,
  t: Layout,
  page: PageSpec,
  single = false,
  watermark = ''
) {
  const job = await printJob(preset, t)
  const problems = await addPage(job, t, page, true, single, watermark)
  return { problems, bytes: await job.finish() }
}
export async function studioPDF(preset: Preset, t: Layout, pages: PageSpec[], progress?: Status) {
  if (!pages.length) throw new Error('Choose at least one recipient.')
  const job = await printJob(preset, t)
  for (const [i, page] of pages.entries()) {
    await addPage(job, t, page, false)
    if (i % 8 === 7 || i === pages.length - 1) {
      progress?.(i + 1, pages.length)
      await yieldToScreen()
    }
  }
  return job.finish()
}
export function studioFile(t: Layout, extra: string, ext: string) {
  return filename(filename(t.title).slice(0, 80) + extra + '.' + ext)
}

/** Recipient-specific path used for the existing packet, draft and mail
 * workflow. Selection has already checked that an award or invitation exists. */
export async function usePublished(job: PrintJob, kind: PrintSlot, r: Result, rule?: Rule) {
  const t = selectDesign(job.preset.designs.studio, kind, r.paper.id, rule?.id)
  if (!t) return false
  if ((kind === 'certificate' && !r.certificate) || (kind === 'invitation' && !rule)) return false
  const row = resultRow(job.preset, r, kind === 'invitation' ? rule : undefined)
  await addPage(job, t, { group: '', panels: [{ row }] }, false)
  return true
}
