import { z } from 'zod'
import type { Paper, Preset, Result, Rule } from '../core/types'

/** Award comparisons are scoped to one paper. Cross-paper points are a
 * separate competition in houses/standings, with its own paper weights. */
const field = z.string().trim().min(1).max(64)
const group = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('individual'), field }),
  z.object({
    kind: z.literal('team'),
    field,
    method: z.enum(['sum', 'mean', 'best']),
    top: z.number().int().min(1).max(20000),
    minimum: z.number().int().min(1).max(20000),
  }),
])
export const awardPolicySchema = z.strictObject({
  group: group.optional(),
  filters: z
    .array(
      z
        .object({
          field,
          test: z.enum(['is', 'except', 'present']),
          value: z.string().trim().max(120),
        })
        .refine((f) => f.test === 'present' || f.value.length > 0, 'Enter a value for each field condition.')
    )
    .max(6)
    .optional(),
  minScore: z.number().min(-1e9).max(1e9).optional(),
  minCorrect: z.number().int().min(0).max(100).optional(),
  maxBlank: z.number().int().min(0).max(100).optional(),
  boundary: z.enum(['paper', 'share', 'fit', 'nearest', 'review']).optional(),
  strictPercentile: z.boolean().optional(),
})
export type AwardPolicy = z.infer<typeof awardPolicySchema>
export type Boundary = NonNullable<AwardPolicy['boundary']>
export type RuleKind = 'awards' | 'rounds'

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').normalize('NFC')
export const fieldKey = (s: string) => norm(s).toLowerCase()
const fmt = (n: number) => Number(n.toFixed(4)).toString()
export const policies: Record<Boundary, string> = {
  paper: 'Use paper tiebreaks',
  share: 'Share equal scores',
  fit: 'Only whole ties that fit',
  nearest: 'Nearest whole tie',
  review: 'Refer for review',
}
export const boundaryHelp: Record<Boundary, string> = {
  paper: 'Use the ranks in Results. Any pupils still tied share the first place they occupy.',
  share: 'Ignore paper tiebreaks. Everyone on the same score shares the first place they occupy.',
  fit: 'Omit the whole tied group if any of its places fall outside the band.',
  nearest:
    'Take the whole tied group if at least half its places fall inside the band. Otherwise leave the group out.',
  review:
    'Show provisional assignments. When a tie crosses this boundary, check the names and choose a policy or adjust the limit before confirming.',
}
export function strictPercentile(rule: Rule) {
  return rule.by === 'percentile' && !!rule.policy?.strictPercentile
}
export function ruleCaption(rule: Rule) {
  const p = rule.policy
  const g = p?.group
  const parts = []
  if (g?.kind === 'team')
    parts.push(
      g.field +
        ' teams · ' +
        (g.method === 'best' ? 'top ' + g.top : g.method === 'mean' ? 'mean' : 'sum') +
        (g.minimum > 1 ? ' · at least ' + g.minimum + ' members' : '')
    )
  else if (g) parts.push('within each ' + g.field)
  if (p?.minScore != null) parts.push('score ≥ ' + fmt(p.minScore))
  if (p?.minCorrect != null) parts.push('correct ≥ ' + p.minCorrect)
  if (p?.maxBlank != null) parts.push('blank ≤ ' + p.maxBlank)
  for (const f of p?.filters || [])
    parts.push(f.field + (f.test === 'present' ? ' present' : (f.test === 'is' ? ' = ' : ' ≠ ') + f.value))
  if (p?.boundary && p.boundary !== 'paper' && rule.by !== 'score') parts.push(policies[p.boundary])
  return parts.length ? ' · ' + parts.join(' · ') : ''
}
export function applies(rule: Rule, paper: Paper) {
  return !rule.paperIds.length || rule.paperIds.includes(paper.id)
}
const eps = 1e-8
function between(rule: Rule, n: number) {
  return (
    (strictPercentile(rule) ? n > rule.min + eps : n >= rule.min - eps) &&
    (rule.max === null || n <= rule.max + eps)
  )
}
export function ordinaryMatch(rule: Rule, row: Result) {
  return applies(rule, row.paper) && between(rule, row[rule.by])
}
const percentile = (position: number, size: number) => (100 * (size - position + 1)) / size
function inputValue(rule: Rule, score: number, rank: number, size: number) {
  return rule.by === 'score' ? score : rule.by === 'rank' ? rank : percentile(rank, size)
}
export type Evaluation =
  | { blocked: string; missing: boolean; matches: false; review: false; crossing: false }
  | {
      matches: boolean
      review: boolean
      crossing: boolean
      group: string
      teamSize: number
      score: number
      rank: number
      percentile: number
      size: number
      start: number
      end: number
      placesInside: number
      value: number
    }
