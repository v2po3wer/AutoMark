import { customPreset, newPaper, newQuestion, rankRule } from '../src/data/presets'
import type { Field } from '../src/core/types'

function choices(id: string, label: string, options: string[]): Field {
  return { id, label, options, kind: 'choice', role: 'other', required: true }
}

export function fixturePreset(logo = '') {
  const preset = customPreset()
  preset.name = 'Sample Quiz'
  preset.organisation = 'Example Club'
  preset.season = 'Spring'
  if (logo) preset.logo = logo
  preset.papers = [7, 8, 9].map((n) => {
    const paper = newPaper(n)
    paper.id = 'p' + n
    paper.year = String(n)
    paper.title = 'Year ' + n
    paper.options = 5
    paper.fields.push(
      n === 7 ? choices('form', 'Form', ['A', 'B', 'C']) : choices('set', 'Set', ['G1', 'G2', 'G3', 'G4']),
      choices('house', 'House', ['Red', 'Blue', 'Gold', 'Green'])
    )
    paper.questions = Array.from({ length: 25 }, (_, i) => ({
      ...newQuestion(),
      correct: 'ABCDE'[(i + n) % 5],
      right: 5,
      wrong: i < 10 ? 0 : i < 20 ? -1 : -3,
    }))
    return paper
  })
  preset.awards = [
    rankRule('first', 'Champion', 1, 1, '#316663'),
    rankRule('distinction', 'Distinction', 2, 6, '#526A9C'),
    rankRule('gold', 'Gold', 7, 25, '#BF892B'),
    rankRule('silver', 'Silver', 26, 50, '#72869C'),
    rankRule('bronze', 'Bronze', 51, 90, '#A4673D'),
    rankRule('participation', 'Participation', 91, null, '#177495'),
  ]
  preset.rounds = [rankRule('final', 'Quiz Final', 1, 25, '#4554B8')]
  preset.designs.report.top = 25
  preset.designs.invitation.event.replyTo = 'Event organiser'
  return preset
}
