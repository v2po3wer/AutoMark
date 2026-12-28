import { csv } from '../core/io'
import type { Preset, Project, Result, Rule } from '../core/types'
import { numberText, total } from '../core/scoring'
import { houseSettings, standings } from '../houses/standings'
import { mergeValues, yearText } from '../print/design'
import { canUseRegister, usesList, type Block, type Layout, type ListBlock, type StudioKind } from './model'

export type Values = Record<string, string>
export type RecordRow = { id: string; label: string; values: Values; accent?: string; missingName?: boolean }
export type Selection = {
  source: 'results' | 'roster'
  paper: string
  rule: string
  group: string
  order: 'name' | 'surname' | 'rank' | 'code' | 'award' | 'paper'
  query: string
  dividers: boolean
}
export type Packet = { group: string; rows: RecordRow[] }
export type DataSet = { packets: Packet[]; messages: string[]; count: number; roster: boolean }
export const initialSelection = (kind: StudioKind, project: Project): Selection => ({
  source: canUseRegister(kind) && project.roster.length ? 'roster' : 'results',
  paper: '',
  rule: '',
  group: usesList(kind) && !['houses', 'staff'].includes(kind) ? 'paper' : '',
  order: kind === 'order' ? 'award' : canUseRegister(kind) ? 'surname' : 'rank',
  query: '',
  dividers: false,
})
export const isAggregate = (kind: StudioKind) => kind === 'staff' || kind === 'houses'
export const known = (values: Values, key: string) => (Object.hasOwn(values, key) ? values[key] : '')
export const groupNames: Values = {
  paper: 'Paper',
  year: 'Year',
  award: 'Award',
  round: 'Invitation',
}
const meta: Values = {
  competition: 'Competition',
  season: 'Season',
  organisation: 'Organisation',
}
const general: Values = {
  name: 'Full name',
  code: 'Candidate code',
  paper: 'Paper code',
  title: 'Paper title',
  year: 'Year group',
}
const marks: Values = {
  score: 'Score',
  maximum: 'Maximum',
  rank: 'Rank',
  cohort: 'Cohort size',
  percentile: 'Percentile',
  award: 'Award',
  rounds: 'All invitations',
}
const invite: Values = {
  round: 'Invitation',
  details: 'Round details',
  date: 'Date',
  time: 'Time',
  venue: 'Venue',
  replyTo: 'Reply contact',
  replyBy: 'Reply deadline',
}
const signers: Values = {
  date: 'Certificate date',
  signer: 'First signatory',
  role2: 'Second signatory',
}
const pages: Values = {
  group: 'Packet name',
  count: 'Packet size',
  entryCount: 'Entry count',
  page: 'Page',
  pages: 'Page count',
}
const stats: Values = {
  count: 'Scored scripts',
  mean: 'Mean',
  median: 'Median',
  low: 'Lowest score',
  high: 'Highest score',
}
const house: Values = {
  rank: 'Place',
  house: 'House',
  points: 'House points',
  count: 'Entries',
  counted: 'Scores counted',
}
const other = (preset: Preset) =>
  Object.fromEntries(
    preset.papers.flatMap((p) =>
      p.fields
        .filter((f) => f.role === 'other' && !/[{}\r\n]/.test(f.label))
        .map((f) => ['field.' + f.label, f.label])
    )
  )
export function tokensFor(kind: StudioKind, preset: Preset, roster: boolean, table = false): Values {
  if (usesList(kind) && !table) return { ...meta, ...pages }
  if (kind === 'staff')
    return { ...stats, paper: 'Paper code', year: 'Year group', title: 'Paper title', maximum: 'Maximum' }
  if (kind === 'houses') return house
  if (table)
    return {
      ...general,
      ...(roster ? {} : marks),
      ...other(preset),
      seat: 'Sequence number',
      tick: 'Checkbox',
      empty: 'Write-in space',
    }
  return {
    ...meta,
    ...general,
    ...(roster ? {} : marks),
    ...other(preset),
    ...signers,
    ...(kind === 'invitation' ? invite : {}),
  }
}
export function groupingFields(kind: StudioKind, preset: Preset, roster: boolean) {
  if (isAggregate(kind)) return {}
  const fields: Values = { year: 'Year', paper: 'Paper', ...other(preset) }
  for (const key of Object.keys(fields))
    if (key.startsWith('field.')) fields['year.' + key] = 'Year and ' + fields[key]
  if (!roster) fields.award = 'Award'
  if (kind === 'invitation') fields.round = 'Invitation'
  return fields
}
export const metadata = (p: Preset): Values => ({
  competition: p.name,
  season: p.season,
  organisation: p.organisation,
  logo: p.logo ? 'yes' : '',
  date: p.designs.certificate.date,
  signer: p.designs.certificate.signers[0].name || p.designs.certificate.signers[0].role,
  role2: p.designs.certificate.signers[1].name || p.designs.certificate.signers[1].role,
})
export function resultRow(p: Preset, r: Result, invite?: Rule): RecordRow {
  const field = r.paper.fields.find((f) => f.role === 'name')
  return {
    id: r.script.id + (invite ? '/' + invite.id : ''),
    label: r.student + ' · ' + r.paper.code + (invite ? ' · ' + invite.label : ''),
    values: {
      ...metadata(p),
      ...mergeValues(p, r, invite),
      rounds: r.invites.map((a) => a.label).join(', '),
    },
    accent: invite?.color ?? r.certificate?.color,
    missingName: !(field && r.script.fields[field.id]?.trim()) && !r.script.registerName?.trim(),
  }
}
const key = (s: string) => s.normalize('NFC').trim().toLocaleLowerCase('en-GB').replace(/\s+/g, ' ')
const compare = new Intl.Collator('en-GB', { sensitivity: 'base', numeric: true })
const ordered = (a: string, b: string) => Number(!a) - Number(!b) || compare.compare(a, b)
export function tableCapacity(b: ListBlock) {
  return Math.max(1, Math.floor((b.h + 0.0001) / b.rowHeight) - 1)
}
export function listInfo(preset: Preset, packet: Packet, start: number, limit: number): Values {
  return {
    ...metadata(preset),
    group: packet.group,
    count: String(packet.rows.length),
    entryCount: packet.rows.length + (packet.rows.length === 1 ? ' entry' : ' entries'),
    page: String(Math.floor(start / limit) + 1),
    pages: String(Math.ceil(packet.rows.length / limit)),
  }
}
export function shown(b: Block, values: Values) {
  if (!b.when) return true
  const { token, op, value } = b.when
  const data = known(values, token)
  if (op === 'missing') return !data.trim()
  if (op === 'exists') return !!data.trim()
  return op === 'is' ? key(data) === key(value) : key(data) !== key(value)
}

