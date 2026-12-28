import type { Field, Issue, Script } from '../core/types'

export const unmatchedCode = (code: string, fieldId: string): Issue => ({
  kind: 'identity',
  fieldId,
  message: 'Code ' + code + ' · Check the name on the sheet. No register needed.',
})
const legacyPrompt = (code: string) =>
  'Code ' + code + ' has no register match. Import the register or check the name.'
export const missingDetail = (label: string) => 'Check the missing ' + label + '.'

/** In earlier projects, both missing details and genuine identity conflicts
 * were stored as identity issues. Only resolve known prompts for this name
 * and this exact printed code. Leave any unfamiliar warning for full review. */
export function resolvedByName(s: Script, field: Field, issue: Issue) {
  if (issue.question !== undefined) return false
  if (issue.kind === 'field') return issue.fieldId === field.id
  if (issue.kind !== 'identity') return false
  if (issue.fieldId && issue.fieldId !== field.id) return false
  if (issue.fieldId && issue.message === missingDetail(field.label)) return true
  return (
    !!s.studentCode &&
    (issue.message === unmatchedCode(s.studentCode, field.id).message ||
      issue.message === legacyPrompt(s.studentCode))
  )
}

/** Display the single, clickable name prompt on old imports too, without
 * rewriting the original issues in the project when staff open Review. */
export function reviewIssues(s: Script, field?: Field) {
  if (!field || !s.studentCode || s.status !== 'pending') return s.issues
  const prompt = s.issues.find(
    (i) => resolvedByName(s, field, i) && i.message === legacyPrompt(s.studentCode)
  )
  if (!prompt) return s.issues
  return s.issues
    .filter((i) => !(resolvedByName(s, field, i) && i.message === missingDetail(field.label)))
    .map((i) => (i === prompt ? unmatchedCode(s.studentCode, field.id) : i))
}
