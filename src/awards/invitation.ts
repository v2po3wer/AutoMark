import type { Rule, Result, RosterEntry } from '../core/types'
import { fixedRound, invitationId, invitationLabel } from '../data/follow'
import { rankRule, uid } from '../data/presets'
import type { RuleKind } from './policy'

/** The school edition has a single invitation. Keep any earlier rules
 * accessible on import, without offering to create more of them. */
export function addLabel(kind: RuleKind, rules: Rule[]) {
  if (kind === 'awards') return 'Add certificate'
  if (!fixedRound) return 'Add round'
  return rules.some((r) => r.id === invitationId) ? '' : 'Add ' + fixedRound.title + ' invitation'
}
export function suggestedRule(kind: RuleKind, initial: Partial<Rule> = {}): Rule {
  if (kind === 'rounds' && fixedRound) return rankRule(invitationId, invitationLabel, 1, 20, '#176C5E')
  return { ...rankRule(uid(), '', 1, 10, kind === 'awards' ? '#B98A31' : '#16796A'), ...initial }
}

export function followRows(rows: Result[]): RosterEntry[] {
  const used = new Set<string>()
  for (const { script } of rows)
    if (script.studentCode) {
      if (used.has(script.studentCode))
        throw new Error(
          'The same candidate code appears more than once. Select a single paper or check these codes before saving a register.'
        )
      used.add(script.studentCode)
    }
  let n = 1
  return rows.map(({ script: s, paper, student }) => {
    while (used.has(String(n))) n++
    const code = s.studentCode || String(n++)
    return { code, name: student, paperId: paper.id, email: s.email, fields: s.fields }
  })
}
