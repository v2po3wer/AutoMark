import { validResponse } from '../core/response'
import type { Paper, Project, Script } from '../core/types'
import { otherScoredCopy } from '../core/integrity'
import { validEmail } from '../core/io'

/** One approval gate shared by full review and rapid name entry. */
export function checkScript(s: Script, paper: Paper | undefined, p: Project) {
  if (!paper) return 'Choose a paper before approving.'
  if (s.answers.length !== paper.questions.length) return 'Check the number of responses.'
  if (s.unmarked?.length || s.absent) return 'Resolve manual entries in Mark entry.'
  if (s.answers.some((answer, i) => !validResponse(paper.questions[i], answer, paper.options)))
    return 'Check the response type and value before approving.'
  const missing = paper.fields.find((f) => f.required && !s.fields[f.id]?.trim())
  if (missing) return 'Enter ' + missing.label + ' before approving.'
  const wrongChoice = paper.fields.find(
    (f) => f.kind === 'choice' && s.fields[f.id] && !f.options.includes(s.fields[f.id])
  )
  if (wrongChoice) return 'Select a valid ' + wrongChoice.label + ' before approving.'
  if (s.email && !validEmail(s.email)) return 'Check the pupil email address.'
  if (s.studentCode && !/^[1-9]\d{0,5}$/.test(s.studentCode)) return 'Check the pupil code.'
  const other = otherScoredCopy(s, p.scripts)
  if (other)
    return (
      'Already marked on ' +
      other.source +
      ', p. ' +
      other.page +
      '. Exclude the duplicate or correct the register match.'
    )
  return ''
}
