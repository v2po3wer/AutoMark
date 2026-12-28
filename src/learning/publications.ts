import { fmt, mean, pct, timeline, topics, type Person } from './data'
import { collect, conversion, evaluate, paperGroups, series, stagesOf, trajectory } from './evidence'
import { programme } from './programme'

import type { Project } from '../core/types'
export type Block =
  | { kind: 'text' | 'heading' | 'page'; text: string }
  | { kind: 'chart'; rows: { label: string; value: number }[]; trend?: boolean }
  | { kind: 'table'; headers: string[]; rows: string[][] }
export type Publication = { title: string; subtitle: string; blocks: Block[]; public?: boolean }
function build(title: string, subtitle: string, pub = false) {
  const doc: Publication = { title, subtitle, blocks: [], public: pub }
  const add = (b: Block) => {
    doc.blocks.push(b)
  }
  return {
    doc,
    h: (text: string) => add({ kind: 'heading', text }),
    p: (text: string) => add({ kind: 'text', text }),
    page: (text: string) => add({ kind: 'page', text }),
    chart: (rows: { label: string; value: number }[], trend = false) => {
      if (rows.length) add({ kind: 'chart', rows, trend })
    },
    table: (headers: string[], rows: (number | string)[][]) => {
      if (rows.length) add({ kind: 'table', headers, rows: rows.map((r) => r.map(String)) })
    },
  }
}
export function topicGrids(seq: Person[]) {
  const groups = []
  for (let i = 0; i < seq.length; i += 5) {
    const events = seq.slice(i, i + 5)
    const sets = events.map((e) => new Map(topics(e.stages.slice(0, 1)).map((t) => [t.name, t])))
    const names = Array.from(new Set(sets.flatMap((a) => [...a.keys()]))).sort((a, b) => a.localeCompare(b))
    if (names.length)
      groups.push({
        headers: [
          'Topic',
          ...events.map(
            (e) =>
              e.season +
              (events.some((a) => a !== e && a.season === e.season) ? ' · ' + e.result.paper.title : '')
          ),
        ],
        rows: names.map((name) => [
          name,
          ...sets.map((set) => {
            const t = set.get(name)
            return t ? t.full + ' / ' + t.n : '—'
          }),
        ]),
      })
  }
  return groups
}
export function development(x: Person, seq: Person[]) {
  const { doc, h, p, page, table, chart } = build('Mathematical development', x.name + '   /   ' + x.season)
  const info = trajectory(seq)
  h('Progress across competitions')
  p(
    seq.length +
      ' recorded event' +
      (seq.length === 1 ? '' : 's') +
      '   ·   ' +
      seq.filter((a) => a.invited).length +
      (seq.filter((a) => a.invited).length === 1 ? ' qualification' : ' qualifications')
  )
  if (seq.length > 1) {
    h('Your percentile by year')
    chart(series(seq), true)
    p(
      'Your percentile shows the percentage of pupils you ranked level with or above on the same paper. The questions and the pupils taking part can change each year.'
    )
    if (info.enough)
      p(
        info.gain === 0
          ? 'Your first and latest percentiles are the same.'
          : 'Your latest percentile is ' +
              fmt(Math.abs(info.gain)) +
              (Math.abs(info.gain) === 1 ? ' point ' : ' points ') +
              (info.gain > 0 ? 'higher' : 'lower') +
              ' than your first.'
      )
  }
  table(
    ['Year', 'Paper or round', 'Marks', 'Rank', 'Award'],
    seq.flatMap((a) =>
      a.stages.map((s) => [
        a.season,
        s.title,
        fmt(s.mark) + ' / ' + fmt(s.max),
        s.rank + ' / ' + s.size,
        s.award || '—',
      ])
    )
  )
  h('Your marks as a percentage')
  chart(
    seq.flatMap((a) =>
      a.stages
        .filter((s) => s.max > 0)
        .map((s) => ({ label: a.season + ' · ' + s.title, value: (100 * s.mark) / s.max }))
    )
  )
  if (seq.length > 1) page('Which topics went well?')
  else h('Which topics went well?')
  const current = topics([x.stages[0]])
  if (current.length) {
    p(
      'The bars show how often you earned full marks on this year’s opening paper. One question tells you less than a whole set of questions.'
    )
    chart(current.map((t) => ({ label: t.name + ' (' + t.n + ')', value: (100 * t.full) / t.n })))
  }
  const grids = topicGrids(seq)
  if (!grids.length) p('See your score report for feedback on individual questions.')
  if (seq.length > 1 && grids.length) {
    h('Full marks by year')
    p(
      'Each entry shows how many questions you answered correctly out of those set. A dash means the topic did not appear in the recorded results.'
    )
    for (const g of grids) table(g.headers, g.rows)
  }
  if (info.strong) p('You placed in the top tenth in every recorded competition.')
  if (info.rising) p('Your latest percentile is at least 15 points above your first.')
  for (const t of info.latent) p('A strength worth developing further is ' + t + '.')
  const plan = programme(x)
  h('Three things to focus on')
  plan.goals.forEach((g, i) => p(i + 1 + '. ' + g))
  return doc
}
const percent = (group: Person[]) =>
  mean(group.filter((x) => x.stages[0].max > 0).map((x) => (100 * x.stages[0].mark) / x.stages[0].max))
