import { PDFDocument } from 'pdf-lib'
import { documentCount } from '../core/mail'
import type { Preset, Result } from '../core/types'
import type { Kind } from '../print/design'
import { PrintJob, muted } from '../print/page'
import { sections, staffLabel } from './dispatch'
import { readPackets } from './provenance'

export type PrintOptions = { cover: 'none' | 'divider' | 'checklist'; duplex: boolean }
export const plainPrint: PrintOptions = { cover: 'none', duplex: false }
const perPage = 21
type Group = ReturnType<typeof sections>[number]
export function coverPages(groups: Group[], option: PrintOptions['cover']) {
  if (option === 'none') return 0
  return groups.reduce((n, g) => n + (option === 'divider' ? 1 : Math.ceil(g.count / perPage)), 0)
}

// Staff-only pages are made in a separate job, after personal packet checks.
// They never enter an individual PDF, draft or email attachment.
async function staffSheets(
  preset: Preset,
  rows: Result[],
  kinds: Kind[],
  groups: Group[],
  option: 'divider' | 'checklist'
) {
  const job = await PrintJob.create({ ...preset, logo: undefined })
  const ink = '#15384A',
    mint = '#E7F4F1',
    teal = '#076457'
  const check = option === 'checklist'
  const index = new Map<number, number[]>()
  for (const [number, g] of groups.entries()) {
    const count = check ? Math.ceil(g.count / perPage) : 1
    const sheetIndices: number[] = []
    const packetRows = rows.slice(g.start, g.start + g.count)
    const docs = packetRows.reduce((n, r) => n + documentCount(r, kinds), 0)
    for (let i = 0; i < count; i++) {
      sheetIndices.push(job.pdf.getPageCount())
      const p = job.page()
      const end = p.w - 40
      p.box(0, 0, p.w, 10, teal)
      p.text('AUTOMARK     /     STAFF COPY', 40, 46, { size: 10, colour: teal, font: 'sansBold' })
      p.text(
        'Set ' + (number + 1) + ' of ' + groups.length + '     ·     ' + (i + 1) + ' / ' + count,
        end,
        46,
        { size: 10, colour: muted, align: 'right' }
      )
      p.text(staffLabel([preset.name, preset.season].filter(Boolean).join(' ')), 40, 78, {
        font: 'sansBold',
        size: 14,
        width: end - 40,
        colour: ink,
      })
      p.text(g.label, 40, check ? 116 : 261, {
        font: 'sansBold',
        size: check ? 24 : 44,
        width: end - 40,
        colour: ink,
      })
      const y = check ? 135 : 298
      p.box(40, y, end - 40, 33, mint)
      p.text(
        g.count +
          ' ' +
          (g.count === 1 ? 'packet' : 'packets') +
          '     ·     ' +
          docs +
          ' ' +
          (docs === 1 ? 'document' : 'documents') +
          '     ·     Packets ' +
          (g.start + 1) +
          '–' +
          (g.start + g.count),
        52,
        y + 21,
        { font: 'sansBold', size: 11, width: end - 64, colour: teal }
      )
      if (check) {
        const title = (label: string, x: number) =>
          p.text(label, x, 196, { size: 10, colour: muted, font: 'sansBold' })
        title('No.', 44)
        title('Pupil', 88)
        title('Paper', 304)
        title('Ref.', 370)
        title('Docs', 451)
        title('Issued', 508)
        p.line(40, 205, end, 205)
        for (const [j, row] of packetRows.slice(i * perPage, (i + 1) * perPage).entries()) {
          const y = 222 + j * 27
          const ref = String(row.script.id.slice(0, 8))
          p.text(String(g.start + i * perPage + j + 1), 44, y, { size: 10, colour: muted, width: 37 })
          p.text(staffLabel(row.student), 88, y, { font: 'sansBold', size: 11, width: 205, colour: ink })
          p.text(staffLabel(row.paper.code), 304, y, { size: 10, width: 60 })
          p.text(ref, 370, y, { size: 10, width: 71 })
          p.text(String(documentCount(row, kinds)), 463, y, { size: 10, align: 'center' })
          p.box(519, y - 10, 12, 12, muted)
          p.box(520, y - 9, 10, 10, '#FFFFFF')
          p.line(40, y + 10, end, y + 10, '#DAE2E4', 0.6)
        }
      } else {
        p.text('Handed out by', 40, 478, { font: 'sansBold', size: 11, colour: muted })
        p.line(137, 480, end, 480)
        p.text('Date', 40, 540, { font: 'sansBold', size: 11, colour: muted })
        p.line(137, 542, end, 542)
      }
      p.text('Keep this page with staff. Check each identity before handing out a packet.', 40, p.h - 40, {
        size: 10,
        colour: muted,
        width: end - 40,
      })
    }
    index.set(g.start, sheetIndices)
  }
  const doc = await PDFDocument.load(await job.finish())
  return { doc, index }
}

export async function preparePrintRun(
  bytes: Uint8Array,
  preset: Preset,
  rows: Result[],
  kinds: Kind[],
  order: string,
  options: PrintOptions
) {
  const { pdf, starts } = await readPackets(
    bytes,
    rows.map((r) => r.script.id)
  )
  if (options.cover === 'none' && !options.duplex) return bytes
  const groups = sections(rows, order)
  const covers =
    options.cover === 'none' ? undefined : await staffSheets(preset, rows, kinds, groups, options.cover)
  const dividers = covers ? await pdf.copyPages(covers.doc, covers.doc.getPageIndices()) : []
  // Walk backwards to keep page indices stable. Compute parity forwards from
  // the actual number of pages in each packet, including long reports.
  const insertions: { at: number; before: boolean; covers: number[]; after: boolean }[] = []
  let added = 0
  for (const [i, start] of starts.entries()) {
    const before = options.duplex && (start + added) % 2 === 1
    const pages = covers?.index.get(i) || []
    const after = options.duplex && pages.length % 2 === 1
    if (before || pages.length) {
      insertions.push({ at: start, before, covers: pages, after })
      added += Number(before) + pages.length + Number(after)
    }
  }
  for (const item of insertions.reverse()) {
    const { at, before, covers: pages, after } = item
    if (after) pdf.insertPage(at)
    for (const i of [...pages].reverse()) pdf.insertPage(at, dividers[i])
    if (before) pdf.insertPage(at)
  }
  return pdf.save({ addDefaultPage: false, objectsPerTick: 120 })
}
