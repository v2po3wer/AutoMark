import { PDFDocument } from 'pdf-lib'
import { development, topicGrids } from './publications'
import { renderPDF } from './publicationFiles'

import { PrintJob, Sheet, W, ink, muted, tint } from '../print/page'
import { advice, feedback, fmt, mean, pct, peers, topics, type Person, type Stage } from './data'
import { fixedRound } from '../data/follow'
import type { Project } from '../core/types'
import { flags, proofKey, scheme, valueOf } from './proof'
import { standings } from '../rounds/model'
import { roundWarnings } from '../rounds/link'
import { numberText } from '../core/scoring'
import {
  masthead,
  runningFoot,
  navy,
  slate,
  wine,
  gold,
  strip,
  distribution,
  marksChart,
  slope,
} from '../print/candidate'
import { competitionName } from '../data/stationery'
import { programme } from './programme'
const left = 38,
  right = W - 38
export type Options = {
  annotated?: boolean

  development?: boolean
  answers: boolean
  solutions: boolean
  history: boolean
  rank: boolean
  cohort: boolean
  mode: string
}
export const defaults: Options = {
  annotated: false,

  development: false,
  answers: false,
  solutions: false,
  history: false,
  rank: true,
  cohort: true,
  mode: 'All confirmed stages',
}
class Report {
  sheet!: Sheet
  y = 0
  pages = 0
  constructor(
    readonly job: PrintJob,
    readonly name: string,
    readonly badge: string
  ) {}
  section = ''
  season = ''
  proof = false
  next() {
    const s = (this.sheet = this.job.page())
    this.pages++
    const label = competitionName(this.job.preset.name, this.proof)
    masthead(
      s,
      label + '    /    ' + this.section,
      this.name,
      this.badge,
      this.season || this.job.preset.season
    )
    runningFoot(s, label + '     /     ' + this.name, this.pages)
    this.y = 121
  }
  room(n: number) {
    if (!this.sheet || this.y + n > 785) this.next()
  }
  title(t: string) {
    this.room(55)
    this.y += 12
    this.sheet.text(t, left, this.y, { font: 'serifBold', size: 16, width: right - left, colour: navy })
    this.y += 20
  }
  line(t: string, bold = false, colour = ink) {
    if (!t) return
    const face = bold ? 'sansBold' : 'sans'
    const lines = this.sheet.wrap(t, face, 10, right - left - 4)
    for (const l of lines) {
      this.room(15)
      this.sheet.text(l, left, this.y, { font: face, size: 10, width: right - left - 4, colour })
      this.y += 14
    }
    this.y += 3
  }
  tiles(items: string[][]) {
    this.room(65)
    const w = (right - left) / items.length
    items.forEach(([label, v], i) => {
      const x = left + i * w
      this.sheet.box(x, this.y - 6, w - 4, 51, tint(navy, 0.065))
      this.sheet.text(label.toUpperCase(), x + 9, this.y + 9, {
        size: 8,
        font: 'sansBold',
        colour: muted,
        width: w - 20,
      })
      this.sheet.text(v, x + 9, this.y + 31, {
        size: 16,
        font: 'serifBold',
        colour: i === 0 ? wine : navy,
        width: w - 20,
      })
    })
    this.y += 61
  }
  row(cols: string[], widths: number[], head = false) {
    this.room(19)
    let x = left
    if (head) this.sheet.box(left, this.y - 11, right - left, 17, navy)
    cols.forEach((t, i) => {
      this.sheet.text(t, x + 4, this.y, {
        size: 9,
        width: widths[i] - 9,
        colour: head ? '#FFFFFF' : ink,
        font: head ? 'sansBold' : 'sans',
      })
      x += widths[i]
    })
    if (!head) this.sheet.line(left, this.y + 5, right, this.y + 5)
    this.y += 17
  }
  bar(name: string, value: number, other: number | undefined, n: number) {
    this.room(23)
    this.sheet.text(name, left, this.y, { font: 'sansBold', size: 10, width: 145 })
    const x = left + 152,
      w = 196
    const len = (v: number) => Math.min(w, Math.max(0, (v * w) / 100))
    this.sheet.box(x, this.y - 8, w, 8, '#E7EDF0')
    if (value > 0) this.sheet.box(x, this.y - 8, len(value), 8, navy)
    if (other !== undefined) this.sheet.line(x + len(other), this.y - 11, x + len(other), this.y + 3, gold, 2)
    this.sheet.text(
      pct(value) + (other === undefined ? '' : '  /  ' + pct(other)) + '    ·    ' + n + ' Q',
      x + w + 10,
      this.y,
      { size: 10, width: 158 }
    )
    this.y += 18
  }
}
function pupilStage(d: Report, x: Person, s: Stage, all: Person[], opt: Options) {
  const cohort = peers(all, x, s),
    show = opt.cohort && cohort.length >= 5
  const scores = cohort.map((a) => a.mark).sort((a, b) => a - b)
  const later = !!s.round,
    proof = s.solves !== undefined
  const groupRank = 1 + scores.filter((score) => score > s.mark).length
  const active = s.items.filter((v) => !v.q.voided)
  const full = active.filter((t) => t.m === t.q.right)
  const title = stageName(x, s)
  d.section = title
  d.season = x.season
  d.proof = proof
  d.next()
  d.title('Your result')
  d.tiles([
    ['Marks', numberText(s.mark) + ' / ' + numberText(s.max)],
    ...(opt.rank ? [['Rank', proof ? groupRank + ' of ' + scores.length : s.rank + ' of ' + s.size]] : []),
    proof ? ['Problems solved', s.solves + ' of 6'] : ['Full marks', full.length + ' of ' + active.length],
    ...(show ? [['Group mean', fmt(mean(scores))]] : []),
  ])
  if (s.award)
    d.line(
      s.award === 'Decision required'
        ? 'Your award is awaiting confirmation.'
        : 'Your award   /   ' + s.award,
      true,
      wine
    )
  if (!later && x.invited)
    d.line(
      'You have qualified for the ' + x.result.invites.map((i) => i.label).join(', ') + '. Congratulations!',
      true,
      navy
    )
  if (proof)
    d.line('You solve a problem by scoring at least 7 marks out of 10. Every mark counts towards your total.')
  if (later)
    d.line(
      'Your opening score was ' + numberText(x.result.score) + ' out of ' + numberText(x.result.maximum) + '.'
    )
  if (show && s.max > 0) {
    d.room(183)
    d.title('How did you compare?')
    const med = fmt((scores[Math.floor((scores.length - 1) / 2)] + scores[Math.floor(scores.length / 2)]) / 2)
    d.line(
      scores.length +
        ' pupils took this paper. The median score was ' +
        med +
        '.' +
        (opt.rank && !later
          ? ' You ranked level with or above ' + fmt(x.result.percentile) + '% of pupils.'
          : ''),
      false,
      slate
    )
    distribution(d.sheet, scores, s.mark, s.max, d.y + 5)
    d.y += 119
  }
  if (opt.cohort && !show)
    d.line('We only show group comparisons when at least five pupils took the paper.', false, muted)
  if (active.length) {
    const written = active.every((t) => t.q.mode === 'written')
    if (written && s.items.length <= 14) {
      d.room(173)
      d.title('Marks for each problem')
      marksChart(
        d.sheet,
        s.items,
        show ? s.items.map((t) => mean(cohort.map((c) => c.items[t.i].m))) : undefined,
        d.y,
        proof ? 7 : undefined
      )
      d.y += 136
    } else if (s.items.length <= 35) {
      d.room(110)
      d.title('How you answered each question')
      strip(d.sheet, s.items, d.y - 4)
      d.y += 51
      const penalties = -active.reduce((v, t) => v + Math.min(0, t.m), 0)
      if (penalties)
        d.line(
          'Incorrect answers cost you ' + numberText(penalties) + (penalties === 1 ? ' mark.' : ' marks.')
        )
    }
    if (show && full.length) {
      const best = full
        .map((t) => ({ t, n: cohort.filter((a) => a.items[t.i].m === t.q.right).length }))
        .sort((a, b) => a.n - b.n)[0]
      if (best.n <= cohort.length * 0.6)
        d.line(
          'You earned full marks on ' +
            (proof ? 'Problem ' : 'Question ') +
            (best.t.i + 1) +
            '. Only ' +
            best.n +
            ' of the ' +
            cohort.length +
            ' pupils did so.',
          true,
          navy
        )
    }
  }
  const t = topics([s]),
    gt = topics(cohort)
  if (t.length && !proof) {
    d.room(Math.min(300, 91 + t.length * 18))
    d.title('Your marks by topic')
    d.line(
      show
        ? 'The navy bars show your percentage of the marks available. Gold lines show the group average.'
        : 'The bars show the percentage of available marks you earned.',
      false,
      slate
    )
    t.forEach((a) => d.bar(a.name, a.value, show ? gt.find((v) => v.name === a.name)?.value : undefined, a.n))
    if (t.some((a) => a.value < 0))
      d.line('Penalties can make a topic score negative. The bars start at zero.', false, slate)
    const strong = t.find((a) => a.n >= 3 && a.full > 0)
    if (strong)
      d.line(
        'In ' +
          strong.name.toLowerCase() +
          ', you earned full marks on ' +
          strong.full +
          ' of ' +
          strong.n +
          ' questions.',
        true,
        navy
      )
  }
  if (s.summary) {
    d.title('A message from your marker')
    d.line(s.summary)
  }
  if (!proof && s.items.length >= 15) d.next()
  d.room(Math.min(540, (proof ? 150 : 94) + 17 * s.items.length))
  d.title(proof ? 'How your proofs were marked' : 'Your answers and marks')
  const widths = [34, 143, 77, 73, 76, 116]
  const header = () =>
    d.row(
      [
        proof ? 'No.' : 'Q',
        'Topic or skill',
        proof ? 'Status' : 'Your answer',
        proof ? 'Solved' : opt.answers ? 'Key' : 'Level',
        'Marks',
        show ? 'Mean / full marks %' : '',
      ],
      widths,
      true
    )
  header()
  s.items.forEach(({ q, a, m, tag, i }) => {
    if (d.y > 758) {
      d.next()
      header()
    }
    const count = cohort.filter((v) => v.items[i].m === q.right).length
    d.row(
      [
        String(i + 1),
        tag.sub || tag.topic || (q.mode === 'written' ? 'Written solution' : 'Question ' + (i + 1)),
        q.mode === 'written' ? (q.voided ? 'Void' : a ? 'Marked' : 'Blank') : a || 'Blank',
        proof
          ? q.voided
            ? '—'
            : m >= 7
              ? 'Yes'
              : 'No'
          : opt.answers && !q.voided
            ? q.correct
            : tag.difficulty,
        q.voided ? (q.voided === 'drop' ? 'Dropped' : 'Credit') : numberText(m) + ' / ' + q.right,
        show && !q.voided
          ? fmt(mean(cohort.map((v) => v.items[i].m))) + ' / ' + pct((100 * count) / cohort.length)
          : '',
      ],
      widths
    )
  })
  d.y += 8
  if (show)
    d.line(
      'The last column gives the mean mark and the percentage of pupils who earned full marks.',
      false,
      slate
    )
  if (!later) for (const a of x.result.adjustments ?? []) d.line(a.label + ' · ' + numberText(a.points))
  if (proof && t.length) {
    d.room(80 + t.length * 18)
    d.title('Your marks by topic')
    d.line(
      show
        ? 'Gold lines show the group average on the same problems.'
        : 'Bars show the percentage of available marks you earned.',
      false,
      slate
    )
    t.forEach((a) => d.bar(a.name, a.value, show ? gt.find((v) => v.name === a.name)?.value : undefined, a.n))
  }
  const book = s.round?.proof?.books[x.result.script.id]
  const entry = s.round?.entries.find((e) => e.scriptId === x.result.script.id)
  let first = true
  for (const item of s.items) {
    const { tag, i, comment } = item
    if (item.q.voided) continue
    const tip = feedback(item),
      decision = book?.marks[i]
    const breakdown =
      decision?.parts.length && entry && s.round && decision.final === undefined && decision.first === item.m
        ? scheme(s.round.proof?.schemes[proofKey(s.round, entry, i)] ?? '', item.q.right)
            .map((c, j) => c.label + ' ' + decision.parts[j] + '/' + c.points)
            .join('   ·   ')
        : ''
    if (!comment && !tip && !breakdown && !(opt.solutions && tag.solution)) continue
    d.room(first ? 84 : 47)
    if (first) {
      d.title(proof ? 'Comments on your proofs' : 'Feedback on your answers')
      first = false
    }
    d.line(
      (proof ? 'Problem ' : 'Question ') +
        (i + 1) +
        (tag.sub || tag.topic ? '   /   ' + (tag.sub || tag.topic) : '') +
        '   ·   ' +
        numberText(item.m) +
        ' / ' +
        item.q.right,
      true,
      wine
    )
    d.line(breakdown, false, muted)
    d.line(comment)
    d.line(tip)
    if (opt.solutions) d.line(tag.solution)
  }
  if (!later && opt.mode === 'All confirmed stages' && !opt.development) {
    d.room(112)
    d.title('Three things to focus on')
    programme(x).goals.forEach((v, i) => d.line(i + 1 + '. ' + v))
  } else if (opt.mode !== 'All confirmed stages') {
    const tips = advice(s)
    if (tips.length) {
      d.title('What to focus on')
      tips.forEach((t) => d.line(t))
    }
  }
}
function stageName(x: Person, s: Stage) {
  return (s.round ? s.title + '   /   ' : '') + x.result.paper.title
}
export async function pupilPDF(p: Project, x: Person, all: Person[], history: Person[], opt: Options) {
  if (!p.confirmed || p.id !== x.project) throw Error('Confirm this event first.')
  const job = await PrintJob.create(p.preset),
    d = new Report(job, x.name, 'Individual score report')
  const stages = x.stages.filter(
    (s) =>
      opt.mode === 'All confirmed stages' || (s.round ? s.round.id === opt.mode : opt.mode === 'Opening only')
  )
  if (!stages.length) throw Error('No confirmed result in the selected stage.')
  for (const s of stages) pupilStage(d, x, s, all, opt)
  if (opt.history && history.length > 1) {
    if (!x.id || history.some((y) => y.id !== x.id)) throw Error('Check identity links.')
    d.proof = false
    d.section = 'Competition history'
    d.next()
    d.title('Your competition history')
    if (opt.rank) {
      d.line('Your percentile in each year group', true, navy)
      slope(
        d.sheet,
        history.map((a) => ({ label: a.season, value: a.result.percentile })),
        d.y
      )
      d.y += 139
    }
    for (const a of history) {
      d.line(a.season + ' · ' + a.event, true)
      for (const s of a.stages)
        d.line(
          s.title +
            ' · ' +
            numberText(s.mark) +
            ' / ' +
            numberText(s.max) +
            (opt.rank ? ' · rank ' + s.rank + ' of ' + s.size : '') +
            ' · ' +
            s.award +
            (a.invited && !s.round ? ' · qualified' : '')
        )
    }
    d.line(
      'Papers, marking rules and entry groups can change between years. Compare these results with care.',
      false,
      muted
    )
    const grids = topicGrids(history)
    if (grids.length) {
      d.room(100)
      d.title('Full marks by topic on your opening papers')
      d.line(
        'Each cell shows how many questions earned full marks out of those set. Darker cells show a higher proportion. A dash means there is no result for that topic.',
        false,
        slate
      )
    }
    for (const g of grids) {
      const w = (right - left - 132) / (g.headers.length - 1)
      const heading = () => {
        d.room(45)
        d.y += 6
        d.row(g.headers, [132, ...g.headers.slice(1).map(() => w)], true)
      }
      heading()
      for (const [name, ...results] of g.rows) {
        if (d.y + 24 > 785) {
          d.next()
          heading()
        }
        d.sheet.text(name, left + 4, d.y + 4, { font: 'sansBold', size: 9, width: 124, colour: navy })
        results.forEach((cell, i) => {
          const [full, total] = cell.split(' / ').map(Number)
          const ratio = total ? full / total : 0
          const x = left + 132 + w * i
          d.sheet.box(x + 1, d.y - 9, w - 2, 19, total ? tint(navy, 0.075 + 0.925 * ratio) : '#F4F4F4')
          d.sheet.text(cell, x + w / 2, d.y + 4, {
            font: 'sansBold',
            size: 9,
            colour: ratio >= 0.55 ? '#FFFFFF' : navy,
            width: w - 8,
            align: 'center',
          })
        })
        d.y += 21
      }
    }
  }
  if (opt.annotated) {
    const { flatten } = await import('./Ink')
    for (const stage of stages) {
      const round = stage.round
      if (!round) continue
      const b = round.proof?.books[x.result.script.id]
      if (!b?.scan) continue
      const scan = p.bookletScans?.find((t) => t.id === b.scan)
      if (!scan) throw Error('Booklet pages unavailable. Open the full project.')
      for (const [page, route] of b.routes.entries()) {
        const active = route.filter(
          (q) => q > 0 && q <= stage.items.length && q !== 101 && !stage.items[q - 1].q.voided
        )
        if (!active.length) continue
        const marks = active.flatMap((q) => {
          const m = b.marks[q - 1]
          if (!m || valueOf(m) !== stage.items[q - 1].m) return []
          return (m.ink ?? []).filter((i) => i.page === page && !i.private)
        })
        d.section = 'Marked script'
        d.proof = stage.solves !== undefined
        d.next()
        d.title(stage.title + '   /   ' + active.map((n) => 'Q' + n).join(', ') + '   ·   Page ' + (page + 1))
        const notes = marks.filter((s) => s.tool === 'Note')
        const pixels = marks.length ? await flatten(scan.pages[page], marks) : scan.pages[page]
        const h = notes.length ? 505 : 610
        d.sheet.image(await job.image(pixels), 38, d.y, 519, h)
        d.y += h + 16
        if (notes.length) d.title('Comments on page ' + (page + 1))
        notes.forEach((s, i) => d.line(i + 1 + '. ' + s.text))
      }
    }
  }
  if (opt.development && opt.mode === 'All confirmed stages') {
    if (history.some((a) => a.id !== x.id)) throw Error('Review linked IDs first.')

    const append = async (doc: ReturnType<typeof development>) => {
      const pdf = await PDFDocument.load(await renderPDF(p, doc))
      for (const page of await job.pdf.copyPages(pdf, pdf.getPageIndices())) job.pdf.addPage(page)
    }
    if (opt.development) await append(development(x, history))
  }
  return job.finish()
}
export async function staffPDF(p: Project, rows: Person[], all: Person[]) {
  if (!p.confirmed) throw Error('Confirm this event first.')
  const job = await PrintJob.create(p.preset),
    d = new Report(job, p.name, 'Staff only   /   Examiner report')
  d.next()
  for (const paper of p.preset.papers) {
    const a = rows.filter((x) => x.result.paper.id === paper.id)
    if (!a.length) continue
    d.title(paper.title + '   /   ' + a.length + ' results')
    d.tiles([
      ['Mean', fmt(mean(a.map((x) => x.result.score)))],
      ['Qualified', String(a.filter((x) => x.invited).length)],
      ['Later results', String(a.filter((x) => x.stages.length > 1).length)],
    ])
    topics(a.map((x) => x.stages[0])).forEach((t) => d.bar(t.name, t.value, undefined, t.n / a.length))
    for (const item of a[0].stages[0].items) {
      const i = item.i,
        answers = a.map((x) => x.stages[0].items[i])
      const wrong = new Map<string, number>()
      for (const y of answers) if (y.a && y.m !== y.q.right) wrong.set(y.a, (wrong.get(y.a) ?? 0) + 1)
      const top = [...wrong].sort((a, b) => b[1] - a[1])[0]
      d.line(
        'Q' +
          (i + 1) +
          ' · ' +
          item.tag.sub +
          ' · ' +
          pct((100 * answers.filter((x) => x.m === x.q.right).length) / a.length) +
          ' full · ' +
          answers.filter((x) => !x.a).length +
          ' blank' +
          (top ? ' · common non-full response ' + top[0] + ' (' + top[1] + ')' : '')
      )
    }
  }
  const rounds = p.progression?.rounds ?? []
  for (const r of rounds) {
    const ranked = standings(r),
      warnings = roundWarnings(
        r,
        rounds,
        rows.map((x) => x.result),
        p.confirmed
      )
    d.title(r.title + (r.confirmedAt && !warnings.length ? ' · confirmed' : ' · provisional'))
    d.line(
      ranked.length +
        ' marked · ' +
        r.entries.filter((e) => e.status === 'absent').length +
        ' absent · ' +
        r.entries.filter((e) => flags(r, e).length).length +
        ' flagged'
    )
    for (const [i, q] of r.questions.entries()) {
      const marks = ranked.map((x) => x.marks[i])
      const decisions = r.entries.map((e) => ({ e, m: r.proof?.books[e.scriptId]?.marks[i] }))
      d.line(
        'Q' +
          (i + 1) +
          ' · mean ' +
          fmt(mean(marks)) +
          ' / ' +
          q.right +
          ' · ' +
          marks.filter((x) => x === q.right).length +
          ' full · ' +
          marks.filter((x) => x === 0).length +
          ' zero' +
          (fixedRound ? ' · ' + marks.filter((x) => x >= 7).length + ' solved' : '') +
          ' · ' +
          decisions.filter(({ m }) => m?.second !== undefined && m.first !== m.second).length +
          ' disagreements',
        true
      )
      for (const { e, m } of decisions)
        if (m && (m.private || m.special || m.reason))
          d.line('#' + e.code + ' · ' + [m.private, m.special, m.reason].filter(Boolean).join(' / '))
    }
  }
  d.title('Event comparison')
  for (const id of new Set(all.map((x) => x.project))) {
    const a = all.filter((x) => x.project === id)
    d.line(
      a[0].season +
        ' · ' +
        a[0].event +
        ' · ' +
        a.length +
        ' results · ' +
        a.filter((x) => x.invited).length +
        ' qualifiers'
    )
  }
  return job.finish()
}
