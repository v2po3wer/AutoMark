import { compareRows, type Change } from '../analysis/scoreTrial'
import { csv } from '../core/io'
import { rankProject, total, describeRule } from '../core/scoring'
import type { Preset, Project, Result, Rule } from '../core/types'
import { houseSettings, standings } from '../houses/standings'
import { heldRules } from '../awards/policy'
import type { Edit } from './model'
import { trialPreset, editSummary, ruleLabels } from './rules'

export type Impact = ReturnType<typeof compareScenario>
export function compareScenario(project: Project, edits: Edit[], before = rankProject(project)) {
  const preset = trialPreset(project, edits)
  // The same ranking code as live scoring, applied to the entire competition.
  // A filter affects presentation and exports, never ranks or eligibility.
  const after = preset === project.preset ? before : rankProject({ preset, scripts: project.scripts })
  const rows = compareRows(before, after)
  return {
    preset,
    rows,
    before,
    after,
    holds: heldRules(preset, after),
    unscored: project.scripts.length - before.length,
    ...impactCounts(rows),
  }
}

export function impactCounts(rows: Change[]) {
  let higher = 0,
    lower = 0,
    up = 0,
    down = 0,
    awards = 0,
    invitations = 0,
    changed = 0
  for (const r of rows) {
    if (r.changed) changed++
    if (r.score) r.after.score > r.before.score ? higher++ : lower++
    if (r.rank) r.after.rank < r.before.rank ? up++ : down++
    if (r.certificate) awards++
    if (r.rounds) invitations++
  }
  return { higher, lower, up, down, awards, invitations, changed, scripts: rows.length }
}

function inviteNames(row: Result) {
  return row.invites.map((r) => r.label).join(' / ')
}

export function pupilCSV(name: string, rows: Change[], qualification = '') {
  return csv([
    [
      'Scenario preview',
      'Paper',
      'Candidate code',
      'Pupil',
      'Script ID',
      'Current score',
      'Trial score',
      'Change',
      'Current maximum',
      'Trial maximum',
      'Current rank',
      'Trial rank',
      'Current certificate',
      'Trial certificate',
      'Current invitations',
      'Trial invitations',
      'Current certificate ID',
      'Trial certificate ID',
      'Current invitation IDs',
      'Trial invitation IDs',
      'Qualification filter',
      'Questions with changed marks',
    ],
    ...rows.map(({ before, after }) => [
      name,
      before.paper.code,
      before.script.studentCode,
      before.student,
      before.script.id,
      before.score,
      after.score,
      total([after.score, -before.score]),
      before.maximum,
      after.maximum,
      before.rank,
      after.rank,
      before.certificate?.label ?? '',
      after.certificate?.label ?? '',
      inviteNames(before),
      inviteNames(after),
      before.certificate?.id ?? '',
      after.certificate?.id ?? '',
      before.invites.map((r) => r.id).join(' '),
      after.invites.map((r) => r.id).join(' '),
      qualification,
      before.marks.flatMap((m, i) => (m !== after.marks[i] ? ['Q' + (i + 1)] : [])).join(' '),
    ]),
  ])
}
export function rulesCSV(name: string, preset: Preset, edits: Edit[]) {
  return csv([
    ['Scenario preview', 'Target', 'Original rule', 'Proposed rule'],
    ...edits.map((e) => {
      const { title, before, after } = editSummary(preset, e)
      return [name, title, before, after]
    }),
  ])
}

