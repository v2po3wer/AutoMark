import type { Paper, Preset, Result, Rule } from '../core/types'
import { applies, assess, fieldKey, hasRule, withAwards, type Evaluation, type RuleKind } from './policy'

export function awardFields(papers: Paper[]) {
  const fields = new Map<string, string>()
  for (const paper of papers)
    for (const f of paper.fields)
      if (f.role === 'other' && !fields.has(fieldKey(f.label))) fields.set(fieldKey(f.label), f.label.trim())
  return [...fields.values()].sort((a, b) => a.localeCompare(b, 'en-GB'))
}
export function missingColumns(rule: Rule, papers: Paper[]) {
  const labels = [rule.policy?.group?.field, ...(rule.policy?.filters?.map((f) => f.field) ?? [])].filter(
    (s): s is string => !!s
  )
  if (!labels.length) return []
  return papers.filter(
    (p) =>
      applies(rule, p) &&
      labels.some(
        (label) =>
          p.fields.filter((f) => f.role === 'other' && fieldKey(f.label) === fieldKey(label)).length !== 1
      )
  )
}
export function unavailableRules(preset: Preset) {
  return (['awards', 'rounds'] as const).flatMap((kind) =>
    preset[kind]
      .filter((rule) => {
        const missing = missingColumns(rule, preset.papers)
        return !!missing.length && missing.length === preset.papers.filter((p) => applies(rule, p)).length
      })
      .map((rule) => ({ rule, kind }))
  )
}
function equalScope(a: Rule, b: Rule) {
  return (
    a.by === 'rank' &&
    b.by === 'rank' &&
    a.paperIds.length === b.paperIds.length &&
    a.paperIds.every((id) => b.paperIds.includes(id)) &&
    JSON.stringify(a.policy?.group) === JSON.stringify(b.policy?.group) &&
    JSON.stringify(a.policy?.filters ?? []) === JSON.stringify(b.policy?.filters ?? []) &&
    a.policy?.minScore === b.policy?.minScore &&
    a.policy?.minCorrect === b.policy?.minCorrect &&
    a.policy?.maxBlank === b.policy?.maxBlank
  )
}
/** Only link adjacent, contiguous rank bands from the same cohort. Never turn
 * a one-place prize into an empty rule. Editing a threshold is a preview. */
