import type { Paper, Preset, Project, Question, Rule, Scoring, TieBreak } from '../core/types'
import { normaliseResponse, validKey, writtenConflict, updateConflicts } from '../core/response'
import { standardScoring, tieLabel, describeRule } from '../core/scoring'
import { editKey, editsSchema, scenariosSchema } from './model'
import type { Edit, QuestionValues, Scenario, Threshold, TieSettings } from './model'

export function questionValues(q: Question): QuestionValues {
  const { correct, right, wrong, blank, partial, voided } = q
  return { correct, right, wrong, blank, partial, voided }
}
export function changeQuestion(paper: Paper, index: number, values: QuestionValues): Edit {
  const q = paper.questions[index]
  const after = questionValues({ ...q, ...values, correct: normaliseResponse(q, values.correct) })
  if (!validKey({ ...q, ...after }, paper.options)) throw new Error('Choose a valid key for this question.')
  return {
    kind: 'question',
    paperId: paper.id,
    index,
    options: paper.options,
    mode: q.mode,
    integerDigits: q.integerDigits,
    integerSigned: q.integerSigned,
    before: questionValues(q),
    after,
  }
}
export function changeScoring(paper: Paper, after: Scoring): Edit {
  return { kind: 'scoring', paperId: paper.id, before: paper.scoring ?? standardScoring, after }
}
function limits(rule: Rule) {
  return { min: rule.min, max: rule.max }
}
export function changeThreshold(group: 'awards' | 'rounds', rule: Rule, after: Threshold): Edit {
  return {
    kind: 'threshold',
    group,
    ruleId: rule.id,
    by: rule.by,
    strictPercentile: rule.by === 'percentile' ? rule.policy?.strictPercentile : undefined,
    before: limits(rule),
    after,
  }
}
export function tieSettings(preset: Preset): TieSettings {
  return { ties: preset.ties, tieBreaks: preset.tieBreaks ?? [] }
}
export function changeTies(preset: Preset, after: TieSettings): Edit {
  return { kind: 'ties', before: tieSettings(preset), after }
}

// Compare persisted edits structurally. Archive parsing may reorder object keys
// and omit undefined optional fields, but priority lists retain their order.
function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, i) => equal(item, b[i]))
    )
  }
  const aa = a as Record<string, unknown>,
    bb = b as Record<string, unknown>
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => equal(aa[k], bb[k]))
}
export function upsertEdits(edits: Edit[], replacements: Edit[]) {
  const draft = new Map(edits.map((e) => [editKey(e), e]))
  for (const e of replacements) {
    if (equal(e.after, e.before)) draft.delete(editKey(e))
    else draft.set(editKey(e), e)
  }
  return [...draft.values()]
}

export function removePenalties(base: Preset, proposed: Preset, paperId = '') {
  const edits: Edit[] = []
  for (const paper of base.papers) {
    if (paperId && paperId !== paper.id) continue
    const trial = proposed.papers.find((p) => p.id === paper.id)!
    trial.questions.forEach((q, index) => {
      if (!q.voided && (q.wrong < 0 || q.blank < 0)) {
        edits.push(
          changeQuestion(paper, index, {
            ...questionValues(q),
            wrong: Math.max(0, q.wrong),
            blank: Math.max(0, q.blank),
          })
        )
      }
    })
  }
  return edits
}

export type TargetState = 'pending' | 'inEffect' | 'outdated'
export function targetState(preset: Preset, edit: Edit): TargetState {
  let current: QuestionValues | Scoring | Threshold | TieSettings
  switch (edit.kind) {
    case 'question': {
      const paper = preset.papers.find((p) => p.id === edit.paperId)
      const q = paper?.questions[edit.index]
      if (
        !paper ||
        !q ||
        paper.options !== edit.options ||
        q.mode !== edit.mode ||
        q.integerDigits !== edit.integerDigits ||
        q.integerSigned !== edit.integerSigned
      )
        return 'outdated'
      current = questionValues(q)
      break
    }
    case 'scoring': {
      const paper = preset.papers.find((p) => p.id === edit.paperId)
      if (!paper || (edit.after.best !== null && edit.after.best > paper.questions.length)) return 'outdated'
      current = paper.scoring ?? standardScoring
      break
    }
    case 'threshold': {
      const rule = preset[edit.group].find((r) => r.id === edit.ruleId)
      if (!rule || rule.by !== edit.by) return 'outdated'
      if (rule.by === 'percentile' && !!rule.policy?.strictPercentile !== !!edit.strictPercentile)
        return 'outdated'
      current = limits(rule)
      break
    }
    case 'ties': {
      if (edit.after.tieBreaks.some((t) => t.paperId && !preset.papers.some((p) => p.id === t.paperId)))
        return 'outdated'
      current = tieSettings(preset)
      break
    }
  }
  if (equal(current, edit.after)) return 'inEffect'
  if (equal(current, edit.before)) return 'pending'
  return 'outdated'
}