export type GroupImpact = ReturnType<typeof groupImpact>[number]
function average(scores: number[]) {
  return scores.length ? Number((total(scores) / scores.length).toFixed(6)) : null
}
// Group within a paper. Comparing means across unrelated papers can suggest
// improvement just because the maximum marks or participating pupils differ.
export function groupImpact(rows: Change[], groupLabel = '') {
  const groups = new Map<string, { code: string; name: string; rows: Change[] }>()
  for (const row of rows) {
    const { paper, script } = row.before
    const field = groupLabel
      ? paper.fields.find(
          (f) => f.role === 'other' && f.label.trim().toLowerCase() === groupLabel.toLowerCase()
        )
      : undefined
    if (groupLabel && !field) continue
    const name =
      field && Object.hasOwn(script.fields, field.id)
        ? script.fields[field.id].trim().replace(/\s+/g, ' ')
        : ''
    const key = paper.id + '/' + name.normalize('NFC').toLowerCase()
    const group = groups.get(key) ?? { code: paper.code, name, rows: [] }
    group.rows.push(row)
    groups.set(key, group)
  }
  return [...groups.values()]
    .map((group) => ({
      paper: group.code,
      group: group.name,
      before: average(group.rows.map((r) => r.before.score)),
      after: average(group.rows.map((r) => r.after.score)),
      maxBefore: group.rows[0].before.maximum,
      maxAfter: group.rows[0].after.maximum,
      ...impactCounts(group.rows),
    }))
    .sort(
      (a, b) =>
        a.paper.localeCompare(b.paper, 'en-GB', { numeric: true }) ||
        a.group.localeCompare(b.group, 'en-GB', { numeric: true })
    )
}
export function groupCSV(name: string, groupLabel: string, groups: GroupImpact[]) {
  return csv([
    [
      'Scenario preview',
      'Paper',
      groupLabel || 'Group',
      'Scored scripts',
      'Current mean',
      'Trial mean',
      'Current maximum',
      'Trial maximum',
      'Gaining marks',
      'Losing marks',
      'Moving up',
      'Moving down',
      'Certificate changes',
      'Invitation changes',
    ],
    ...groups.map((g) => [
      name,
      g.paper,
      g.group,
      g.scripts,
      g.before ?? '',
      g.after ?? '',
      g.maxBefore,
      g.maxAfter,
      g.higher,
      g.lower,
      g.up,
      g.down,
      g.awards,
      g.invitations,
    ]),
  ])
}

type Membership = {
  rule: Rule
  trial: Rule
  type: string
  before: number
  after: number
  gained: number
  lost: number
}
export type RecipientFilter = { rule: Rule; movement: 'gained' | 'lost' }
export function recipientRows(rows: Change[], { rule, movement }: RecipientFilter) {
  const qualifies = (row: Result) =>
    row.certificate?.id === rule.id || row.invites.some((r) => r.id === rule.id)
  return rows.filter(({ before, after }) =>
    movement === 'gained' ? !qualifies(before) && qualifies(after) : qualifies(before) && !qualifies(after)
  )
}
export function membership(preset: Preset, proposed: Preset, rows: Change[], paperId = '') {
  const byRule = new Map<string, Membership>()
  for (const group of ['awards', 'rounds'] as const) {
    for (const [index, rule] of preset[group].entries()) {
      if (paperId && rule.paperIds.length && !rule.paperIds.includes(paperId)) continue
      byRule.set(rule.id, {
        rule,
        trial: proposed[group][index],
        type: group === 'awards' ? 'Certificate' : 'Invitation',
        before: 0,
        after: 0,
        gained: 0,
        lost: 0,
      })
    }
  }
  // Count assignments, rather than threshold matches, so overlapping awards,
  // group eligibility and discretionary boundary policies remain accurate.
  function memberships(r: Result) {
    const ids = new Set(r.invites.map((rule) => rule.id))
    if (r.certificate) ids.add(r.certificate.id)
    return ids
  }
  for (const row of rows) {
    if (paperId && row.before.paper.id !== paperId) continue
    const before = memberships(row.before),
      after = memberships(row.after)
    for (const id of before) {
      const group = byRule.get(id)
      if (group) {
        group.before++
        if (!after.has(id)) group.lost++
      }
    }
    for (const id of after) {
      const group = byRule.get(id)
      if (group) {
        group.after++
        if (!before.has(id)) group.gained++
      }
    }
  }
  return [...byRule.values()]
}
export function membershipCSV(name: string, paper: string, items: Membership[]) {
  return csv([
    [
      'Scenario preview',
      'Paper',
      'Type',
      'Rule',
      'Rule ID',
      'Current rule',
      'Trial rule',
      'Current recipients',
      'Trial recipients',
      'Joining',
      'Leaving',
    ],
    ...items.map((r) => [
      name,
      paper,
      r.type,
      r.rule.label,
      r.rule.id,
      describeRule(r.rule),
      describeRule(r.trial),
      r.before,
      r.after,
      r.gained,
      r.lost,
    ]),
  ])
}

