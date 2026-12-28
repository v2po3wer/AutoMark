import type { Project } from '../core/types'
import { fixedRound } from '../data/follow'
import type { RoundDefinition } from './model'

/** Compatibility check at the edition boundary. Projects and archives share a format. */
export function fixedRoundProblem(
  project: Pick<Project, 'progression' | 'roundLink'>,
  template: RoundDefinition | undefined = fixedRound
): string {
  if (!template) return ''
  const rounds = project.progression?.rounds ?? []
  const one = rounds[0]
  if (
    project.roundLink ||
    rounds.length > 1 ||
    (one &&
      (!!one.sourceId ||
        !!one.totalOnly ||
        one.title !== template.title ||
        one.questions.length !== template.questions.length ||
        one.questions.some((q, i) => {
          const expected = template.questions[i]
          return (
            q.mode !== expected.mode ||
            q.right !== expected.right ||
            q.wrong !== expected.wrong ||
            q.blank !== expected.blank ||
            q.correct !== expected.correct ||
            !!q.voided ||
            !!q.partial ||
            q.integerDigits !== undefined ||
            q.integerSigned !== undefined ||
            q.integerGrid !== undefined
          )
        })))
  )
    return (
      'This edition supports one ' +
      template.title +
      ' follow-on with ' +
      template.questions.length +
      ' manually marked proof questions worth ' +
      template.questions[0].right +
      ' marks each. Open this project in AutoMark Community to keep working with its rounds.'
    )
  return ''
}
