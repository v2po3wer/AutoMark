import type { Issue, Paper, Script } from '../core/types'
import { needsDecision } from './logic'
import { nameField } from '../names/entry'
import { reviewIssues } from '../names/nameIssues'

export const categories = {
  all: 'All checks',
  later: 'Revisit later',
  rescan: 'Rescan requested',
  numeric: 'Numbers to check',
  multiple: 'Multiple selections',
  faint: 'Faint marks',
  erasure: 'Possible erasures',
  disagreement: 'Readers disagree',
  empty: 'No recorded answers',
  repeated: 'Long runs of the same choice',
  edited: 'Corrected responses',
  manual: 'Manual entries',
  excluded: 'Excluded scripts',
  reviewed: 'Reviewed scripts',
  ready: 'Automatically read',
  answer: 'Flagged answers',
  name: 'Pupil names',
  choice: 'Choice fields',
  details: 'Other pupil details',
  duplicate: 'Possible duplicates',
  registration: 'Scan alignment',
  paper: 'Paper assignment',
  quality: 'Scan quality',
  other: 'Other checks',
} as const
export type Check = keyof typeof categories | `q:${number}`
export const unassigned = '?'

export function issueKey(issue?: Issue) {
  return issue?.question !== undefined ? 'q:' + issue.question : issue?.fieldId || ''
}

export function checkLabel(check: Check) {
  return check.startsWith('q:')
    ? 'Question ' + (Number(check.slice(2)) + 1)
    : categories[check as keyof typeof categories]
}

/** A page-level check may otherwise sit below dozens of response flags.
 * Reorder the display only, keeping the scan's original issues intact. */
export function prioritiseIssues(issues: Issue[], check: Check, focus?: string) {
  if (check === 'all') return issues
  const at = issues.findIndex((issue) =>
    focus
      ? issueKey(issue) === focus
      : issue.kind === check || (check === 'details' && issue.kind === 'identity' && !issue.fieldId)
  )
  return at > 0 ? [issues[at], ...issues.slice(0, at), ...issues.slice(at + 1)] : issues
}

/** Keep one location per category per script. Several flags can refer to
 * the same question, and a single script can belong in several categories. */
export function locations(script: Script, paper?: Paper, all = false) {
  const found = new Map<Check, string>()
  function add(check: Check, location = '') {
    if (!found.has(check) || !found.get(check)) found.set(check, location)
  }
  function detail(id?: string) {
    const field = paper?.fields.find((f) => f.id === id)
    const category = field?.role === 'name' ? 'name' : field?.kind === 'choice' ? 'choice' : 'details'
    add(category, field?.id)
  }
  const issues = reviewIssues(script, paper && nameField(paper))
  const saved = script.status !== 'pending' ? (script.review?.flags ?? []) : []
  for (const issue of [...issues, ...saved.map((f): Issue => ({ kind: 'answer', ...f }))]) {
    if (issue.kind === 'answer') {
      const n = issue.question
      if (n !== undefined && paper?.questions[n]) {
        const key = `q:${n}` as const
        add('answer', key)
        add(key, key)
        if (/faint|light mark|incomplete shading|partial shading/i.test(issue.message)) add('faint', key)
        if (/eras|rubbed|crossed out/i.test(issue.message)) add('erasure', key)
        if (/more than one|multiple (?:responses|marks|shad)/i.test(issue.message)) add('multiple', key)
        if (/disagree|readers differ/i.test(issue.message)) add('disagreement', key)
      } else add('answer')
    } else if (issue.kind === 'field' || issue.kind === 'identity') detail(issue.fieldId)
    else add(issue.kind)
  }
  // An imported or restored pending script can lack an explicit field issue.
  if (!paper && !found.has('registration')) add('paper')
  for (const f of paper?.fields ?? []) {
    const value = script.fields[f.id]?.trim()
    if ((f.required && !value) || (value && f.kind === 'choice' && !f.options.includes(value))) detail(f.id)
  }
  if (script.review?.hold) {
    add(script.review.hold)
  }
  if (script.manual) add('manual')
  if (script.status !== 'pending') add(script.status)
  if (paper && !script.manual) {
    if (!script.answers.some(Boolean)) add('empty')
    const modified = script.review?.changes?.at(-1)?.question
    if (modified !== undefined && paper.questions[modified]) add('edited', 'q:' + modified)
    let run = 0
    for (const [index, q] of paper.questions.entries()) {
      const key = 'q:' + index
      const value = script.answers[index]
      if (needsDecision(script, q, index)) {
        add('numeric', key)
        add('answer', key)
        add(`q:${index}`, key)
      }
      if (q.mode === 'one' && value?.length > 1) add('multiple', key)
      if (value && q.mode === 'one' && value.length === 1) {
        run = value === script.answers[index - 1] ? run + 1 : 1
        if (run === 10 && all) add('repeated', 'q:' + (index - 9))
      } else run = 0
      const ink = script.rawAnswers?.[index]
      const shape = script.optical?.answers[index]
      if (ink !== undefined && ink !== value) add('edited', key)
      if (ink !== undefined && shape !== undefined && ink !== shape) add('disagreement', key)
    }
  }
  if (!found.size) add('other')
  return found
}

/** Counts are counts of scripts, never of individual marks. Paper
 * totals stay global and the issue totals reflect the chosen paper. */
export function reviewQueue(scripts: Script[], papers: Paper[], paperId: string, check: Check, all = false) {
  const byPaper = new Map(papers.map((p) => [p.id, p]))
  const paperCounts = new Map<string, number>()
  const counts = new Map<Check, number>()
  const focus = new Map<string, string>()
  const list: Script[] = []
  for (const script of scripts) {
    if (!all && script.status !== 'pending') continue
    const paper = byPaper.get(script.paperId)
    const id = paper?.id || unassigned
    paperCounts.set(id, (paperCounts.get(id) || 0) + 1)
    if (paperId && paperId !== id) continue
    const categories = locations(script, paper, all)
    counts.set('all', (counts.get('all') || 0) + 1)
    for (const key of categories.keys()) counts.set(key, (counts.get(key) || 0) + 1)
    if (check === 'all' || categories.has(check)) {
      list.push(script)
      const location = categories.get(check)
      if (location) focus.set(script.id, location)
    }
  }
  const questions = [...counts.keys()]
    .filter((k) => k.startsWith('q:'))
    .sort((a, b) => Number(a.slice(2)) - Number(b.slice(2)))
  return { list, paperCounts, counts, questions, focus }
}
