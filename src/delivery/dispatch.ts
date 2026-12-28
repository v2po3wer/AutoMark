import { csv } from '../core/io'
import { contactLabels, type Directory } from './directory'
import { documentCount, emailProblems, mailFor, validMailbox } from '../core/mail'
import type { Preset, Result, RosterEntry } from '../core/types'
import { getPrintWarnings, type Kind } from '../print/design'

const compare = new Intl.Collator('en-GB', { numeric: true, sensitivity: 'base' })
const groupLabels =
  /^(form( group| letter)?|tutor group|class|set|maths? set|teaching set|group|year( group)?|house|team|school|organisation|organization|teacher|class teacher|tutor|form tutor)$/i
const key = (s: string) => s.normalize().trim().replace(/\s+/g, ' ').toLowerCase()

// A paper can have different field IDs for the same school group. Only offer
// recognised grouping fields, never arbitrary pupil information or addresses.
export function groupOptions(preset: Preset) {
  const groups = new Map<string, string>()
  for (const paper of preset.papers) {
    for (const field of paper.fields) {
      const label = field.label.trim()
      if (field.role === 'other' && groupLabels.test(label)) groups.set(key(label), label)
    }
  }
  return groups
}
export const specialOrders = new Map([
  ['surname', 'Surname across all papers'],
  ['year-form', 'Year, form, surname'],
  ['teacher-class', 'Teacher, class, surname'],
  ['school-year', 'School, year, surname'],
  ['house-award', 'House, award, rank'],
  ['presentation', 'Award, paper, rank'],
])
export function sectionHeading(order: string) {
  return new Map([
    ['year-form', 'Year / form'],
    ['teacher-class', 'Teacher / class'],
    ['school-year', 'School / year'],
    ['house-award', 'House'],
  ]).get(order)
}

function valueFor(row: Result, test: RegExp) {
  const f = row.paper.fields.find((f) => f.role === 'other' && test.test(f.label.trim()))
  return f ? row.script.fields[f.id]?.trim() || '' : ''
}
function year(row: Result) {
  const v = valueFor(row, /^year( group)?$/i) || row.paper.year.trim()
  return /^\d+$/.test(v) ? 'Year ' + v : v
}
function form(row: Result, preferClass = false) {
  const tutor = valueFor(row, /^(form( group| letter)?|tutor group)$/i)
  const teaching = valueFor(row, /^(class|teaching set|maths? set|set)$/i)
  return (preferClass ? teaching || tutor : tutor || teaching) || valueFor(row, /^group$/i)
}
function groupParts(row: Result, order: string): string[] {
  switch (order) {
    case 'year-form':
      return [year(row), form(row)]
    case 'teacher-class':
      return [valueFor(row, /^(teacher|class teacher|tutor|form tutor)$/i), form(row, true)]
    case 'school-year':
      return [valueFor(row, /^(school|organisation|organization)$/i), year(row)]
    case 'house-award':
      return [valueFor(row, /^(house|team)$/i)]
    case 'name':
    case 'surname':
    case 'presentation':
      return []
    case 'rank':
    case 'paper-name':
      return [row.paper.code]
  }
  const v = schoolGroup(row, order)
  return [v]
}
export function schoolGroup(row: Result, order: string) {
  if (specialOrders.has(order)) {
    const parts = groupParts(row, order)
    return parts.some(Boolean) ? parts.map((s) => s || 'Unassigned').join(' / ') : ''
  }

  const field = row.paper.fields.find(
    (f) => f.role === 'other' && groupLabels.test(f.label.trim()) && key(f.label) === order
  )
  return field ? row.script.fields[field.id]?.trim() || '' : ''
}

function surname(row: Result) {
  const name = row.student.trim()
  return name.includes(',') ? name.split(',')[0].trim() : name.split(/\s+/).at(-1) || ''
}
function comparePart(x: string, y: string) {
  return Number(!x) - Number(!y) || compare.compare(x, y) || key(x).localeCompare(key(y), 'en-GB')
}

export function sections(rows: readonly Result[], order: string) {
  const list: { key: string; label: string; start: number; count: number }[] = []
  for (const [i, r] of rows.entries()) {
    const fields = groupParts(r, order)
    const groupKey = JSON.stringify(fields.map(key))
    const previous = list.at(-1)
    if (previous && previous.key === groupKey) previous.count++
    else
      list.push({
        key: groupKey,
        label: fields.length ? fields.map((v) => staffLabel(v || 'Unassigned')).join(' / ') : 'All packets',
        start: i,
        count: 1,
      })
  }
  return list
}

type Selection = {
  paper: string
  group: string
  search: string
  kinds: Kind[]
  omit: Set<string>
  order: string
  awardOrder?: string[]
}