export function annual(project: Project, rows: Person[], all: Person[], pub: boolean) {
  if (!project.confirmed || !rows.length)
    throw Error('Confirm the opening results before generating the annual report.')
  if (pub && rows.length < 10)
    throw Error('At least ten eligible competitors are needed for an anonymised report.')
  const { doc, h, p, page, table, chart } = build(
    'Annual competition report',
    pub ? 'Anonymised edition   /   Aggregate results' : project.name + '   /   Staff edition',
    pub
  )
  const papers = paperGroups(rows).map(([, g]) => g)
  const safe = (n: number) => !pub || n === 0 || n >= 5
  const show = (n: number) => (safe(n) ? String(n) : 'Withheld')
  const groupsOK = (g: Person[][]) => g.every((v) => safe(v.length))
  const stagesOK = rows.filter((x) => x.stages.length > 1)
  const participation = project.scripts.filter((s) => s.absent).length
  const c = conversion(rows)
  h('Executive summary')
  p(
    rows.length +
      ' competitors completed ' +
      papers.length +
      ' opening paper' +
      (papers.length === 1 ? '' : 's') +
      '. Mean attainment across pupils was ' +
      pct(percent(rows)) +
      ' of available marks.'
  )
  if (!pub)
    p(
      participation +
        ' recorded absences. ' +
        project.scripts.filter((s) => s.status === 'excluded' && !s.absent).length +
        ' other scripts were excluded.'
    )
  if (!pub || (safe(c.invited) && safe(rows.length - c.invited)))
    p(c.invited + ' qualified for a later round.')
  if (safe(stagesOK.length) && safe(rows.length - stagesOK.length))
    p(stagesOK.length + ' competitors have confirmed follow-on results.')
  if (pub)
    p(
      'Groups with fewer than five entries and breakdowns that could reveal small counts are withheld. Paper and group labels are anonymous. Only confirmed stages are included.'
    )
  if (groupsOK(papers)) {
    h('Participation and attainment')
    chart(
      papers.map((g, i) => ({ label: pub ? 'Paper ' + (i + 1) : g[0].result.paper.title, value: percent(g) }))
    )
    table(
      ['Paper', 'Entries', 'Mean marks', 'Median marks', 'Maximum'],
      papers.map((g, i) => {
        const m = g.map((x) => x.stages[0].mark).sort((a, b) => a - b)
        return [
          pub ? 'Paper ' + (i + 1) : g[0].result.paper.title,
          g.length,
          fmt(mean(m)),
          fmt((m[Math.floor(m.length / 2)] + m[Math.ceil(m.length / 2) - 1]) / 2),
          fmt(g[0].stages[0].max),
        ]
      })
    )
  }
  const awards = collect(rows, (x) => x.stages[0].award || 'No award').sort(
    (a, b) => b[1].length - a[1].length
  )
  h('Award distribution')
  const label = (t: string, i: number) =>
    pub &&
    !/^(Platinum( #1)?|Gold|Silver|Bronze|Participation|No award|Merit|Distinction|Special Prize)$/.test(t)
      ? 'Band ' + (i + 1)
      : t
  const other = awards.filter(([, g]) => !safe(g.length)).reduce((s, [, g]) => s + g.length, 0)
  const safeAwards = awards
    .filter(([, g]) => safe(g.length))
    .map(([t, g], i) => [label(t, i), g.length, pct((g.length * 100) / rows.length)])
  if (other && other < 5) p('The breakdown is withheld to protect small award groups.')
  else
    table(
      ['Certificate', 'Recipients', 'Share'],
      [...safeAwards, ...(other ? [['Other bands', other, pct((other * 100) / rows.length)]] : [])]
    )
  const model = timeline(all)
  const returning = rows.filter((x) => x.id && (model.get(x.id)?.length ?? 0) > 1)
  page('Progress and follow-on rounds')
  if (safe(returning.length) && returning.length && safe(rows.length - returning.length)) {
    const scores = returning.map((x) => trajectory(model.get(x.id)!)).filter((t) => t.enough)
    p(
      returning.length +
        ' pupils have linked earlier results. Percentiles compare within-paper standing. Cohorts and question difficulty vary.'
    )
    if (scores.length && safe(scores.length))
      p(
        'Mean change across ' +
          scores.length +
          ' comparable histories was ' +
          fmt(mean(scores.map((t) => t.gain))) +
          ' percentile points.'
      )
    if (!pub) {
      const list = returning
        .map((x) => [x.name, trajectory(model.get(x.id)!).flags.join(', ')])
        .filter((r) => r[1])
      table(['Pupil', 'Evidence for staff review'], list)
    }
  } else
    p(
      pub
        ? 'Linked progress is unavailable at this reporting threshold.'
        : 'Link earlier confirmed events to measure changes in pupil performance.'
    )
  const years = collect(all, (x) => x.project).sort((a, b) =>
    a[1][0].season.localeCompare(b[1][0].season, 'en', { numeric: true })
  )
  if (years.length > 1) {
    h('Historical comparison')
    chart(
      years
        .filter(([, g]) => safe(g.length))
        .map(([, g], i) => ({ label: pub ? 'Event ' + (i + 1) : g[0].season, value: percent(g) }))
    )
    table(
      ['Event', 'Entries', 'Mean score', 'Qualified'],
      years
        .filter(([, g]) => safe(g.length))
        .map(([, g], i) => {
          const n = g.filter((x) => x.invited).length
          return [
            pub ? 'Event ' + (i + 1) : g[0].season + ' · ' + g[0].event,
            g.length,
            pct(percent(g)),
            safe(g.length - n) ? show(n) : 'Withheld',
          ]
        })
    )
  }
  h('From qualification to a confirmed result')
  if (!pub || (safe(c.sat) && safe(c.invited - c.sat) && safe(rows.length - c.invited)))
    p(
      c.sat +
        ' of ' +
        c.invited +
        ' invited pupils have a confirmed later result (' +
        pct(c.rate) +
        '). Mean score across their later entries was ' +
        pct(c.score) +
        '.'
    )
  else p('The conversion breakdown is withheld for small groups.')
  p('Only confirmed follow-on results count. Missing results may still be awaiting marking.')
  const later = collect(
    rows.flatMap((x) => x.stages.slice(1)),
    (s) => s.round!.id
  )
  for (const [, g] of later)
    if (safe(g.length) && safe(rows.length - g.length)) {
      const title = pub ? 'Follow-on round ' + (later.findIndex((t) => t[1] === g) + 1) : g[0].title
      h(title)
      p(
        g.length +
          ' results. Mean ' +
          fmt(mean(g.map((s) => s.mark))) +
          ' out of ' +
          fmt(g[0].max) +
          '.' +
          (g[0].solves === undefined
            ? ''
            : ' Average number of problems solved was ' + fmt(mean(g.map((s) => s.solves ?? 0))) + '.')
      )
      const bands = collect(g, (s) => s.award || 'No award')
      if (bands.every((t) => safe(t[1].length)))
        table(
          ['Award', 'Count'],
          bands.map(([a, t], i) => [label(a, i), t.length])
        )
    }
  let checks = 0,
    hard = 0,
    low = 0
  for (const [j, g] of papers.entries()) {
    if (!groupsOK(papers)) break
    page(pub ? 'Paper ' + (j + 1) : g[0].result.paper.title)
    const fields = g[0].result.paper.fields.filter(
      (f) => f.role === 'other' && /house|set|group|form|class/i.test(f.label)
    )
    for (const f of fields) {
      const split = collect(g, (x) => x.result.script.fields[f.id] || 'Unrecorded')
      h(pub ? (/house/i.test(f.label) ? 'House results' : 'Teaching groups') : f.label)
      if (!groupsOK(split.map((v) => v[1]))) p('Group breakdown withheld.')
      else
        table(
          ['Group', 'Pupils', 'Mean score', 'Mean percentile'],
          split.map(([name, t], i) => [
            pub ? 'Group ' + (i + 1) : name,
            t.length,
            pct(percent(t)),
            fmt(mean(t.map((x) => x.result.percentile))),
          ])
        )
    }
    for (const [, group] of stagesOf(g)) {
      if (!safe(group.length) || (pub && group[0].round && !safe(g.length - group.length))) continue
      const s = group[0],
        name = pub ? (s.round ? 'Follow-on' : 'Opening') : s.title
      const code = s.round ? 'r_' + s.round.id : 'p_' + g[0].result.paper.id
      const a = evaluate(group, project.learning?.estimates?.[code + '_' + g[0].result.paper.id])
      h(name + '   /   Question analysis')
      p(
        a.n +
          ' scripts and ' +
          a.k +
          ' scored questions. Cronbach’s alpha ' +
          (Number.isFinite(a.alpha) ? a.alpha.toFixed(2) : 'unavailable') +
          '. ' +
          (a.n < 20 ? 'Small sample. Treat estimates as exploratory.' : '')
      )
      const flagged = a.items.filter((t) => t.alerts.length)
      checks += flagged.length
      hard += a.items.filter((t) => t.alerts.includes('Harder than expected')).length
      if (a.alpha < 0.7) low++
      table(
        ['Question', pub ? 'Stage' : 'Topic', 'Credit', 'Upper - lower', 'Item-rest r'],
        a.items.map((t) => [
          'Q' + (t.i + 1),
          pub ? (s.round ? 'Later' : 'Opening') : t.q.tag.topic,
          pct(t.facility),
          Number.isFinite(t.discrimination) ? t.discrimination.toFixed(2) : '—',
          Number.isFinite(t.relation.r) ? t.relation.r.toFixed(2) : '—',
        ])
      )
      if (flagged.length)
        p(
          'Review ' + flagged.map((t) => 'Q' + (t.i + 1) + ' (' + t.alerts.join(', ') + ')').join(' · ') + '.'
        )
      if (!pub) p('Suggested order by observed credit, easiest first   ' + a.order.join(', ') + '.')
    }
  }
  if (!pub) {
    h('Topics to revisit')
    const groups = topics(rows.map((x) => x.stages[0])).filter((t) => t.n >= 5)
    if (groups.length) {
      const weak = [...groups].sort((a, b) => a.full / a.n - b.full / b.n)
      chart(weak.slice(0, 8).map((g) => ({ label: g.name, value: (100 * g.full) / g.n })))
      p(
        'Full-credit rates by topic. Start with ' +
          weak[0].name +
          ' when planning a revision session. Check the number and difficulty of the questions first.'
      )
    } else p('Tag the questions to build a topic comparison.')
  }
  page('Recommendations for next year')
  p(
    checks
      ? checks +
          ' question reviews are suggested across all reported stages. Check answer keys and clarity before changing difficulty.'
      : 'No question crossed a review threshold in the available groups. Ask a second setter to check coverage.'
  )
  if (hard)
    p(
      hard +
        ' items returned at least 20 percentage points less credit than expected. Trial these questions with a similar group and revisit the time allowance.'
    )
  if (low)
    p(
      low +
        ' stages had internal consistency below 0.70. Check whether those questions intentionally assess different skills.'
    )
  if (!pub && c.invited > c.sat)
    p(
      'Check attendance and outstanding marks for the ' +
        (c.invited - c.sat) +
        ' invitees without confirmed follow-on results.'
    )
  p(
    'Retain a mix of accessible and stretching questions. Use the group comparisons to choose topics for practice. Group differences alone cannot establish causes.'
  )
  h('How to read the figures')
  p(
    'Credit averages each non-negative item mark as a percentage of its maximum. Separation compares the upper and lower 27% by remaining marks, keeping ties together. Item-rest r correlates the item with the remaining raw score. Voided questions are omitted.'
  )
  p(
    'Alpha estimates internal consistency on raw item marks. A dash indicates insufficient variation or data. These statistics are descriptive and do not change marks, invitations or awards.'
  )
  return doc
}
