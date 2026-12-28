import type { Project } from '../core/types'
import { PrintJob, type Sheet, W, H } from '../print/page'
import type { VerificationSummary } from './summary'
import { countText } from './model'

const margin = 36,
  edge = W - margin,
  width = edge - margin
const teal = '#09695E',
  ink = '#142E36',
  slate = '#435961',
  pale = '#EAF5F3',
  line = '#CDDADF',
  amber = '#8D4909'
const heading = { font: 'sansBold', size: 12.5, colour: ink } as const
const small = { size: 9.5, colour: slate }
const fmt = (at: string) => new Date(at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })

function headingFor(s: Sheet, title: string, confirmed: boolean, at: string, index: number) {
  s.box(margin, 32, 4, 37, teal)
  s.text('AutoMark   /   VERIFICATION', margin + 13, 42, { ...small, font: 'sansBold', colour: teal })
  s.text(title, margin + 13, 66, { ...heading, size: 18, width: width - 14 })
  s.text(confirmed ? 'CONFIRMED RESULTS' : 'PROVISIONAL RESULTS', edge, 42, {
    ...small,
    align: 'right',
    font: 'sansBold',
    colour: confirmed ? teal : amber,
  })
  s.line(margin, H - 52, edge, H - 52, line)
  s.text('Staff only    /    ' + fmt(at), margin, H - 32, small)
  s.text('Verification   /   ' + index, edge, H - 32, { ...small, align: 'right' })
}

function paperRows(s: Sheet, rows: VerificationSummary['papers'], y: number) {
  s.text('Paper counts', margin, y, heading)
  const cells = ['Code', 'Target', 'Scans', 'Manual', 'To review', 'Scored', 'Excluded', 'On roll', 'Absent']
  const positions = [5, 142, 194, 244, 305, 358, 420, 472, width - 5]
  function row(text: string[], y: number, label = false) {
    if (label) s.box(margin, y - 14, width, 21, pale)
    text.forEach((v, i) =>
      s.text(v, margin + positions[i], y, {
        size: label ? 9 : 10,
        colour: label ? teal : ink,
        width: i === 0 ? 89 : 48,
        font: label || !i ? 'sansBold' : 'sans',
        align: i ? 'right' : 'left',
      })
    )
    if (!label) s.line(margin, y + 7, edge, y + 7, line)
  }
  row(cells, y + 24, true)
  rows.forEach((r, i) =>
    row(
      [
        r.code,
        ...[
          r.expected ?? '–',
          r.scans,
          r.manual,
          r.pending,
          r.scored,
          r.excluded,
          r.registered,
          r.absent,
        ].map(String),
      ],
      y + 46 + i * 22
    )
  )
  s.text(
    'Scans and manual entries exclude withdrawn scripts. Recorded absences can overlap exclusions.',
    margin,
    y + 49 + rows.length * 22,
    { ...small, width }
  )
}

/** The staff summary carries only event totals, paper codes and staff check
 * dates. No roster, free-text notes, answers or pupil photographs are drawn. */