// rankProject already puts tied pupils in the correct order. Only sort a
// filtered copy, and use that same copy for preview, PDF, ZIP and checklist.
export function packets(
  results: Result[],
  { paper, group, search, kinds, omit, order, awardOrder = [] }: Selection
) {
  const query = key(search)
  const rows = results.filter(
    (r) =>
      (!paper || r.paper.id === paper) &&
      (!group || r.certificate?.id === group || r.invites.some((t) => t.id === group)) &&
      (!query ||
        key(
          [r.student, r.script.studentCode, r.script.email, ...Object.values(r.script.fields)].join(' ')
        ).includes(query))
  )
  const applicable = rows.filter((r) => documentCount(r, kinds) > 0)
  const byName = (a: Result, b: Result) => compare.compare(a.student, b.student)
  if (order === 'paper-name') {
    const papers = new Map([...new Set(results.map((r) => r.paper.id))].map((id, i) => [id, i]))
    applicable.sort((a, b) => papers.get(a.paper.id)! - papers.get(b.paper.id)! || byName(a, b))
  } else if (order === 'name') applicable.sort(byName)
  else if (specialOrders.has(order)) {
    const awards = new Map(
      [...new Set([...awardOrder, ...results.flatMap((r) => (r.certificate ? [r.certificate.id] : []))])].map(
        (a, i) => [a, i]
      )
    )
    const byPaper = new Map([...new Set(results.map((r) => r.paper.id))].map((id, i) => [id, i]))
    const pos = (row: Result) =>
      row.certificate ? (awards.get(row.certificate.id) ?? awards.size) : awards.size
    const groupSort = new Map(applicable.map((row) => [row, groupParts(row, order)]))
    applicable.sort((a, b) => {
      const left = groupSort.get(a)!,
        right = groupSort.get(b)!
      for (let i = 0; i < left.length; i++) {
        const delta = comparePart(left[i], right[i])
        if (delta) return delta
      }
      if (order === 'house-award' || order === 'presentation') {
        return (
          pos(a) - pos(b) ||
          (order === 'presentation' ? byPaper.get(a.paper.id)! - byPaper.get(b.paper.id)! : 0) ||
          a.rank - b.rank
        )
      }
      return comparePart(surname(a), surname(b)) || byName(a, b)
    })
  } else if (order !== 'rank') {
    const values = new Map(applicable.map((r) => [r, schoolGroup(r, order)]))
    applicable.sort((a, b) => {
      const x = values.get(a)!,
        y = values.get(b)!
      return comparePart(x, y) || byName(a, b)
    })
  }
  const chosen = applicable.filter((row) => !omit.has(row.script.id))
  const empty = !kinds.length
    ? 'documents'
    : !rows.length
      ? 'filters'
      : !applicable.length
        ? 'ineligible'
        : !chosen.length
          ? 'omitted'
          : ''
  const counts = { report: 0, script: 0, certificate: 0, invitation: 0 }
  // Inactive buttons show what would be added if the teacher enables them.
  for (const row of rows) {
    if (omit.has(row.script.id)) continue
    for (const kind of Object.keys(counts) as Kind[]) counts[kind] += documentCount(row, [kind])
  }
  const total = chosen.reduce((n, r) => n + documentCount(r, kinds), 0)
  return { rows, applicable, chosen, counts, total, empty } as const
}

export function packetContents(row: Result, kinds: Kind[]) {
  return [...new Set(kinds)]
    .flatMap((kind) => {
      switch (kind) {
        case 'report':
          return ['Score report']
        case 'script':
          return ['Marked script']
        case 'certificate':
          return row.certificate ? [row.certificate.label] : []
        case 'invitation':
          return row.invites.map((r) => r.label)
      }
    })
    .join(' · ')
}

function nameKey(row: Result) {
  const field = row.paper.fields.find((f) => f.role === 'name')
  return key((field && row.script.fields[field.id]?.trim()) || row.script.registerName || '')
}
export type PupilCheck = {
  row: Result
  identity: string
  address: string
}

// Registers can include pupils who have no scored script. A register address
// is safe to reuse only for the matching pupil code and paper. Null denotes a
// mailbox shared by several register entries.
function registerOwners(preset: Preset, roster: RosterEntry[]) {
  const owners = new Map<string, RosterEntry | null>()
  const fields = new Map(
    preset.papers.map((paper) => [paper.id, paper.fields.find((f) => f.role === 'email')?.id])
  )
  for (const person of roster) {
    const field = fields.get(person.paperId)
    for (const raw of [person.email, field && person.fields[field]]) {
      const email = raw?.trim().toLowerCase()
      if (!email) continue
      const owner = owners.get(email)
      if (owner !== person) owners.set(email, owner === undefined ? person : null)
    }
  }
  return owners
}

