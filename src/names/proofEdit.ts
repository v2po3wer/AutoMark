import type { Project, Script } from '../core/types'
import { identityWarning } from '../core/integrity'
import { nameField } from './entry'
import type { ProofRow } from './proof'

// Register and contact decisions belong in full Review. A spelling edit must
// never change a roster entry, a mark, an identity link or a review decision.
export function editableName(row: ProofRow) {
  const s = row.result.script
  return (
    !!row.field &&
    !s.manual &&
    !s.review?.hold &&
    !s.registerName &&
    !row.registered &&
    !s.email &&
    !s.issues.some((i) => i.kind === 'registration' || i.kind === 'identity' || i.kind === 'paper')
  )
}

export function amendName(p: Project, source: Script, value: string) {
  const i = p.scripts.findIndex((s) => s.id === source.id)
  const paper = p.preset.papers.find((x) => x.id === source.paperId)
  const field = paper && nameField(paper)
  if (p.scripts[i] !== source || !paper || !field || !['ready', 'reviewed'].includes(source.status))
    throw new Error('This script changed. Reopen proofreading to see its current name.')
  if (
    source.manual ||
    source.review?.hold ||
    source.registerName ||
    source.email ||
    source.issues.some((i) => i.kind === 'registration' || i.kind === 'identity' || i.kind === 'paper') ||
    (source.studentCode && p.roster.some((r) => r.code === source.studentCode))
  )
    throw new Error('Use Review to check linked details.')
  const text = value.trim().replace(/\s+/gu, ' ')
  if (!text || text.length > 100) throw new Error('Enter a name of up to 100 characters.')
  const updated = { ...source, fields: { ...source.fields, [field.id]: text }, autoName: undefined }
  const problem = identityWarning(p, paper, updated)
  if (problem) throw new Error('Use Review to check linked details.')
  const scripts = p.scripts.slice()
  scripts[i] = updated
  return scripts
}
