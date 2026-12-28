import type { Paper, Script } from '../core/types'
import { canCompare, needsDecision, wasFlagged } from './logic'

export type Selection = 'flagged' | 'all' | 'changed'

/** Compare the same physical question from one paper only. Retain completed
 * cards in their original positions so a rapid second click never answers the
 * next script. A whole-page assignment problem needs the ordinary editor. */
export function byQuestion(scripts: Script[], paper: Paper, index: number, selection: Selection) {
  const rows: Script[] = []
  const waiting: number[] = []
  let fullPage = 0,
    eligible = 0
  const q = paper.questions[index]
  if (!q) return { rows, waiting, fullPage, eligible }
  for (const s of scripts) {
    if (s.paperId !== paper.id || s.status === 'excluded' || s.manual) continue
    if (!canCompare(s, paper)) {
      fullPage++
      continue
    }
    eligible++
    const pending =
      s.status === 'pending' &&
      (needsDecision(s, q, index) || s.issues.some((f) => f.kind === 'answer' && f.question === index))
    if (selection === 'flagged' && !pending && !wasFlagged(s, index)) continue
    const original = s.rawAnswers?.[index]
    if (
      selection === 'changed' &&
      (original === undefined || original === s.answers[index]) &&
      !s.review?.changes?.some((f) => f.question === index)
    )
      continue
    if (pending) waiting.push(rows.length)
    rows.push(s)
  }
  return { rows, waiting, fullPage, eligible }
}

export function remainingByQuestion(scripts: Script[], paper: Paper) {
  const counts = paper.questions.map(() => 0)
  const numeric = paper.questions.flatMap((q, i) => (q.mode === 'integer' || q.mode === 'written' ? [i] : []))
  for (const s of scripts) {
    if (s.status !== 'pending' || !canCompare(s, paper)) continue
    const flagged = new Set<number>()
    for (const issue of s.issues)
      if (issue.kind === 'answer' && issue.question !== undefined && paper.questions[issue.question])
        flagged.add(issue.question)
    for (const i of numeric) if (needsDecision(s, paper.questions[i], i)) flagged.add(i)
    for (const i of flagged) counts[i]++
  }
  return counts
}

export function nextPending(index: number, waiting: number[]) {
  return waiting.find((i) => i > index) ?? waiting.find((i) => i < index)
}