function aggregate(
  kind: StudioKind,
  project: Project,
  results: Result[],
  paper: string,
  messages: string[]
): RecordRow[] {
  const preset = project.preset
  if (kind === 'houses') {
    const { rows, missing, skipped } = standings(results, houseSettings(preset, project.houseSettings), paper)
    if (missing.length || skipped)
      messages.push(
        'Check house settings. ' +
          (missing.length + skipped) +
          ' entries do not contribute to these standings.'
      )
    return rows.map((r, i) => ({
      id: 'house-' + i,
      label: r.house,
      values: {
        rank: String(r.rank),
        house: r.house,
        count: String(r.entries),
        counted: String(r.counted),
        points: numberText(r.points),
      },
    }))
  }
  const byId = new Map<string, number[]>()
  for (const r of results) {
    const arr = byId.get(r.paper.id) ?? []
    arr.push(r.score)
    byId.set(r.paper.id, arr)
  }
  return preset.papers.flatMap((p) => {
    const seq = byId.get(p.id)
    if (!seq?.length || (paper && paper !== p.id)) return []
    seq.sort((a, b) => a - b)
    const n = seq.length
    return [
      {
        id: p.id,
        label: p.code,
        values: {
          paper: p.code,
          title: p.title,
          year: yearText(p.year),
          count: String(n),
          mean: numberText(total(seq) / n),
          median: numberText((seq[(n - 1) >> 1] + seq[n >> 1]) / 2),
          low: numberText(seq[0]),
          high: numberText(seq[n - 1]),
          maximum: numberText(results.find((r) => r.paper.id === p.id)!.maximum),
        },
      },
    ]
  })
}

/** Entry order and award eligibility come from the final result set. Extra
 * names are only admitted for non-result templates using the register. */