export function scenarioState(preset: Preset, edits: Edit[]): TargetState {
  const states = edits.map((edit) => targetState(preset, edit))
  return states.includes('outdated') ? 'outdated' : states.includes('pending') ? 'pending' : 'inEffect'
}

// Apply an allow-list of scoring edits only. This never changes the answer
// format, paper geometry, eligibility policy, marks already entered or records.
export function trialPreset(project: Project, changes: Edit[]): Preset {
  const { preset } = project
  const parsed = editsSchema.safeParse(changes)
  if (!parsed.success) throw new Error(parsed.error.issues[0].message)
  const patches = new Map(parsed.data.map((e) => [editKey(e), e]))
  for (const edit of patches.values()) {
    const state = targetState(preset, edit)
    if (state === 'outdated')
      throw new Error('The original rules have changed. Remove the outdated edit and review it again.')
    if (state === 'inEffect') patches.delete(editKey(edit))
  }
  if (!patches.size) return preset
  const ties = patches.get('ties')
  const affectedPapers = new Set<string>()
  const changedGroups = new Set<string>()
  for (const patch of patches.values()) {
    if ('paperId' in patch) affectedPapers.add(patch.paperId)
    if (patch.kind === 'threshold') changedGroups.add(patch.group)
  }
  function thresholds(group: 'awards' | 'rounds') {
    if (!changedGroups.has(group)) return preset[group]
    return preset[group].map((rule) => {
      const edit = patches.get(group + '/' + rule.id)
      return edit?.kind === 'threshold' ? { ...rule, ...edit.after } : rule
    })
  }
  const updated = {
    ...preset,
    awards: thresholds('awards'),
    rounds: thresholds('rounds'),
    ...(ties?.kind === 'ties' ? ties.after : {}),
    papers: !affectedPapers.size
      ? preset.papers
      : preset.papers.map((paper) => {
          if (!affectedPapers.has(paper.id)) return paper
          const edit = patches.get('scoring/' + paper.id)
          return {
            ...paper,
            ...(edit?.kind === 'scoring' ? { scoring: edit.after } : {}),
            questions: paper.questions.map((q, index) => {
              const patch = patches.get('question/' + paper.id + '/' + index)
              if (patch?.kind !== 'question') return q
              // Optional fields may be absent in a saved patch. A cleared drop
              // or partial-credit policy must not leak back from the live rule.
              return { ...q, ...patch.after, voided: patch.after.voided, partial: patch.after.partial }
            }),
          }
        }),
  }
  if (!affectedPapers.size) return updated
  const error = writtenConflict(project, updated)
  if (error) throw new Error(error)
  if (updateConflicts(project, updated).some((s, index) => s !== project.scripts[index]))
    throw new Error(
      'This change requires a fresh marking decision. Restore the question in Papers & keys and review the affected scripts before comparing scenarios.'
    )
  return updated
}

export function saveProposal(scenarios: Scenario[], draft: Scenario) {
  const entries = scenarios.filter((s) => s.id !== draft.id)
  const check = scenariosSchema.safeParse([draft, ...entries])
  if (!check.success) throw new Error(check.error.issues[0].message)
  return check.data
}

