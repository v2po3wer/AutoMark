import type { Paper, Project, Script } from './types'
import { studentName } from './scoring'

type Identity = Pick<Script, 'id' | 'paperId' | 'studentCode' | 'fingerprint' | 'status'> &
  Partial<Pick<Script, 'page' | 'scanMatch'>>
const scored = (s: Identity) => s.status === 'ready' || s.status === 'reviewed'

/** Content fingerprints span papers. A candidate may sit different papers. */
function keys(s: Identity) {
  const match: string[] = []
  if (s.fingerprint) match.push('scan|' + s.fingerprint)
  if (s.scanMatch?.sourceDigest && s.page) match.push('source|' + s.scanMatch.sourceDigest + '|' + s.page)
  if (s.studentCode) match.push('pupil|' + s.paperId + '|' + s.studentCode)
  return match
}
export function otherScoredCopy<T extends Identity>(s: Identity, scripts: T[]) {
  const sought = new Set(keys(s))
  return scripts.find((other) => other.id !== s.id && scored(other) && keys(other).some((k) => sought.has(k)))
}

export function countedDuplicate<T extends Identity>(scripts: T[]) {
  const seen = new Set<string>()
  for (const s of scripts) {
    if (!scored(s)) continue
    for (const k of keys(s)) {
      if (seen.has(k)) return s
      seen.add(k)
    }
  }
  return undefined
}

const normal = (s: string) => s.toLowerCase().trim().replace(/\s+/g, ' ')

/** When a code was reused, require a check against the actual scan. When
 * names or email addresses diverge, require a deliberate operator decision.
 * The check is per edit and cannot be carried forward to a different person.
 */
export function identityWarning(
  project: Pick<Project, 'roster' | 'retiredCodes'>,
  paper: Paper | undefined,
  s: Script
) {
  if (!paper) return ''
  const code = s.studentCode
  const email = normal(s.email)
  const name = normal(studentName(paper, s))
  const person = code ? project.roster.find((p) => p.code === code) : undefined
  if (code && project.retiredCodes?.includes(code))
    return 'This code has been used before. Compare the pupil on the scan with the selected register entry.'
  if (code && person && (paper.id !== person.paperId || name !== normal(person.name)))
    return 'This name or paper differs from the register for code ' + code + '. Check the match and email.'
  if (code && (s.registerName || email) && !person)
    return 'The code is missing from this register. Verify the pupil or unlink the code.'
  if (email && person?.email && normal(person.email) !== email)
    return 'This email differs from the registered address for ' + person.name + '.'
  if (email && project.roster.some((p) => normal(p.email) === email && normal(p.name) !== name))
    return 'This email appears in the register for another pupil.'
  return ''
}