const blocked = (reason: string, missing = false): Evaluation => ({
  blocked: reason,
  missing,
  matches: false,
  review: false,
  crossing: false,
})

/** The same paper template may have fresh field IDs after import/reuse.
 * Match only an unambiguous, non-identity column with the configured label.
 * Missing or out-of-list values must never pass a negative condition. */
function columnsFor(paper: Paper) {
  const columns = new Map<string, Paper['fields'][number] | undefined>()
  for (const f of paper.fields)
    if (f.role === 'other') {
      const key = fieldKey(f.label)
      columns.set(key, columns.has(key) ? undefined : f)
    }
  return (row: Result, label: string) => {
    const column = columns.get(fieldKey(label))
    if (!column || !Object.hasOwn(row.script.fields, column.id)) return ''
    const value = row.script.fields[column.id]
    return column.kind === 'choice' && !column.options.includes(value) ? '' : norm(value)
  }
}
function checkConditions(row: Result, policy: AwardPolicy, get: ReturnType<typeof columnsFor>) {
  if (policy.minScore != null && row.score < policy.minScore - eps)
    return blocked('Below the minimum individual score.')
  if (policy.minCorrect != null && row.correct < policy.minCorrect)
    return blocked('Below the required number of fully correct answers.')
  if (policy.maxBlank != null && row.blank > policy.maxBlank) return blocked('Too many unanswered questions.')
  for (const f of policy.filters || []) {
    const value = get(row, f.field)
    if (!value) return blocked('Missing or invalid ' + f.field + '.', true)
    if (f.test === 'present') continue
    if ((fieldKey(value) === fieldKey(f.value)) !== (f.test === 'is'))
      return blocked(f.field + ' does not meet the condition.')
  }
}
type Unit = { rows: Result[]; name: string; score: number; order: number }
type Groups = Map<string, { name: string; rows: Result[] }>
/** Sum in ten-thousandths. Means are rounded half away from zero, including
 * penalties, exactly as in the house scoring engine. */
function teamTotal(rows: Result[], policy: Extract<NonNullable<AwardPolicy['group']>, { kind: 'team' }>) {
  const counted =
    policy.method === 'best' ? [...rows].sort((a, b) => b.score - a.score).slice(0, policy.top) : rows
  const units = counted.reduce((sum, r) => sum + BigInt(Math.round(r.score * 10000)), 0n)
  const count = BigInt(policy.method === 'mean' ? counted.length : 1)
  const positive = units < 0n ? -units : units
  const value = Number((positive * 2n + count) / (2n * count))
  return units < 0n && value ? -value / 10000 : value / 10000
}

/** Walk each score block once. The number of places inside a band is
 * determined by occupied slots, never by the name sort used for display. */