export function releaseChecks(
  preset: Preset,
  chosen: Result[],
  cohort: Result[],
  kinds: Kind[],
  email: boolean,
  roster: RosterEntry[] = [],
  contacts?: Directory
) {
  const names = new Map<string, number>()
  for (const row of chosen) {
    const name = nameKey(row)
    if (name) names.set(name, (names.get(name) || 0) + 1)
  }
  // An unselected pupil with the same address still poses a privacy risk.
  const problems: ReturnType<typeof emailProblems> = []
  const addresses = new Map(
    (email ? emailProblems(chosen, cohort) : []).map(({ row, issue }) => [row.script.id, issue])
  )
  const checked = contacts && chosen.every((r) => contacts.get(r.script.id)?.row === r)
  const owners = email && !checked && roster.length ? registerOwners(preset, roster) : undefined
  const checks = new Map<string, PupilCheck>()
  let invalid = 0
  for (const row of chosen) {
    const name = nameKey(row)
    const identity = !name ? 'Missing name' : (names.get(name) || 0) > 1 ? 'Shared name' : ''
    const recipient = row.script.email.trim()
    let address = addresses.get(row.script.id) || ''
    const owner = owners?.get(recipient.toLowerCase())
    if (
      !address &&
      owner !== undefined &&
      (!owner || owner.paperId !== row.paper.id || owner.code !== row.script.studentCode)
    )
      address = 'Repeated address'
    const contact = email && contacts?.get(row.script.id)
    if (contact && contact.state !== 'usable') address = contactLabels[contact.state]
    if (email && !recipient) address = 'Missing address'
    else if (email && !validMailbox(recipient)) {
      address = 'Invalid address'
      invalid++
    }
    if (address) problems.push({ row, issue: address })
    if (identity || address) checks.set(row.script.id, { row, identity, address })
  }
  const warnings = getPrintWarnings(preset, kinds, chosen)
  return { checks, warnings, invalid, problems }
}

// Validate every merge, even if the currently previewed pupil has all the
// template fields and a different paper does not.
export function messageErrors(preset: Preset, chosen: Result[], subject: string, body: string) {
  const errors = new Map<string, string>()
  for (const row of chosen) {
    try {
      mailFor(preset, row, subject, body)
    } catch (error) {
      errors.set(row.script.id, error instanceof Error ? error.message : String(error))
    }
  }
  return errors
}

export function wasAccepted(sent: Record<string, string>, id: string) {
  return Object.hasOwn(sent, id) && !!sent[id]
}

// Drafts contain every selected pupil. Direct retries validate only their
// pending subset, retaining cross-cohort address checks from releaseChecks.
export function pendingMessages(
  chosen: Result[],
  issues: ReturnType<typeof emailProblems>,
  errors: Map<string, string>,
  sent: Record<string, string>,
  resend: boolean
) {
  const pending = (row: Result) => resend || !wasAccepted(sent, row.script.id)
  const live = chosen.filter(pending)
  return {
    live,
    skipped: chosen.length - live.length,
    problems: issues.filter(({ row }) => pending(row)),
    liveError: live.some((row) => errors.has(row.script.id)),
  }
}

const headings: Record<Kind, string> = {
  report: 'Reports',
  script: 'Marked scripts',
  certificate: 'Certificates',
  invitation: 'Invitations',
}

// Keep contact details, awards, ranks and scores out of the staff tick sheet.
// CSV handles neutralising spreadsheet formulas in names and group labels.
export const staffLabel = (label: string) => label.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[address omitted]')

export function checklistCSV(
  chosen: Result[],
  kinds: Kind[],
  groupLabel: string | undefined,
  checks: Map<string, PupilCheck>,
  sent?: Record<string, string>,
  order?: string
) {
  const distinct = [...new Set(kinds)]
  return csv([
    [
      'Packet',
      'Paper',
      ...(groupLabel ? [groupLabel] : []),
      'Pupil',
      'Script ref',
      ...distinct.map((k) => headings[k]),
      'Total documents',
      'Checks',
      ...(sent ? ['Already accepted'] : []),
      'Checked',
      sent ? 'Dispatched' : 'Handed out',
    ],
    ...chosen.map((row, index) => {
      const check = checks.get(row.script.id)
      return [
        index + 1,
        staffLabel(row.paper.code),
        ...(groupLabel ? [staffLabel(schoolGroup(row, order || key(groupLabel)))] : []),
        staffLabel(row.student),
        row.script.id.slice(0, 8),
        ...distinct.map((k) => documentCount(row, [k])),
        documentCount(row, distinct),
        [check?.identity, check?.address].filter(Boolean).join(' · '),
        ...(sent ? [wasAccepted(sent, row.script.id) ? 'Yes' : 'No'] : []),
        '',
        '',
      ]
    }),
  ])
}
