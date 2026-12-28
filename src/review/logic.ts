import type { Issue, Paper, Project, Question, Script } from '../core/types'
import { identityWarning } from '../core/integrity'
import { isNumeric, normaliseAnswer, normaliseResponse, validResponse } from '../core/response'
import { checkScript } from '../names/checkScript'
import type { Hold, ReviewState } from './decisions'

export const holds = {
  later: 'Revisit later. Check this page before including it in the results.',
  rescan: 'Rescan requested. Compare a new scan or verify the original before approving.',
}
const isHold = (issue: Issue) => issue.kind === 'quality' && Object.values(holds).includes(issue.message)

function release(s: Script): Script {
  if (!s.review?.hold) return s
  const { hold, ...review } = s.review
  return { ...s, review, issues: s.issues.filter((issue) => !isHold(issue)) }
}

/** A hold keeps the page out of scoring, including when another operation
 * subsequently resolves a name or reattaches a register. */
export function deferPage(
  source: Script,
  hold: Hold,
  reason: string,
  edited: Script = source,
  at = new Date().toISOString()
): Script {
  if (
    source.manual ||
    edited.manual ||
    source.status === 'excluded' ||
    edited.status === 'excluded' ||
    edited.id !== source.id
  )
    throw new Error('Only active scanned pages can be deferred.')
  const changes = edited.answers.flatMap((value, i) => {
    const before = (source.paperId === edited.paperId ? source.answers : edited.rawAnswers)?.[i] ?? ''
    const newCheck = edited.review?.checked?.includes(i) && !source.review?.checked?.includes(i)
    return before !== value || newCheck ? [i] : []
  })
  const s = release(changes.length ? withDecisions(source, edited, changes, at) : edited)
  if (s.issues.length >= 500) throw new Error('Resolve other issues on this page before deferring it.')
  return {
    ...s,
    review: { ...s.review, hold },
    issues: [...s.issues, { kind: 'quality', message: holds[hold] }],
    notes: reason.trim().slice(0, 1000),
    status: 'pending',
  }
}
export function excludePage(source: Script, reason: string): Script {
  if (source.manual) throw new Error('Use Mark entry for a manual record.')
  return { ...release(source), notes: reason.trim().slice(0, 1000), status: 'excluded' }
}

/** Excluded pages may have survived a change in question count, response
 * type or paper. Keep their physical evidence intact. Require a fresh
 * assignment before the old interpretation could enter current results. */
export function matchesPaper(s: Script, paper?: Paper): boolean {
  return (
    !!paper &&
    paper.id === s.paperId &&
    s.answers.length === paper.questions.length &&
    s.answers.every((value, index) => validResponse(paper.questions[index], value, paper.options))
  )
}

export function restorePage(source: Script, paper?: Paper): Script {
  if (source.status !== 'excluded' || source.manual) throw new Error('Choose an excluded scan.')
  if (matchesPaper(source, paper)) return { ...source, status: 'pending' }
  const issue: Issue = {
    kind: 'paper',
    message: 'Assign this page to a current paper and check all responses.',
  }
  return {
    ...source,
    status: 'pending',
    paperId: '',
    issues: [issue, ...source.issues.filter((f) => f.kind !== 'paper').slice(0, 499)],
  }
}

/** A digit grid with no optical issue is already transcribed. On all
 * other numeric rows, a visibly empty input does not confirm a blank. */
export function needsDecision(s: Script, q: Question, i: number) {
  return (
    s.status === 'pending' &&
    !s.manual &&
    !q.voided &&
    isNumeric(q) &&
    (!q.integerGrid || s.issues.some((f) => f.kind === 'answer' && f.question === i)) &&
    !s.review?.checked?.includes(i)
  )
}

export function canCompare(s: Script, paper: Paper) {
  return (
    s.paperId === paper.id &&
    !!s.image &&
    !s.manual &&
    s.status !== 'excluded' &&
    s.answers.length === paper.questions.length &&
    !s.issues.some((f) => f.kind === 'registration' || f.kind === 'paper')
  )
}

export function issueFor(s: Script, question: number) {
  return (
    s.issues.find((x) => x.kind === 'answer' && x.question === question)?.message ??
    s.review?.flags?.find((x) => x.question === question)?.message
  )
}
export function wasFlagged(s: Script, i: number) {
  return !!issueFor(s, i) || s.optical?.caution.includes(i) === true
}

export function toggleLetter(q: Question, old: string, letter: string) {
  if (isNumeric(q)) throw new Error('Use the numerical input for this question.')
  if (!letter) return ''
  if (q.mode === 'one') return letter === old ? '' : letter
  return old.includes(letter) ? old.replace(letter, '') : normaliseAnswer(old + letter)
}

export function parseDraft(q: Question, options: number, raw: string) {
  try {
    const value = normaliseResponse(q, raw)
    if (validResponse(q, value, options)) return { value, error: '' }
    throw new Error('Choose an answer printed on this paper.')
  } catch (error) {
    return { value: undefined, error: error instanceof Error ? error.message : 'Check this response.' }
  }
}

