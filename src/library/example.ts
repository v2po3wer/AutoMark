import { fixedRound, invitationId } from '../data/follow'
import { customPreset, createProject, rankRule, newQuestion, uid } from '../data/presets'
import type { Question, Script } from '../core/types'
import { rankProject } from '../core/scoring'
import { applyChanges, createRound, diffEntries, lockRound } from '../rounds/actions'
import { sourcePool, selectionIds } from '../rounds/link'
import type { Selection, Response, Round } from '../rounds/model'

/** Fictional data. Exercise the same admission, status and scoring paths used in a real event. */
export function roundsExample() {
  const preset = customPreset()
  preset.name = 'Number challenge'
  preset.season = 'Example'
  const first = preset.papers[0]
  first.code = 'OPEN'
  first.title = 'Opening round'
  first.fields.push({
    id: 'team',
    label: 'Team',
    kind: 'choice',
    role: 'other',
    required: true,
    options: ['Orchid', 'Willow', 'Cedar'],
  })
  const choice = (answer: string): Question => ({ ...newQuestion(), correct: answer })
  const integer = (answer: string): Question => ({
    ...choice(answer),
    mode: 'integer',
    integerDigits: 3,
    integerSigned: true,
    integerGrid: true,
    right: 2,
  })
  const written = (max: number): Question => ({ ...choice(''), mode: 'written', right: max })
  first.questions = [...['B', 'C', 'A', 'D', 'B', 'A'].map(choice), integer('42'), integer('-12')]
  first.instructions =
    'Fill one circle per choice. For integers, shade a sign if needed and one digit per column.'
  preset.rounds = [rankRule(invitationId, fixedRound?.title ?? 'Semi-final', 1, 8, '#087063')]
  const p = createProject(preset)
  p.sample = true
  p.name = 'Number challenge · ' + (fixedRound?.title ?? 'Three rounds')
  const names = [
    'Jules Reed',
    'Harper Sun',
    'Kiran Stone',
    'Evie Brook',
    'Taylor Wood',
    'Kim Vale',
    'Riley Star',
    'Morgan Bly',
    'Poppy May',
    'Jay Gale',
    'Sam Green',
    'Drew Moss',
  ]
  p.roster = names.map((name, i) => ({
    name,
    paperId: first.id,
    code: String(101 + i),
    email: '',
    fields: { team: first.fields[1].options[i % 3] },
  }))
  const marks = [10, 10, 9, 9, 9, 8, 8, 8, 7, 6, 5, 3]
  const batchId = uid()
  p.scripts = p.roster.map(({ name, code, fields }, i): Script => {
    let lost = 10 - marks[i]
    const answers = first.questions.map((q) => q.correct)
    const order = [(i + 1) % 6, 6, 3, 7, 0, 1, 2, 4, 5]
    for (const j of new Set(order)) {
      const q = first.questions[j]
      if (lost >= q.right) {
        lost -= q.right
        answers[j] = q.mode === 'integer' ? '0' : q.correct === 'A' ? 'C' : 'A'
      }
    }
    return {
      manual: true,
      id: uid(),
      batchId,
      source: 'Opening marks',
      image: '',
      page: i + 1,
      paperId: first.id,
      fields: { name, ...fields },
      registerName: name,
      studentCode: code,
      email: '',
      issues: [],
      status: 'reviewed',
      answers,
    }
  })
  p.confirmed = true
  const results = rankProject(p)
  const rounds: Round[] = []
  const pool = sourcePool(undefined, rounds, results)
  const selection: Selection = { kind: 'invite', inviteId: invitationId }
  if (fixedRound) {
    const proof = createRound(fixedRound, undefined, selection, pool, new Set(selectionIds(pool, selection)))
    const changes = new Map<string, Response>()
    const marks = [
      [10, 10, 10, 8, 7, 9],
      [8, 9, 10, 10, 4, 9],
      [10, 10, 8, 9, 7, 9],
      [8, 7, 10, 9, 6, 3],
      [7, 8, 9, 7, 8, 6],
      [10, 6, 5, 0, 8, 7],
      [5, 9, 8, 4, 7, 2],
    ]
    proof.entries.forEach(({ scriptId }, i) =>
      changes.set(
        scriptId,
        i === 7
          ? { status: 'absent', answers: Array(6).fill(null), notes: '' }
          : {
              status: 'present',
              answers: marks[i].map((m, j) => (i === 0 && j === 5 ? null : String(m))),
              notes: '',
            }
      )
    )
    rounds.push(applyChanges(proof, diffEntries(proof, changes), 'mark'))
    p.progression = { rounds }
    p.log.push({
      at: p.created,
      message: 'Fictional proof round. One mark remains for question 6. Live email is disabled.',
    })
    return p
  }
  const semi = createRound(
    {
      title: 'Semi-final',
      options: 4,
      date: '',
      questions: [choice('A'), choice('D'), integer('108'), integer('-7'), written(4)],
    },
    undefined,
    selection,
    pool,
    new Set(selectionIds(pool, selection))
  )
  const changes = new Map<string, Response>()
  semi.entries.forEach(({ scriptId }, i) => {
    changes.set(
      scriptId,
      i === 7
        ? { status: 'absent', answers: Array(5).fill(null), notes: '' }
        : {
            status: 'present',
            answers: [
              i === 5 ? 'D' : 'A',
              i === 4 ? 'C' : 'D',
              i === 6 ? '18' : '108',
              i === 1 ? '-8' : '-7',
              ['4', '3.5', '2.5', '3', '2', '0', '2.5'][i],
            ],
            notes: '',
          }
    )
  })
  const scored = applyChanges(semi, diffEntries(semi, changes), 'mark')
  rounds.push(lockRound(scored, [scored], results, true))
  const top = sourcePool(semi.id, rounds, results)
  const qualify: Selection = { kind: 'rank', cut: 4 }
  const final = createRound(
    { title: 'Written final', options: 4, date: '', questions: [written(5), written(10), written(5)] },
    semi.id,
    qualify,
    top,
    new Set(selectionIds(top, qualify))
  )
  changes.clear()
  final.entries.forEach(({ scriptId }, i) =>
    changes.set(scriptId, {
      status: 'present',
      answers: [String(5 - i), '7.5', i === 0 ? null : String(i)],
      notes: '',
    })
  )
  rounds.push(applyChanges(final, diffEntries(final, changes), 'mark'))
  p.progression = { rounds }
  p.log.push({
    at: p.created,
    message: 'Fictional three-stage event. One mark remains in Written final. Live email is disabled.',
  })
  return p
}