export function tieDescription(preset: Preset, t: TieBreak) {
  const paper = t.paperId ? preset.papers.find((p) => p.id === t.paperId) : undefined
  const priority = t.kind === 'order' ? ' ' + (t.order ?? []).map((n) => 'Q' + n).join(', ') : ''
  return tieLabel(t) + priority + (t.paperId ? ' (' + (paper?.code ?? 'missing paper') + ')' : '')
}
function displayTies(p: Preset, v: TieSettings) {
  const policy =
    v.ties === 'share' ? 'Share equal ranks' : v.ties === 'first' ? 'First place only' : 'All ties'
  if (!v.tieBreaks.length) return policy + ' · no tiebreaks'
  return (
    policy +
    (v.ties === 'share' ? ' · inactive rules · ' : ' · ') +
    v.tieBreaks.map((t) => tieDescription(p, t)).join(' then ')
  )
}
function displayThreshold(edit: Extract<Edit, { kind: 'threshold' }>, limit: Threshold) {
  const name = edit.by === 'rank' ? 'Rank' : edit.by === 'score' ? 'Score' : 'Percentile'
  return (
    name +
    ' ' +
    limit.min +
    (limit.max === null ? ' and above' : limit.min === limit.max ? '' : ' to ' + limit.max)
  )
}
function differences<T extends object>(labels: Record<keyof T, string>, before: T, after: T) {
  const fields = (Object.keys(labels) as (keyof T)[]).filter((k) => !equal(before[k], after[k]))
  return (v: T) => fields.map((k) => labels[k] + ' ' + String(v[k] ?? 'none')).join(' · ')
}
// Rule names may repeat, even within one paper. Indices follow the same order
// throughout the preview, and recipient CSVs include stable rule IDs as well.
export function ruleLabels(rules: Rule[]) {
  const names = new Set<string>()
  const repeated = new Set<string>()
  const position = new Map<string, number>()
  for (const [index, rule] of rules.entries()) {
    const name = rule.label.trim().normalize('NFC').toLowerCase()
    if (names.has(name)) repeated.add(name)
    names.add(name)
    position.set(rule.id, index + 1)
  }
  return (rule?: Rule) =>
    !rule
      ? ''
      : rule.label +
        (repeated.has(rule.label.trim().normalize('NFC').toLowerCase())
          ? ' · rule ' + position.get(rule.id)
          : '')
}

export function editSummary(preset: Preset, edit: Edit) {
  const paper =
    'paperId' in edit ? (preset.papers.find((p) => p.id === edit.paperId)?.code ?? 'Removed paper') : ''
  const summary = (title: string, before: string, after: string) => ({ title, before, after })
  switch (edit.kind) {
    case 'question': {
      const mode = edit.mode
      const rules = {
        correct: 'Key',
        right: mode === 'written' ? 'Maximum' : 'Correct',
        wrong: 'Incorrect',
        blank: 'Blank',
        partial: 'Partial credit',
        voided: 'Status',
      }
      const fmt = differences(rules, edit.before, edit.after)
      const text = (q: QuestionValues) =>
        fmt(q)
          .replace('Status none', 'Marked normally')
          .replace('Status credit', 'Full credit')
          .replace('Status drop', 'Dropped')
          .replace(
            'Key ' + q.correct,
            'Key ' +
              q.correct +
              (q.correct.length > 1 && mode === 'one' ? ' (any one)' : mode === 'all' ? ' (all)' : '')
          )
      return summary(paper + ' · Q' + (edit.index + 1), text(edit.before), text(edit.after))
    }
    case 'scoring': {
      const fmt = differences(
        {
          start: 'Start',
          floor: 'Minimum',
          ceiling: 'Maximum',
          scale: 'Scale',
          step: 'Step',
          rounding: 'Rounding',
          best: 'Best',
        },
        edit.before,
        edit.after
      )
      return summary(paper + ' · scoring', fmt(edit.before), fmt(edit.after))
    }
    case 'threshold': {
      const rule = preset[edit.group].find((r) => r.id === edit.ruleId)
      return summary(
        (edit.group === 'awards' ? 'Certificate' : 'Invitation') +
          ' · ' +
          (rule ? ruleLabels([...preset.awards, ...preset.rounds])(rule) : 'Removed rule'),
        rule && rule.by === edit.by
          ? describeRule({
              ...rule,
              policy: { ...rule.policy, strictPercentile: edit.strictPercentile },
              ...edit.before,
            })
          : displayThreshold(edit, edit.before),
        rule && rule.by === edit.by
          ? describeRule({
              ...rule,
              policy: { ...rule.policy, strictPercentile: edit.strictPercentile },
              ...edit.after,
            })
          : displayThreshold(edit, edit.after)
      )
    }
    case 'ties':
      return summary('Rank ties', displayTies(preset, edit.before), displayTies(preset, edit.after))
  }
}
