import { validateResponses } from '../review/logic'
import { identityWarning } from '../core/integrity'
import type { Paper, Project, Script } from '../core/types'
import { checkScript } from './checkScript'
import { resolvedByName } from './nameIssues'

export const nameField = (paper: Paper) => paper.fields.find((f) => f.role === 'name' && f.kind === 'text')

// A printed code alone is useful for duplicate checks, even without a
// register. A stored identity, conflicting assignment or reused code needs
// the full Review screen, where staff can inspect and correct the link.
function canTranscribe(project: Project) {
  const reserved = new Set([...project.roster.map((p) => p.code), ...(project.retiredCodes ?? [])])
  return (s: Script, paper: Paper) =>
    !s.manual &&
    !s.review?.hold &&
    !s.registerName &&
    !s.issues.some((i) => i.kind === 'registration' || i.kind === 'paper') &&
    (!s.studentCode ||
      (!reserved.has(s.studentCode) &&
        !s.email &&
        !paper.fields.some((f) => f.role === 'email' && s.fields[f.id])))
}

export function nameQueue(project: Project) {
  const eligible = canTranscribe(project)
  const papers = new Map(project.preset.papers.map((paper) => [paper.id, { paper, field: nameField(paper) }]))
  return project.scripts.filter((s) => {
    const entry = papers.get(s.paperId)
    if (!entry?.field || s.status !== 'pending' || !eligible(s, entry.paper)) return false
    const { field } = entry
    return (
      !s.fields[field.id]?.trim() &&
      (field.required || s.issues.some((i) => i.fieldId === field.id || resolvedByName(s, field, i)))
    )
  })
}

const canonical = (text: string) => text.normalize().trim().replace(/\s+/g, ' ').toLowerCase()

/** People can legitimately share names. Show the previous sheet for comparison,
 * never infer register links or reassign a pupil code from the name alone. */
export function sameName(scripts: Script[], s: Script, fieldId: string, value: string) {
  const name = canonical(value)
  if (!name) return
  return scripts.find(
    (other) =>
      other.id !== s.id &&
      other.status !== 'excluded' &&
      other.paperId === s.paperId &&
      canonical(other.fields[fieldId] || other.registerName || '') === name
  )
}

/** A session can revisit its previous saves. Remove only the name transcription
 * prompts. An identity conflict, duplicate or any unanswered check stays pending. */
export function recordName(project: Project, script: Script, paper: Paper, text: string): Script {
  const field = nameField(paper)
  const name = text.trim()
  if (
    !field ||
    script.paperId !== paper.id ||
    script.status === 'excluded' ||
    !canTranscribe(project)(script, paper)
  )
    throw new Error('Check this script in Review.')
  if (!name || name.length > 100) throw new Error('Enter a name of up to 100 characters.')
  const entered: Script = {
    ...script,
    autoName: undefined,
    fields: { ...script.fields, [field.id]: name },
    issues: script.issues.filter((i) => !resolvedByName(script, field, i)),
    status: 'pending',
  }
  if (
    !entered.review?.hold &&
    !entered.issues.length &&
    !checkScript(entered, paper, project) &&
    !validateResponses(entered, paper) &&
    !identityWarning(project, paper, entered)
  )
    entered.status = 'reviewed'
  return entered
}