export async function verificationPdf(p: Project, r: VerificationSummary, at: string) {
  const job = await PrintJob.create({ ...p.preset, logo: undefined })
  job.pdf.setTitle(p.name + ' · Verification')
  let page = 1
  const s = job.page()
  headingFor(s, p.name, r.confirmed, at, page)
  const a = r.attendance
  s.box(margin, 86, width, 53, pale)
  ;[
    ['Scans', r.scans],
    ['Manual', r.manual],
    ['Scored', r.resultCount],
    ['To review', r.pending],
    ['Absent on roll', a.absent],
  ].forEach(([title, n], i) => {
    const x = margin + (i * width) / 5
    if (i) s.line(x, 96, x, 129, line)
    s.text(String(title), x + 11, 104, { ...small, colour: teal })
    s.text(n.toLocaleString('en-GB'), x + 11, 128, { ...heading, size: 18, colour: teal })
  })
  s.text('Event checklist', margin, 166, heading)
  s.text(r.saveCount + ' of ' + r.tasks.length + ' signed off', edge, 166, { ...small, align: 'right' })
  r.tasks.forEach(({ title, at, state }, i) => {
    const y = 191 + i * 22,
      ok = state === 'done'
    s.box(margin, y - 9, 10, 10, ok ? teal : line)
    if (!ok) s.box(margin + 1, y - 8, 8, 8, '#FFFFFF')
    else {
      s.line(margin + 2, y - 4, margin + 4, y - 2, '#FFFFFF', 1.2)
      s.line(margin + 4, y - 2, margin + 8, y - 7, '#FFFFFF', 1.2)
    }
    s.text(title, margin + 19, y, { size: 10.5, colour: ink, width: 256 })
    s.text(
      state === 'done' ? 'Checked' : state === 'changed' ? 'Changed since check' : 'Open',
      margin + 278,
      y,
      { ...small, font: 'sansBold', colour: ok ? teal : state === 'changed' ? amber : slate, width: 118 }
    )
    if (at) s.text(fmt(at), edge, y, { ...small, align: 'right', width: 120 })
    s.line(margin, y + 6, edge, y + 6, line)
  })
  s.text('Reconciliation', margin, 378, heading)
  const desc = (text: string, y: number) => s.text(text, margin, y, { size: 10, colour: ink, width })
  desc(
    [
      a.entries.length + ' registered',
      a.received + ' linked',
      a.missing + ' without a script or absence',
      countText(a.conflicts, 'attendance conflict'),
    ].join('    /    '),
    399
  )
  desc(
    [
      countText(r.scanCounts.tracked, 'paper with a target', 'papers with targets'),
      r.scanCounts.missing + ' short',
      r.scanCounts.extra + ' extra',
      r.scanCounts.unknown + ' unassigned',
      r.held + ' on hold',
    ].join('    /    '),
    416
  )
  const sample = r.sample
  const prior = p.verification?.history?.[0]
  const detail = sample ?? prior
  s.text('Second marking', margin, 446, heading)
  if (detail) {
    const label = sample ? 'In progress' : prior ? 'Closed ' + fmt(prior.closed) : ''
    const size = sample ? sample.rows.length : prior ? Math.ceil((prior.percent * prior.eligible) / 100) : 0
    desc(
      [
        label,
        detail.checked + ' of ' + countText(size, 'script') + ' checked',
        detail.mismatchCount +
          ' different and ' +
          detail.unclearCount +
          ' unclear of ' +
          countText(detail.responses, 'response'),
      ].join('    /    '),
      467
    )
    desc(
      countText(sample?.open.length ?? 0, 'decision') +
        ' outstanding. ' +
        (detail.changed || detail.retired ? 'The original cohort has changed. ' : '') +
        'A difference can arise from either reading.',
      484
    )
  } else
    desc(
      'No sample recorded. The optional blind check compares a staff transcription with the optical reading.',
      467
    )
  s.text('Distribution checks', margin, 514, heading)
  const d = r.distribution
  desc(
    [
      countText(d.names, 'name check'),
      countText(d.invitations, 'invitation warning'),
      countText(d.addresses, 'email check'),
      d.excluded + ' excluded from email',
    ].join('    /    '),
    535
  )
  const position =
    !r.blockers.length && r.confirmed
      ? 'Review handouts and attachments before sharing.'
      : 'Resolve outstanding checks and confirm results before sharing.'
  desc((p.sample ? 'Practice project. Live mail is disabled. ' : '') + position, 552)
  if (r.papers.length <= 5) paperRows(s, r.papers, 584)
  else {
    s.text('Paper counts continue on the following pages.', margin, 587, small)
    const messages = [...r.blockers, ...r.warnings].slice(0, 8)
    messages.forEach((text, i) => s.text(text, margin, 614 + 19 * i, { ...small, width }))
    for (let first = 0; first < r.papers.length; first += 27) {
      const next = job.page()
      headingFor(next, p.name, r.confirmed, at, ++page)
      paperRows(next, r.papers.slice(first, first + 27), 105)
    }
  }
  return job.finish()
}