function evaluateUnits(rule: Rule, units: Unit[], out: Map<string, Evaluation>) {
  const policy = rule.by === 'score' ? 'paper' : (rule.policy?.boundary ?? 'paper')
  const team = rule.policy?.group?.kind === 'team'
  const size = units.length
  units.sort((a, b) => b.score - a.score || a.order - b.order)
  for (let first = 0; first < size;) {
    let next = first + 1
    while (next < size && units[next].score === units[first].score) next++
    const score = units[first].score
    let inside = 0
    for (let i = first; i < next; i++) if (between(rule, inputValue(rule, score, i + 1, size))) inside++
    const span = next - first
    const crossing = span > 1 && inside > 0 && inside < span
    let position = first + 1
    for (let i = first; i < next; i++) {
      const unit = units[i]
      if (i > first && unit.order !== units[i - 1].order) position = i + 1
      const rank = policy === 'paper' || policy === 'review' ? position : first + 1
      const value = inputValue(rule, score, rank, size)
      const matches =
        policy === 'fit' ? inside === span : policy === 'nearest' ? inside * 2 >= span : between(rule, value)
      const evaluation: Evaluation = {
        matches,
        review: crossing && policy === 'review',
        crossing,
        group: unit.name,
        teamSize: team ? unit.rows.length : 0,
        score,
        rank,
        percentile: percentile(rank, size),
        size,
        start: first + 1,
        end: next,
        placesInside: inside,
        value,
      }
      for (const row of unit.rows) out.set(row.script.id, evaluation)
    }
    first = next
  }
}
function assessPaper(rule: Rule, rows: Result[], out: Map<string, Evaluation>) {
  const policy = rule.policy ?? {}
  const grouping = policy.group
  const get = columnsFor(rows[0].paper)
  const groups: Groups = new Map()
  for (const r of rows) {
    const failure = checkConditions(r, policy, get)
    if (failure) {
      out.set(r.script.id, failure)
      continue
    }
    const name = grouping ? get(r, grouping.field) : ''
    if (grouping && !name) {
      out.set(r.script.id, blocked('Missing or invalid ' + grouping.field + '.', true))
      continue
    }
    const id = fieldKey(name)
    const existing = groups.get(id)
    if (existing) existing.rows.push(r)
    else groups.set(id, { name, rows: [r] })
  }
  if (grouping?.kind === 'team') {
    const units: Unit[] = []
    for (const { rows: members, name } of groups.values()) {
      if (members.length < grouping.minimum) {
        for (const member of members)
          out.set(member.script.id, blocked('Team below minimum size of ' + grouping.minimum + '.'))
      } else units.push({ rows: members, name, score: teamTotal(members, grouping), order: 0 })
    }
    evaluateUnits(rule, units, out)
  } else {
    for (const { rows: members, name } of groups.values())
      evaluateUnits(
        rule,
        members.map((r) => ({ rows: [r], name, score: r.score, order: r.rank })),
        out
      )
  }
}
export function assess(rule: Rule, rows: Result[]) {
  const papers = new Map<string, Result[]>()
  const out = new Map<string, Evaluation>()
  for (const r of rows) {
    if (!applies(rule, r.paper)) {
      out.set(r.script.id, blocked('This paper is outside the rule.'))
      continue
    }
    const cohort = papers.get(r.paper.id)
    if (cohort) cohort.push(r)
    else papers.set(r.paper.id, [r])
  }
  for (const paper of papers.values()) assessPaper(rule, paper, out)
  return out
}
export function reason(e: Evaluation, rule: Rule) {
  if ('blocked' in e) return e.blocked
  const basis =
    rule.by === 'score'
      ? fmt(e.score) + (Math.abs(e.score) === 1 ? ' point' : ' points')
      : rule.by === 'rank'
        ? 'Rank ' + e.rank + ' of ' + e.size
        : 'Percentile ' + fmt(e.percentile)
  const group = e.group
    ? e.group +
      (e.teamSize
        ? ' · ' +
          e.teamSize +
          (e.teamSize === 1 ? ' team member' : ' team members') +
          (rule.by !== 'score'
            ? ' · ' + fmt(e.score) + (Math.abs(e.score) === 1 ? ' team point' : ' team points')
            : '')
        : '') +
      ' · '
    : ''
  const cut = e.crossing
    ? ' Equal scores occupy places ' +
      e.start +
      '–' +
      e.end +
      ' and ' +
      e.placesInside +
      (e.placesInside === 1 ? ' falls' : ' fall') +
      ' inside the band. ' +
      (e.review ? 'Review this tie.' : policies[rule.policy?.boundary ?? 'paper'] + '.')
    : ''
  return group + basis + (e.matches ? ' · qualifies.' : ' · outside this rule.') + cut
}
export function hasRule(row: Result, rule: Rule, kind: RuleKind) {
  return kind === 'awards' ? row.certificate?.id === rule.id : row.invites.some((r) => r.id === rule.id)
}
/** Re-use ranked rows, including their existing tie order. Linear time on
 * the simple 1.x route. No object in the caller's project is mutated. */
export function withAwards(preset: Pick<Preset, RuleKind>, rows: Result[]): Result[] {
  const assigned = rows.map((r): Result => ({ ...r, certificate: undefined, invites: [] }))
  for (const kind of ['awards', 'rounds'] as const) {
    for (const rule of preset[kind]) {
      const evaluations = rule.policy ? assess(rule, assigned) : undefined
      for (const r of assigned) {
        if (kind === 'awards' && r.certificate) continue
        const matches = evaluations ? evaluations.get(r.script.id)?.matches : ordinaryMatch(rule, r)
        if (!matches) continue
        if (kind === 'awards') r.certificate = rule
        else r.invites.push(rule)
      }
    }
  }
  return assigned
}
export function heldRules(preset: Preset, rows: Result[]) {
  const out: { rule: Rule; kind: RuleKind; count: number }[] = []
  for (const kind of ['awards', 'rounds'] as const) {
    for (const [i, rule] of preset[kind].entries()) {
      if (rule.policy?.boundary !== 'review' || rule.by === 'score') continue
      const ignore = new Set(kind === 'awards' ? preset.awards.slice(0, i).map((r) => r.id) : [])
      const evaluations = assess(rule, rows)
      const count = rows.filter(
        (r) => !ignore.has(r.certificate?.id ?? '') && evaluations.get(r.script.id)?.review
      ).length
      if (count) out.push({ rule, kind, count })
    }
  }
  return out
}
export function unresolvedAwards(preset: Preset, rows: Result[]): number {
  return heldRules(preset, rows).length
}