export function linkedNeighbours(rules: Rule[], draft: Rule) {
  const index = rules.findIndex((r) => r.id === draft.id)
  const original = rules[index]
  if (!original || !equalScope(original, draft)) return {}
  const prev = rules[index - 1],
    next = rules[index + 1]
  return {
    prev: prev && prev.max === original.min - 1 && equalScope(prev, draft) ? prev : undefined,
    next:
      next &&
      original.max !== null &&
      draft.max !== null &&
      next.min === original.max + 1 &&
      equalScope(next, draft)
        ? next
        : undefined,
  }
}
export function applyDraft(rules: Rule[], draft: Rule, link: boolean): Rule[] {
  if (!rules.some((r) => r.id === draft.id)) return [...rules, draft]
  const { prev, next } = link ? linkedNeighbours(rules, draft) : {}
  return rules.map((rule) => {
    if (rule.id === draft.id) return draft
    if (rule === prev && draft.min - 1 >= prev.min) return { ...prev, max: draft.min - 1 }
    if (rule === next && draft.max !== null && (next.max == null || draft.max + 1 <= next.max))
      return { ...next, min: draft.max + 1 }
    return rule
  })
}
export function linkError(rules: Rule[], draft: Rule, link: boolean) {
  if (!link) return ''
  const { prev, next } = linkedNeighbours(rules, draft)
  const empty =
    prev && draft.min <= prev.min
      ? prev
      : next && next.max !== null && draft.max !== null && draft.max >= next.max
        ? next
        : undefined
  return empty
    ? 'This would leave “' + empty.label + '” with no places. Move the limit or unlink the bands.'
    : ''
}
export type PreviewRow = {
  before: Result
  after: Result
  evaluation: Evaluation
  gained: boolean
  lost: boolean
  receives: boolean
  changed: boolean
  higher: boolean
}
export function previewRule(
  preset: Preset,
  results: Result[],
  kind: RuleKind,
  rule: Rule,
  link: boolean,
  first = false
) {
  const list =
    kind === 'awards' && first && !preset.awards.some((r) => r.id === rule.id)
      ? [rule, ...preset.awards]
      : applyDraft(preset[kind], rule, link)
  const projected = { ...preset, [kind]: list }
  const fresh = withAwards(projected, results)
  const decisions = assess(rule, results)
  const higher = new Set(
    kind === 'awards'
      ? list
          .slice(
            0,
            list.findIndex((r) => r.id === rule.id)
          )
          .map((r) => r.id)
      : []
  )
  const rows = results.map((before, i): PreviewRow => {
    const after = fresh[i]
    const had = hasRule(before, rule, kind)
    const receives = hasRule(after, rule, kind)
    return {
      before,
      after,
      evaluation: decisions.get(before.script.id)!,
      gained: !had && receives,
      lost: had && !receives,
      receives,
      changed: kind === 'awards' ? before.certificate?.id !== after.certificate?.id : had !== receives,
      higher: higher.has(after.certificate?.id ?? ''),
    }
  })
  return {
    rows,
    list,
    fresh,
    gained: rows.filter((r) => r.gained).length,
    lost: rows.filter((r) => r.lost).length,
    receives: rows.filter((r) => r.receives).length,
    changed: rows.filter((r) => r.changed).length,
    missing: rows.filter((r) => 'blocked' in r.evaluation && r.evaluation.missing).length,
    higher: rows.filter((r) => r.higher && r.evaluation.matches).length,
    crossing: rows.filter((r) => r.evaluation.crossing).length,
    held: rows.filter((r) => r.evaluation.review && !r.higher).length,
    scores: [...new Set(rows.flatMap((r) => ('blocked' in r.evaluation ? [] : [r.evaluation.score])))].sort(
      (a, b) => a - b
    ),
  }
}
export type Preview = ReturnType<typeof previewRule>
export function nearestScore(values: number[], value: number, direction: 1 | -1) {
  return direction === 1 ? values.find((n) => n > value) : values.findLast((n) => n < value)
}
export function tiers(rules: Rule[], rows: Result[]) {
  const counts = new Map<string, number>()
  for (const r of rows) {
    const key = r.certificate?.id ?? ''
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return [
    ...rules.map((r) => ({
      id: r.id,
      label: r.label || 'New certificate',
      color: r.color,
      count: counts.get(r.id) ?? 0,
    })),
    { id: '', label: 'No certificate', color: 'var(--border)', count: counts.get('') ?? 0 },
  ]
}
export function gapSummary(results: Result[], kind: RuleKind, rules: Rule[]) {
  const coverage = new Map<string, number>()
  const candidates = new Set<string>()
  const items = rules.map((rule) => {
    const assessed = assess(rule, results)
    let cross = 0,
      missing = 0,
      eligible = 0,
      count = 0
    for (const row of results) {
      const id = row.script.id
      const item = assessed.get(id)!
      if (item.crossing) cross++
      if (item.matches) {
        eligible++
        coverage.set(id, 1 + (coverage.get(id) ?? 0))
      }
      if ('blocked' in item) {
        if (item.missing) missing++
      } else candidates.add(id)
      if (hasRule(row, rule, kind)) count++
    }
    return { rule, cross, missing, eligible, count }
  })
  const overlap = [...coverage.values()].filter((n) => n > 1).length
  return { kind, items, overlap, unmatched: candidates.size - coverage.size }
}

export function removalEffect(preset: Preset, results: Result[], kind: RuleKind, rule: Rule) {
  const assigned = results.filter((row) => hasRule(row, rule, kind))
  const count = assigned.length
  if (kind === 'rounds' || !count) return { count, replaced: 0, unawarded: 0 }
  // Re-rank grouped prizes against the complete paper, even when only
  // one of the previous recipients can fall back to another award.
  const remaining = preset.awards.filter((r) => r.id !== rule.id)
  const updated = withAwards({ awards: remaining, rounds: [] }, results)
  const replaced = updated.filter(
    (row, i) => results[i].certificate?.id === rule.id && !!row.certificate
  ).length
  return { count, replaced, unawarded: count - replaced }
}