export function dataFor(
  layout: Pick<Layout, 'kind'>,
  project: Project,
  results: Result[],
  selection: Selection
): DataSet {
  const { kind } = layout,
    p = project.preset
  const messages: string[] = []
  const roster = canUseRegister(kind) && selection.source === 'roster'
  const source = results.filter((r) => r.script.status === 'ready' || r.script.status === 'reviewed')
  if (isAggregate(kind)) {
    const rows = aggregate(kind, project, source, selection.paper, messages)
    return {
      roster: false,
      count: rows.length,
      messages,
      packets: rows.length
        ? [{ group: p.papers.find((t) => t.id === selection.paper)?.title || 'All papers', rows }]
        : [],
    }
  }
  const query = key(selection.query)
  const rows: RecordRow[] = []
  const push = (row: RecordRow) => {
    if (
      !query ||
      key(
        [
          row.label,
          row.values.code,
          ...Object.keys(row.values)
            .filter((f) => f.startsWith('field.'))
            .map((f) => row.values[f]),
        ].join(' ')
      ).includes(query)
    )
      rows.push(row)
  }
  const paper = selection.paper
  if (roster) {
    const papers = new Map(p.papers.map((t) => [t.id, t]))
    for (const entry of project.roster) {
      if (paper && paper !== entry.paperId) continue
      const sheet = papers.get(entry.paperId)
      if (!sheet) continue
      const extras = Object.fromEntries(
        sheet.fields
          .filter((f) => f.role === 'other')
          .map((f) => ['field.' + f.label, entry.fields[f.id] ?? ''])
      )
      push({
        id: 'roster-' + entry.code,
        label: entry.name + ' · ' + sheet.code,
        missingName: !entry.name.trim(),
        values: {
          ...metadata(p),
          name: entry.name,
          code: entry.code,
          paper: sheet.code,
          year: yearText(sheet.year),
          title: sheet.title,
          ...extras,
        },
      })
    }
  } else {
    for (const r of source) {
      if (paper && paper !== r.paper.id) continue
      if (kind === 'invitation') {
        for (const iv of r.invites) if (!selection.rule || iv.id === selection.rule) push(resultRow(p, r, iv))
        continue
      }
      if ((kind === 'certificate' || kind === 'order') && !r.certificate) continue
      if (selection.rule && r.certificate?.id !== selection.rule) continue
      push(resultRow(p, r))
    }
  }
  const order = selection.order
  const weight = new Map(p.awards.map((rule, i) => [rule.label, i]))
  const byPaper = new Map(p.papers.map((v, i) => [v.code, i]))
  const surname = (s: string) => s.trim().split(/\s+/).at(-1) ?? ''
  const groups = new Map<string, Packet>()
  for (const r of rows) {
    const field = selection.group.startsWith('year.') ? selection.group.slice(5) : selection.group
    const base = known(r.values, field).trim()
    const value = base && field !== selection.group ? (r.values.year || r.values.paper) + ' · ' + base : base
    const groupKey = key(value)
    const title = selection.group ? 'Unknown group' : 'All candidates'
    if (!groups.has(groupKey)) groups.set(groupKey, { group: value || title, rows: [] })
    groups.get(groupKey)!.rows.push(r)
  }
  const packets = [...groups.values()]
  if (selection.group && groups.has(''))
    messages.push('Some candidates have no value for this grouping field. They will form a separate packet.')
  packets.sort((a, b) => ordered(a.group, b.group))
  for (const packet of packets) {
    packet.rows.sort(({ values: a }, { values: b }) => {
      if (order === 'rank') return 0 // Rank order already includes all tie-breaks and papers.
      const byName = ordered(a.name, b.name)
      if (order === 'code') return ordered(a.code, b.code) || byName
      if (order === 'surname') return ordered(surname(a.name), surname(b.name)) || byName
      if (order === 'award') return (weight.get(a.award) ?? 1e6) - (weight.get(b.award) ?? 1e6)
      if (order === 'paper') return (byPaper.get(a.paper) ?? 1e6) - (byPaper.get(b.paper) ?? 1e6) || byName
      return byName
    })
    packet.rows.forEach((r, i) => {
      r.values.seat = String(i + 1)
    })
  }
  return { roster, packets, messages, count: rows.length }
}

export function manifestCSV(dataset: DataSet, kind: StudioKind) {
  if (isAggregate(kind)) throw new Error('Use the analysis export for group reports.')
  return csv([
    [
      'Packet',
      'Order',
      'Paper',
      'Candidate',
      'Code',
      ...(kind === 'invitation' ? ['Round'] : []),
      'Packed',
      'Issued',
    ],
    ...dataset.packets.flatMap((p) =>
      p.rows.map(({ values: v }, i) => [
        p.group,
        i + 1,
        v.paper,
        v.name,
        v.code,
        ...(kind === 'invitation' ? [v.round] : []),
        '',
        '',
      ])
    ),
  ])
}

/** Safe design preview for a new competition. No fictional entry enters the print queue. */
export function examples(preset: Preset, kind: StudioKind): Packet {
  const names = [
    'Alex Morgan',
    'Alia James',
    'Daniel Byrne',
    'Jo Bennett',
    'Devon Li',
    'Zara Patel',
    'Ade Taylor',
    'Simone Brown',
    'Eden Roberts',
  ]
  const rows = names.map((name, i) => {
    const values: Values = {
      ...metadata(preset),
      name,
      paper: 'P1',
      title: 'Open competition',
      year: 'Year 8',
      code: String(5001 + i),
      seat: String(i + 1),
      organisation: preset.organisation || 'Example school',
      award: i < 3 ? 'Gold award' : 'Silver award',
      score: String(89 - i * 2),
      rank: String(i + 1),
      cohort: '110',
      maximum: '100',
      percentile: '92.1',
      rounds: 'Final round',
      round: 'Final round',
      date: '14 May',
      venue: 'Assembly Hall',
      time: '10 am',
      details: 'Bring a pencil and a ruler. Please arrive ten minutes before the start.',
      replyTo: 'the competition office',
      replyBy: '1 May',
      signer: 'Competition organiser',
      role2: 'Head of department',
      mean: '56.4',
      median: '59',
      low: '12',
      high: '98',
      count: '110',
      counted: '110',
      house: ['Cedar', 'Maple', 'Oak', 'Willow'][i % 4],
      points: String(358 - i * 23),
    }
    for (const key in other(preset)) values[key] = 'A'
    return { id: 'example-' + i, label: name, values }
  })
  return { group: 'Example group', rows: rows.slice(0, kind === 'staff' ? 1 : kind === 'houses' ? 4 : 9) }
}