function withDecisions(source: Script, s: Script, indices: number[], at: string): Script {
  const samePaper = source.paperId === s.paperId
  const checked = new Set(s.review?.checked)
  const flags = [...(s.review?.flags ?? [])]
  const changes = [...(s.review?.changes ?? [])]
  const decisions = new Set(indices)
  for (const i of decisions) {
    checked.add(i)
    const before = (samePaper ? source.answers[i] : s.rawAnswers?.[i]) ?? ''
    const after = s.answers[i] ?? ''
    if (after !== before) changes.push({ question: i, before, after, at })
  }
  const issues = s.issues.filter((issue) => {
    if (issue.kind !== 'answer' || issue.question === undefined || !decisions.has(issue.question)) return true
    if (!flags.some((f) => f.question === issue.question && f.message === issue.message))
      flags.push({ question: issue.question, message: issue.message })
    return false
  })
  const review: ReviewState = {
    ...s.review,
    checked: Array.from(checked).sort((a, b) => a - b),
    flags: flags.length ? flags.slice(-500) : undefined,
    changes: changes.length ? changes.slice(-200) : undefined,
  }
  return { ...s, review, issues }
}

export function validateResponses(s: Script, paper: Paper) {
  if (s.answers.length !== paper.questions.length) return 'Check the number of responses.'
  for (const [i, q] of paper.questions.entries()) {
    if (!validResponse(q, s.answers[i], paper.options)) return 'Check the response to Q' + (i + 1) + '.'
    if (needsDecision(s, q, i)) return 'Check Q' + (i + 1) + '. Enter a value or choose Blank.'
  }
  return ''
}

/** Keep single-page approval distinct from checking one question. In
 * particular, a name conflict or hold cannot be approved from the grid. */
export function approvePage(
  source: Script,
  edited: Script,
  paper: Paper,
  note: string,
  at = new Date().toISOString()
): Script {
  if (
    source.manual ||
    source.status === 'excluded' ||
    edited.manual ||
    edited.status === 'excluded' ||
    edited.paperId !== paper.id ||
    edited.id !== source.id
  )
    throw new Error('Reopen this script to check its latest details.')
  const invalid = validateResponses(edited, paper)
  if (invalid) throw new Error(invalid)
  const fields = Object.fromEntries(Object.entries(edited.fields).map(([k, v]) => [k, v.trim()]))
  const decisions = paper.questions.flatMap((q, i) => {
    const before = (source.paperId === edited.paperId ? source.answers : edited.rawAnswers)?.[i] ?? ''
    return before !== edited.answers[i] ||
      edited.review?.checked?.includes(i) ||
      (!q.voided && edited.issues.some((x) => x.question === i && x.kind === 'answer'))
      ? [i]
      : []
  })
  const page = release(edited)
  return {
    ...(decisions.length ? withDecisions(source, page, decisions, at) : page),
    fields,
    email: edited.email.trim(),
    status: 'reviewed',
    notes: note.trim().slice(0, 1000),
  }
}

export function confirmResponse(
  p: Project,
  s: Script,
  index: number,
  raw: string,
  at = new Date().toISOString()
): Script {
  const paper = p.preset.papers.find((paper) => paper.id === s.paperId)
  const q = paper?.questions[index]
  if (!paper || !q || !Number.isInteger(index) || !canCompare(s, paper))
    throw new Error('Check this page in full Review.')
  const { value, error } = parseDraft(q, paper.options, raw)
  if (value === undefined) throw new Error(error)
  const resolved = s.issues.some((issue) => issue.kind === 'answer' && issue.question === index)
  const answers = s.answers.map((v, i) => (i === index ? value : v))
  const implicit = needsDecision(s, q, index) && !resolved
  const issues: Issue[] = implicit
    ? [...s.issues, { kind: 'answer', question: index, message: 'Manual response requested.' }]
    : s.issues
  const next = withDecisions(s, { ...s, answers, issues }, [index], at)
  if (s.status !== 'pending') {
    const invalid = checkScript(next, paper, p) || validateResponses(next, paper)
    if (invalid) throw new Error(invalid + ' Check the full script.')
    return { ...next, status: 'reviewed' }
  }
  if (
    !resolved ||
    next.review?.hold ||
    next.issues.length ||
    validateResponses(next, paper) ||
    checkScript(next, paper, p) ||
    identityWarning(p, paper, next)
  )
    return next
  return { ...next, status: 'reviewed' }
}

/** Append-only background imports may finish while an editor is open.
 * Always patch the latest array and refuse to replace a changed record. */
export function replacePage(project: Project, expected: Script, next: Script) {
  const index = project.scripts.findIndex((s) => s.id === expected.id)
  if (index < 0 || project.scripts[index] !== expected || next.id !== expected.id)
    throw new Error('This page changed while it was open. Reopen it and check the latest version.')
  const scripts = project.scripts.slice()
  scripts[index] = next
  return scripts
}