export function houseImpact(project: Project, comparison: Impact, paperId = '') {
  const settings = houseSettings(project.preset, project.houseSettings)
  const before = standings(comparison.before, settings, paperId)
  const after = standings(comparison.after, settings, paperId)
  const lookup = new Map(after.rows.map((r) => [r.house.normalize('NFC').toLowerCase(), r]))
  const rows = before.rows.map((row) => {
    const next = lookup.get(row.house.normalize('NFC').toLowerCase())
    if (!next) throw new Error('Check the field used to identify houses.')
    return { before: row, after: next, delta: total([next.points, -row.points]) }
  })
  return { rows, missing: before.missing.length, skipped: before.skipped, settings }
}
export function houseImpactCSV(name: string, paper: string, items: ReturnType<typeof houseImpact>['rows']) {
  return csv([
    [
      'Scenario preview',
      'Paper',
      'House',
      'Entries',
      'Current marks',
      'Trial marks',
      'Current certificate points',
      'Trial certificate points',
      'Current participation points',
      'Trial participation points',
      'Current total',
      'Trial total',
      'Change',
      'Current rank',
      'Trial rank',
    ],
    ...items.map(({ before: b, after: a, delta }) => [
      name,
      paper,
      b.house,
      b.entries,
      b.marks,
      a.marks,
      b.certificates,
      a.certificates,
      b.participation,
      a.participation,
      b.points,
      a.points,
      delta,
      b.rank,
      a.rank,
    ]),
  ])
}

export type SummaryLine = ReturnType<typeof summaryLine>
export function summaryLine(name: string, rows: Change[], rules: Rule[], paperId: string, unresolved = 0) {
  const cohort = rows.filter((r) => r.before.paper.id === paperId)
  const awards = new Map<string, number>()
  for (const { after } of cohort) {
    if (after.certificate) awards.set(after.certificate.id, (awards.get(after.certificate.id) ?? 0) + 1)
    for (const rule of after.invites) awards.set(rule.id, (awards.get(rule.id) ?? 0) + 1)
  }
  return {
    name,
    unresolved,
    mean: average(cohort.map((r) => r.after.score)),
    max: cohort[0]?.after.maximum,
    totals: rules.map((r) => awards.get(r.id) ?? 0),
    ...impactCounts(cohort),
  }
}

/** Validate the whole scenario, but rank only the selected paper. Awards and
 * tiebreaks are paper-scoped. Cross-paper standings are in the Houses preview. */
export function paperSummary(
  project: Project,
  results: Result[],
  rules: Rule[],
  paperId: string,
  scenario?: { name: string; edits: Edit[] }
) {
  const preset = scenario ? trialPreset(project, scenario.edits) : project.preset
  const paper = preset.papers.find((p) => p.id === paperId)
  if (!paper) throw new Error('Select a paper to compare.')
  const before = results.filter((r) => r.paper.id === paperId)
  const after =
    preset === project.preset
      ? before
      : rankProject({ preset: { ...preset, papers: [paper] }, scripts: before.map((r) => r.script) })
  return summaryLine(
    scenario?.name ?? 'Current results',
    compareRows(before, after),
    rules,
    paperId,
    heldRules(preset, after).length
  )
}

export function summaryCSV(paper: string, rules: Rule[], items: SummaryLine[], allRules = rules) {
  const label = ruleLabels(allRules)
  return csv([
    [
      'Scenarios',
      'Paper',
      'Scripts',
      'Mean',
      'Maximum',
      'Rank changes',
      'Gaining marks',
      'Losing marks',
      'Certificate changes',
      'Invitation changes',
      'Rules requiring tie review',
      ...rules.map((r) => 'Recipients · ' + label(r)),
    ],
    ...items.map((r) => [
      r.name,
      paper,
      r.scripts,
      r.mean ?? '',
      r.max ?? '',
      r.up + r.down,
      r.higher,
      r.lower,
      r.awards,
      r.invitations,
      r.unresolved,
      ...r.totals,
    ]),
  ])
}
